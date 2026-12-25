// Things for the two: long distance, lists, date ideas and letters for later.
import { icon } from "./art.js";
import { addDays, daysBetween, today } from "./dates.js";
import { n, t } from "./i18n.js";
import { all, letterText, mine, newId, one, put, remove, store, theirs } from "./store.js";
import { $, attempt, choice, chosen, confirmBox, datePicker, esc, fmtDate, seg, sheet, toast } from "./ui.js";
import { nameFor } from "./screens.js";
import { eventSheet } from "./sheets.js";
import { yourTurn } from "./games.js";

const need = key => { toast(t(key)); return false; };
export const HUB = [["quiz", "🎲", "quizT"], ["poll", "📊", "pollT"], ["lists", "📝", "listT"], ["ideas", "💡", "ideaT"], ["letters", "💌", "letterT"], ["recap", "🎞️", "recapT"], ["far", "🌍", "distT"], ["calm", "🕊️", "calmT"], ["shareS", "🔒", "shareT"]];
export const hubCard = () => `<h3>${t("duoT")}</h3><button class="card row gamec" data-do="games"><span class="big">🎮</span><span class="grow"><b>${t("gameT")}</b><small>${t(yourTurn() ? "tttTurn" : "gameS")}</small></span>${yourTurn() ? `<em class="pt"></em>` : icon("next", "flip")}</button><div class="hub">${HUB.map(([go, e, key]) => `<button data-do="${go}"><span>${e}</span><b>${t(key)}</b>${go === "letters" && all("letter").some(ready) ? `<em class="pt"></em>` : ""}</button>`).join("")}</div>`;

