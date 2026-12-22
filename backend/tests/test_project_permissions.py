import csv
import io
import json
from uuid import UUID

from app.models.project import MemberStatus, ProjectMember, ProjectRole
from backend_case import BackendCase


class ProjectPermissionsTests(BackendCase):
    def setUp(self):
        super().setUp()
        self.owner = self.bearer(self.create_user("owner@example.com"))
        reviewer = self.create_user("reviewer@example.com")
        viewer = self.create_user("viewer@example.com")
        self.reviewer = self.bearer(reviewer)
        self.viewer = self.bearer(viewer)
        self.outsider = self.bearer(self.create_user("outsider@example.com"))
        project = self.client.post("/projects", headers=self.owner, json={"name": "Project"})
        self.assertEqual(project.status_code, 201)
        project_id = UUID(project.json()["id"])
        self.path = f"/projects/{project_id}"
        with self.session() as db:
            db.add_all([
                ProjectMember(project_id=project_id, user_id=reviewer.id, role=ProjectRole.REVIEWER, status=MemberStatus.ACCEPTED),
                ProjectMember(project_id=project_id, user_id=viewer.id, role=ProjectRole.VIEWER, status=MemberStatus.ACCEPTED),
            ])
            db.commit()

    def upload(self, rows):
        return self.client.post(self.path + "/upload", headers=self.owner,
                                files={"file": ("example.json", json.dumps(rows))})

    @staticmethod
    def row(doc, text, predictions):
        return {
            "document_id": doc, "chunk_id": "C1", "chunk_text": text,
            "entities": [{"entity_text": text, "entity_class": label} for text, label in predictions],
        }

    def test_ingestion_at_upload_endpoint_for_csv_json_and_jsonl(self):
        row = self.row("D1", "Alpha station", [("Alpha", "Organization")])
        csv_buffer = io.StringIO()
        writer = csv.DictWriter(csv_buffer, fieldnames=list(row))
        writer.writeheader()
        writer.writerow({**row, "entities": json.dumps(row["entities"])})
        formats = {"csv": csv_buffer.getvalue(), "json": json.dumps([row]), "jsonl": json.dumps(row) + "\n"}
        for extension, content in formats.items():
            with self.subTest(extension=extension):
                project = self.client.post("/projects", headers=self.owner, json={"name": extension})
                self.assertEqual(project.status_code, 201)
                path = f"/projects/{project.json()['id']}"
                upload = self.client.post(path + "/upload", headers=self.owner,
                                          files={"file": (f"dataset.{extension}", content)})
                self.assertEqual(upload.status_code, 201, upload.text)
                self.assertEqual(upload.json()["entities_without_offsets"], 0)
                detail = self.client.get(path + "/documents/D1", headers=self.owner).json()
                entity, = detail["chunks"][0]["entities"]
                self.assertEqual((entity["text"], entity["start_char"], entity["end_char"]), ("Alpha", 0, 5))

    def test_owner_reviewer_viewer_and_non_member_permissions(self):
        document = self.path + "/documents/D1"
        payload = [self.row("D1", "Alpha", [("Alpha", "Organization")])]
        self.assertEqual(self.upload(payload).status_code, 201)
        entity, = self.client.get(document, headers=self.owner).json()["chunks"][0]["entities"]
        review = self.path + f"/entities/{entity['id']}/review"

        self.assertEqual(self.client.get(document, headers=self.outsider).status_code, 404)
        self.assertEqual(self.client.get(document, headers=self.viewer).status_code, 200)
        self.assertEqual(self.client.get(self.path + "/export", headers=self.viewer).status_code, 200)
        self.assertEqual(self.client.post(document + "/lock", headers=self.viewer).status_code, 403)
        self.assertEqual(self.client.post(review, headers=self.viewer, json={"verdict": "TP"}).status_code, 403)
        self.assertEqual(self.client.post(self.path + "/versions", headers=self.viewer, json={}).status_code, 403)
        self.assertEqual(self.client.post(self.path + "/versions", headers=self.reviewer, json={}).status_code, 201)
        self.assertEqual(self.client.post(self.path + "/share-link", headers=self.reviewer,
                                          json={"email": "guest@example.com", "role": "viewer"}).status_code, 403)
        self.assertEqual(self.client.post(self.path + "/upload", headers=self.reviewer,
                                          files={"file": ("sample.json", json.dumps(payload))}).status_code, 403)
        self.assertEqual(self.client.post(review, headers=self.reviewer, json={"verdict": "TP"}).status_code, 409)
        self.assertEqual(self.client.post(document + "/lock", headers=self.reviewer).status_code, 201)
        self.assertEqual(self.client.post(review, headers=self.reviewer, json={"verdict": "TP"}).status_code, 201)

    def test_lock_conflict_and_owner_force_unlock(self):
        self.assertEqual(self.upload([self.row("D1", "Alpha", [])]).status_code, 201)
        document = self.path + "/documents/D1"
        lock = self.client.post(document + "/lock", headers=self.owner)
        self.assertEqual(lock.status_code, 201)
        self.assertEqual(self.client.post(document + "/lock", headers=self.reviewer).status_code, 409)
        self.assertEqual(self.client.post(document + "/unlock", headers=self.reviewer).status_code, 403)
        current, = self.client.get(self.path + "/locks", headers=self.viewer).json()
        self.assertEqual(current["locked_by"], lock.json()["locked_by"])
        self.assertEqual(self.client.post(document + "/unlock", headers=self.owner).status_code, 204)
        self.assertEqual(self.client.post(document + "/lock", headers=self.reviewer).status_code, 201)
        self.assertEqual(self.client.post(document + "/unlock", headers=self.owner).status_code, 204)
        self.assertEqual(self.client.get(self.path + "/locks", headers=self.viewer).json(), [])

    def test_metrics_use_normalized_groups_and_undo_updates_totals(self):
        predictions = [("Alpha", "Organization"), ("Alpha", "Organization"),
                       ("Beta", "Organization"), ("Gamma", "Material")]
        rows = [self.row("D1", "Alpha Alpha Beta Gamma", predictions),
                self.row("D2", "Alpha", [("Alpha", "Organization")])]
        self.assertEqual(self.upload(rows).status_code, 201)
        d1 = self.path + "/documents/D1"
        self.assertEqual(self.client.post(d1 + "/lock", headers=self.reviewer).status_code, 201)
        entities = self.client.get(d1, headers=self.viewer).json()["chunks"][0]["entities"]
        alpha, gamma = (next(entity for entity in entities if entity["text"] == text) for text in ("Alpha", "Gamma"))

        def review(entity, verdict):
            response = self.client.post(self.path + f"/entities/{entity['id']}/review",
                                        headers=self.reviewer, json={"verdict": verdict})
            self.assertEqual(response.status_code, 201, response.text)

        review(alpha, "TP")
        review(gamma, "FP")
        entities = self.client.get(d1, headers=self.viewer).json()["chunks"][0]["entities"]
        self.assertEqual([e["current_review"]["verdict"] for e in entities if e["text"] == "Alpha"], ["TP", "TP"])

        project = self.client.get(self.path + "/metrics", headers=self.viewer).json()
        document = self.client.get(d1 + "/metrics", headers=self.viewer).json()
        self.assertEqual((project["tp"], project["fp"], project["precision"], project["percent_reviewed"]), (1, 1, 0.5, 50))
        self.assertEqual(document["percent_reviewed"], 66.67)
        classes = {entry["label"]: entry for entry in project["class_metrics"]}
        self.assertEqual(classes["Organization"]["precision"], 1)
        self.assertEqual(classes["Organization"]["total_model_entities"], 3)
        self.assertEqual(classes["Material"]["precision"], 0)
        self.assertEqual(classes["Material"]["percent_reviewed"], 100)

        review(alpha, None)
        result = self.client.get(self.path + "/metrics", headers=self.viewer).json()
        self.assertEqual((result["tp"], result["fp"], result["total_model_entities"]), (0, 1, 4))
        self.assertIsNone(next(entry for entry in result["class_metrics"] if entry["label"] == "Organization")["precision"])
