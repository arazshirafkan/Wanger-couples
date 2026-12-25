// Cycle tracking: logged periods, daily notes, the calendar and what it all means.
import { icon } from "./art.js";
import { FLOWS, PHASES, SYMPTOMS, SYMPTOM_GROUPS } from "./data.js";
import { addDays, cyclePhase, cycleRow, cycleStats, daysBetween, fertile, fromCal, monthDays, nextOccurrence, periodAt, phaseOn, pregnancyWeek, startPeriod, toCal, today, weekday } from "./dates.js";
import { monthTitle, n, prefs, t, weekdays } from "./i18n.js";
import { all, mine, one, put, remove, store } from "./store.js";
import { $, attempt, choice, chosen, confirmBox, datePicker, esc, fmtDate, layer, multi, opt, picked, sheet, tg, toast, toggle } from "./ui.js";
import { nameFor, ring } from "./screens.js";
import { shareBody } from "./need.js";

const logId = day => `${store.me}_${day}`;
const logs = () => all("log").filter(l => l.author === store.me);
const save = (periods, extra = {}) => {
  const c = mine("cycle"), mode = extra.mode || c?.mode, due = extra.due || c?.due, last = periods.map(p => p.s).sort().at(-1);
  const lh = logs().filter(l => l.test === "pos").map(l => l.id.slice(-10)).filter(d => d > last).sort().at(-1);  // the newest positive ovulation test of this cycle
  return attempt(() => put("cycle", store.me, cycleRow(periods, extra.base || c.base, extra.share ?? c.share === true, { ...(mode && mode !== "normal" && { mode }), ...(mode === "preg" && { due }), ...(lh && { lh }) })), t("saved"));
};
export const startToday = () => save(startPeriod(mine("cycle").periods, today()));
const endOn = day => { const ps = mine("cycle").periods, p = periodAt(ps, day); return save(ps.map(x => x === p ? { ...x, e: day } : x)); };
export const endToday = () => endOn(today());
/** Can the current period be ended today? */
export const bleeding = c => { const p = c.periods.at(-1); return !p.e && daysBetween(p.s, today()) < 14 && p.s <= today(); };
export const lateText = x => x.late ? t("lateN", { n: n(x.late) }) : t("dueToday");

/** First set-up, later the averages, sharing and deletion. */
export function cycleSheet(onClose) {
  const c = mine("cycle"), base = c?.base || { len: 28, per: 5 }, num = (id, label, a, b, v) => `<label class="fld">${esc(t(label))}<input id="${id}" type="number" inputmode="numeric" min="${a}" max="${b}" value="${v}"></label>`;
  let dp = null, dd = null, mode = c?.mode || "normal";
  const s = sheet(t("cycleT"), `<div class="lbl">${t("modeT")}</div><div class="chips" id="md2">${["normal", "ttc", "preg"].map(k => opt(k, t("m_" + k), k === mode)).join("")}</div><p class="mute small" id="mn"></p><div id="pg"><div class="lbl">${t("due")}</div><div id="dd"></div></div><div id="cy1">${c ? "" : `<div class="lbl">${t("cycleStart")}</div><div id="dp"></div>`}<div class="two">${num("ln", "cycleLen", 21, 45, base.len)}${num("pr", "periodLen", 2, 10, base.per)}</div><p class="mute small">${t("baseS")}</p></div>${toggle("sh", t("shareCycle"), c?.share === true)}<p class="mute small">${t("logPrivate")} ${t("estimate")}</p>${c ? `<button class="btn text danger" id="dl">${icon("trash")} ${t("stopCycle")}</button>` : ""}`, () => {
    if (mode === "preg" && (dd.value < addDays(today(), -30) || dd.value > addDays(today(), 290))) { toast(t("letterFuture")); return false; }
    if (mode !== "preg" && dp && dp.value > today()) { toast(t("sinceFuture")); return false; }
    const read = (id, a, b, or) => Math.min(b, Math.max(a, Math.round(+$(id, s).value) || or));
    return save(c ? c.periods : [{ s: mode === "preg" ? addDays(dd.value, -280) : dp.value, e: null }], { mode, due: dd?.value, base: { len: read("#ln", 21, 45, 28), per: read("#pr", 2, 10, 5) }, share: $("#sh", s).checked });
  });
  const look = () => {
    $("#pg", s).hidden = mode !== "preg"; $("#cy1", s).hidden = mode === "preg"; $("#mn", s).textContent = mode === "normal" ? "" : t(mode + "S");
    if (mode === "preg") dd ||= datePicker($("#dd", s), { value: c?.due || addDays(c?.start || today(), 280), from: -1, to: 1 });
    else if (!c) dp ||= datePicker($("#dp", s), { value: today(), from: -1, to: 0 });
  };
  choice($("#md2", s), v => { mode = v; look(); }); look();
  if (c) $("#dl", s).onclick = async () => { if (await confirmBox(t("delQ")) && await attempt(() => remove("cycle", store.me), t("deleted"))) s.close(); };
  if (onClose) { const close = s.close; s.close = () => { close(); onClose(); }; }
}

