// One-tap needs, and what the partner is allowed to see.
import { icon } from "./art.js";
import { NEEDS, REPLIES, SYMPTOMS, SYMPTOM_GROUPS } from "./data.js";
import { today } from "./dates.js";
import { n, t } from "./i18n.js";
import { all, mine, need, needReply, one, put, remove, store, theirs } from "./store.js";
import { $, attempt, buzz, esc, multi, opt, picked, sheet, toast, toggle } from "./ui.js";
import { ago, nameFor } from "./screens.js";

// ───────── needs
const DAY = 864e5, SPACE = 3 * 36e5;
const emoji = k => NEEDS.find(x => x[0] === k)?.[1] || "🙋";
const label = d => d.text || t("k_" + d.k);
const fits = k => (NEEDS.find(x => x[0] === k)?.[2] || "ok coming hugs later").split(" ");
const newest = own => all("need").filter(d => (d.author === store.me) === own && Date.now() - d.ts < DAY).sort((a, b) => b.ts - a.ts);

/** What the partner asked for: it stands above everything else. */
export function askedCards() {
  if (!store.partner) return "";
  const name = esc(nameFor(store.partner.id));
  const asked = newest(false).filter(d => !d.re || (d.k === "space" && Date.now() - d.at < SPACE)).slice(0, 3);  // the wish for space holds for a while
  return asked.map(d => `<section class="card asked"><div class="row"><span class="big">${esc(emoji(d.k))}</span><div class="grow"><small>${t("needFrom", { name })} · ${ago(d.ts)}</small><h2 dir="auto">${esc(label(d))}</h2></div></div><p>${t("kt_" + d.k)}</p>${d.re ? "" : `<div class="chips">${fits(d.k).map(r => `<button class="chip" data-re="${r}" data-need="${esc(d.id)}">${REPLIES[r]} ${t("a_" + r)}</button>`).join("")}</div>`}</section>`).join("");
}
export function needCard() {
  const name = esc(nameFor(store.partner.id)), last = newest(true)[0];
  return `<section class="card needs"><b>${t("needT")}</b><small>${t("needS")}</small><div class="chips">${NEEDS.map(([k, e]) => `<button class="chip" data-ask="${k}">${e} ${t("k_" + k)}</button>`).join("")}<button class="chip" data-ask="own">✍️ ${t("needOwn")}</button></div>${last ? `<p class="qa"><small>${esc(emoji(last.k))} <bdi>${esc(label(last))}</bdi> · ${ago(last.ts)}</small>${last.re ? `${REPLIES[last.re]} <bdi>${name}</bdi>: ${t("a_" + last.re)}` : t("needWait", { name })}</p>` : ""}</section>`;
}
/** A tap on one of the buttons above. */
export async function needTap(b) {
  const { ask, re, need: id } = b.dataset;
  if (ask === "own") return sheet(t("needT"), `<textarea id="nw" class="short" maxlength="200" dir="auto" aria-label="${t("needOwn")}" placeholder="${t("needOwn")}"></textarea>`, s => {
    const text = $("#nw", s).value.trim();
    return text ? attempt(() => need("own", text), t("sent")) : false;
  }, t("send"));
  b.disabled = true; buzz("medium");
  if (!await attempt(() => ask ? need(ask) : needReply(id, re), t("sent"))) b.disabled = false;
}

// ───────── the partner's day
const groupOf = sym => sym.map(s => Object.keys(SYMPTOM_GROUPS).find(g => SYMPTOM_GROUPS[g].includes(s))).find(Boolean) || "other";
const symName = s => { const x = SYMPTOMS.find(q => q[0] === s); return x ? `${x[1]} ${t(s)}` : `💬 ${esc(s)}`; };
export function bodyCard() {
  const d = theirs("body");
  if (!d?.sym?.length || Date.now() - d.ts > DAY) return "";
  return `<section class="card"><b class="h">💗 ${t("bodyOf", { name: esc(nameFor(store.partner.id)) })}</b><div class="chips">${d.sym.map(s => `<span class="chip" dir="auto">${symName(s)}</span>`).join("")}</div><div class="info"><b>${icon("heart")} ${t("helpT")}</b><p>${t("z_" + groupOf(d.sym))}</p></div></section>`;
}

