"""Local stand-in for Supabase's REST endpoint: serves web/ and maps /rest/v1/rpc/* to Postgres.

DATABASE_URL=postgresql://... python tests/devserver.py [port]
The key "service" acts as service_role; anything else acts as anon.
"""
import json
import os
import re
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

WEB = Path(__file__).resolve().parent.parent / "web"


def call(url, role, fn, args):
    with psycopg.connect(url) as c:
        c.execute(sql.SQL("set local role {}").format(sql.Identifier(role)))
        q = sql.SQL("select to_jsonb(public.{}({}))").format(sql.Identifier(fn), sql.SQL(", ").join(
            sql.SQL("{} => %s").format(sql.Identifier(k)) for k in args))
        return c.execute(q, [Jsonb(v) if isinstance(v, dict) else v for v in args.values()]).fetchone()[0]


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?")[0] == "/config.js":
            port = self.server.server_address[1]
            body = f'export const SUPABASE_URL="http://localhost:{port}";export const SUPABASE_KEY="anon";'.encode()
            return self.reply(200, body, "text/javascript")
        super().do_GET()

    def do_POST(self):
        fn = re.fullmatch(r"/rest/v1/rpc/([a-z_]+)", self.path)
        args = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        role = "service_role" if self.headers.get("apikey") == "service" else "anon"
        try:
            code, out = 200, call(os.environ["DATABASE_URL"], role, fn[1], args)
        except psycopg.Error as e:
            state = e.sqlstate or ""
            code, out = int(state[2:]) if state.startswith("PT") else 400, {"message": e.diag.message_primary}
        self.reply(code, json.dumps(out).encode(), "application/json")

    def reply(self, code, body, kind):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


def serve(port=0):
    return ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(WEB)))


if __name__ == "__main__":
    s = serve(int(sys.argv[1]) if len(sys.argv) > 1 else 8000)
    print(f"http://localhost:{s.server_address[1]}/?demo", flush=True)
    s.serve_forever()
