// Games for two: cards, light quizzes, teases, a weekly challenge and tic-tac-toe on two phones.
import { icon } from "./art.js";
import { daysBetween, today } from "./dates.js";
import { n, t } from "./i18n.js";
import { load, newId, one, put, send, spicyCards, store } from "./store.js";
import { $, attempt, buzz, choice, esc, seg, sheet, toast } from "./ui.js";
import { nameFor } from "./screens.js";
import { quizSheet } from "./play.js";

const need = key => { toast(t(key)); return false; };
const name = () => esc(nameFor(store.partner.id));
const say = text => store.partner ? attempt(() => send({ p_key: newId("m"), p_kind: "text", p_text: text }), t("sent")) : need("needPartner");
const shuffled = count => { const a = Array.from({ length: count }, (_, i) => i + 1); for (let i = count - 1; i; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function gamesSheet() {
  const s = sheet(t("gameT"), `<div id="gm"></div>`, null, "", true);
  const draw = () => {
    if (!s.isConnected) return;
    $("#gm", s).innerHTML = challenge() + [["tod", "🎭"], ["ttt", "⭕"], ["likely", "👉"], ["rather", "🤪"], ["joke", "😜"], ...(store.spicy ? [["spicy", "🔥"]] : [])]
      .map(([k, e]) => `<button class="card row" data-g="${k}"><span class="evi">${e}</span><span class="grow"><b>${t(k + "T")}</b><small>${t(k === "ttt" && yourTurn() ? "tttTurn" : k + "S")}</small></span>${k === "ttt" && yourTurn() ? `<em class="pt"></em>` : icon("next", "flip")}</button>`).join("");
  };
  $("#gm", s).onclick = async e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.g) return { tod: cards, ttt: board, joke: jokes, spicy, likely: () => quizSheet("likely"), rather: () => quizSheet("rather") }[b.dataset.g]();
    b.disabled = true; buzz("success"); await tick(); draw();
  };
  s.refresh = draw; draw();
}

// ───────── challenge of the week: {week, done: [member ids], total}
const week = () => Math.floor(daysBetween("2024-01-01", today()) / 7);  // that was a Monday
const state = () => { const c = one("game", "chal"), w = week(); return { week: w, total: c?.total || 0, done: c?.week === w ? c.done : [] }; };
function challenge() {
  const c = state(), mine = c.done.includes(store.me), both = c.done.length > 1;
  return `<section class="card chal"><small>🏆 ${t("chalT")}</small><h2>${t("chal" + (c.week % 10 + 1))}</h2>${both ? `<p><b>${t("chalBoth")}</b></p>` : mine ? `<p>${t("chalWait", { name: store.partner ? name() : "" })}</p>` : `<button class="btn">${icon("check")} ${t("chalDo")}</button>`}<small>${c.total ? t("chalN", { n: n(c.total) }) : t("chalS")}</small></section>`;
}
function tick() {
  if (!store.partner) return need("needPartner");
  return attempt(async () => {
    await load();  // the partner may have ticked it a moment ago
    const c = state();
    if (c.done.includes(store.me)) return;
    const done = [...c.done, store.me], both = done.length > 1;
    await put("game", "chal", { week: c.week, done, total: c.total + both, next: store.partner.id });
  });
}

// ───────── truth or dare
function cards() {
  const decks = { truth: shuffled(12), dare: shuffled(12) }, at = { truth: 0, dare: 0 };
  let kind = "truth";
  const s = sheet(t("todT"), `<p class="mute">${t("todS")}</p>${seg("tk", [["truth", t("truth")], ["dare", t("dare")]], kind)}<div class="idea"><p id="tx" aria-live="polite"></p></div><button class="btn" data-t="next">${icon("next", "flip")} ${t("next")}</button><button class="btn line" data-t="send">${icon("chat")} ${t("gameSend")}</button>`);
  const text = () => t(kind + decks[kind][at[kind]]), draw = () => { $("#tx", s).textContent = text(); };
  choice($("#tk", s), v => { kind = v; draw(); });
  s.addEventListener("click", async e => {
    const b = e.target.closest("[data-t]");
    if (b?.dataset.t === "next") { at[kind] = (at[kind] + 1) % 12; buzz(); draw(); }
    if (b?.dataset.t === "send") { b.disabled = true; await say(`${kind === "truth" ? "💬" : "🔥"} ${text()}`); b.disabled = false; }
  });
  draw();
}

// ───────── teases
function jokes() {
  const s = sheet(t("jokeT"), `<p class="mute">${t("jokeS")}</p><div class="list">${shuffled(10).map(i => `<button class="tile" data-j="${i}"><span class="grow">${t("joke" + i)}</span>${icon("chat")}</button>`).join("")}</div>`, null, "", true);
  s.addEventListener("click", async e => { const b = e.target.closest("[data-j]"); if (b) { b.disabled = true; if (!await say(t("joke" + b.dataset.j) + " 😜")) b.disabled = false; } });
}

