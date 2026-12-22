from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from sqlalchemy import select

from app.auth.security import hash_password
from app.main import app
from app.models.token import PasswordReset
from app.routers.auth import forgot_password_rate_limit, login_rate_limit
from app.services.email import EmailDeliveryError
from app.services.tokens import token_digest
from backend_case import BackendCase


class PasswordResetTests(BackendCase):
    old_password = "old-demo-password"
    new_password = "new-demo-password"

    def setUp(self):
        super().setUp()
        self.user = self.create_user("reset@example.com", hashed_password=hash_password(self.old_password))
        self.enterContext(patch.dict(app.dependency_overrides, {
            forgot_password_rate_limit: lambda: None,
            login_rate_limit: lambda: None,
        }))
        self.configured = self.enterContext(patch("app.routers.auth.email_is_configured", return_value=True))
        self.send_email = self.enterContext(patch("app.routers.auth.send_email"))

    def request_reset(self, email=None):
        return self.client.post("/auth/forgot-password", json={"email": email or self.user.email})

    def mailed_token(self):
        address, subject, body = self.send_email.call_args.args
        self.assertEqual(address, self.user.email)
        self.assertIn("Reset", subject)
        self.assertIn("one hour", body)
        return parse_qs(urlsplit(body.splitlines()[1]).query)["reset"][0]

    def reset(self, token):
        return self.client.post("/auth/reset-password", json={"token": token, "password": self.new_password})

    def test_known_and_unknown_accounts_get_same_response_and_resend_waits_two_minutes(self):
        now = datetime.now(timezone.utc)
        clock = self.enterContext(patch("app.routers.auth.datetime", wraps=datetime))
        clock.now.return_value = now
        unknown = self.request_reset("unknown@example.com")
        self.send_email.assert_not_called()
        known = self.request_reset()
        self.assertEqual(known.status_code, 200)
        self.assertEqual(unknown.json(), known.json())
        self.assertEqual(unknown.status_code, known.status_code)
        first_token = self.mailed_token()

        with self.session() as db:
            record = db.scalars(select(PasswordReset)).one()
            self.assertEqual(record.token_hash, token_digest(first_token))
            self.assertAlmostEqual((record.expires_at - record.created_at).total_seconds(), 3600, delta=2)
            record.created_at = now - timedelta(seconds=119)
            db.commit()
        self.assertEqual(self.request_reset().json(), known.json())
        self.send_email.assert_called_once()

        with self.session() as db:
            record = db.scalars(select(PasswordReset)).one()
            record.created_at = now - timedelta(seconds=121)
            db.commit()
        self.assertEqual(self.request_reset().json(), known.json())
        self.assertEqual(self.send_email.call_count, 2)
        self.assertNotEqual(first_token, self.mailed_token())

    def test_reset_is_single_use_and_invalidates_previous_sessions(self):
        login = self.client.post("/auth/login", json={"email": self.user.email, "password": self.old_password})
        self.assertEqual(login.status_code, 200)
        old_tokens = login.json()
        self.assertEqual(self.request_reset().status_code, 200)
        token = self.mailed_token()

        self.assertEqual(self.reset(token).status_code, 200)
        self.assertEqual(self.reset(token).status_code, 400)
        self.assertEqual(self.client.post("/auth/refresh", json={"refresh_token": old_tokens["refresh_token"]}).status_code, 401)
        self.assertEqual(self.client.get("/auth/me", headers={"Authorization": "Bearer " + old_tokens["access_token"]}).status_code, 401)
        for password, expected in ((self.old_password, 401), (self.new_password, 200)):
            response = self.client.post("/auth/login", json={"email": self.user.email, "password": password})
            self.assertEqual(response.status_code, expected)

    def test_expired_token_is_rejected_and_remains_unused(self):
        self.assertEqual(self.request_reset().status_code, 200)
        with self.session() as db:
            record = db.scalars(select(PasswordReset)).one()
            record.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
            db.commit()
        self.assertEqual(self.reset(self.mailed_token()).status_code, 400)
        with self.session() as db:
            self.assertIsNone(db.scalars(select(PasswordReset)).one().used_at)

    def test_unavailable_delivery_preserves_retry_behavior(self):
        self.configured.return_value = False
        with self.assertLogs("app.routers.auth", level="ERROR"):
            responses = [self.request_reset(email) for email in (self.user.email, "unknown@example.com")]
        self.assertTrue(all(response.status_code == 503 for response in responses))
        self.assertEqual(responses[0].json(), responses[1].json())
        self.send_email.assert_not_called()

        self.configured.return_value = True
        self.send_email.side_effect = EmailDeliveryError("Test provider unavailable")
        with self.assertLogs("app.routers.auth", level="ERROR"):
            self.assertEqual(self.request_reset().status_code, 503)
        with self.session() as db:
            self.assertEqual(db.scalars(select(PasswordReset)).all(), [])
        self.send_email.side_effect = None
        self.assertEqual(self.request_reset().status_code, 200)