// ───────── long distance
const clock = zone => { try { return n(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" }).format()); } catch { return ""; } };
export const clocks = () => document.querySelectorAll("[data-zone]").forEach(e => { e.textContent = clock(e.dataset.zone); });
/** Kilometres between two places {lat, lon}. */
export function kmBetween(a, b) {
  const r = x => x * Math.PI / 180, h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.min(1, Math.sqrt(h))));
}
export function farCard() {
  const p = store.partner, a = mine("place"), b = theirs("place"), meet = one("meta", "couple")?.meet, here = Intl.DateTimeFormat().resolvedOptions().timeZone, there = p?.tz;
  if (!p || !(a || b || meet >= today() || (there && clock(there) !== clock(here)))) return "";
  const left = meet ? daysBetween(today(), meet) : -1, side = (name, place, zone) => `<div><small dir="auto">${esc(place?.city || name)}</small><b data-zone="${esc(zone || "")}">${zone ? clock(zone) : "–"}</b></div>`;
  return `<button class="card farc" data-do="far"><div class="row sp">${side(t("you"), a, here)}<span class="mid2">✈️</span>${side(nameFor(p.id), b, there)}</div>${a?.lat != null && b?.lat != null ? `<small class="mid">${t("kmApart", { n: n(kmBetween(a, b)) })}</small>` : ""}${left >= 0 ? `<b class="mid acc">${left ? t("meetIn", { n: n(left) }) : t("meetNow")}</b>` : ""}</button>`;
}
export function farSheet() {
  const a = mine("place"), c = one("meta", "couple") || {};
  let pos = a?.lat != null ? { lat: a.lat, lon: a.lon } : null, on = !!c.meet, dp;
  const s = sheet(t("distT"), `<p class="mute">${t("distS")}</p><label class="fld">${t("city")}<input id="ct" maxlength="40" dir="auto" autocomplete="off" value="${esc(a?.city)}"></label><button class="btn line" id="lo">${icon("globe")} <span>${t(pos ? "locateOn" : "locate")}</span></button><p class="mute small">${icon("lock")} ${t("locateS")}</p>${pos ? `<button class="btn text danger" id="lx">${icon("trash")} ${t("delete")}</button>` : ""}<label class="toggle"><span>${t("meetT")}</span><input type="checkbox" role="switch" id="mt" ${on ? "checked" : ""}></label><div id="dp"></div>`, () => {
    on = $("#mt", s).checked;
    if (on && dp.value < today()) return need("letterFuture");
    const city = $("#ct", s).value.trim(), since = c.since;
    return attempt(async () => {
      if (city || pos) await put("place", store.me, { city, ...pos }); else if (a) await remove("place", store.me);
      if ((on ? dp.value : undefined) !== c.meet) await put("meta", "couple", { ...(since && { since }), ...(on && { meet: dp.value }) });
    }, t("saved"));
  });
  const show = () => { $("#dp", s).innerHTML = ""; dp = $("#mt", s).checked ? datePicker($("#dp", s), { value: c.meet >= today() ? c.meet : addDays(today(), 30), from: 0, to: 3 }) : null; };
  $("#mt", s).onchange = show; show();
  if (pos) $("#lx", s).onclick = e => { pos = null; e.currentTarget.remove(); $("#lo span", s).textContent = t("locate"); };
  $("#lo", s).onclick = () => navigator.geolocation?.getCurrentPosition(g => { pos = { lat: Math.round(g.coords.latitude * 10) / 10, lon: Math.round(g.coords.longitude * 10) / 10 }; $("#lo span", s).textContent = t("locateOn"); }, () => need("locateNo"), { maximumAge: 36e5, timeout: 15000 }) ?? (navigator.geolocation || need("locateNo"));
}

// ───────── lists
const QUICK = [["sh_pads", "🩸"], ["sh_tampons", "🤍"], ["sh_pain", "💊"], ["sh_choc", "🍫"], ["sh_tea", "🍵"], ["sh_heat", "🔥"]];
export function listSheet(kind = "dream") {
  const s = sheet(t("listT"), `${seg("lk", [["dream", t("wDream")], ["shop", t("wShop")]], kind)}<form class="row"><input id="wi" class="grow" maxlength="200" dir="auto" autocomplete="off" aria-label="${t("wishPh")}" placeholder="${t("wishPh")}"><button class="round go2" aria-label="${t("wishPh")}">${icon("plus")}</button></form><div id="wl"></div>`, null, "", true);
  const add = text => attempt(() => put("wish", newId("w"), { kind, text, done: false, ts: Date.now() })).then(ok => { draw(); return ok; });
  const draw = () => {
    if (!s.isConnected) return;
    const rows = all("wish").filter(w => w.kind === kind).sort((a, b) => a.done - b.done || b.ts - a.ts), open = rows.filter(w => !w.done).map(w => w.text);
    $("#wl", s).innerHTML = (kind === "shop" ? `<div class="chips">${QUICK.filter(([k]) => !open.includes(t(k))).map(([k, e]) => `<button class="chip" data-add="${k}">${e} ${t(k)}</button>`).join("")}</div>` : "")
      + (rows.length ? `<div class="group">${rows.map(w => `<div class="item"><button class="row grow${w.done ? " done" : ""}" data-ok="${esc(w.id)}" role="checkbox" aria-checked="${!!w.done}"><i class="box2">${w.done ? icon("check") : ""}</i><span dir="auto">${esc(w.text)}</span></button><button class="round sm2" data-rm="${esc(w.id)}" aria-label="${t("delete")}">${icon("trash")}</button></div>`).join("")}</div>` : `<p class="mute mid">${t("listEmpty")}</p>`);
  };
  choice($("#lk", s), v => { kind = v; draw(); });
  $("form", s).onsubmit = async e => { e.preventDefault(); const text = $("#wi", s).value.trim(); if (text) { $("#wi", s).value = ""; if (!await add(text)) $("#wi", s).value = text; } };
  $("#wl", s).onclick = async e => {
    const b = e.target.closest("button"), d = b?.dataset;
    if (!d) return;
    if (d.add) return add(t(d.add));
    if (d.ok) { const w = one("wish", d.ok); await attempt(() => put("wish", w.id, { kind: w.kind, text: w.text, ts: w.ts, done: !w.done })); }
    if (d.rm) await attempt(() => remove("wish", d.rm));
    draw();
  };
  s.refresh = draw; draw();
}

// ───────── date ideas
export function ideaSheet() {
  const far = !!farCard();
  let k = Math.floor(Math.random() * 6), side = far ? 0 : 6;
  const s = sheet(t("ideaT"), `${seg("is", [["0", t("ideaFar")], ["6", t("ideaNear")]], String(side))}<div class="idea"><p id="it"></p></div><button class="btn" data-i="more">${icon("next", "flip")} ${t("ideaMore")}</button><button class="btn line" data-i="plan">${icon("cal")} ${t("ideaPlan")}</button><button class="btn text" data-i="add">${icon("plus")} ${t("ideaAdd")}</button>`);
  const text = () => t("idea" + (side + k + 1)), draw = () => { $("#it", s).textContent = text(); };
  choice($("#is", s), v => { side = +v; draw(); });
  s.addEventListener("click", async e => {
    const i = e.target.closest("[data-i]")?.dataset.i;
    if (i === "more") { k = (k + 1 + Math.floor(Math.random() * 5)) % 6; draw(); }
    if (i === "plan") { s.close(); eventSheet(null, t("c_date"), text()); }
    if (i === "add") await attempt(() => put("wish", newId("w"), { kind: "dream", text: text(), done: false, ts: Date.now() }), t("saved"));
  });
  draw();
}

// ───────── letters
const ready = l => l.author !== store.me && l.open <= today() && !seenLetters().includes(l.id);
const seenLetters = () => { try { return JSON.parse(localStorage.getItem("letters") || "[]"); } catch { return []; } };
export function letterSheet() {
  const s = sheet(t("letterT"), `<div id="lt"></div>`, null, "", true);
  const draw = () => {
    if (!s.isConnected) return;
    const rows = all("letter").sort((a, b) => a.open < b.open ? -1 : 1);
    $("#lt", s).innerHTML = `<p class="mute">${t("letterS")}</p><button class="btn" data-l="">${icon("plus")} ${t("letterNew")}</button>${rows.map(l => { const own = l.author === store.me, open = l.open <= today(); return `<button class="card row" data-l="${esc(l.id)}" ${own || open ? "" : "disabled"}><span class="evi">${open ? "💌" : "✉️"}</span><span class="grow"><b dir="auto">${esc(own ? t("you") : nameFor(l.author))}</b><small>${open ? own ? fmtDate(l.open) : t("letterReady") : t("sealed", { d: fmtDate(l.open) })}</small></span>${open ? "" : icon("lock")}</button>`; }).join("") || `<p class="mute mid">${t("listEmpty")}</p>`}`;
  };
  $("#lt", s).onclick = e => { const b = e.target.closest("[data-l]"); if (b) b.dataset.l ? read(b.dataset.l) : write(); };
  s.refresh = draw; draw();
}
function write() {
  if (!store.partner) return need("needPartner");
  const s = sheet(t("letterNew"), `<textarea id="lx" class="paper" maxlength="6000" dir="auto" aria-label="${t("letterNew")}" placeholder="${t("letterPh")}"></textarea><div class="lbl">${t("letterDay")}</div><div id="dp"></div>`, () => {
    const text = $("#lx", s).value.trim();
    if (!text) return false;
    if (dp.value <= today()) return need("letterFuture");
    return attempt(() => put("letter", newId("l"), { text, open: dp.value, ts: Date.now() }), t("saved"));
  }, t("letterSeal"));
  const dp = datePicker($("#dp", s), { value: addDays(today(), 30), from: 0, to: 20 });
}
async function read(id) {
  const l = one("letter", id), own = l?.author === store.me;
  let text = l?.text;
  if (!l || !text && !await attempt(async () => { text = await letterText(id); })) return;
  if (!text) return need("goneT");
  if (!own) try { localStorage.setItem("letters", JSON.stringify([...new Set([...seenLetters(), id])].slice(-200))); } catch { /* private mode */ }
  const s = sheet(own ? t("you") : nameFor(l.author), `<small>${fmtDate(l.open)}</small><p class="pre paper" dir="auto">${esc(text)}</p>${own ? `<button class="btn text danger" id="ld">${icon("trash")} ${t("delete")}</button>` : ""}`);
  if (own) $("#ld", s).onclick = async () => { if (await confirmBox(t("delQ")) && await attempt(() => remove("letter", id), t("deleted"))) s.close(); };
}
