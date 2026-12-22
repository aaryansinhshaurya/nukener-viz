import unittest
from datetime import timezone
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import JSON, DateTime, TypeDecorator, create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.auth.jwt_handler import create_access_token
from app.db import Base, get_db
from app.main import app
from app.models.token import PasswordReset, ProjectInvitation
from app.models.user import User
from app.models.version import ProjectVersion


class _SQLiteUTC(TypeDecorator):
    """Make SQLite return UTC-aware values like PostgreSQL's timestamptz."""

    impl = DateTime
    cache_ok = True

    def process_result_value(self, value, dialect):
        return value.replace(tzinfo=timezone.utc) if value is not None else None


class BackendCase(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        self.addCleanup(self.engine.dispose)
        self.enterContext(patch.object(ProjectVersion.__table__.c.snapshot, "type", JSON()))
        for model in (ProjectInvitation, PasswordReset):
            self.enterContext(patch.object(model.__table__.c.expires_at, "type", _SQLiteUTC()))
        self.enterContext(patch.object(PasswordReset.__table__.c.created_at, "type", _SQLiteUTC()))
        Base.metadata.create_all(self.engine)

        def get_test_db():
            with self.session() as db:
                yield db

        self.enterContext(patch.dict(app.dependency_overrides, {get_db: get_test_db}))
        self.client = self.enterContext(TestClient(app))

    def session(self):
        return Session(self.engine, autoflush=False, expire_on_commit=False)

    def create_user(self, email, name="Test user", hashed_password="unused"):
        with self.session() as db:
            user = User(email=email, name=name, hashed_password=hashed_password)
            db.add(user)
            db.commit()
            return user

    @staticmethod
    def bearer(user):
        return {"Authorization": f"Bearer {create_access_token(user.id, user.session_version)}"}
