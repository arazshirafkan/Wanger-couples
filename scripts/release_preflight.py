#!/usr/bin/env python3
"""Static and optional environment checks before release."""
import argparse, os, re, sys
from pathlib import Path
from urllib.parse import urlparse
ROOT=Path(__file__).resolve().parents[1]
def fail(message):
    print("FAIL: "+message); raise SystemExit(1)
def static_checks():
    required=["bot/bot.py","bot/notifications.py","bot/health.py","tests/rls_test.sql","docs/SECURITY.md","docs/DEPLOYMENT.md","docs/OPERATIONS.md"]
    missing=[p for p in required if not (ROOT/p).exists()]
    if missing: fail("required release files missing: "+", ".join(missing))
    patterns=[re.compile(r"sb_secret_[A-Za-z0-9_-]{20,}"),re.compile(r"eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}")]
    for path in (ROOT/"web").rglob("*"):
        if path.is_file():
            content=path.read_text(encoding="utf-8",errors="ignore")
            if any(p.search(content) for p in patterns): fail("secret-shaped credential detected in "+str(path.relative_to(ROOT)))
    print("PASS: release files present; no recognized secret-shaped values in web assets")
def environment_checks():
    required=("BOT_TOKEN","APP_URL","SUPABASE_URL","SUPABASE_SERVICE_KEY")
    missing=[n for n in required if not os.getenv(n)]
    if missing: fail("missing runtime variables: "+", ".join(missing))
    for name in ("APP_URL","SUPABASE_URL"):
        parsed=urlparse(os.environ[name])
        if parsed.scheme!="https" or not parsed.netloc: fail(name+" must be an absolute HTTPS URL")
    secret=os.environ["SUPABASE_SERVICE_KEY"].encode()
    for path in (ROOT/"web").rglob("*"):
        if path.is_file() and secret in path.read_bytes(): fail("service key found in "+str(path.relative_to(ROOT)))
    print("PASS: runtime variables present; HTTPS URLs valid; service key absent from web assets")
if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--check-env",action="store_true",help="validate protected runtime variables without printing values")
    args=parser.parse_args(); static_checks()
    if args.check_env: environment_checks()
