import { art, icon } from "./art.js";
import { ACTS, CATS, MOODS, PHASES } from "./data.js";
import { addDays, cyclePhase, daysBetween, nextOccurrence, today } from "./dates.js";
import { get, n, set, t } from "./i18n.js";
import { all, mine, one, put, store, theirs } from "./store.js";
import { $, attempt, buzz, esc, fmtDate, pushBack, toast } from "./ui.js";
import * as sheets from "./sheets.js";
import { openChat } from "./chat.js";
import * as cycle from "./cycle.js";
import { circleCard, circleOpen, circlePage } from "./circle.js";
import { ringOf, ringPage } from "./ring.js";
import { bodyCard, askedCards, needCard, needTap, pausedCard, pillCard, resume, shareSheet, tookPill } from "./need.js";
import { farCard, farSheet, hubCard, ideaSheet, letterSheet, listSheet } from "./duo.js";
import { gamesSheet } from "./games.js";
import { calmSheet, pollSheet, quizSheet, recapSheet } from "./play.js";
import { settingsPage } from "./settings.js";

export const ui = { tab: "home", ev: "up", q: "", cat: "", sort: "new", draft: null, mq: "", aq: "" };

const meta = id => one("meta", "u" + id);
export const nameFor = id => { const m = meta(id); return m?.nick || m?.name || (store.partner?.id === id && store.partner.name) || t("partner"); };
const partnerName = () => store.partner ? nameFor(store.partner.id) : t("partner");
const who = id => id === store.me ? t("you") : nameFor(id);
export function avatar(id, size) {
  const p = meta(id)?.photo;
  return /^data:image\/jpeg;base64,/.test(p || "") ? `<img class="av" style="--s:${size}px" src="${esc(p)}" alt="">` : `<span class="av" style="--s:${size}px">${esc([...nameFor(id)][0])}</span>`;
}
export function ago(ts) {
  const m = Math.floor((Date.now() - ts) / 6e4);
  return m < 1 ? t("now") : m < 60 ? t("minAgo", { n: n(m) }) : m < 1440 ? t("hAgo", { n: n(Math.floor(m / 60)) }) : t("dAgo", { n: n(Math.floor(m / 1440)) });
}
/** A built-in key becomes its name; a couple's own label is shown as written. */
const label = (list, v) => list.some(x => x[0] === v) ? t(v) : v || "";
const moodColor = v => MOODS.find(m => m[0] === v)?.[2] || "#ffe48f";
/** HTML. A birthday reads in the app's direction, whatever script the name is in; own titles in their own. */
const eventTitle = e => e.id.startsWith("bday_") ? esc(t("bdayOf", { name: nameFor(e.id.slice(5)) })) : `<bdi>${esc(e.title)}</bdi>`;
const upcoming = () => all("events").map(e => ({ e, on: nextOccurrence(e) })).filter(x => x.on).map(x => ({ ...x, left: daysBetween(today(), x.on) })).sort((a, b) => a.left - b.left);
const eventCard = ({ e, on, left }) => `<button class="card ev" data-event="${esc(e.id)}"><span class="evi">${esc(e.icon)}</span><span class="grow"><b>${eventTitle(e)}</b>${e.plan ? `<small class="clip"><bdi>${esc(e.plan)}</bdi></small>` : ""}<small>${fmtDate(on)}${e.repeat !== "none" ? " · " + t("everyYear") : ""}${e.surprise ? ` · 🤫 ${t("surprise")}` : ""}</small></span><span class="num">${left ? `${n(left)}<small>${t("days")}</small>` : t("todayW")}</span></button>`;
const empty = (key, go, button) => `<div class="empty">${art.empty()}<p>${t(key)}</p>${go ? `<button class="btn" data-do="${go}">${icon("plus")} ${t(button)}</button>` : ""}</div>`;

function header() {
  const note = mine("note")?.text;
  return `<header class="top"><button data-do="settings" aria-label="${t("settings")}">${avatar(store.me, 40)}</button><button class="note" data-do="note"><span dir="auto">${note ? esc(note) : `${icon("plus")} ${t("writeNote")}`}</span></button><button class="round" data-do="ring" aria-label="${t("ourRing")}">${icon("ring")}</button><button class="round" data-do="chat" aria-label="${t("chat")}${store.unread ? " " + n(store.unread) : ""}">${icon("chat")}${store.unread ? `<em class="bdg">${n(Math.min(99, store.unread))}</em>` : ""}</button></header>`;
}

