"""Local stand-in for Supabase: serves web/, maps /rest/v1/rpc/* to Postgres and fakes Google sign-in.

DATABASE_URL=postgresql://... python tests/devserver.py [port]
The key "service" acts as service_role; a bearer token (here simply the user's id) as that signed-in user; anything else as anon.
"""
import base64
import hashlib
import json
import os
import re
import sys
import uuid
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

WEB = Path(__file__).resolve().parent.parent / "web"
COUNTRY = {"cf-ipcountry": os.getenv("COUNTRY", "US")}  # what the network in front of Supabase adds
PEOPLE = ("ali@example.com", "sara@example.com")


def call(url, role, fn, args, uid=None):
    with psycopg.connect(url) as c:
        c.execute("select set_config('request.jwt.claims', %s, true)", [json.dumps({"sub": uid, "role": role}) if uid else ""])
        c.execute("select set_config('request.headers', %s, true)", [json.dumps(COUNTRY)])
        c.execute(sql.SQL("set local role {}").format(sql.Identifier(role)))
        q = sql.SQL("select to_jsonb(public.{}({}))").format(sql.Identifier(fn), sql.SQL(", ").join(
            sql.SQL("{} => %s").format(sql.Identifier(k)) for k in args))
        return c.execute(q, [Jsonb(v) if isinstance(v, dict) else v for v in args.values()]).fetchone()[0]


def google_user(url, email, provider="google"):
    """The id of a signed-in user, as Supabase Auth would have stored them."""
    uid = str(uuid.uuid5(uuid.NAMESPACE_DNS, email))
    with psycopg.connect(url, autocommit=True) as c:
        if not c.execute("select 1 from auth.users where id = %s", [uid]).fetchone():
            c.execute("insert into auth.users(id, email) values (%s, %s)", [uid, email])
            c.execute("insert into auth.identities(user_id, provider, identity_data) values (%s, %s, %s)",
                      [uid, provider, Jsonb({"email": email, "full_name": email.split("@")[0].title()})])
    return uid


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        path, q = urlsplit(self.path).path, {k: v[0] for k, v in parse_qs(urlsplit(self.path).query).items()}
        if path == "/config.js":
            port = self.server.server_address[1]
            body = f'export const SUPABASE_URL="http://localhost:{port}";export const SUPABASE_KEY="anon";'.encode()
            return self.reply(200, body, "text/javascript")
        if path == "/auth/v1/authorize":
            links = "".join(f'<p><a href="{q["redirect_to"]}?{urlencode({"code": e + "|" + q["code_challenge"]})}">{e}</a></p>' for e in PEOPLE)
            return self.reply(200, f"<h1>Pretend to be Google</h1>{links}".encode(), "text/html")
        super().do_GET()

    def do_POST(self):
        url, args = os.environ["DATABASE_URL"], json.loads(self.rfile.read(int(self.headers["Content-Length"])) or b"{}")
        if self.path.startswith("/auth/v1/"):
            return self.auth(url, args)
        fn, token = re.fullmatch(r"/rest/v1/rpc/([a-z_]+)", self.path), (self.headers.get("Authorization") or "")[7:]
        service = self.headers.get("apikey") == "service"
        role = "service_role" if service else "authenticated" if token else "anon"
        try:
            code, out = 200, call(url, role, fn[1], args, None if service else token)
        except psycopg.Error as e:
            state = e.sqlstate or ""
            code, out = int(state[2:]) if state.startswith("PT") else 400, {"message": e.diag.message_primary}
        self.reply(code, json.dumps(out).encode(), "application/json")

    def auth(self, url, args):
        if "/logout" in self.path:
            return self.reply(200, b"{}", "application/json")
        if "auth_code" in args:
            email, challenge = args["auth_code"].split("|")
            digest = base64.urlsafe_b64encode(hashlib.sha256(args["code_verifier"].encode()).digest()).decode().rstrip("=")
            if digest != challenge:
                return self.reply(400, b'{"message":"bad verifier"}', "application/json")
            uid = google_user(url, email)
        else:
            uid = args["refresh_token"]
        self.reply(200, json.dumps({"access_token": uid, "refresh_token": uid, "expires_in": 3600}).encode(), "application/json")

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