// ───────── tic-tac-toe: {b: nine of "-xo", x, o: member ids, next: whose turn, win: member id | "draw" | "", score: {id: wins}}
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const match = () => { const g = one("game", "ttt"), us = [store.me, store.partner?.id]; return g && us.includes(g.x) && us.includes(g.o) && /^[-xo]{9}$/.test(g.b) ? g : null; };  // one with somebody else is over
export const yourTurn = () => { const g = match(); return !!g && !g.win && g.next === store.me; };
function board() {
  if (!store.partner) return need("needPartner");
  const s = sheet(t("tttT"), `<div id="tb"></div>`), root = $("#tb", s), close = s.close, them = store.partner.id;
  let busy = false;
  const poll = setInterval(async () => {
    if (!s.isConnected) return clearInterval(poll);
    if (busy || document.hidden) return;
    if (!yourTurn()) try { await load(); } catch { return; }  // the next round tries again
    if (!busy) draw();
  }, 3000);
  s.close = () => { clearInterval(poll); close(); };
  let shown = "";
  const draw = () => {
    const g = match(), b = g?.b || "---------", free = !g || (!g.win && g.next === store.me), line = g?.win && LINES.find(l => b[l[0]] !== "-" && l.every(i => b[i] === b[l[0]]));
    const text = !g || free ? t("tttTurn") : !g.win ? t("tttWait", { name: name() }) : g.win === "draw" ? t("tttDraw") : g.win === store.me ? t("tttWin") : t("tttLose", { name: name() });
    const html = `<h2 class="mid" role="status">${text}</h2><div class="ttt" dir="ltr">${[...b].map((c, i) => `<button data-i="${i}" class="${c}${line?.includes(i) ? " hit" : ""}" ${c === "-" && free ? "" : "disabled"} aria-label="${n(i + 1)}${c === "-" ? "" : c === "x" ? " ✕" : " ◯"}">${c === "x" ? "✕" : c === "o" ? "◯" : ""}</button>`).join("")}</div><p class="mid mute"><bdi>${t("you")}</bdi> ${n(g?.score?.[store.me] || 0)} : ${n(g?.score?.[them] || 0)} <bdi>${name()}</bdi></p>${g?.win ? `<button class="btn" data-new>${t("again")}</button>` : `<p class="mute small mid">${t("tttS")}</p>`}`;
    if (html !== shown) root.innerHTML = shown = html;  // a poll without news must not take the focus away
  };
  const save = async g => { busy = true; shown = ""; const saved = attempt(() => put("game", "ttt", g)); draw(); await saved; busy = false; draw(); };
  root.onclick = e => {
    const c = e.target.closest("button"), g = match();
    if (!c || busy) return;
    if ("new" in c.dataset) {  // whoever lost begins
      const first = g.win === store.me ? them : store.me;
      return save({ b: "---------", x: first, o: first === them ? store.me : them, next: first, win: "", score: g.score || {} });
    }
    const x = g?.x || store.me, me = x === store.me ? "x" : "o", b = [...(g?.b || "---------")];
    b[c.dataset.i] = me; buzz();
    const won = LINES.some(l => l.every(i => b[i] === me)), score = { ...g?.score };
    if (won) { score[store.me] = (score[store.me] || 0) + 1; buzz("success"); }
    save({ b: b.join(""), x, o: x === store.me ? them : store.me, next: them, win: won ? store.me : b.includes("-") ? "" : "draw", score });
  };
  s.refresh = draw; draw();
}

// ───────── 18+: opens only when both have chosen a level; the server hands out the cards and nothing about them is stored
async function spicy() {
  const s = sheet(t("spicyT"), `<div id="sp"></div>`), root = $("#sp", s);
  let r, deck = [], at = 0;
  const ask = async level => {
    if (!await attempt(async () => { r = await spicyCards(level); })) return s.close();
    deck = r.cards.flat(); at = 0;
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    if (s.isConnected) draw();
  };
  const draw = () => {
    root.innerHTML = `${deck.length ? `<div class="idea"><p id="tx" aria-live="polite">${esc(deck[at])}</p></div><button class="btn" data-n>${icon("next", "flip")} ${t("next")}</button><p class="mute small mid">${t("spicyRule")}</p>` : `<p class="mute">${t("spicyP")}</p>${r.mine ? `<p class="warn">${t("spicyWait")}</p>` : ""}`}<div class="chips" id="lv">${[0, 1, 2, 3].map(i => `<button class="chip${i === r.mine ? " on" : ""}" data-l="${i}" aria-pressed="${i === r.mine}">${t("spicy" + i)}</button>`).join("")}</div>`;
  };
  root.onclick = e => {
    const b = e.target.closest("button");
    if (!b) return;
    buzz();
    if (b.dataset.l) return ask(+b.dataset.l);
    at = (at + 1) % deck.length; $("#tx", s).textContent = deck[at];
  };
  await ask();
}
