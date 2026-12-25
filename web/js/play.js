// Quizzes, the weekly poll, the recap and four steps after an argument.
import { icon } from "./art.js";
import { GOOD, MOODS, SYMPTOM_GROUPS } from "./data.js";
import { addDays, fromCal, toCal, today } from "./dates.js";
import { n, prefs, t } from "./i18n.js";
import { all, load, mine, newId, one, poll, put, recap, send, store, theirs } from "./store.js";
import { $, attempt, buzz, choice, esc, seg, sheet, toast } from "./ui.js";
import { nameFor } from "./screens.js";

const need = key => { toast(t(key)); return false; };
const parts = key => t(key).split(" / ");
const partner = () => esc(nameFor(store.partner.id));

// ───────── quizzes: "know1" and "know2" hold {a: own answers, g: guesses about the partner}, "love" holds {a}
const LOVE = ["words", "time", "gifts", "help", "touch"], LOVE_EMOJI = { words: "💬", time: "⏳", gifts: "🎁", help: "🤲", touch: "🫂" };
/** Quizzes where both answer for themselves and guess the other: which pair is question i. */
const PAIR = { know1: i => "g" + i, know2: i => "g" + (i + 8), rather: i => "rather" + i };
/** Every pair of the five once; each one's two texts take turns. */
const PAIRS = [[0, 1], [2, 3], [4, 0], [1, 2], [3, 4], [0, 2], [1, 3], [2, 4], [3, 0], [4, 1]].map(([a, b], i) => [LOVE[a], LOVE[b], 1 + (i > 4)]);
const answersOf = (quiz, who) => one("quiz", `${quiz}_${who}`);

/** only: one quiz without the menu */
export function quizSheet(only) {
  if (!store.partner) return need("needPartner");
  const s = sheet(t(only ? only + "T" : "quizT"), `<div id="qz"></div>`, null, "", true), root = $("#qz", s);
  const menu = () => {
    const mark = q => answersOf(q, store.me) ? answersOf(q, store.partner.id) ? "✅" : "⏳" : "";
    root.innerHTML = [["know1", "🎯", t("know"), `${t("round", { n: n(1) })} · ${t("knowS")}`], ["know2", "🎯", t("know"), `${t("round", { n: n(2) })} · ${t("knowS")}`], ["love", "💞", t("loveQ"), t("loveQS")]]
      .map(([q, e, a, b]) => `<button class="card row" data-q="${q}"><span class="evi">${e}</span><span class="grow"><b>${a}</b><small>${b}</small></span><span>${mark(q)}</span></button>`).join("");
  };
  const open = q => answersOf(q, store.me) ? result(q) : play(q);
  const play = q => {
    const know = !!PAIR[q], who = q === "likely", list = know ? Array.from({ length: 8 }, (_, i) => parts(PAIR[q](i + 1))) : who ? Array(8).fill([t("you"), nameFor(store.partner.id)]) : PAIRS.map(([a, b, v]) => [t(a + v), t(b + v)]);
    const a = [], g = [];
    const step = () => {
      const i = g.length < a.length && know ? g.length : a.length, guess = know && g.length < a.length;
      if (i === list.length) return save();
      root.innerHTML = `<div class="bar3"><i style="width:${(know ? a.length + g.length : a.length) / (list.length * (know ? 2 : 1)) * 100}%"></i></div><h1 class="ask mid">${guess ? t("guessFor", { name: partner() }) : know ? t("you") : who ? t("likely" + (i + 1)) : t("loveQ")}</h1><div class="duel${guess ? " alt" : ""}">${list[i].map((x, k) => `<button data-k="${k}">${esc(x)}</button>`).join("")}</div>`;
      root.querySelectorAll("[data-k]").forEach(b => { b.onclick = () => { (guess ? g : a).push(+b.dataset.k); buzz(); step(); }; });
    };
    const save = async () => {
      root.innerHTML = `<div class="spin mid"></div>`;
      if (await attempt(async () => { await put("quiz", `${q}_${store.me}`, know ? { a, g } : { a }); await load(); })) result(q); else if (only) s.close(); else menu();
    };
    step();
  };
  const result = q => {
    const me = answersOf(q, store.me), they = answersOf(q, store.partner.id), again = `<button class="btn line" data-again="${q}">${t("again")}</button>`;
    if (q === "love") {
      const bars = (row, name) => { const c = Object.fromEntries(LOVE.map(k => [k, 0])); PAIRS.forEach((p, i) => { c[p[row.a[i]]]++; }); return `<section class="card"><b class="h"><bdi>${name}</bdi></b>${[...LOVE].sort((x, y) => c[y] - c[x]).map(k => `<div class="bar2"><i style="width:${c[k] / 4 * 100}%"></i><b>${LOVE_EMOJI[k]} ${t("l_" + k)}</b></div>`).join("")}</section>`; };
      root.innerHTML = bars(me, t("you")) + (they ? bars(they, partner()) : `<p class="mute mid">${t("quizWait", { name: partner() })}</p>`) + again;
    } else if (!they) root.innerHTML = `<p class="mid">${t("quizWait", { name: partner() })}</p>${again}`;
    else if (q === "likely") {  // "me" there and "you" here are the same person
      const same = me.a.map((x, i) => x !== they.a[i]);
      root.innerHTML = `<section class="card mid"><h2>${t("likelySame", { a: n(same.filter(Boolean).length), b: n(8) })}</h2></section><div class="group score">${me.a.map((x, i) => `<div class="item"><span>${t("likely" + (i + 1))}</span><span>${same[i] ? `✅ ${x ? partner() : t("you")}` : `❌ ${t("you")}: <bdi>${x ? partner() : t("you")}</bdi><br><bdi>${partner()}</bdi>: <bdi>${they.a[i] ? t("you") : partner()}</bdi>`}</span></div>`).join("")}</div>${again}`;
    } else {
      const hits = (g, a) => g.filter((x, i) => x === a[i]).length, cell = (g, a, i) => `<span>${g[i] === a[i] ? "✅" : "❌"} ${esc(parts(PAIR[q](i + 1))[a[i]])}</span>`;
      root.innerHTML = `<section class="card mid"><h2>${t("youGuess", { a: n(hits(me.g, they.a)), b: n(8) })}</h2><h2>${t("theyGuess", { name: partner(), a: n(hits(they.g, me.a)), b: n(8) })}</h2></section><div class="group score"><div class="item"><b>${partner()}</b><b>${t("you")}</b></div>${me.a.map((_, i) => `<div class="item">${cell(me.g, they.a, i)}${cell(they.g, me.a, i)}</div>`).join("")}</div>${again}`;
    }
  };
  root.onclick = e => { const b = e.target.closest("[data-q],[data-again]"); if (b) b.dataset.q ? open(b.dataset.q) : play(b.dataset.again); };
  if (only) open(only); else menu();
}

