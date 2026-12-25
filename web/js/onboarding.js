import { art, icon } from "./art.js";
import { MOODS, SOURCES } from "./data.js";
import { oldEnough, today } from "./dates.js";
import { n, prefs, t } from "./i18n.js";
import { mine, one, put, store } from "./store.js";
import { $, applyPrefs, attempt, choice, datePicker, esc, opt, paintBars, pickFile, pushBack, readPhoto, sheet, toast, toggle } from "./ui.js";
import { cycleSheet } from "./cycle.js";

const app = () => $("#app");
/** key: "privacy" | "terms" */
export const textSheet = key => sheet(t(key), `<p class="pre">${esc(t(key + "Text"))}${(key === "privacy" ? ["privacyMore", "privacyCircle", "privacyDuo"] : ["termsAge"]).map(k => "\n\n" + esc(t(k))).join("")}</p>`);
const sourceName = s => s[2].startsWith("s_") ? t(s[2]) : s[2];

/** First run after sign-in: six short steps → terms → tour. Resolves when everything is saved. */
export function onboard(tgName) {
  const old = one("meta", "u" + store.me) || {}, last = mine("status");
  const d = { name: old.name || tgName || "", bday: old.bday || "", gender: old.gender || "", photo: old.photo || "", src: old.src || "", mood: last?.label || "", track: false };
  return new Promise(resolve => {
    let step = 1, pop = null;
    const go = k => { step = k; pop?.(); pop = k > 1 ? pushBack(() => go(step - 1)) : null; draw(); scrollTo(0, 0); };

    const frame = (title, sub, body, ok, button) => {
      app().innerHTML = `<div class="ob"><header class="obh"><button class="round" id="bk" ${step > 1 ? "" : `style="visibility:hidden"`} aria-label="${t("back")}">${icon("back", "flip")}</button>${art.logo()}<i style="width:${step / 6 * 100}%"></i></header>
        <h1>${esc(t(title))}</h1><p class="mute">${esc(t(sub))}</p>${body}
        <footer>${button ? `<button class="btn" id="nx">${esc(t(button))}</button>` : `<button class="go" id="nx" aria-label="${t("next")}">${icon("next", "flip")}</button>`}</footer></div>`;
      $("#bk").onclick = () => go(step - 1);
      $("#nx").onclick = () => go(step + 1);
      enable(ok);
    };
    const enable = ok => { $("#nx").disabled = !ok; };

    const steps = [
      null,
      () => {
        frame("nameQ", "nameS", `<div class="namecard">${art.card()}<div><b>${t("hiIm")}</b><span id="nm" dir="auto"></span></div></div><label class="fld">${t("yourName")}<span class="inp">${icon("user")}<input id="name" maxlength="40" autocomplete="given-name" dir="auto" value="${esc(d.name)}"></span></label>`, d.name.trim());
        const show = () => { d.name = $("#name").value; $("#nm").textContent = d.name.trim() || "…"; enable(d.name.trim()); };
        $("#name").oninput = show; show();
        $("#name").onkeydown = e => { if (e.key === "Enter" && d.name.trim()) go(2); };
      },
      () => {
        frame("bdayQ", "bdayS", `${art.cake()}<div id="dp"></div><p class="warn mid" id="yg" role="status">${t("tooYoung")}</p>`, d.bday && oldEnough(d.bday));
        datePicker($("#dp"), { value: d.bday, onChange: v => { d.bday = v; const ok = oldEnough(v); enable(ok); $("#yg").hidden = ok; } });
        $("#yg").hidden = oldEnough(d.bday);
      },
      () => {
        frame("aboutQ", "aboutS", `<div class="lbl">${t("gender")}</div><div class="three" id="gd">${["male", "female", "otherG"].map(g => opt(g, t(g), d.gender === g, "tile")).join("")}</div>${toggle("tc", t("trackCycle"), d.track || mine("cycle"), "drop")}${art.about()}`, true);
        choice($("#gd"), v => { d.gender = v; }, { optional: true });
        $("#tc").onchange = e => { d.track = e.target.checked; if (d.track) cycleSheet(() => { if (!mine("cycle") && $("#tc")) $("#tc").checked = d.track = false; }); };
      },
      () => {
        frame("photoQ", "photoS", `<button class="photo" id="ph" aria-label="${t("changePhoto")}"><span id="pv"></span><em>${icon("camera")}</em></button><h2 class="mid" dir="auto">${esc(d.name)}</h2><div class="corner">${art.photo()}</div>`, true);
        const show = () => { $("#pv").innerHTML = d.photo ? `<img src="${esc(d.photo)}" alt="">` : esc([...d.name.trim()][0]); };
        show();
        $("#ph").onclick = async () => { const f = await pickFile(); if (!f) return; try { d.photo = await readPhoto(f, 256, { square: true, bytes: 60000 }); show(); } catch { toast(t("badPhoto")); } };
      },
      () => {
        frame("srcQ", "srcS", `<div class="list" id="sr">${SOURCES.map(s => opt(s[0], icon(s[1]) + esc(sourceName(s)), d.src === s[0], "tile")).join("")}</div>`, true);
        $(".ob h1").insertAdjacentHTML("beforebegin", `<div class="aside">${art.look()}</div>`);
        choice($("#sr"), v => { d.src = v; }, { optional: true });
      },
      () => {
        const emoji = () => MOODS.find(m => m[0] === d.mood)?.[1] || "❔";
        frame("moodQ", "moodS", `<div id="sg">${art.sign(emoji())}</div><div class="chips" id="md">${MOODS.slice(0, 15).map(m => opt(m[0], `${m[1]} ${t(m[0])}`, d.mood === m[0])).join("")}</div>`, d.mood, "letsGo");
        choice($("#md"), v => { d.mood = v; $("#sg").innerHTML = art.sign(emoji()); enable(true); });
      },
      () => {
        app().innerHTML = `<div class="ob terms"><div class="shield">${icon("shield")}</div><h1>${t("termsQ")}</h1><p>${t("termsS")}</p><button class="btn line" id="pr">${icon("shield")} ${t("privacy")}</button><button class="btn line" id="tr">${icon("doc")} ${t("terms")}</button><button class="btn" id="nx">${t("agree")}</button><button class="btn text" id="bk">${t("back")}</button></div>`;
        $("#pr").onclick = () => textSheet("privacy"); $("#tr").onclick = () => textSheet("terms"); $("#bk").onclick = () => go(6);
        $("#nx").onclick = async e => {
          e.target.disabled = true;
          const m = MOODS.find(x => x[0] === d.mood), { name, bday, gender, photo, src } = d;
          const ok = await attempt(async () => {
            if (last?.label !== d.mood) await put("status", store.me, { emoji: m[1], label: m[0], act: "", day: today(), ts: Date.now() });
            await put("events", "bday_" + store.me, { title: "", date: bday, icon: "🎂", repeat: "year", cal: prefs.calendar });
            await put("meta", "u" + store.me, { ...strip(old), name: name.trim(), bday, gender, photo, src, done: true, agreed: Date.now() });
          });
          if (!ok) { e.target.disabled = false; return; }
          pop?.(); await tour(); resolve();
        };
      },
    ];
    const draw = () => steps[step]();
    go(1);
  });
}
/** A stored row without the client's bookkeeping fields. */
export const strip = ({ id, coll, u, author, ...data }) => data;

