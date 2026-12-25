// "Our ring": days together, a turning ring, the wall of photos and the mood map.
import { icon } from "./art.js";
import { MOODS } from "./data.js";
import { addDays, daysBetween, today } from "./dates.js";
import { n, t } from "./i18n.js";
import { all, one, store } from "./store.js";
import { $, esc, fmtDate, layer } from "./ui.js";
import { nameFor } from "./screens.js";
import { sinceSheet, viewPhoto } from "./sheets.js";

/** [text key, first day, metal as [r, g, b]] */
const RINGS = [["silver", 0, [205, 210, 220]], ["rose", 150, [232, 160, 140]], ["gold", 365, [240, 190, 70]], ["diamond", 1000, [190, 225, 255]]];
export function ringOf(since) {
  const d = Math.max(0, daysBetween(since, today())), i = RINGS.findLastIndex(r => d >= r[1]), next = RINGS[i + 1];
  return { d, tier: RINGS[i][0], note: next ? t("toNext", { n: n(next[1] - d), r: t(next[0]) }) : "" };
}

/** Draws a band as shaded quads, far ones first. turn, tilt: radians. */
function drawRing(c, [r, g, b], turn, tilt, stones) {
  const x = c.getContext("2d"), S = c.width, N = 96, R = S * .36, W = S * .055, T = S * .035, quads = [];
  x.clearRect(0, 0, S, S);
  const ct = Math.cos(turn), st = Math.sin(turn), cl = Math.cos(tilt), sl = Math.sin(tilt);
  const spin = ([a, h, d]) => { const X = a * ct + d * st, Z = d * ct - a * st; return [X, h * cl - Z * sl, h * sl + Z * cl]; };
  // The hole faces the viewer: the ring lies in the plane (a, h) and its width runs along d.
  const at = (i, rad, w) => { const q = i / N * 2 * Math.PI; return [rad * Math.cos(q), rad * Math.sin(q), w]; };
  const add = (pts, normal) => { const p = pts.map(spin), v = spin(normal); if (v[2] > 0) quads.push([p.reduce((q, k) => q + k[2], 0), p, v]); };
  for (let i = 0; i < N; i++) {
    const m = at(i + .5, 1, 0), a = R, z = R - T;
    add([at(i, a, -W), at(i + 1, a, -W), at(i + 1, a, W), at(i, a, W)], m);
    add([at(i, z, -W), at(i + 1, z, -W), at(i + 1, z, W), at(i, z, W)], [-m[0], -m[1], 0]);
    for (const w of [-W, W]) add([at(i, z, w), at(i + 1, z, w), at(i + 1, a, w), at(i, a, w)], [0, 0, w]);
  }
  quads.sort((p, q) => p[0] - q[0]);
  for (const [, p, v] of quads) {
    const len = Math.hypot(...v), nx = v[0] / len, ny = v[1] / len, nz = v[2] / len;
    const light = .28 + .5 * Math.max(0, -ny * .7 + nz * .5 - nx * .3) + .55 * Math.max(0, Math.sin(ny * 5 + nx * 3)) ** 6;  // soft light and streaks of reflection
    const col = [r, g, b].map(k => Math.min(255, k * light + 255 * Math.max(0, light - .85)));
    x.fillStyle = x.strokeStyle = `rgb(${col})`; x.lineWidth = 1;
    x.beginPath(); p.forEach(([a, h], i) => x[i ? "lineTo" : "moveTo"](S / 2 + a, S / 2 + h)); x.closePath(); x.fill(); x.stroke();
  }
  if (stones) {
    const top = spin([0, -R - S * .035, 0]), k = S * .055, X = S / 2 + top[0], Y = S / 2 + top[1];
    x.beginPath(); [[-k, -k * .3], [-k * .55, -k], [k * .55, -k], [k, -k * .3], [0, k]].forEach(([a, h], i) => x[i ? "lineTo" : "moveTo"](X + a, Y + h)); x.closePath();
    const f = x.createLinearGradient(X - k, Y - k, X + k, Y + k); f.addColorStop(0, "#fff"); f.addColorStop(.5, "#a9dcff"); f.addColorStop(1, "#e9f7ff");
    x.fillStyle = f; x.fill(); x.strokeStyle = "#ffffffcc"; x.lineWidth = S / 300; x.stroke();
    x.beginPath(); x.moveTo(X - k, Y - k * .3); x.lineTo(X + k, Y - k * .3); x.moveTo(X - k * .3, Y - k * .3); x.lineTo(X, Y + k); x.lineTo(X + k * .3, Y - k * .3); x.stroke();
  }
}

