#!/usr/bin/env python3
"""Static and optional environment checks before release."""
import argparse
import base64
import json
import os
import re
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]


def fail(message):
    print("FAIL: " + message)
    raise SystemExit(1)


def is_service_role_jwt(value):
    parts = value.split(".")
    if len(parts) != 3:
        return False
    try:
        payload = parts[1] + "=" * (-len(parts[1]) % 4)
        claims = json.loads(base64.urlsafe_b64decode(payload.encode()))
        return claims.get("role") == "service_role"
    except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
        return False


def static_checks():
    required = [
        "bot/bot.py", "bot/notifications.py", "bot/health.py",
        "tests/rls_test.sql", "docs/SECURITY.md",
        "docs/DEPLOYMENT.md", "docs/OPERATIONS.md",
        "scripts/build_web_config.mjs",
    ]
    missing = [item for item in required if not (ROOT / item).exists()]
    if missing:
        fail("required release files missing: " + ", ".join(missing))

    html_path = ROOT / "web" / "index.html"
    html = html_path.read_text(encoding="utf-8")
    if '<script src="./config.js"></script>' not in html:
        fail("Mini App must load generated web/config.js")
    if re.search(r'const\\s+SB_URL\\s*=\\s*["\\']https?://', html):
        fail("hard-coded Supabase project URL detected in web/index.html")
    if re.search(r'const\\s+SB_KEY\\s*=\\s*["\\']', html):
        fail("hard-coded Supabase key detected in web/index.html")
    ignore_file = ROOT / ".gitignore"
    if "/web/config.js" not in ignore_file.read_text(encoding="utf-8"):
        fail("generated web/config.js must be git-ignored")

    jwt_pattern = re.compile(r"eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")
    secret_prefix = re.compile(r"sb_secret_[A-Za-z0-9_-]{20,}")
    for path in (ROOT / "web").rglob("*"):
        if not path.is_file():
            continue
        content = path.read_text(encoding="utf-8", errors="ignore")
        if secret_prefix.search(content):
            fail("Supabase secret key-shaped value detected in " + str(path.relative_to(ROOT)))
        for match in jwt_pattern.findall(content):
            if is_service_role_jwt(match):
                fail("service-role JWT detected in " + str(path.relative_to(ROOT)))
    print("PASS: release files present; frontend config is generated; no recognized service-role credentials in web assets")


def environment_checks():
    required = ("BOT_TOKEN", "APP_URL", "SUPABASE_URL", "SUPABASE_SERVICE_KEY")
    missing = [name for name in required if not os.getenv(name)]
    if missing:
        fail("missing runtime variables: " + ", ".join(missing))
    for name in ("APP_URL", "SUPABASE_URL"):
        parsed = urlparse(os.environ[name])
        if parsed.scheme != "https" or not parsed.netloc:
            fail(name + " must be an absolute HTTPS URL")
    secret = os.environ["SUPABASE_SERVICE_KEY"].encode()
    for path in (ROOT / "web").rglob("*"):
        if path.is_file() and secret in path.read_bytes():
            fail("service key found in " + str(path.relative_to(ROOT)))
    print("PASS: runtime variables present; HTTPS URLs valid; service key absent from web assets")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check-env", action="store_true",
                        help="validate protected runtime variables without printing values")
    args = parser.parse_args()
    static_checks()
    if args.check_env:
        environment_checks()
