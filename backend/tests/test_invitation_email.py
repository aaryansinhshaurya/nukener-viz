from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from app.services.email import EmailDeliveryError
from app.services.tokens import token_digest
from backend_case import BackendCase


class InvitationEmailTests(BackendCase):
    address = "guest@example.com"
    project_name = "Dataset Review"

    def setUp(self):
        super().setUp()
        self.owner = self.create_user("owner@example.com")
        self.headers = self.bearer(self.owner)
        project = self.client.post("/projects", json={"name": self.project_name}, headers=self.headers)
        self.assertEqual(project.status_code, 201, project.text)
        self.project_path = f"/projects/{project.json()['id']}"
        self.configured = self.enterContext(patch("app.routers.projects.email_is_configured", return_value=True))
        self.send_email = self.enterContext(patch("app.routers.projects.send_email"))

    def share(self):
        return self.client.post(
            self.project_path + "/share-link", json={"email": self.address, "role": "reviewer"}, headers=self.headers,
        )

    def regenerate(self, invitation):
        return self.client.post(self.project_path + f"/invitations/{invitation['id']}/link", headers=self.headers)

    def preview(self, url):
        token = parse_qs(urlsplit(url).query)["invite"][0]
        return self.client.get("/projects/invitations/preview", params={"token": token})

    def assert_emailed(self, response, status):
        self.assertEqual(response.status_code, status)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        invitation = response.json()
        self.assertTrue(invitation["email_sent"])
        recipient, _, body = self.send_email.call_args.args
        self.assertEqual(recipient, self.address)
        for expected in (self.project_name, "reviewer", "7 days", invitation["url"]):
            self.assertIn(expected, body)
        expiry = datetime.fromisoformat(invitation["expires_at"])
        self.assertAlmostEqual((expiry - datetime.now(timezone.utc)).total_seconds(), timedelta(days=7).total_seconds(), delta=3)
        return invitation

    def test_create_and_regenerate_send_current_links(self):
        first = self.assert_emailed(self.share(), 201)
        self.assertEqual(self.preview(first["url"]).status_code, 200)
        latest = self.assert_emailed(self.regenerate(first), 200)

        self.assertEqual(self.send_email.call_count, 2)
        self.assertEqual(first["id"], latest["id"])
        self.assertNotEqual(first["url"], latest["url"])
        self.assertEqual(self.preview(first["url"]).status_code, 400)
        self.assertEqual(self.preview(latest["url"]).json()["project_name"], self.project_name)

        guest = self.create_user(self.address)
        token = parse_qs(urlsplit(latest["url"]).query)["invite"][0]
        accepted = self.client.post("/projects/invitations/accept", json={"token": token}, headers=self.bearer(guest))
        self.assertEqual(accepted.status_code, 200)
        self.assertEqual(accepted.json()["role"], "reviewer")

    def test_unconfigured_and_failed_delivery_keep_links_usable_and_tokens_out_of_logs(self):
        self.configured.return_value = False
        with self.assertLogs("app.routers.projects", level="WARNING") as skipped:
            created = self.share()
        self.assertEqual(created.status_code, 201)
        first = created.json()
        self.assertIs(first["email_sent"], False)
        self.assertEqual(self.preview(first["url"]).status_code, 200)
        self.assertNotIn(first["url"], "\n".join(skipped.output))
        self.send_email.assert_not_called()

        private_token = "test-private-invitation-token"
        self.configured.return_value = True
        self.send_email.side_effect = EmailDeliveryError(f"Provider rejected {private_token}")
        with (patch("app.routers.projects.new_token", return_value=(private_token, token_digest(private_token))),
              self.assertLogs("app.routers.projects", level="WARNING") as failed):
            regenerated = self.regenerate(first)
        self.assertEqual(regenerated.status_code, 200)
        latest = regenerated.json()
        self.assertIs(latest["email_sent"], False)
        self.assertEqual(self.preview(latest["url"]).status_code, 200)
        self.assertNotIn(private_token, "\n".join(failed.output))
