import logging
from time import perf_counter
from uuid import uuid4

from starlette.types import ASGIApp, Message, Receive, Scope, Send


logger = logging.getLogger("uvicorn.error.requests")


class _UvicornWebSocketFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        # Uvicorn logs WebSocket handshake URLs via uvicorn.error, even with access logs off.
        if record.levelno <= logging.INFO:
            message = str(record.msg)
            return record.levelno == logging.INFO and not (
                ' - "WebSocket ' in message
                or message.startswith(("connection open", "connection closed", "connection rejected"))
            )
        return True


def configure_uvicorn_request_logging() -> None:
    logging.getLogger("uvicorn.access").disabled = True
    # TRACE-level ASGI scope dumps can contain request headers and query strings.
    logging.getLogger("uvicorn.asgi").disabled = True
    protocol_logger = logging.getLogger("uvicorn.error")
    if not any(isinstance(item, _UvicornWebSocketFilter) for item in protocol_logger.filters):
        protocol_logger.addFilter(_UvicornWebSocketFilter())


class RequestLoggingMiddleware:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return

        websocket = scope["type"] == "websocket"
        method = "GET" if websocket else scope["method"]
        path = scope["path"]
        start = perf_counter()
        request_id = uuid4().hex
        status = 500
        logged = False

        def log_request() -> None:
            nonlocal logged
            logged = True
            logger.info("method=%s path=%r status=%d duration_ms=%.2f request_id=%s",
                        method, path, status, (perf_counter() - start) * 1000, request_id)

        async def send_logged(message: Message) -> None:
            nonlocal status
            kind = message["type"]
            if kind == "http.response.start" or kind == "websocket.http.response.start":
                status = message["status"]
            elif kind == "websocket.accept":
                status = 101
            elif kind == "websocket.close" and not logged:
                status = 403  # Close before accept rejects the HTTP upgrade.
            await send(message)
            if websocket and not logged and kind in (
                "websocket.accept", "websocket.close", "websocket.http.response.start",
            ):
                log_request()

        try:
            await self.app(scope, receive, send_logged)
        finally:
            if not logged:
                log_request()