// ───────── weekly poll
export function pollSheet() {
  attempt(async () => {
    let r = await poll();
    const s = sheet(t("pollT"), `<div id="po"></div>`), root = $("#po", s);
    const draw = () => {
      const [q, ...a] = parts("o" + (r.q + 1)), total = r.counts?.reduce((x, y) => x + y) || 0, pc = i => Math.round(r.counts[i] / total * 100);
      root.innerHTML = `<h1 class="ask">${esc(q)}</h1><div class="list">${a.map((x, i) => r.mine === null ? `<button class="tile" data-k="${i}">${esc(x)}</button>` : `<div class="bar2 ${r.mine === i ? "me" : ""}"><i style="width:${total ? pc(i) : 0}%"></i><b>${r.mine === i ? "✓ " : ""}${esc(x)}${total ? ` · ${n(pc(i))}٪` : ""}</b></div>`).join("")}</div>${r.theirs !== null && r.theirs !== undefined ? `<p class="qa">${t("pollTheirs", { name: partner(), v: esc(a[r.theirs]) })}</p>` : ""}<p class="mute small">${t(r.mine !== null && !total ? "pollFew" : "pollS")}</p>`.replaceAll("٪", prefs.rtl ? "٪" : "%");
    };
    root.onclick = async e => { const b = e.target.closest("[data-k]"); if (!b) return; root.inert = true; await attempt(async () => { r = await poll(+b.dataset.k); draw(); buzz("success"); }); root.inert = false; };
    draw();
  });
}

