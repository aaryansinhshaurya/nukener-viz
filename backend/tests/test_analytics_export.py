import json

from backend_case import BackendCase

from app.config import settings


class AnalyticsExportTests(BackendCase):
    def test_analytics_export_tracks_the_live_project_and_matching_version(self):
        owner = self.bearer(self.create_user("owner@example.com"))
        outsider = self.bearer(self.create_user("outsider@example.com"))
        project = self.client.post("/projects", headers=owner, json={"name": "Café Analysis"})
        self.assertEqual(project.status_code, 201, project.text)
        path = f"/projects/{project.json()['id']}"
        export = path + "/analytics/export"
        self.assertEqual(self.client.get(export, headers=outsider).status_code, 404)

        rows = [{
            "document_id": "D1", "source": "Reports", "cleaned_title": "Fusion company update",
            "cleaned_content": "Atlas and ATLAS", "entities": [
                {"entity_text": text, "entity_class": "Private Fusion Company", "entity_confidence_score": 0.9}
                for text in ("Atlas", "ATLAS")
            ],
        }]
        upload = self.client.post(path + "/upload", headers=owner,
                                  files={"file": ("analytics.json", json.dumps(rows))})
        self.assertEqual(upload.status_code, 201, upload.text)
        version = self.client.post(path + "/versions", headers=owner, json={"label": "Review v1"})
        self.assertEqual(version.status_code, 201, version.text)

        saved = self.client.get(export, headers={**owner, "Origin": settings.FRONTEND_ORIGINS[0]})
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.headers["content-type"], "application/pdf")
        self.assertIn("Content-Disposition", saved.headers["access-control-expose-headers"])
        self.assertIn("Caf%C3%A9_Analysis_analytics_Review_v1.pdf", saved.headers["content-disposition"])
        self.assertTrue(saved.content.startswith(b"%PDF-"))

        document = path + "/documents/D1"
        self.assertEqual(self.client.post(document + "/lock", headers=owner).status_code, 201)
        entity = self.client.get(document, headers=owner).json()["chunks"][0]["entities"][0]
        review = self.client.post(path + f"/entities/{entity['id']}/review", headers=owner, json={"verdict": "TP"})
        self.assertEqual(review.status_code, 201, review.text)
        edited = self.client.get(export, headers=owner)
        self.assertEqual(edited.status_code, 200)
        self.assertIn("Caf%C3%A9_Analysis_analytics_current.pdf", edited.headers["content-disposition"])