function home() {
  const p = store.partner, name = esc(partnerName()), s = theirs("status"), note = theirs("note"), cyc = theirs("cycle"), own = mine("cycle"), since = one("meta", "couple")?.since, days = one("streak", "couple")?.count || 1;
  let h = header() + `<div class="end"><span class="pill">${icon("flame")} ${t("streak", { n: n(days) })}</span></div>` + askedCards() + pausedCard() + pillCard();
  if (!p) h += `<section class="card connect"><span class="bub">${icon("share")}</span><h2>${t("connectT")}</h2><p>${t("connectS")}</p><button class="btn" data-do="invite">${icon("user")} ${t("invite")}</button></section>`;
  else {
    h += s
      ? `<section class="card mood" style="--c:${moodColor(s.label)}"><div class="row">${avatar(p.id, 44)}<div class="grow"><small>${t("isFeeling", { name })}</small><h2 dir="auto">${esc(label(MOODS, s.label))}</h2></div><span class="big">${esc(s.emoji)}</span></div><div class="row sp">${s.act ? `<span class="tag" dir="auto">${esc(label(ACTS, s.act))}</span>` : "<i></i>"}<small>${ago(s.ts)}</small></div>${s.say ? `<p class="say" dir="auto">${esc(s.say)}</p>` : ""}${s.hist?.length > 1 ? `<div class="hist"><small>${t("recent")}</small><div>${s.hist.map((e, i, a) => `<span class="${i === a.length - 1 ? "on" : ""}">${esc(e)}${i === 0 ? `<small>${t("oldest")}</small>` : i === a.length - 1 ? `<small>${t("current")}</small>` : ""}</span>`).join("<i></i>")}</div></div>` : ""}${note ? `<div class="notebox"><small>${t("noteFrom", { name })}</small><p dir="auto">${esc(note.text)}</p></div>` : ""}</section>`
      : `<section class="card row">${avatar(p.id, 44)}<p class="grow">${t("noStatus", { name })}${note ? `<br><b dir="auto">${esc(note.text)}</b>` : ""}</p></section>`;
    const cnt = m => m?.day === today() ? m.count : 0;
    h += `<section class="card row"><div class="grow"><b>${t("missT")}</b><small>${t("missS", { name, a: n(cnt(theirs("miss"))), b: n(cnt(mine("miss"))) })}</small></div><button class="missb" data-do="miss" aria-label="${t("missT")}">🥺</button></section>` + bodyCard() + needCard();
  }
  h += hubCard() + farCard();
  const q = store.question;
  if (q) h += `<section class="card quest"><small>💌 ${t("dq")}</small><h2>${esc(t("q" + q.q))}</h2>${q.mine ? `<p class="pre qa" dir="auto"><small>${t("you")}</small>${esc(q.mine)}</p>${q.theirs ? `<p class="pre qa" dir="auto"><small>${name}</small>${esc(q.theirs)}</p>` : `<p class="mute">${t("dqWait", { name })}</p>`}<button class="link" data-do="answers">${t("dqPast")}</button>` : `<p class="mute">${q.ready ? t("dqReady", { name }) : t("dqHidden")}</p><button class="btn" data-do="question">${t("dqAnswer")}</button>`}</section>`;
  if (since) { const r = ringOf(since); h += `<button class="card row" data-do="ring"><span class="ring ${r.tier}">${n(r.d)}</span><span class="grow"><b>${t("daysTogether", { n: n(r.d) })}</b><small>${[t(r.tier), r.note].filter(Boolean).join(" · ")}</small></span></button>`; }
  h += cycle.bothCard(own, cyc);
  if (cyc?.share) h += cycleCard(cyc, t("cycleOf", { name }), p.id);
  if (own) h += cycleCard(own, t("cycleT"), store.me);
  else if (circleOpen()) h += `<button class="card row" data-do="cycle"><span class="evi">🌙</span><span class="grow"><b>${t("cycleT")}</b><small>${t("m_normal")} · ${t("m_ttc")} · ${t("m_preg")}</small></span>${icon("next", "flip")}</button>`;
  if (circleOpen()) h += circleCard();
  const sn = all("snap").sort((a, b) => b.ts - a.ts);
  if (sn.length) h += `<h3>${t("snaps")}</h3><div class="strip">${sn.map(x => `<button data-snap="${esc(x.id)}" aria-label="${esc(who(x.author))}"><img src="${esc(x.thumb)}" alt=""><small>${esc(who(x.author))}</small></button>`).join("")}</div>`;
  const wk = upcoming().filter(x => x.left <= 7);
  return h + `<div class="row sp sec"><h3>${t("thisWeek")}</h3><button class="link" data-do="event">+ ${t("newEvent")}</button></div>` + (wk.map(eventCard).join("") || `<p class="mute mid">${t("noWeek")}</p>`);
}

