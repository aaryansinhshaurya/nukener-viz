import json
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import JSON, create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.auth.dependencies import get_current_user
from app.db import Base, get_db
from app.main import app
from app.models.project import MemberStatus, Project, ProjectMember, ProjectRole
from app.models.user import User
from app.models.version import ProjectVersion


class ProjectDashboardTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        self.addCleanup(engine.dispose)
        snapshot_column = patch.object(ProjectVersion.__table__.c.snapshot, "type", JSON())
        snapshot_column.start()
        self.addCleanup(snapshot_column.stop)
        Base.metadata.create_all(engine)
        with Session(engine, expire_on_commit=False) as db:
            owner = User(name="Owner", email="owner@example.com", hashed_password="unused")
            viewer = User(name="Viewer", email="viewer@example.com", hashed_password="unused")
            old = datetime(2025, 1, 1, tzinfo=timezone.utc)
            new = datetime(2025, 1, 2, tzinfo=timezone.utc)
            original = Project(name="Older", owner=owner, created_at=old, updated_at=old)
            newer = Project(name="Newer", owner=owner, created_at=new, updated_at=new)
            db.add_all([
                ProjectMember(project=original, user=owner, role=ProjectRole.OWNER, status=MemberStatus.ACCEPTED),
                ProjectMember(project=newer, user=owner, role=ProjectRole.OWNER, status=MemberStatus.ACCEPTED),
                ProjectMember(project=original, user=viewer, role=ProjectRole.VIEWER, status=MemberStatus.ACCEPTED),
            ])
            db.commit()
            self.owner, self.viewer = owner, viewer
            self.project_id = str(original.id)
        self.user = self.owner

        def session():
            with Session(engine, autoflush=False) as db:
                yield db

        app.dependency_overrides[get_db] = session
        app.dependency_overrides[get_current_user] = lambda: self.user
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def projects(self):
        response = self.client.get("/projects")
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_dataset_presence_uses_documents_even_without_predictions(self):
        self.assertEqual({row["name"]: row["has_dataset"] for row in self.projects()}, {"Older": False, "Newer": False})
        rows = [{"document_id": "doc", "cleaned_content": "Document without predictions"}]
        upload = self.client.post(f"/projects/{self.project_id}/upload", files={
            "file": ("predictions.json", json.dumps(rows), "application/json"),
        })
        self.assertEqual(upload.status_code, 201, upload.text)
        self.assertEqual(upload.json()["entities_created"], 0)
        self.assertEqual({row["name"]: row["has_dataset"] for row in self.projects()}, {"Older": True, "Newer": False})

    def test_upload_reorders_projects_and_archive_preserves_data_and_personal_stars(self):
        project = f"/projects/{self.project_id}"
        self.assertEqual([row["name"] for row in self.projects()], ["Newer", "Older"])
        upload = [{"document_id": "doc", "cleaned_content": "SPARC tested",
                   "entities": [{"entity_text": "SPARC", "entity_class": "Fusion Device"}]}]
        payload = {"file": ("predictions.json", json.dumps(upload), "application/json")}
        self.assertEqual(self.client.post(project + "/upload", files=payload).status_code, 201)
        self.assertEqual([row["name"] for row in self.projects()], ["Older", "Newer"])
        modified = self.projects()[0]["updated_at"]
        self.assertEqual(self.client.post(project + "/upload", files=payload).status_code, 201)
        self.assertEqual(self.projects()[0]["updated_at"], modified)

        self.assertEqual(self.client.put(project + "/star", json={"starred": True}).status_code, 204)
        self.assertTrue(self.projects()[0]["starred"])
        self.assertEqual(self.client.put(project + "/archive", json={"archived": True}).status_code, 204)
        archived = self.projects()[0]
        self.assertIsNotNone(archived["archived_at"])
        self.assertIsNone(archived["deleted_at"])
        self.assertEqual(archived["updated_at"], modified)
        self.assertEqual(self.client.get("/projects/deleted/mine").json(), [])

        self.user = self.viewer
        self.assertFalse(self.projects()[0]["starred"])
        self.assertEqual(self.client.put(project + "/archive", json={"archived": False}).status_code, 403)
        detail = self.client.get(project + "/documents/doc").json()
        self.assertEqual(detail["chunks"][0]["entities"][0]["text"], "SPARC")

        self.user = self.owner
        self.assertEqual(self.client.put(project + "/archive", json={"archived": False}).status_code, 204)
        self.assertIsNone(self.projects()[0]["archived_at"])
        self.assertTrue(self.projects()[0]["starred"])
        self.assertEqual(self.client.put(project + "/star", json={"starred": False}).status_code, 204)
        self.assertFalse(self.projects()[0]["starred"])

    def test_change_dataset_validates_and_restores_previous_reviews(self):
        project = f"/projects/{self.project_id}"
        document = project + "/documents/doc"
        change = project + "/upload?replace=true"

        def payload(text, entity):
            rows = [{"document_id": "doc", "cleaned_content": text,
                     "entities": [{"entity_text": entity, "entity_class": "Fusion Device"}]}]
            return {"file": ("predictions.json", json.dumps(rows), "application/json")}

        initial = self.client.post(change, files=payload("SPARC tested", "SPARC"))
        self.assertEqual(initial.status_code, 201, initial.text)
        self.assertIsNone(initial.json()["backup_version_id"])
        old = self.client.get(document).json()
        old_entity = old["chunks"][0]["entities"][0]["id"]
        self.assertEqual(self.client.post(document + "/lock").status_code, 201)
        self.assertEqual(self.client.post(f"{project}/entities/{old_entity}/review", json={"verdict": "TP"}).status_code, 201)

        replacement = payload("ITER reported", "ITER")
        self.assertEqual(self.client.post(change, files=replacement).status_code, 409)
        self.assertEqual(self.client.post(document + "/unlock").status_code, 204)
        self.assertEqual(self.client.post(change, files={"file": ("bad.json", "[]")}).status_code, 422)
        self.assertEqual(self.client.post(project + "/upload", files=replacement).status_code, 409)
        with patch("app.routers.documents.touch_project", side_effect=RuntimeError("Upload interrupted")):
            with self.assertRaisesRegex(RuntimeError, "Upload interrupted"):
                self.client.post(change, files=replacement)
        self.assertEqual(self.client.get(document).json()["id"], old["id"])
        self.assertEqual(self.client.get(project + "/versions").json(), [])

        result = self.client.post(change, files=replacement)
        self.assertEqual(result.status_code, 201, result.text)
        self.assertNotEqual(self.client.get(document).json()["id"], old["id"])
        self.assertEqual(self.client.get(document).json()["chunks"][0]["text"], "ITER reported")
        version = f"{project}/versions/{result.json()['backup_version_id']}"
        snapshot = self.client.get(version).json()["snapshot"]
        saved_entity = snapshot["documents"][0]["chunks"][0]["entities"][0]
        self.assertEqual(saved_entity["reviews"][0]["verdict"], "TP")
        comparison = self.client.get(version + "/compare").json()
        restored = self.client.post(version + "/revert", json={"expected_current_hash": comparison["current_hash"]})
        self.assertEqual(restored.status_code, 200, restored.text)
        entity = self.client.get(document).json()["chunks"][0]["entities"][0]
        self.assertEqual(entity["id"], old_entity)
        self.assertEqual(entity["current_review"]["verdict"], "TP")