/** One day of one's own: the period's edges, flow, symptoms and a note. */
export function daySheet(day = today()) {
  const c = mine("cycle"), l = one("log", logId(day)), x = phaseOn(c, day), p = periodAt(c.periods, day), inside = p && (p.s === day || (p.e ? day <= p.e : daysBetween(p.s, day) < c.per));
  if (day > today()) return toast(x ? `${t(x.key)} · ${t("predicted")}` : fmtDate(day));
  const words = [...new Set([...(l?.sym || []), ...logs().flatMap(q => q.sym || [])])].filter(k => !SYMPTOMS.some(q => q[0] === k)).slice(0, 8);
  const s = sheet(fmtDate(day), `<div class="col">${p?.s === day ? "" : `<button class="btn line" data-p="start">${icon("drop")} ${t("startHere")}</button>`}${p && p.e !== day ? `<button class="btn line" data-p="end">${icon("check")} ${t("endHere")}</button>` : ""}${inside && c.periods.length > 1 ? `<button class="btn text danger" data-p="rm">${icon("trash")} ${t("rmPeriod")}</button>` : ""}</div>
    <div class="lbl">${t("flow")}</div><div class="chips" id="fw">${FLOWS.map(([k, e]) => opt(k, `${e} ${t(k)}`, l?.flow === k)).join("")}</div>
    <div class="lbl">${t("symptoms")}</div><div class="chips" id="sy">${SYMPTOMS.map(([k, e]) => opt(k, `${e} ${t(k)}`, l?.sym?.includes(k))).join("")}${words.map(w => opt(w, `💬 <bdi>${esc(w)}</bdi>`, l?.sym?.includes(w))).join("")}</div><div class="row"><input id="ow" class="grow" maxlength="40" dir="auto" autocomplete="off" aria-label="${t("symPh")}" placeholder="${t("symPh")}"><button class="round go2" id="oa" aria-label="${t("symPh")}">${icon("plus")}</button></div>${c.mode === "ttc" ? `<div class="lbl">${t("testT")}</div><div class="chips" id="ts">${opt("pos", t("testPos"), l?.test === "pos")}${opt("neg", t("testNeg"), l?.test === "neg")}</div>` : ""}
    <label class="fld">${t("dayNote")}<textarea id="nt" class="short" maxlength="1000" dir="auto">${esc(l?.note)}</textarea></label><p class="mute small">${icon("lock")} ${t("logPrivate")}</p>`, () => {
    addWord();
    const test = $("#ts", s) ? chosen($("#ts", s)) : l?.test, row = { flow: chosen($("#fw", s)), sym: picked($("#sy", s)), note: $("#nt", s).value.trim(), ...(test && { test }) }, filled = row.flow || row.sym.length || row.note || test;
    if (!filled && !l) return true;
    return attempt(async () => {
      await (filled ? put("log", logId(day), row) : remove("log", logId(day)));
      if (day === today()) await shareBody();
      if ((test === "pos") !== (l?.test === "pos")) await save(c.periods);  // moves the estimate
    }, t("saved"));
  });
  const addWord = () => { const w = $("#ow", s).value.trim(); if (w && !picked($("#sy", s)).includes(w)) $("#sy", s).insertAdjacentHTML("beforeend", opt(w, `💬 <bdi>${esc(w)}</bdi>`, true)); $("#ow", s).value = ""; };
  $("#oa", s).onclick = addWord;
  if ($("#ts", s)) choice($("#ts", s), null, { optional: true });
  choice($("#fw", s), null, { optional: true }); multi($("#sy", s));
  s.addEventListener("click", async e => {
    const b = e.target.closest("[data-p]")?.dataset.p;
    if (b === "rm" && !await confirmBox(t("delQ"))) return;
    if (b && await (b === "start" ? save(startPeriod(c.periods, day)) : b === "end" ? endOn(day) : save(c.periods.filter(q => q !== p)))) s.close();
  });
}