/** The cycle as a ring of phases with today's marker and, inside, a character in the mood of the phase. */
export function ring(c, x) {
  const keys = Array.from({ length: x.len }, (_, i) => cyclePhase({ ...c, end: x.late === null ? c.end : null }, addDays(c.start, i)).key);
  const parts = Object.keys(PHASES).map(k => [k, keys.filter(q => q === k).length]);
  let at = 0;
  const arcs = parts.map(([k, w]) => { const from = at; at += w; return w > 0 ? `<circle class="${k === x.key ? "on" : ""}" cx="100" cy="100" r="84" pathLength="${x.len}" stroke="${PHASES[k]}" stroke-dasharray="${w - .7} ${x.len}" stroke-dashoffset="${-from - .35}"/>` : ""; }).join("");
  const a = (x.day - .5) / x.len * 2 * Math.PI - Math.PI / 2, dx = 100 + 84 * Math.cos(a), dy = 100 + 84 * Math.sin(a);
  return `<svg class="cring" viewBox="0 0 200 200" aria-hidden="true"><g transform="rotate(-90 100 100)" fill="none">${arcs}</g>${art.phase(x.key)}<circle cx="${dx}" cy="${dy}" r="15" class="mark"/><text x="${dx}" y="${dy + 5}" text-anchor="middle">${n(x.day)}</text></svg>`;
}
function cycleCard(c, title, id) {
  if (c.mode === "preg") return cycle.pregCard(c, title, id);
  const x = cyclePhase(c), own = id === store.me, late = x.late !== null, next = addDays(today(), x.len - (late ? 0 : x.day - 1));
  const range = [addDays(next, -5), addDays(next, -1)].map(d => fmtDate(d, undefined, false)).join(" – ");
  return `<section class="card cyc"><div class="row sp"><b class="h">${title}</b>${own ? `<button class="round" data-do="cycle" aria-label="${t("edit")}">${icon("gear")}</button>` : ""}</div>${ring(c, x)}
    <div class="mid"><h2>${late ? cycle.lateText(x) : t(x.key)}</h2>${late ? "" : `<small>${t("dayOf", { a: n(x.day), b: n(x.len) })}</small>`}<p>${t(late ? "lateTip" : x.key + "Tip")}</p></div>
    ${own ? (late ? `<button class="btn" data-do="cStart">${icon("drop")} ${t("startedToday")}</button>` : cycle.bleeding(c) ? `<button class="btn" data-do="cEnd">${icon("check")} ${t("endedToday")}</button>` : `<button class="btn" data-do="cLog">${icon("plus")} ${t("logDay")}</button>`) : ""}
    ${late ? "" : `<div class="two"><div><small>${t("pmsDays")}</small><b>${range}</b></div><div><small>${t("nextPeriod")}</small><b>${t("around", { d: fmtDate(next, undefined, false) })}</b></div></div>`}
    ${c.mode === "ttc" ? cycle.fertileBox(c) : ""}<button class="btn line" data-cal="${esc(id)}">${icon("cal")} ${t("viewCal")}</button><small class="mid">${t("estimate")}</small></section>`;
}