export function ringPage(onClose) {
  let turn = .6, tilt = .25, drag = null, frame, shown = null, dead = false;
  const s = layer("ours", t("ourRing"), `<div class="row"><button class="round" data-close aria-label="${t("back")}">${icon("back", "flip")}</button><b class="grow">${t("ourRing")}</b></div><div id="rb"></div>`, () => { dead = true; cancelAnimationFrame(frame); onClose?.(); });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 640; canvas.className = "ring3d"; canvas.setAttribute("aria-hidden", "true");

  const moodMap = () => {
    const id = store.partner?.id || store.me, days = one("status", id)?.days || {}, now = today();
    const cells = Array.from({ length: 35 }, (_, i) => {
      const d = addDays(now, i - 34), m = days[d], mood = MOODS.find(x => x[0] === m), name = m ? (mood ? t(m) : m) : "";
      return `<span class="${d === now ? "on" : ""}" ${m ? `style="background:${mood?.[2] || "#ffe48f"}"` : ""} role="img" aria-label="${esc(fmtDate(d, undefined, false))} ${esc(name)}" title="${esc(fmtDate(d, undefined, false))} ${esc(name)}">${esc(mood?.[1] || (m ? "🙂" : ""))}</span>`;
    }).join("");
    return `<h2>${t("moodMap", { name: esc(nameFor(id)) })}</h2><div class="glass map">${cells}</div>`;
  };
  const draw = () => {
    const since = one("meta", "couple")?.since, r = since ? ringOf(since) : { d: 0, tier: "silver", note: "" };
    shown ??= r.tier;
    const photos = all("diary").sort((a, b) => b.ts - a.ts).flatMap(d => (d.photos || []).map(p => ({ ...p, of: d.id })));
    const stats = [["book", all("diary").length, "moments"], ["image", photos.length + all("snap").length, "photosN"], ["flame", one("streak", "couple")?.count || 0, "streakN"]];
    $("#rb", s).innerHTML = `<div class="row days2"><strong>${n(r.d)}</strong><span class="grow">${t("days")}</span><button class="pillb" id="si">${icon("heart")} ${since ? fmtDate(since) : t("setSince")}</button></div>
      <div id="cv"></div><p class="mid"><span class="pillb acc">${[t(shown), shown === r.tier ? r.note : t("fromDay", { n: n(RINGS.find(x => x[0] === shown)[1]) })].filter(Boolean).join(" · ")}</span></p>
      <div class="glass three2">${stats.map(([i, v, k]) => `<div>${icon(i)}<b>${n(v)}</b><small>${t(k)}</small></div>`).join("")}</div>
      <h2>${t("wall")}</h2>${photos.length ? `<div class="grid">${photos.slice(0, 30).map(p => `<button data-of="${esc(p.of)}" data-p="${esc(p.id)}" aria-label="${t("photo")}"><img src="${esc(p.thumb)}" alt="" loading="lazy"></button>`).join("")}</div>` : `<div class="glass mid mute2">${t("wallS")}</div>`}
      ${moodMap()}
      <h2>${t("rings")}</h2><p class="mute2">${t("ringsS")}</p><div class="strip rings">${RINGS.map(([k, from, metal]) => `<button data-ring="${k}" class="glass ${k === shown ? "on" : ""}" aria-pressed="${k === shown}"><canvas width="220" height="220" data-metal="${metal}" data-stone="${k === "diamond" ? 1 : ""}"></canvas>${r.d < from ? `<em>${icon("lock")}</em>` : ""}<b>${t(k)}</b><small>${t("fromDay", { n: n(from) })}</small></button>`).join("")}</div>`;
    $("#cv", s).append(canvas);
    s.querySelectorAll("[data-metal]").forEach(c => drawRing(c, c.dataset.metal.split(",").map(Number), .7, .35, c.dataset.stone));
    $("#si", s).onclick = sinceSheet;
    paint();
  };
  const paint = () => drawRing(canvas, RINGS.find(x => x[0] === shown)[2], turn, tilt, shown === "diamond");
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const loop = () => { if (dead) return; if (!drag && !document.hidden) { turn += .008; paint(); } frame = requestAnimationFrame(loop); };
  canvas.onpointerdown = e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = e => { if (!drag) return; turn += (e.clientX - drag[0]) / 90; tilt = Math.min(1.2, Math.max(-1.2, tilt + (e.clientY - drag[1]) / 120)); drag = [e.clientX, e.clientY]; paint(); };
  canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };
  s.addEventListener("click", e => {
    const r = e.target.closest("[data-ring]"), p = e.target.closest("[data-of]");
    if (r) { shown = r.dataset.ring; const at = $(".rings", s).scrollLeft; draw(); $(".rings", s).scrollLeft = at; s.scrollTo({ top: 0, behavior: "smooth" }); }
    if (p) viewPhoto(p.dataset.of, p.dataset.p);
  });
  s.refresh = () => { shown = null; draw(); };
  draw();
  if (!still) loop();
}
