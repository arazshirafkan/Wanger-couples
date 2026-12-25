import { art, icon } from "./art.js";
import { ACTS, CATS, MOODS } from "./data.js";
import { cyclePhase, daysBetween, nextOccurrence, today } from "./dates.js";
import { n, nameOf, t } from "./i18n.js";
import { all, mine, one, put, store, theirs } from "./store.js";
import { $, attempt, buzz, esc, fmtDate, toast } from "./ui.js";
import * as sheets from "./sheets.js";

export const ui = { tab: "home", ev: "up", q: "", cat: "", draft: null, mq: "", aq: "" };

const meta = id => one("meta", "u" + id);
const nameFor = id => { const m = meta(id); return m?.nick || m?.name || (store.partner?.id === id && store.partner.name) || t("partner"); };
const partnerName = () => store.partner ? nameFor(store.partner.id) : t("partner");
const who = id => id === store.me ? t("you") : nameFor(id);
function avatar(id, size) {
  const p = meta(id)?.photo;
  return /^data:image\/jpeg;base64,/.test(p || "") ? `<img class="av" style="--s:${size}px" src="${esc(p)}" alt="">` : `<span class="av" style="--s:${size}px">${esc([...nameFor(id)][0])}</span>`;
}
function ago(ts) {
  const m = Math.floor((Date.now() - ts) / 6e4);
  return m < 1 ? t("now") : m < 60 ? t("minAgo", { n: n(m) }) : m < 1440 ? t("hAgo", { n: n(Math.floor(m / 60)) }) : t("dAgo", { n: n(Math.floor(m / 1440)) });
}
const label = (list, v) => { const r = list.find(x => x[0] === v); return r ? nameOf(r) : v || ""; };
const moodColor = v => MOODS.find(m => m[0] === v)?.[4] || "#ffe48f";
const eventTitle = e => e.id.startsWith("bday_") ? t("bdayOf", { name: nameFor(e.id.slice(5)) }) : e.title;
const upcoming = () => all("events").map(e => ({ e, on: nextOccurrence(e) })).filter(x => x.on).map(x => ({ ...x, left: daysBetween(today(), x.on) })).sort((a, b) => a.left - b.left);
const eventCard = ({ e, on, left }) => `<button class="card ev" data-event="${esc(e.id)}"><span class="evi">${esc(e.icon)}</span><span class="grow"><b dir="auto">${esc(eventTitle(e))}</b><small>${fmtDate(on)}${e.repeat !== "none" ? " · " + t("everyYear") : ""}</small></span><span class="num">${left ? `${n(left)}<small>${t("days")}</small>` : t("todayW")}</span></button>`;
const empty = key => `<div class="empty">${art.empty()}<p>${t(key)}</p></div>`;

function header() {
  const note = mine("note")?.text;
  return `<header class="top"><button data-do="settings" aria-label="${t("settings")}">${avatar(store.me, 40)}</button><button class="note" data-do="note"><span dir="auto">${note ? esc(note) : `${icon("plus")} ${t("writeNote")}`}</span></button><button class="round" data-do="since" aria-label="${t("since")}">${icon("ring")}</button><button class="round" data-do="miss" aria-label="${t("missT")}">${icon("send", "flip")}</button></header>`;
}