const customs = coll => all(coll).map(c => Object.assign([c.name, c.emoji], { own: true }));
const nameOf = row => row.own ? row[0] : t(row[0]);
const visible = (coll, list) => { const off = meta(store.me)?.hide?.[coll] || []; return [...customs(coll), ...list].filter(x => !off.includes(x[0])); };
const hit = (row, q) => !q || nameOf(row).toLowerCase().includes(q.trim().toLowerCase());
const moodGrid = () => visible("mood", MOODS).filter(m => hit(m, ui.mq)).map(m => `<button class="em${ui.draft.label === m[0] ? " on" : ""}" data-mood="${esc(m[0])}" data-e="${esc(m[1])}" title="${esc(nameOf(m))}" aria-label="${esc(nameOf(m))}" aria-pressed="${ui.draft.label === m[0]}">${esc(m[1])}</button>`).join("") || `<p class="mute">${t("noMatch")}</p>`;
const actGrid = () => visible("act", ACTS).filter(a => hit(a, ui.aq)).map(a => `<button class="act${ui.draft.act === a[0] ? " on" : ""}" data-actv="${esc(a[0])}" aria-pressed="${ui.draft.act === a[0]}"><span>${esc(a[1])}</span><b dir="auto">${esc(nameOf(a))}</b></button>`).join("") || `<p class="mute">${t("noMatch")}</p>`;
function current() {
  const d = ui.draft, m = mine("status"), same = m && m.label === d.label && m.act === d.act && (m.say || "") === d.say;
  return `<div class="card cur" style="--c:${moodColor(d.label)}"><span class="big">${esc(d.emoji || "🙂")}</span><div class="grow"><h2 dir="auto">${d.label ? t("feeling", { m: esc(label(MOODS, d.label)) }) : t("pickMood")}</h2><small dir="auto">${d.act ? esc(label(ACTS, d.act)) + " · " : ""}${same ? t("sharedAt", { t: ago(m.ts) }) : t("ready")}</small></div></div>`;
}
const searchBox = (id, key, v, go) => `${go ? `<div class="row fr">` : ""}<label class="find">${icon("search")}<input id="${id}" type="search" placeholder="${t(key)}" aria-label="${t(key)}" value="${esc(v)}"></label>${go ? `<button class="round" data-do="${go}" aria-label="${t("manage")}">${icon("gear")}</button></div>` : ""}`;
function status() {
  const m = mine("status");
  ui.draft ||= { label: m?.label || "", emoji: m?.emoji || "", act: m?.act || "", say: "" };
  return header() + `<div id="cur">${current()}</div><input id="say" maxlength="200" dir="auto" autocomplete="off" aria-label="${t("sayPh")}" placeholder="${t("sayPh")}" value="${esc(ui.draft.say)}">
    <section class="box">${searchBox("mq", "searchMoods", ui.mq, "manMood")}<div class="split"><div class="emojis" id="mg">${moodGrid()}</div><div class="own peach"><b>${t("ownMood")}</b><small>${t("ownMoodS")}</small>${art.create()}<button class="btn sm" data-do="ownMood">${icon("plus")} ${t("create")}</button></div></div></section>
    <section class="box">${searchBox("aq", "searchActs", ui.aq, "manAct")}<div class="acts" id="ag">${actGrid()}</div><div class="own sand"><b>${t("ownAct")}</b><small>${t("ownActS")}</small>${art.paint()}<button class="btn sm" data-do="ownAct">${icon("plus")} ${t("create")}</button></div></section>
    <button class="btn floating" data-do="share">${t("share")}</button>`;
}

function events() {
  const past = all("events").filter(e => e.date < today()).sort((a, b) => a.date < b.date ? 1 : -1);
  return header() + `<div class="tabs">${["up", "past"].map(k => `<button data-ev="${k}" class="${ui.ev === k ? "on" : ""}" aria-pressed="${ui.ev === k}">${t(k === "up" ? "upcoming" : "past")}</button>`).join("")}</div>` + (ui.ev === "up"
    ? upcoming().map(eventCard).join("") || empty("noEvents", "event", "setDate")
    : past.map(e => `<button class="card ev" data-event="${esc(e.id)}"><span class="evi">${esc(e.icon)}</span><span class="grow"><b>${eventTitle(e)}</b><small>${fmtDate(e.date)}</small></span><small>${t("dAgo", { n: n(daysBetween(e.date, today())) })}</small></button>`).join("") || empty("noPast"));
}