function insights(c) {
  const st = cycleStats(c.periods, c.base), count = {};
  logs().forEach(l => l.sym?.forEach(k => { count[k] = (count[k] || 0) + 1; }));
  const top = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 4), days = v => t("dayN", { n: n(v) }), max = Math.max(...st.lens, 1);
  const odd = st.lens.length && (st.len < 21 || st.len > 35 || st.spread > 9) || st.pers.length && st.per > 8;
  return `<section class="card"><h2>${t("insights")}</h2>${st.lens.length ? `<div class="two"><div><small>${t("avgCycle")}</small><b>${days(st.len)}</b></div><div><small>${t("avgPeriod")}</small><b>${days(st.per)}</b></div></div>${st.spread === null ? "" : `<p class="mute">${t("spread")}: ${days(st.spread)} · ${t(st.spread <= 7 ? "regular" : "irregular")}</p>`}<div class="lbl">${t("history")}</div>${st.lens.map(v => `<div class="bar2"><i style="width:${v / max * 100}%"></i><b>${days(v)}</b></div>`).join("")}` : `<p class="mute">${t("needMore")}</p>`}
    ${top.length ? `<div class="lbl">${t("usual")}</div><div class="chips">${top.map(([k, v]) => `<span class="chip">${SYMPTOMS.find(q => q[0] === k)?.[1] || ""} ${SYMPTOMS.some(q => q[0] === k) ? t(k) : esc(k)} · ${n(v)}</span>`).join("")}</div>` : ""}${odd ? `<p class="hint">${t("seeDoc")}</p>` : ""}</section>`;
}