function home() {
  const p = store.partner, name = esc(partnerName()), s = theirs("status"), note = theirs("note"), cyc = theirs("cycle"), own = mine("cycle"), since = one("meta", "couple")?.since, days = one("streak", "couple")?.count || 1;
  let h = header() + `<div class="end"><span class="pill">${icon("flame")} ${t("streak", { n: n(days) })}</span></div>`;
  if (!p) h += `<section class="card connect"><span class="bub">${icon("share")}</span><h2>${t("connectT")}</h2><p>${t("connectS")}</p><button class="btn" data-do="invite">${icon("user")} ${t("invite")}</button></section>`;
  else {
    h += s
      ? `<section class="card mood" style="--c:${moodColor(s.label)}"><div class="row">${avatar(p.id, 44)}<div class="grow"><small>${t("isFeeling", { name })}</small><h2 dir="auto">${esc(label(MOODS, s.label))}</h2></div><span class="big">${esc(s.emoji)}</span></div><div class="row sp">${s.act ? `<span class="tag" dir="auto">${esc(label(ACTS, s.act))}</span>` : "<i></i>"}<small>${ago(s.ts)}</small></div>${note ? `<div class="notebox"><small>${t("noteFrom", { name })}</small><p dir="auto">${esc(note.text)}</p></div>` : ""}</section>`
      : `<section class="card row">${avatar(p.id, 44)}<p class="grow">${t("noStatus", { name })}${note ? `<br><b dir="auto">${esc(note.text)}</b>` : ""}</p></section>`;
    const cnt = m => m?.day === today() ? m.count : 0;
    h += `<section class="card row"><div class="grow"><b>${t("missT")}</b><small>${t("missS", { name, a: n(cnt(theirs("miss"))), b: n(cnt(mine("miss"))) })}</small></div><button class="missb" data-do="miss" aria-label="${t("missT")}">🥺</button></section>`;
  }
  if (since) { const r = sheets.ringOf(since); h += `<button class="card row" data-do="since"><span class="ring ${r.tier}">${n(r.d)}</span><span class="grow"><b>${t("daysTogether", { n: n(r.d) })}</b><small>${[t(r.tier), r.note].filter(Boolean).join(" · ")}</small></span></button>`; }
  for (const [c, title, go] of [[cyc?.share && cyc, t("cycleOf", { name }), ""], [own, t("myCycle"), "cycle"]]) if (c) {
    const x = cyclePhase(c);
    h += `<${go ? "button" : "section"} class="card cyc" ${go ? `data-do="cycle"` : ""}><span class="row"><span class="grow"><small>${title}</small><b class="h">${t(x.key)}</b><small>${t("dayOf", { a: n(x.day), b: n(x.len) })}</small></span><span class="dial" style="--p:${x.day / x.len * 100}%"><i>${n(x.day)}</i></span></span><span>${t(x.key + "Tip")}</span><small>${t("estimate")}</small></${go ? "button" : "section"}>`;
  }
  const sn = all("snap").sort((a, b) => b.ts - a.ts);
  if (sn.length) h += `<h3>${t("snaps")}</h3><div class="strip">${sn.map(x => `<button data-snap="${esc(x.id)}" aria-label="${esc(who(x.author))}"><img src="${esc(x.thumb)}" alt=""><small>${esc(who(x.author))}</small></button>`).join("")}</div>`;
  const wk = upcoming().filter(x => x.left <= 7);
  return h + `<div class="row sp sec"><h3>${t("thisWeek")}</h3><button class="link" data-do="event">+ ${t("newEvent")}</button></div>` + (wk.map(eventCard).join("") || `<p class="mute mid">${t("noWeek")}</p>`);
}