function tour() {
  const slides = [["i1", "#ffd3c2"], ["i2", "#bfe9e2"], ["i3", "#ffe39c"], ["i4", "#d9cffc"]];
  return new Promise(resolve => {
    let i = 0;
    const end = () => { pop(); document.body.classList.remove("tour"); applyPrefs(); resolve(); };
    const pop = pushBack(() => i ? (i--, draw()) : end());
    const draw = () => {
      const [k, color] = slides[i], lastOne = i === slides.length - 1;
      document.body.classList.add("tour"); paintBars(color);
      app().innerHTML = `<div class="slide" style="background:${color}"><button class="round" id="sk" aria-label="${t("close")}">${icon("x")}</button><div class="stage">${art[k](n(17))}</div><h1>${t(k)}</h1><p>${t(k + "s")}</p><footer><span class="pips">${slides.map((_, j) => `<i class="${j === i ? "on" : ""}"></i>`).join("")}</span><button class="${lastOne ? "btn ink" : "go ink"}" id="nx" aria-label="${t(lastOne ? "letsGo" : "next")}">${lastOne ? t("letsGo") : icon("next", "flip")}</button></footer></div>`;
      $("#sk").onclick = end; $("#nx").onclick = () => lastOne ? end() : (i++, draw());
    };
    draw();
  });
}
