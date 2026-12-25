"""Splits i18n/<lang>.json, the only place to edit texts, into web/lang and bot/lang, and writes the public legal pages.  Run: python i18n/build.py"""
import html
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
NAMES = "English|فارسی|العربية|Türkçe|Español|Français|Deutsch|Русский|Português|हिन्दी|中文|日本語|한국어".split("|")
PHASES = ["period", "follicular", "ovulation", "luteal", "pms"]
LANGS = "en fa ar tr es fr de ru pt hi zh ja ko".split()


def legal(src, key, text):
    """A public page without scripts, in all languages: Google and the app stores ask for its address."""
    e = html.escape
    links = " ".join(f'<a href="#{l}" lang="{l}">{n}</a>' for l, n in zip(LANGS, NAMES))
    parts = "\n".join(f'<section id="{l}" lang="{l}" dir="{"rtl" if l in ("fa", "ar") else "ltr"}"><h1>{e(t[key])}</h1><p class="pre">{e(text(t))}</p></section>'
                      for l, t in src.items())
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{e(src["en"]["app"])} · {e(src["en"][key])}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="icons/192.png">
<link rel="stylesheet" href="css/app.css">
</head>
<body><main class="legal"><nav>{links}</nav>
{parts}
<p><a href="./">{e(src["en"]["app"])}</a></p></main></body>
</html>
"""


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
                "labels": {k: t[k] for k in labels + [k for k in keys if re.match(r"(k|kt|a|y|z)_", k) or k.endswith("Help")] + PHASES}}
        bot |= {k: t[k] for k in ("share", "missT", "needT", "pickMood", "needPartner", "pillNow", "weekOf", "tooMany", "dayOf")}
        if re.search(r'[<>&"]', "".join(t.values())):
            raise SystemExit(f"{lang}: the web app puts texts into HTML, so < > & and straight double quotes are not allowed")
        web = {k: t[k] for k in keys if not k.startswith("b_")}
        for name, data in (("web", web), ("bot", bot)):
            out[ROOT / name / "lang" / f"{lang}.json"] = json.dumps(data, ensure_ascii=False, indent=0) + "\n"
    out[ROOT / "web/privacy.html"] = legal(src, "privacy", lambda t: t["privacyText"] + "\n\n" + t["privacyMore"] + "\n\n" + t["privacyCircle"] + "\n\n" + t["privacyDuo"])
    out[ROOT / "web/terms.html"] = legal(src, "terms", lambda t: t["termsText"] + "\n\n" + t["termsAge"])
    return out


if __name__ == "__main__":
    for path, text in outputs().items():
        path.parent.mkdir(exist_ok=True)
        path.write_text(text, "utf-8")
    print(f"{len(LANGS)} languages")
