from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

from backend_case import BackendCase


class InvitationLinkTests(BackendCase):
    def setUp(self):
        super().setUp()
        self.guest = self.create_user("guest@example.com")
        self.owner = self.bearer(self.create_user("owner@example.com"))
        project = self.client.post("/projects", json={"name": "Dataset Review"}, headers=self.owner)
        self.assertEqual(project.status_code, 201)
        self.path = f"/projects/{project.json()['id']}"

    def create_link(self):
        return self.client.post(
            self.path + "/share-link", json={"email": self.guest.email, "role": "reviewer"}, headers=self.owner,
        )

    @staticmethod
    def token(link):
        return parse_qs(urlsplit(link["url"]).query)["invite"][0]

    def preview(self, link):
        return self.client.get("/projects/invitations/preview", params={"token": self.token(link)})

    def test_regenerated_link_replaces_old_link_and_is_single_use(self):
        response = self.create_link()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        first = response.json()
        self.assertEqual(self.preview(first).json()["project_name"], "Dataset Review")

        response = self.client.post(self.path + f"/invitations/{first['id']}/link", headers=self.owner)
        self.assertEqual(response.status_code, 200)
        latest = response.json()
        self.assertEqual(latest["id"], first["id"])
        self.assertNotEqual(latest["url"], first["url"])
        self.assertEqual(self.preview(first).status_code, 400)
        expiry = datetime.fromisoformat(latest["expires_at"])
        self.assertAlmostEqual((expiry - datetime.now(timezone.utc)).total_seconds(),
                               timedelta(days=7).total_seconds(), delta=3)

        payload = {"token": self.token(latest)}
        path = "/projects/invitations/accept"
        self.assertEqual(self.client.post(path, json=payload, headers=self.owner).status_code, 403)
        guest_headers = self.bearer(self.guest)
        response = self.client.post(path, json=payload, headers=guest_headers)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["role"], "reviewer")
        self.assertEqual(self.client.post(path, json=payload, headers=guest_headers).status_code, 400)

    def test_revoking_a_link_prevents_preview_and_acceptance(self):
        invitation = self.create_link().json()
        response = self.client.delete(self.path + f"/invitations/{invitation['id']}", headers=self.owner)
        self.assertEqual(response.status_code, 204)
        self.assertEqual(self.preview(invitation).status_code, 400)
        response = self.client.post("/projects/invitations/accept", json={"token": self.token(invitation)},
                                    headers=self.bearer(self.guest))
        self.assertEqual(response.status_code, 400)