/** The whole page: today, the calendar, and what the phases mean. id: whose cycle. */
export function calendarSheet(id) {
  if (!one("cycle", id)) return;
  const own = id === store.me, cal = prefs.calendar;
  let [y, m] = toCal(cal, today());
  const s = sheet(t("viewCal"), `<div id="cp"></div>`, null, "", true), keys = Object.keys(PHASES);
  const guide = end => keys.map(k => `<p><i class="dot" style="background:${PHASES[k]}"></i><b>${t(k)}</b><br>${t(k + end)}</p>`).join("");
  const month = c => {
    const first = fromCal(cal, y, m, 1), lead = (weekday(first) - prefs.week + 7) % 7;
    return weekdays().map(d => `<b>${d}</b>`).join("") + "<i></i>".repeat(lead) + Array.from({ length: monthDays(cal, y, m) }, (_, i) => {
      const day = fromCal(cal, y, m, i + 1), x = phaseOn(c, day), ev = all("events").find(e => nextOccurrence(e, day) === day), l = own && one("log", logId(day));
      const tag = own ? "button" : "span", cls = [day === today() && "on", x?.key === "period" && (x.logged ? "sure" : "maybe"), c.mode === "ttc" && isFertile(c, day) && "fert", !x && "none"].filter(Boolean).join(" ");
      return `<${tag} class="cd ${cls}" ${own ? `data-day="${day}"` : ""} ${x ? `style="--c:${PHASES[x.key]}"` : ""} title="${x ? t(x.key) : ""}" aria-label="${fmtDate(day, cal, false)}${x ? " " + t(x.key) : ""}">${n(i + 1)}${ev ? `<em>${esc(ev.icon)}</em>` : ""}${l ? `<em class="pt"></em>` : ""}</${tag}>`;
    }).join("");
  };
  const draw = () => {
    const c = one("cycle", id);
    if (!c) return s.close();
    const x = cyclePhase(c), late = x.late !== null, open = $("details", s)?.open;
    $("#cp", s).innerHTML = `${c.mode === "preg" ? pregCard(c, "", id, true) : `<section class="card"><div class="row"><div class="mini">${ring(c, x)}</div><div class="grow"><h2>${late ? lateText(x) : t(x.key)}</h2><small>${late ? t(x.key) + " · " + t("predicted") : t("dayOf", { a: n(x.day), b: n(x.len) })}</small></div></div>
        <div class="info"><b>${icon("pulse")} ${t("bodyT")}</b><p>${t(late ? "lateTip" : x.key + "Body")}</p></div><div class="info soft"><b>${icon("heart")} ${t(own ? "careT" : "helpT")}</b><p>${t(own ? x.key + "Tip" : x.key + "Help")}</p></div>
        ${own ? `${late ? `<button class="btn" data-q="start">${icon("drop")} ${t("startedToday")}</button>` : bleeding(c) ? `<button class="btn" data-q="end">${icon("check")} ${t("endedToday")}</button>` : ""}<button class="btn line" data-day="${today()}">${icon("plus")} ${t("logDay")}</button>` : ""}${c.mode === "ttc" ? fertileBox(c) : ""}</section>`}
      <section class="card"><div class="row sp"><button class="round" data-m="-1" aria-label="${t("back")}">${icon("back", "flip")}</button><h2>${monthTitle(cal, y, m)}</h2><button class="round" data-m="1" aria-label="${t("next")}">${icon("back", prefs.rtl ? "" : "turn")}</button></div><div class="cal">${month(c)}</div>
        <div class="legend">${keys.map(k => `<span><i style="background:${PHASES[k]}"></i>${t(k)}</span>`).join("")}<span><i class="dash"></i>${t("predicted")}</span>${c.mode === "ttc" ? `<span><i class="fdot"></i>${t("fertile")}</span>` : ""}</div></section>
      ${own ? insights(c) : ""}<section class="card guide"><details ${open ? "open" : ""}><summary><h2>${t("guide")}</h2></summary>${guide("Body")}</details></section>${own ? "" : `<section class="card guide"><h2>${t("supportT")}</h2>${guide("Help")}</section>`}
      ${own ? `<button class="btn line" data-q="set">${icon("gear")} ${t("cycleT")}</button><button class="btn line" data-q="doc">${icon("doc")} ${t("docT")}</button>` : ""}<p class="mute small mid">${t("estimate")}</p>`;
  };
  s.addEventListener("click", async e => {
    const b = e.target.closest("[data-m],[data-day],[data-q]"), d = b?.dataset;
    if (!d) return;
    if (d.m) { m += +d.m; if (m < 1) { m = 12; y--; } else if (m > 12) { m = 1; y++; } draw(); }
    else if (d.day) daySheet(d.day);
    else if (d.q === "set") cycleSheet();
    else if (d.q === "doc") reportPage();
    else { b.disabled = true; await (d.q === "start" ? startToday() : endToday()); draw(); }
  });
  s.refresh = draw;
  draw();
}