// ───────── recap
function span(kind) {
  const cal = prefs.calendar, [y, m] = toCal(cal, today());
  if (kind === "year") return [fromCal(cal, y, 1, 1), today()];
  const first = fromCal(cal, y, m, 1);
  if (kind === "this") return [first, today()];
  const last = addDays(first, -1), [py, pm] = toCal(cal, last);
  return [fromCal(cal, py, pm, 1), last];
}
const painDays = (from, to) => all("log").filter(l => { const d = l.id.slice(-10); return l.author === store.me && d >= from && d <= to && l.sym?.some(x => SYMPTOM_GROUPS.pain.includes(x)); }).length;
export function recapSheet(kind = "this") {
  const s = sheet(t("recapT"), `${seg("rk", [["this", t("thisMonth")], ["last", t("lastMonth")], ["year", t("thisYear")]], kind)}<div id="rc"></div>`, null, "", true);
  let turn = 0;
  const draw = async () => {
    const [from, to] = span(kind), mineNow = ++turn, within = d => d >= from && d <= to, day = ts => today(new Date(ts));
    let c = { messages: 0, answers: 0 };
    $("#rc", s).innerHTML = `<div class="spin mid"></div>`;
    await attempt(async () => { c = await recap(from, to) || c; });
    if (!s.isConnected || mineNow !== turn) return;
    const diary = all("diary").filter(d => within(d.date || day(d.ts))), photos = diary.flatMap(d => d.photos || []), snaps = all("snap").filter(x => within(day(x.ts)));
    const people = [[store.me, t("you"), mine("status")], ...(store.partner ? [[store.partner.id, partner(), theirs("status")]] : [])].map(([, name, st]) => {
      const list = Object.entries(st?.days || {}).filter(([d]) => within(d)).map(x => x[1]), count = {};
      list.forEach(x => { count[x] = (count[x] || 0) + 1; });
      return { name, total: list.length, good: list.filter(x => GOOD.includes(x)).length, top: Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] };
    });
    const total = people.reduce((x, p) => x + p.total, 0), good = people.reduce((x, p) => x + p.good, 0), tiles = [["📖", diary.length, "moments"], ["🖼️", photos.length + snaps.length, "photosN"], ["💬", c.messages, "msgsN"], ["💌", c.answers, "bothN"], ["🙋", all("need").filter(d => d.re && within(day(d.ts))).length, "needsN"], ["🌤️", good, "goodDays"]];
    const before = kind === "year" ? null : (() => { const end = addDays(from, -1), [y, m] = toCal(prefs.calendar, end); return painDays(fromCal(prefs.calendar, y, m, 1), end); })(), diff = before === null || !before ? 0 : before - painDays(from, to);
    $("#rc", s).innerHTML = `<div class="hub nums">${tiles.map(([e, v, key]) => `<div><span>${e}</span><strong>${n(v)}</strong><small>${t(key)}</small></div>`).join("")}</div>
      <section class="card mid"><p>${t(!total ? "recapNew" : good * 2 >= total ? "recapGood" : "recapHard")}</p></section>
      ${people.filter(p => p.total).map(p => { const m = MOODS.find(x => x[0] === p.top); return `<section class="card row"><span class="big">${m?.[1] || "🙂"}</span><div class="grow"><b><bdi>${p.name}</bdi></b><small>${t("topMood")}: ${esc(m ? t(m[0]) : p.top)} · ${n(p.good)} ${t("goodDays")}</small></div></section>`; }).join("")}
      ${kind !== "this" && diff ? `<section class="card"><p>${t(diff > 0 ? "painLess" : "painMore", { n: n(Math.abs(diff)) })}</p><small>${icon("lock")} ${t("logPrivate")}</small></section>` : ""}
      ${photos.length ? `<div class="grid">${photos.slice(-9).map(p => `<img src="${esc(p.thumb)}" alt="">`).join("")}</div>` : ""}`;
  };
  choice($("#rk", s), v => { kind = v; draw(); });
  draw();
}

// ───────── after an argument
export function calmSheet() {
  const p = store.partner, name = p ? partner() : esc(t("partner"));
  let step = 0, tick;
  const s = sheet(t("calmT"), `<div id="cm"></div>`, null, "", true), root = $("#cm", s), close = s.close;
  s.close = () => { clearInterval(tick); close(); };
  const steps = [
    () => { let k = 0; const say = () => { if ($("#br", s)) $("#br", s).textContent = t(k++ % 2 ? "breatheOut" : "breatheIn"); }; tick = setInterval(say, 4000); return [t("calm1"), `<div class="breath"><b id="br"></b></div>`, say]; },
    () => [t("calm2"), `<textarea id="c2" dir="auto" aria-label="${t("calm2")}"></textarea>`],
    () => [t("calm3", { name }), `<textarea dir="auto" aria-label="${t("calm3", { name })}"></textarea>`],
    () => [t("calm4"), `<div class="list">${[1, 2, 3, 4].map(i => `<button class="tile" data-cs="${i}">${t("cs" + i)}</button>`).join("")}</div>`],
  ];
  const draw = () => {
    clearInterval(tick);
    const [title, body, then] = steps[step]();
    root.innerHTML = `<p class="mute">${t("calmS")}</p><div class="bar3"><i style="width:${(step + 1) / 4 * 100}%"></i></div><h1 class="ask">${title}</h1>${body}${step < 3 ? `<button class="btn" id="cn">${t("next")}</button>` : ""}<p class="mute small">${t("calmHelp")}</p>`;
    then?.();
    if (step < 3) $("#cn", s).onclick = () => { step++; draw(); };
  };
  root.addEventListener("click", async e => {
    const b = e.target.closest("[data-cs]");
    if (!b) return;
    if (!p) return need("needPartner");
    b.disabled = true;
    if (await attempt(() => send({ p_key: newId("m"), p_kind: "text", p_text: t("cs" + b.dataset.cs) }), t("sent"))) s.close(); else b.disabled = false;
  });
  draw();
}
