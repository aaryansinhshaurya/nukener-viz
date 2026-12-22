import logging
import re
import unittest

from fastapi import FastAPI, WebSocket
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.request_logging import RequestLoggingMiddleware, configure_uvicorn_request_logging, logger


class RequestLoggingTests(unittest.TestCase):
    def test_logs_one_record_per_request_without_query_strings(self):
        app = FastAPI()
        app.add_middleware(RequestLoggingMiddleware)

        @app.get("/error")
        def error():
            raise RuntimeError("Test error")

        @app.websocket("/socket")
        async def socket(websocket: WebSocket):
            await websocket.accept()
            await websocket.close()

        @app.websocket("/rejected")
        async def rejected(websocket: WebSocket):
            await websocket.close()

        with TestClient(app, raise_server_exceptions=False) as client, self.assertLogs(logger, level="INFO") as captured:
            self.assertEqual(client.get("/missing?token=private-preview").status_code, 404)
            self.assertEqual(client.get("/error?token=private-error").status_code, 500)
            with client.websocket_connect("/socket?token=private-socket") as connection:
                self.assertEqual(connection.receive()["type"], "websocket.close")
            with self.assertRaises(WebSocketDisconnect), client.websocket_connect("/rejected?token=private-rejected"):
                self.fail("Expected the WebSocket handshake to be rejected")

        self.assertEqual(len(captured.records), 4)
        request_ids = set()
        for record, path, status in zip(captured.records, ("/missing", "/error", "/socket", "/rejected"), (404, 500, 101, 403)):
            message = record.getMessage()
            self.assertNotIn("private-", message)
            self.assertIn(f"method=GET path={path!r} status={status}", message)
            match = re.search(r"duration_ms=\d+\.\d+ request_id=([0-9a-f]{32})$", message)
            self.assertIsNotNone(match)
            request_ids.add(match[1])
        self.assertEqual(len(request_ids), 4)

    def test_uvicorn_access_and_websocket_handshake_logs_are_suppressed(self):
        configure_uvicorn_request_logging()
        self.assertTrue(logging.getLogger("uvicorn.access").disabled)
        uvicorn_errors = logging.getLogger("uvicorn.error")
        for template in ('%s - "WebSocket %s" [accepted]', '%s - "WebSocket %s" 403'):
            record = logging.LogRecord("uvicorn.error", logging.INFO, __file__, 1, template,
                                       ("peer", "/socket?token=private"), None)
            self.assertFalse(uvicorn_errors.filter(record))
        failure = logging.LogRecord("uvicorn.error", logging.ERROR, __file__, 1, "Server failed", (), None)
        self.assertTrue(uvicorn_errors.filter(failure))
