from collections import OrderedDict
from ipaddress import IPv6Address, ip_address
from math import ceil
from threading import Lock
from time import monotonic

from fastapi import HTTPException, Request


# Limits are per client and endpoint in one API process.
WINDOW_SECONDS = 60
LOGIN_LIMIT = 10
SIGNUP_LIMIT = 5
FORGOT_PASSWORD_LIMIT = 5
MAX_TRACKED_CLIENTS = 10_000  # per endpoint


def _client_key(request: Request) -> str:
    # The server resolves the peer address after applying its trusted proxy settings.
    if request.client:
        try:
            address = ip_address(request.client.host)
        except ValueError:
            return "unknown"
        if isinstance(address, IPv6Address) and address.ipv4_mapped:
            return str(address.ipv4_mapped)
        return str(address)
    return "unknown"


class RateLimit:
    def __init__(self, limit: int):
        self.limit = limit
        self._windows: OrderedDict[str, tuple[float, int]] = OrderedDict()
        self._lock = Lock()

    def __call__(self, request: Request) -> None:
        client = _client_key(request)
        with self._lock:
            now = monotonic()
            # Fixed-length windows expire in insertion order.
            while self._windows:
                first = next(iter(self._windows))
                if self._windows[first][0] > now:
                    break
                self._windows.popitem(last=False)

            if client not in self._windows and len(self._windows) >= MAX_TRACKED_CLIENTS:
                deadline, _ = next(iter(self._windows.values()))
            else:
                deadline, count = self._windows.get(client, (now + WINDOW_SECONDS, 0))
                if count < self.limit:
                    self._windows[client] = (deadline, count + 1)
                    return

        raise HTTPException(
            status_code=429,
            detail="Too many requests. Please try again later.",
            headers={"Retry-After": str(ceil(deadline - now))},
        )