// ───────── sharing
/** A person's own settings, never sent to the partner: {paused, mood, syms, pill}. */
export const priv = () => { const { paused, mood, syms, pill } = mine("priv") || {}; return { paused, mood, syms, pill }; };
export const setPriv = patch => put("priv", store.me, { ...priv(), ...patch });
/** Passes on today's symptoms, as far as they were released. Older days and everything else in the log stay private. */
export async function shareBody() {
  const allowed = priv().syms || [], log = one("log", `${store.me}_${today()}`), sym = (log?.sym || []).filter(s => allowed.includes(SYMPTOMS.some(q => q[0] === s) ? s : "own")), old = mine("body");
  if (sym.length) { if (old?.day !== today() || String(old.sym) !== String(sym)) await put("body", store.me, { day: today(), sym, ts: Date.now() }); }
  else if (old) await remove("body", store.me);
}
export const pausedCard = () => priv().paused ? `<button class="card row paused" data-do="resume"><span class="evi">🔒</span><span class="grow"><b>${t("pausedT")}</b><small>${t("pauseS")}</small></span><span class="link">${t("resume")}</span></button>` : "";
export const resume = () => attempt(() => setPriv({ paused: false }), t("saved"));

export function shareSheet() {
  const p = priv(), c = mine("cycle"), { id, coll, u, author, ...row } = c || {};
  const s = sheet(t("shareT"), `${toggle("pa", t("pauseT"), p.paused, "lock", t("pauseS"))}<div id="more">${toggle("mo", t("shMood"), p.mood !== false, "smile")}${c ? toggle("cy", t("shareCycle"), c.share === true, "drop") : ""}<div class="lbl">${t("shSym")}</div><p class="mute small">${t("shSymS")}</p><div class="chips" id="sy">${SYMPTOMS.map(([k, e]) => opt(k, `${e} ${t(k)}`, p.syms?.includes(k))).join("")}${opt("own", `💬 ${t("ownSym")}`, p.syms?.includes("own"))}</div></div>`, () => attempt(async () => {
    await setPriv({ mood: $("#mo", s).checked, syms: picked($("#sy", s)) });
    if (c && $("#cy", s).checked !== (c.share === true)) await put("cycle", store.me, { ...row, share: $("#cy", s).checked });
    await shareBody();
  }, t("saved")));
  const dim = () => { $("#more", s).inert = $("#pa", s).checked; };
  multi($("#sy", s)); dim();
  $("#pa", s).onchange = async e => {  // at once, without a second tap on "save"
    e.target.disabled = true;
    if (!await attempt(() => setPriv({ paused: e.target.checked }), t("saved"))) e.target.checked = !e.target.checked;
    e.target.disabled = false; dim();
  };
}

export function pillSheet() {
  const pill = priv().pill, taken = pill?.taken === today();
  const s = sheet(t("pillT"), `<label class="fld">${t("pillTime")}<input id="pt" type="time" value="${esc(pill?.time || "21:00")}"></label><p class="mute small">${icon("lock")} ${t("pillS")}</p>${pill ? `<button class="btn line" id="tk" ${taken ? "disabled" : ""}>${icon("check")} ${t("pillNow")}</button><button class="btn text danger" id="po">${icon("trash")} ${t("delete")}</button>` : ""}`, () => {
    const time = $("#pt", s).value;
    return /^\d\d:\d\d$/.test(time) ? attempt(() => setPriv({ pill: { ...pill, time } }), t("saved")) : false;
  });
  if (!pill) return;
  $("#tk", s).onclick = async () => { if (await tookPill()) s.close(); };
  $("#po", s).onclick = async () => { if (await attempt(() => setPriv({ pill: undefined }), t("deleted"))) s.close(); };
}
export const tookPill = () => attempt(() => setPriv({ pill: { ...priv().pill, taken: today() } }), t("saved"));
export const pillCard = () => { const p = priv().pill; return p && p.taken !== today() ? `<button class="card row" data-do="pill"><span class="evi">⏰</span><span class="grow"><b>${t("pillNow")}</b><small dir="ltr">${n(p.time)}</small></span>${icon("check")}</button>` : ""; };
