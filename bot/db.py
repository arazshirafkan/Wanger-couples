"""Thin async client for the bot_* functions in supabase/schema.sql."""
import httpx


class DB:
    def __init__(self, url: str, key: str):
        self.http = httpx.AsyncClient(
            base_url=url.rstrip("/") + "/rest/v1/rpc/",
            headers={"apikey": key, "Authorization": f"Bearer {key}"},
            timeout=20,
        )

    async def rpc(self, name: str, **args):
        r = await self.http.post(name, json=args)
        if r.is_error:
            raise RuntimeError(f"{name}: HTTP {r.status_code} {r.text[:300]}")
        return r.json() if r.content else None

    async def close(self):
        await self.http.aclose()
