"""Minimal dependency-free liveness/readiness HTTP endpoints."""
from __future__ import annotations
import asyncio
from typing import Optional

class HealthServer:
    def __init__(self) -> None:
        self._server: Optional[asyncio.AbstractServer] = None
        self._ready = False

    @property
    def port(self) -> int:
        return int(self._server.sockets[0].getsockname()[1]) if self._server and self._server.sockets else 0

    def set_ready(self, ready: bool) -> None:
        self._ready = bool(ready)

    async def start(self, host: str = "0.0.0.0", port: int = 8080) -> None:
        if self._server is not None:
            raise RuntimeError("health_server_already_started")
        if not 0 <= int(port) <= 65535:
            raise ValueError("invalid_health_port")
        self._server = await asyncio.start_server(self._handle, host, int(port))

    async def close(self) -> None:
        self._ready = False
        if self._server:
            self._server.close()
            await self._server.wait_closed()
            self._server = None

    async def _handle(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        status, body = 400, b"bad request\n"
        try:
            request = await asyncio.wait_for(reader.readline(), timeout=2)
            parts = request.decode("ascii", "replace").strip().split()
            if len(request) > 2048:
                status, body = 414, b"request too large\n"
            elif len(parts) == 3 and parts[0] == "GET":
                while True:
                    header = await asyncio.wait_for(reader.readline(), timeout=2)
                    if header in (b"\r\n", b"\n", b""):
                        break
                if parts[1] == "/livez":
                    status, body = 200, b"alive\n"
                elif parts[1] == "/readyz":
                    status, body = (200, b"ready\n") if self._ready else (503, b"not ready\n")
                else:
                    status, body = 404, b"not found\n"
        except asyncio.TimeoutError:
            status, body = 408, b"request timeout\n"
        finally:
            reason = {200:"OK",400:"Bad Request",404:"Not Found",408:"Request Timeout",414:"URI Too Long",503:"Service Unavailable"}[status]
            payload = (f"HTTP/1.1 {status} {reason}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {len(body)}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n").encode() + body
            try:
                writer.write(payload)
                await writer.drain()
            except ConnectionError:
                pass
            writer.close()
            try:
                await writer.wait_closed()
            except ConnectionError:
                pass
