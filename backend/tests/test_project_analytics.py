import json
from uuid import UUID

from backend_case import BackendCase
from sqlalchemy import select

from app.models.document import Chunk, Document, Entity, EntitySource
from app.models.project import MemberStatus, ProjectMember, ProjectRole
from app.models.review import Review, ReviewVerdict


class ProjectAnalyticsTests(BackendCase):
    def setUp(self):
        super().setUp()
        self.user = self.create_user("owner@example.com")
        self.owner = self.bearer(self.user)
        response = self.client.post("/projects", headers=self.owner, json={"name": "Analytics"})
        self.assertEqual(response.status_code, 201, response.text)
        self.project_id = UUID(response.json()["id"])
        self.path = f"/projects/{self.project_id}"

    def analytics(self):
        response = self.client.get(self.path + "/analytics", headers=self.owner)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_empty_project_is_visible_to_members_only(self):
        viewer = self.create_user("viewer@example.com")
        with self.session() as db:
            db.add(ProjectMember(project_id=self.project_id, user_id=viewer.id,
                                 role=ProjectRole.VIEWER, status=MemberStatus.ACCEPTED))
            db.commit()
        result = self.client.get(self.path + "/analytics", headers=self.bearer(viewer))
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["totals"], dict(total_entities=0, unique_entities=0, normalized_unique_entities=0))
        self.assertEqual(result.json()["sources"], [])
        outsider = self.bearer(self.create_user("outsider@example.com"))
        self.assertEqual(self.client.get(self.path + "/analytics", headers=outsider).status_code, 404)

    def test_counts_confidence_and_verdicts_use_the_current_project(self):
        company = "Private Fusion Company"

        def entity(text, label, normalized=None, confidence=None):
            return dict(entity_text=text, entity_class=label, entity_normalized_text=normalized,
                        entity_confidence_score=confidence)

        rows = [
            {"document_id": "D1", "source": "Lab", "cleaned_title": "Quarterly report",
             "cleaned_content": "Acme Labs ACME Bolt Reactor", "entities": [
                 entity("Acme Labs", company, "Acme", 0.8), entity("ACME", company, "ACME", 1),
                 entity("Bolt", company, confidence=0.2), entity("Reactor", "Fusion Device", confidence=0),
             ]},
            {"document_id": "D2", "source": "Lab", "cleaned_content": "ACME Institute", "entities": [
                entity("ACME", company, "Acme", 0.79), entity("Institute", "Academic Institution", confidence=1.1),
            ]},
            {"document_id": "D3", "cleaned_content": "No predictions", "entities": []},
        ]
        response = self.client.post(self.path + "/upload", headers=self.owner,
                                    files={"file": ("analytics.json", json.dumps(rows))})
        self.assertEqual(response.status_code, 201, response.text)
        other_id = self.client.post("/projects", headers=self.owner, json={"name": "Other"}).json()["id"]
        with self.session() as db:
            db.add(Document(project_id=UUID(other_id), doc_id_external="Other", source="External"))
            db.commit()
        d1 = self.path + "/documents/D1"
        self.assertEqual(self.client.post(d1 + "/lock", headers=self.owner).status_code, 201)
        detail = self.client.get(d1, headers=self.owner).json()
        entities = detail["chunks"][0]["entities"]

        def review(text, verdict):
            item = next(e for e in entities if e["text"] == text)
            response = self.client.post(self.path + f"/entities/{item['id']}/review",
                                        headers=self.owner, json={"verdict": verdict})
            self.assertEqual(response.status_code, 201, response.text)

        review("Acme Labs", "TP")
        review("Bolt", "FP")
        result = self.analytics()
        self.assertEqual(result["totals"], dict(total_entities=6, unique_entities=5, normalized_unique_entities=4))
        review_metrics = self.client.get(self.path + "/metrics", headers=self.owner).json()
        self.assertEqual(result["review_metrics"], review_metrics)
        company_stats = next(item for item in result["classes"] if item["label"] == company)
        self.assertEqual((company_stats["tp"], company_stats["fp"], company_stats["precision"]), (1, 1, 0.5))
        self.assertIsNone(company_stats["recall"])
        self.assertIsNone(company_stats["f1"])
        self.assertEqual(result["missing_confidence"], 1)
        self.assertEqual(result["below_range_confidence"], 1)
        self.assertEqual([(item["tp"], item["fp"], item["unreviewed"]) for item in result["confidence"]],
                         [(0, 1, 1), (1, 0, 0), (0, 0, 0), (0, 0, 0), (1, 0, 0)])
        source, unspecified = result["sources"]
        self.assertEqual((source["source"], unspecified["source"]), ("Lab", None))
        self.assertEqual([(doc["total_entities"], doc["reviewed_groups"], doc["prediction_groups"])
                          for doc in source["documents"]], [(4, 2, 3), (2, 0, 2)])
        self.assertEqual(unspecified["documents"][0]["total_entities"], 0)

        with self.session() as db:
            chunk = db.scalar(select(Chunk).where(Chunk.document_id == UUID(detail["id"])))
            for text in ("Unseen", "UNSEEN"):
                missed = Entity(chunk=chunk, text=text, label=company, source=EntitySource.HUMAN)
                db.add(Review(entity=missed, reviewer_id=self.user.id, verdict=ReviewVerdict.FN))
            db.commit()

        company_stats = next(item for item in self.analytics()["classes"] if item["label"] == company)
        self.assertEqual((company_stats["total_entities"], company_stats["fn"], company_stats["recall"], company_stats["f1"]),
                         (4, 1, 0.5, 0.5))
        review("ACME", None)
        after_undo = self.analytics()
        last = after_undo["confidence"][-1]
        self.assertEqual((last["tp"], last["unreviewed"]), (0, 1))
        self.assertEqual(after_undo["sources"][0]["documents"][0]["reviewed_groups"], 1)
        self.assertEqual(after_undo["review_metrics"], self.client.get(self.path + "/metrics", headers=self.owner).json())

    def test_confidence_bands_include_lower_bound_and_accept_one_hundred_percent(self):
        scores = (0, 0.009, 0.01, 0.799, 0.80, 0.899, 0.90, 0.949, 0.95, 0.989, 0.99, 1)
        with self.session() as db:
            document = Document(project_id=self.project_id, doc_id_external="D1")
            chunk = Chunk(document=document, chunk_id_external="C1", text="Confidence samples")
            db.add_all(Entity(chunk=chunk, text=f"Sample {index}", label="Fusion Device", confidence_score=score)
                       for index, score in enumerate(scores))
            db.commit()

        result = self.analytics()
        self.assertEqual([(bucket["lower"], bucket["upper"], bucket["unreviewed"]) for bucket in result["confidence"]],
                         [(0.01, 0.80, 2), (0.80, 0.90, 2), (0.90, 0.95, 2), (0.95, 0.99, 2), (0.99, 1, 2)])
        self.assertEqual(result["below_range_confidence"], 2)
        self.assertEqual(result["missing_confidence"], 0)

    def test_ontology_counts_merge_subtype_aliases_and_deduplicate_within_the_parent(self):
        government = "Government / Policy / Funding / Regulatory Agency"
        with self.session() as db:
            first = Document(project_id=self.project_id, doc_id_external="D1")
            second = Document(project_id=self.project_id, doc_id_external="D2")
            first_chunk = Chunk(document=first, chunk_id_external="01", text="Acme")
            second_chunk = Chunk(document=second, chunk_id_external="01", text="Acme ACME")

            for chunk, text, label, verdict in (
                (first_chunk, "Acme", "Private Fusion Company", ReviewVerdict.TP),
                (second_chunk, "Acme", "Organization and Company [Private Fusion Company]", ReviewVerdict.TP),
                (second_chunk, "Acme", f"Organization and Company [{government}]", ReviewVerdict.FP),
                (second_chunk, "ACME", f"Organization and Company [{government}]", ReviewVerdict.FP),
                (second_chunk, "ACME", "Custom class", ReviewVerdict.TP),
            ):
                entity = Entity(chunk=chunk, text=text, normalized_text="Acme", label=label)
                db.add(Review(entity=entity, reviewer_id=self.user.id, verdict=verdict))
            db.commit()

        result = self.analytics()
        parent, *other_classes = result["top_level_classes"]
        self.assertEqual(parent["label"], "Organization and Company")
        self.assertEqual(len(other_classes), 5)
        self.assertEqual((parent["total_entities"], parent["unique_entities"], parent["normalized_unique_entities"]),
                         (4, 2, 1))
        self.assertEqual((parent["tp"], parent["fp"], parent["precision"]), (2, 1, 0.6667))
        self.assertEqual(result["totals"]["total_entities"], 5)
        self.assertEqual([(row["label"], row["total_entities"], row["unique_entities"]) for row in result["organization_subtypes"]],
                         [(government, 2, 2), ("Private Fusion Company", 2, 1)])