// ───────── trying for a baby, pregnancy, two cycles
const isFertile = (c, day) => { if (day < c.start) return false; const [a, b] = fertile(c, day); return day >= a && day <= b; };
export function fertileBox(c) {
  let [a, b] = fertile(c);
  if (b < today()) [a, b] = fertile({ ...c, lh: null }, addDays(today(), 21));
  return `<div class="info"><b>${icon("heart")} ${t("fertile")}: ${fmtDate(a, undefined, false)} – ${fmtDate(b, undefined, false)}</b><p>${t("ttcS")}</p></div>`;
}
export function pregCard(c, title, id, page) {
  const own = id === store.me, left = daysBetween(today(), c.due), week = pregnancyWeek(c.due);
  return `<section class="card preg">${title ? `<div class="row sp"><b class="h">${title}</b>${own ? `<button class="round" data-do="cycle" aria-label="${t("edit")}">${icon("gear")}</button>` : ""}</div>` : ""}<div class="row"><span class="big">🤰</span><div class="grow"><h2>${t("weekOf", { n: n(week) })}</h2><small>${fmtDate(c.due)}${left > 0 ? " · " + t("pregLeft", { n: n(left) }) : ""}</small></div></div><div class="bar3"><i style="width:${Math.min(100, week / 40 * 100)}%"></i></div><p>${t(own ? "pregS" : "pregHelp")}</p>${page ? (own ? `<button class="btn line" data-day="${today()}">${icon("plus")} ${t("logDay")}</button>` : "") : `<button class="btn line" data-cal="${esc(id)}">${icon("cal")} ${t("viewCal")}</button>`}</section>`;
}
/** Two weeks of both cycles, one above the other. */
export function bothCard(a, b) {
  if (!a || !b?.share || a.mode === "preg" || b.mode === "preg") return "";
  const days = Array.from({ length: 14 }, (_, i) => addDays(today(), i)), row = (c, name) => `<small dir="auto">${esc(name)}</small><div class="lane">${days.map(d => { const x = phaseOn(c, d); return `<i title="${x ? t(x.key) : ""}" style="background:${x ? PHASES[x.key] : "var(--fill)"}"></i>`; }).join("")}</div>`;
  return `<section class="card"><b class="h">${t("bothT")}</b>${row(a, t("you"))}${row(b, nameFor(store.partner.id))}<div class="lane nums2">${days.map(d => `<small>${n(toCal(prefs.calendar, d)[2])}</small>`).join("")}</div><div class="legend">${Object.keys(PHASES).map(k => `<span><i style="background:${PHASES[k]}"></i>${t(k)}</span>`).join("")}</div></section>`;
}

/** Six months on paper, for a doctor. The private notes stay out. */
function reportPage() {
  const c = mine("cycle"), from = addDays(today(), -183), ps = c.periods.filter(p => p.s >= from), st = cycleStats(c.periods, c.base), rows = logs().filter(l => l.id.slice(-10) >= from), count = {};
  rows.forEach(l => l.sym?.forEach(k => { if (!SYMPTOM_GROUPS.good.includes(k)) count[k] = (count[k] || 0) + 1; }));
  const next = p => c.periods[c.periods.indexOf(p) + 1], days = v => t("dayN", { n: n(v) }), tests = rows.filter(l => l.test).sort((a, b) => a.id < b.id ? -1 : 1);
  const s = layer("report", t("docT"), `<div class="row noprint"><button class="round" data-close aria-label="${t("back")}">${icon("back", "flip")}</button><b class="grow">${t("docT")}</b></div><article><h1>${t("docT")}</h1><p><bdi>${esc(nameFor(store.me))}</bdi> · ${fmtDate(today())} · ${t("last6")}</p>
    <p>${t("avgCycle")}: <b>${days(st.len)}</b> · ${t("avgPeriod")}: <b>${days(st.per)}</b>${st.spread === null ? "" : ` · ${t("spread")}: <b>${days(st.spread)}</b>`}</p>
    <table><tr><th>${t("firstDay")}</th><th>${t("lastDay")}</th><th>${t("periodLen")}</th><th>${t("cycleLen")}</th></tr>${ps.map(p => `<tr><td>${fmtDate(p.s)}</td><td>${p.e ? fmtDate(p.e) : "–"}</td><td>${p.e ? n(daysBetween(p.s, p.e) + 1) : "–"}</td><td>${next(p) ? n(daysBetween(p.s, next(p).s)) : "–"}</td></tr>`).join("")}</table>
    ${Object.keys(count).length ? `<h2>${t("symptoms")}</h2><table>${Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td dir="auto">${SYMPTOMS.some(q => q[0] === k) ? t(k) : esc(k)}</td><td>${days(v)}</td></tr>`).join("")}</table>` : ""}
    ${tests.length ? `<h2>${t("testT")}</h2><table>${tests.map(l => `<tr><td>${fmtDate(l.id.slice(-10))}</td><td>${t(l.test === "pos" ? "testPos" : "testNeg")}</td></tr>`).join("")}</table>` : ""}<p><small>${t("estimate")}</small></p></article><button class="btn noprint" id="pr">${icon("doc")} ${t("printT")}</button>`);
  $("#pr", s).onclick = () => tg()?.initData ? toast(t("exportWeb")) : print();
}
