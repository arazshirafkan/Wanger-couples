"""Bot texts. The files in lang/ are generated: edit i18n/ and run i18n/build.py."""
import json
from pathlib import Path

TEXTS = {p.stem: json.loads(p.read_text("utf-8")) for p in (Path(__file__).parent / "lang").glob("*.json")}
QUESTIONS = len(TEXTS["en"]["questions"])


def pick(code, default="en"):
    """A supported language for a Telegram code such as "pt-br"."""
    code = (code or "").split("-")[0].lower()
    return code if code in TEXTS else default if default in TEXTS else "en"


def t(lang, key, **kw):
    text = TEXTS[pick(lang)][key]
    if kw.get("name"):  # bidi isolate: a Persian name inside an English sentence, or the reverse
        kw["name"] = f"\u2068{kw['name']}\u2069"
    return text.format(**kw) if kw else text


def label(lang, value):
    """A built-in key becomes its name; a custom label is shown as written."""
    value = str(value or "")
    return TEXTS[pick(lang)]["labels"].get(value, value)
