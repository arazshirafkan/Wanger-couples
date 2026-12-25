"""Splits i18n/<lang>.json, the only place to edit texts, into web/lang and bot/lang.  Run: python i18n/build.py"""
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
LANGS = "en fa ar tr es fr de ru pt hi zh ja ko".split()


def outputs():
    """{path: content} of every generated file; raises when a language is incomplete."""
    src = {l: json.loads((HERE / f"{l}.json").read_text("utf-8")) for l in LANGS}
    keys = list(src["en"])
    labels = keys[keys.index("loved"):keys.index("c_date")]
    out = {}
    for lang, t in src.items():
        if list(t) != keys:
            raise SystemExit(f"{lang}: keys differ from en: {set(t) ^ set(keys)}")
        for k in keys:
            if sorted(re.findall(r"\{\w+\}", t[k])) != sorted(re.findall(r"\{\w+\}", src["en"][k])) or not t[k].strip():
                raise SystemExit(f"{lang}: bad text for {k}")
        bot = {k[2:]: t[k] for k in keys if k.startswith("b_")}
        bot |= {"menu": t["app"], "bday": t["bdayOf"], "questions": [t[k] for k in keys if re.fullmatch(r"q\d+", k)],
                "labels": {k: t[k] for k in labels}}
        if re.search(r'[<>&"]', "".join(t.values())):
            raise SystemExit(f"{lang}: the web app puts texts into HTML, so < > & and straight double quotes are not allowed")
        web = {k: t[k] for k in keys if not k.startswith("b_") and not re.fullmatch(r"q\d+", k)}
        for name, data in (("web", web), ("bot", bot)):
            out[ROOT / name / "lang" / f"{lang}.json"] = json.dumps(data, ensure_ascii=False, indent=0) + "\n"
    return out


if __name__ == "__main__":
    for path, text in outputs().items():
        path.parent.mkdir(exist_ok=True)
        path.write_text(text, "utf-8")
    print(f"{len(LANGS)} languages")
