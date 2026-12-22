from collections import OrderedDict
from unittest.mock import patch

from fastapi import HTTPException, Request

from app.auth.rate_limit import FORGOT_PASSWORD_LIMIT, LOGIN_LIMIT, SIGNUP_LIMIT, WINDOW_SECONDS, RateLimit
from app.routers.auth import forgot_password_rate_limit, login_rate_limit, signup_rate_limit
from backend_case import BackendCase


class AuthRateLimitTests(BackendCase):
    def setUp(self):
        super().setUp()
        for limiter in (signup_rate_limit, login_rate_limit, forgot_password_rate_limit):
            self.enterContext(patch.object(limiter, "_windows", OrderedDict()))
        self.clock = self.enterContext(patch("app.auth.rate_limit.monotonic", return_value=1000.0))
        self.enterContext(patch("app.routers.auth.email_is_configured", return_value=True))

    def test_auth_endpoints_have_separate_limits_and_reset_after_the_window(self):
        email = {"email": "unknown@example.com"}
        cases = (
            ("login", LOGIN_LIMIT, {**email, "password": "wrong"}, 401),
            ("signup", SIGNUP_LIMIT, {**email, "name": "Test", "password": "short"}, 422),
            ("forgot-password", FORGOT_PASSWORD_LIMIT, email, 200),
        )
        for endpoint, limit, payload, before_limit in cases:
            with self.subTest(endpoint=endpoint):
                path = f"/auth/{endpoint}"
                for _ in range(limit):
                    self.assertEqual(self.client.post(path, json=payload).status_code, before_limit)
                response = self.client.post(path, json=payload)
                self.assertEqual(response.status_code, 429)
                self.assertEqual(response.headers["Retry-After"], str(WINDOW_SECONDS))

        self.clock.return_value += WINDOW_SECONDS
        for endpoint, _, payload, before_limit in cases:
            with self.subTest(expired=endpoint):
                self.assertEqual(self.client.post(f"/auth/{endpoint}", json=payload).status_code, before_limit)

    def test_client_buckets_use_only_the_resolved_peer_address(self):
        limiter = RateLimit(1)

        def request(peer, forwarded):
            return Request({
                "type": "http",
                "client": (peer, 12345),
                "headers": [(b"x-forwarded-for", forwarded.encode("ascii"))],
            })

        limiter(request("192.0.2.1", "192.0.2.99"))
        with self.assertRaises(HTTPException) as blocked:
            limiter(request("192.0.2.1", "192.0.2.100"))
        self.assertEqual(blocked.exception.status_code, 429)
        limiter(request("192.0.2.2", "192.0.2.99"))

    def test_bounded_storage_keeps_active_client_windows(self):
        limiter = RateLimit(1)

        def request(peer):
            return Request({"type": "http", "client": (peer, 12345), "headers": []})

        original = request("192.0.2.1")
        additional = request("192.0.2.2")
        with patch("app.auth.rate_limit.MAX_TRACKED_CLIENTS", 1):
            limiter(original)
            for candidate in (additional, original):
                with self.assertRaises(HTTPException) as blocked:
                    limiter(candidate)
                self.assertEqual(blocked.exception.status_code, 429)
            self.clock.return_value += WINDOW_SECONDS
            limiter(additional)
