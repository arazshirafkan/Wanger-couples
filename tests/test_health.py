import asyncio
import unittest
from bot.health import HealthServer

async def get(port, path):
    reader, writer = await asyncio.open_connection("127.0.0.1", port)
    writer.write(f"GET {path} HTTP/1.1\r\nHost: localhost\r\n\r\n".encode())
    await writer.drain()
    response = await reader.read()
    writer.close()
    await writer.wait_closed()
    head, body = response.split(b"\r\n\r\n", 1)
    return int(head.split()[1]), body.decode()

class HealthTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.server = HealthServer()
        await self.server.start("127.0.0.1", 0)

    async def asyncTearDown(self):
        await self.server.close()

    async def test_liveness(self):
        self.assertEqual(await get(self.server.port, "/livez"), (200, "alive\n"))

    async def test_readiness_transitions(self):
        self.assertEqual((await get(self.server.port, "/readyz"))[0], 503)
        self.server.set_ready(True)
        self.assertEqual(await get(self.server.port, "/readyz"), (200, "ready\n"))
        self.server.set_ready(False)
        self.assertEqual((await get(self.server.port, "/readyz"))[0], 503)

    async def test_unknown_route(self):
        self.assertEqual((await get(self.server.port, "/metrics"))[0], 404)

if __name__ == "__main__":
    unittest.main()