const dayOf = d => d.date || today(new Date(d.ts));
function entries() {
  const q = ui.q.trim().toLowerCase(), dir = ui.sort === "new" ? -1 : 1;
  const text = d => [d.title, d.text, dayOf(d), fmtDate(dayOf(d)), fmtDate(dayOf(d), "g"), fmtDate(dayOf(d), "j")].join(" ").toLowerCase();
  return all("diary").filter(d => (!ui.cat || d.cat === ui.cat) && (!q || text(d).includes(q))).sort((a, b) => dir * (dayOf(a) < dayOf(b) ? -1 : dayOf(a) > dayOf(b) ? 1 : a.ts - b.ts)).map(d => {
    const c = CATS.find(x => x[0] === d.cat), own = d.author === store.me, ph = d.photos || [];
    return `<article class="card"><div class="row sp"><h2 dir="auto">${esc(d.title)}</h2><span class="mid2">${esc(d.mood)}</span></div><small>${c ? `${c[1]} ${t("c_" + c[0])} · ` : ""}<bdi>${esc(who(d.author))}</bdi> · ${fmtDate(dayOf(d))}</small>${ph.length ? `<div class="pics p${ph.length}">${ph.map(p => `<button data-photo="${esc(p.id)}" data-of="${esc(d.id)}" aria-label="${t("photoQ")}"><img src="${esc(p.thumb)}" alt=""></button>`).join("")}</div>` : ""}<p class="pre" dir="auto">${esc(d.text)}</p>${own ? `<button class="link" data-diary="${esc(d.id)}">${t("edit")}</button>` : ""}</article>`;
  }).join("") || (all("diary").length ? `<p class="mute mid">${t("noMatch")}</p>` : empty("noDiary", "entry", "firstDiary"));
}
const diary = () => header() + `<div class="box flat">${searchBox("dq", "searchDiary", ui.q)}</div><div class="chips scroll"><button class="chip" data-sort>${ui.sort === "new" ? "↓" : "↑"} ${t(ui.sort === "new" ? "newest" : "oldestF")}</button>${[["", ""], ...CATS].map(c => `<button class="chip${ui.cat === c[0] ? " on" : ""}" data-cat="${c[0]}" aria-pressed="${ui.cat === c[0]}">${c[1]} ${t(c[0] ? "c_" + c[0] : "all")}</button>`).join("")}</div><div id="dl">${entries()}</div>`;

/** "{name} misses you" fills the screen once for each new nudge of the last day. */
let missing = false;
export function missOverlay() {
  const m = theirs("miss");
  if (missing || !m || m.ts <= +(get("missSeen") || 0) || Date.now() - m.ts > 864e5 || $(".shade")) return;
  missing = true;
  const o = document.createElement("div"), name = esc(partnerName());
  o.className = "missing"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true");
  o.innerHTML = `<button class="round" data-x aria-label="${t("close")}">${icon("x")}</button><div class="stage">${art.missing()}</div><h1>${t("missesYou", { name })}</h1><p>${t("missS", { name, a: n(m.count), b: n(mine("miss")?.day === today() ? mine("miss").count : 0) })}</p><button class="btn" data-too>${t("missToo")} 🥺</button>`;
  const pop = pushBack(() => close()), close = () => { set("missSeen", String(theirs("miss")?.ts || m.ts)); pop(); o.remove(); missing = false; };
  $("[data-x]", o).onclick = close;
  $("[data-too]", o).onclick = () => { close(); sheets.miss(); };
  document.body.append(o); buzz("medium");
}

