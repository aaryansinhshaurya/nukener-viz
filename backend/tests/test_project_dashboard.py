import json
import unittest
from datetime import datetime, timezone

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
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
        Base.metadata.create_all(engine, tables=[
            table for table in Base.metadata.sorted_tables if table is not ProjectVersion.__table__
        ])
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