const customs = coll => all(coll).map(c => [c.name, c.emoji, c.name, c.name, null, c.id]);
const hit = (row, q) => !q || (row[2] + " " + row[3]).toLowerCase().includes(q.trim().toLowerCase());
const moodGrid = () => [...customs("mood"), ...MOODS].filter(m => hit(m, ui.mq)).map(m => `<button class="em${ui.draft.label === m[0] ? " on" : ""}" data-mood="${esc(m[0])}" data-e="${esc(m[1])}" title="${esc(nameOf(m))}" aria-label="${esc(nameOf(m))}" aria-pressed="${ui.draft.label === m[0]}">${esc(m[1])}</button>`).join("") || `<p class="mute">${t("noMatch")}</p>`;
const actGrid = () => [...customs("act"), ...ACTS].filter(a => hit(a, ui.aq)).map(a => `<button class="act${ui.draft.act === a[0] ? " on" : ""}" data-actv="${esc(a[0])}" aria-pressed="${ui.draft.act === a[0]}"><span>${esc(a[1])}</span><b dir="auto">${esc(nameOf(a))}</b></button>`).join("") || `<p class="mute">${t("noMatch")}</p>`;
function current() {
  const d = ui.draft, m = mine("status"), same = m && m.label === d.label && m.act === d.act;
  return `<div class="card cur" style="--c:${moodColor(d.label)}"><span class="big">${esc(d.emoji || "🙂")}</span><div class="grow"><h2 dir="auto">${d.label ? t("feeling", { m: esc(label(MOODS, d.label)) }) : t("pickMood")}</h2><small dir="auto">${d.act ? esc(label(ACTS, d.act)) + " · " : ""}${same ? t("sharedAt", { t: ago(m.ts) }) : t("ready")}</small></div></div>`;
}
const searchBox = (id, key, v) => `<label class="find">${icon("search")}<input id="${id}" type="search" placeholder="${t(key)}" aria-label="${t(key)}" value="${esc(v)}"></label>`;
function status() {
  const m = mine("status");
  ui.draft ||= { label: m?.label || "", emoji: m?.emoji || "", act: m?.act || "" };
  return header() + `<div id="cur">${current()}</div>
    <section class="box">${searchBox("mq", "searchMoods", ui.mq)}<div class="split"><div class="emojis" id="mg">${moodGrid()}</div><div class="own peach"><b>${t("ownMood")}</b><small>${t("ownMoodS")}</small>${art.create()}<button class="btn sm" data-do="ownMood">${icon("plus")} ${t("create")}</button></div></div></section>
    <section class="box">${searchBox("aq", "searchActs", ui.aq)}<div class="acts" id="ag">${actGrid()}</div><div class="own sand"><b>${t("ownAct")}</b><small>${t("ownActS")}</small>${art.paint()}<button class="btn sm" data-do="ownAct">${icon("plus")} ${t("create")}</button></div></section>
    <button class="btn floating" data-do="share">${t("share")}</button>`;
}

function events() {
  const past = all("events").filter(e => e.date < today()).sort((a, b) => a.date < b.date ? 1 : -1);
  return `<div class="tabs">${["up", "past"].map(k => `<button data-ev="${k}" class="${ui.ev === k ? "on" : ""}" aria-pressed="${ui.ev === k}">${t(k === "up" ? "upcoming" : "past")}</button>`).join("")}</div>` + (ui.ev === "up"
    ? upcoming().map(eventCard).join("") || empty("noEvents")
    : past.map(e => `<button class="card ev" data-event="${esc(e.id)}"><span class="evi">${esc(e.icon)}</span><span class="grow"><b dir="auto">${esc(eventTitle(e))}</b><small>${fmtDate(e.date)}</small></span><small>${t("dAgo", { n: n(daysBetween(e.date, today())) })}</small></button>`).join("") || empty("noPast"));
}

function entries() {
  const q = ui.q.trim().toLowerCase();
  return all("diary").filter(d => (!ui.cat || d.cat === ui.cat) && (!q || (d.title + " " + d.text).toLowerCase().includes(q))).sort((a, b) => b.ts - a.ts).map(d => {
    const c = CATS.find(x => x[0] === d.cat), own = d.author === store.me;
    return `<article class="card"><div class="row sp"><h2 dir="auto">${esc(d.title)}</h2><span class="mid2">${esc(d.mood)}</span></div><small>${c ? `${c[1]} ${esc(nameOf(c))} · ` : ""}${esc(who(d.author))} · ${fmtDate(today(new Date(d.ts)))}</small><p class="pre" dir="auto">${esc(d.text)}</p>${own ? `<button class="link" data-diary="${esc(d.id)}">${t("edit")}</button>` : ""}</article>`;
  }).join("") || (all("diary").length ? `<p class="mute mid">${t("noMatch")}</p>` : empty("noDiary"));
}
const diary = () => `<div class="box flat">${searchBox("dq", "searchDiary", ui.q)}</div><div class="chips scroll">${[["", "", t("all"), t("all")], ...CATS].map(c => `<button class="chip${ui.cat === c[0] ? " on" : ""}" data-cat="${c[0]}" aria-pressed="${ui.cat === c[0]}">${c[1]} ${esc(nameOf(c))}</button>`).join("")}</div><div id="dl">${entries()}</div>`;