const PAGES = { home, status, events, diary }, FAB = { home: ["camera", "snaps", "snap"], events: ["plus", "newEvent", "event"], diary: ["plus", "newEntry", "entry"] };
export function render() {
  const f = document.activeElement?.id, el = f && ["mq", "aq", "dq", "say"].includes(f) ? document.activeElement : null, sel = el?.selectionStart, strip = $(".strip")?.scrollLeft;
  const fab = FAB[ui.tab];
  $("#app").innerHTML = `<div class="page">${PAGES[ui.tab]()}</div><nav><div class="bar">${[["home", "home"], ["status", "smile"], ["events", "cal"], ["diary", "book"]].map(([k, i]) => `<button data-tab="${k}" class="${ui.tab === k ? "on" : ""}" ${ui.tab === k ? `aria-current="page"` : ""}>${icon(i)}${t(k)}</button>`).join("")}</div>${fab ? `<button class="fab" data-do="${fab[2]}" aria-label="${t(fab[1])}">${icon(fab[0])}</button>` : ""}</nav>`;
  if (el) { const x = $("#" + f); x?.focus({ preventScroll: true }); x?.setSelectionRange(sel, sel); }  // a sync must not interrupt typing
  if (strip) $(".strip")?.scrollTo(strip, 0);
}
const setTab = tab => { ui.tab = tab; ui.mq = ui.aq = ""; if (tab !== "status") ui.draft = null; render(); scrollTo(0, 0); };
/** Where a notification leads. */
export function openPage(go) { if (go === "chat") { if (store.partner) openChat(render); } else if (go === "circle") { if (circleOpen()) circlePage(); } else if (["letters", "quiz", "lists", "recap", "games"].includes(go)) DO[go](); else if (PAGES[go]) { document.querySelectorAll(".shade").forEach(x => x.close?.()); setTab(go); } }
const redraft = () => { $("#cur").innerHTML = current(); $("#mg").innerHTML = moodGrid(); $("#ag").innerHTML = actGrid(); buzz(); };

const DO = {
  games: gamesSheet, quiz: () => quizSheet(), poll: pollSheet, lists: () => listSheet(), ideas: ideaSheet, letters: letterSheet, recap: () => recapSheet(), far: farSheet, calm: calmSheet, shareS: shareSheet, resume, pill: tookPill,
  settings: () => settingsPage(render), note: sheets.noteSheet, ring: () => ringPage(render), miss: sheets.miss, question: sheets.questionSheet, answers: sheets.pastAnswers, circle: () => circlePage(), invite: sheets.invite, chat: () => openChat(render),
  cycle: () => cycle.cycleSheet(), cStart: b => { b.disabled = true; cycle.startToday().then(() => { b.disabled = false; }); }, cEnd: () => cycle.endToday(), cLog: () => cycle.daySheet(), manMood: () => sheets.manageSheet("mood", MOODS, render), manAct: () => sheets.manageSheet("act", ACTS, render),
  event: () => sheets.eventSheet(), entry: () => sheets.diarySheet(), snap: sheets.snapSheet,
  ownMood: () => sheets.customSheet("mood", c => { Object.assign(ui.draft, { label: c.name, emoji: c.emoji }); redraft(); }),
  ownAct: () => sheets.customSheet("act", c => { ui.draft.act = c.name; redraft(); }),
  share: async b => {
    if (!ui.draft.label) return toast(t("pickMood"));
    b.disabled = true;
    if (await attempt(() => put("status", store.me, { ...ui.draft, day: today(), ts: Date.now() }), t(store.partner ? "shared" : "sharedSolo"))) setTab("home");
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
    else if (d.ask || d.re) needTap(b);
    else if (d.event) sheets.eventSheet(d.event);
    else if (d.diary) sheets.diarySheet(d.diary);
    else if (d.snap) sheets.viewSnap(d.snap);
    else if (d.photo) sheets.viewPhoto(d.of, d.photo);
    else if (d.cal) cycle.calendarSheet(d.cal);
    else if (d.sort !== undefined) { ui.sort = ui.sort === "new" ? "old" : "new"; render(); }
    else if (d.ev) { ui.ev = d.ev; render(); }
    else if (d.cat !== undefined) { ui.cat = d.cat; render(); }
    else if (d.mood) { ui.draft.label = d.mood; ui.draft.emoji = d.e; redraft(); }
    else if (d.actv) { ui.draft.act = ui.draft.act === d.actv ? "" : d.actv; redraft(); }
  });
  app.addEventListener("input", e => {
    const { id, value } = e.target;
    if (id === "say") { ui.draft.say = value.trim(); $("#cur").innerHTML = current(); }
    if (id === "mq") { ui.mq = value; $("#mg").innerHTML = moodGrid(); }
    if (id === "aq") { ui.aq = value; $("#ag").innerHTML = actGrid(); }
    if (id === "dq") { ui.q = value; $("#dl").innerHTML = entries(); }
  });
}