const PAGES = { home, status, events, diary }, FAB = { home: ["camera", "snapT", "snap"], events: ["plus", "newEvent", "event"], diary: ["plus", "newEntry", "entry"] };
export function render() {
  const f = document.activeElement?.id, el = f && ["mq", "aq", "dq"].includes(f) ? document.activeElement : null, sel = el?.selectionStart, strip = $(".strip")?.scrollLeft;
  const fab = FAB[ui.tab];
  $("#app").innerHTML = `<div class="page">${PAGES[ui.tab]()}</div><nav><div class="bar">${[["home", "home"], ["status", "smile"], ["events", "cal"], ["diary", "book"]].map(([k, i]) => `<button data-tab="${k}" class="${ui.tab === k ? "on" : ""}" ${ui.tab === k ? `aria-current="page"` : ""}>${icon(i)}${t(k)}</button>`).join("")}</div>${fab ? `<button class="fab" data-do="${fab[2]}" aria-label="${t(fab[1])}">${icon(fab[0])}</button>` : ""}</nav>`;
  if (el) { const x = $("#" + f); x?.focus({ preventScroll: true }); x?.setSelectionRange(sel, sel); }  // a sync must not interrupt typing
  if (strip) $(".strip")?.scrollTo(strip, 0);
}
const setTab = tab => { ui.tab = tab; ui.mq = ui.aq = ""; if (tab !== "status") ui.draft = null; render(); scrollTo(0, 0); };
const redraft = () => { $("#cur").innerHTML = current(); $("#mg").innerHTML = moodGrid(); $("#ag").innerHTML = actGrid(); buzz(); };

const DO = {
  settings: () => sheets.settingsSheet(render), note: sheets.noteSheet, since: sheets.sinceSheet, miss: sheets.miss, invite: sheets.invite, cycle: () => sheets.cycleSheet(),
  event: () => sheets.eventSheet(), entry: () => sheets.diarySheet(), snap: sheets.snapSheet,
  ownMood: () => sheets.customSheet("mood", c => { Object.assign(ui.draft, { label: c.name, emoji: c.emoji }); redraft(); }),
  ownAct: () => sheets.customSheet("act", c => { ui.draft.act = c.name; redraft(); }),
  share: async b => {
    if (!ui.draft.label) return toast(t("pickMood"));
    b.disabled = true;
    if (await attempt(() => put("status", store.me, { ...ui.draft, ts: Date.now() }), t(store.partner ? "shared" : "sharedSolo"))) setTab("home");
    else b.disabled = false;
  },
};
/** One delegated listener, so re-rendering never loses a handler. */
export function wire() {
  const app = $("#app");
  app.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b || b.disabled || !$(".page")) return;
    const d = b.dataset;
    if (d.tab) { buzz(); setTab(d.tab); }
    else if (d.do) DO[d.do](b);
    else if (d.event) sheets.eventSheet(d.event);
    else if (d.diary) sheets.diarySheet(d.diary);
    else if (d.snap) sheets.viewSnap(d.snap);
    else if (d.ev) { ui.ev = d.ev; render(); }
    else if (d.cat !== undefined) { ui.cat = d.cat; render(); }
    else if (d.mood) { ui.draft.label = d.mood; ui.draft.emoji = d.e; redraft(); }
    else if (d.actv) { ui.draft.act = ui.draft.act === d.actv ? "" : d.actv; redraft(); }
  });
  app.addEventListener("input", e => {
    const { id, value } = e.target;
    if (id === "mq") { ui.mq = value; $("#mg").innerHTML = moodGrid(); }
    if (id === "aq") { ui.aq = value; $("#ag").innerHTML = actGrid(); }
    if (id === "dq") { ui.q = value; $("#dl").innerHTML = entries(); }
  });
}
