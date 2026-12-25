// The chat of the two. It asks the server for changes every few seconds while it is open.
import { art, icon } from "./art.js";
import { today } from "./dates.js";
import { n, prefs, t } from "./i18n.js";
import { avatar, nameFor } from "./screens.js";
import { chat, image, newId, send, store, unsend } from "./store.js";
import { $, $$, attempt, buzz, confirmBox, copy, errorText, esc, fmtDate, layer, pickFile, readPhoto, sheet, toast } from "./ui.js";

const POLL_MS = 3000, MAX_SECS = 120, PAGE = 40;
let isOpen = false;
export const chatOpen = () => isOpen;

const clock = ts => { const d = new Date(ts); return n(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`); };
const length = s => n(`${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
const dayOf = ts => today(new Date(ts));
const safeThumb = u => /^data:image\/jpeg;base64,/.test(u || "") ? esc(u) : "";

/** A data URL as an object URL: media elements may not load data URLs under the page's security policy. */
function objectUrl(data) {
  const [head, body] = data.split(","), raw = atob(body);
  return URL.createObjectURL(new Blob([Uint8Array.from(raw, c => c.charCodeAt(0))], { type: head.slice(5).replace(/;base64$/, "") }));
}
const dataUrl = blob => new Promise((r, j) => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = j; f.readAsDataURL(blob); });

export function openChat(onClose) {
  if (!store.partner) return toast(t("needPartner"));
  if (isOpen) return;
  isOpen = true;
  const p = store.partner.id, msgs = new Map();  // key → message; my own appear before the server has them
  let since = 0, read = 0, seen = store.seen, more = false, timer, dead = false, rec = null, playing = null, loadingOld = false;
  const s = layer("chat", t("chat"), `<header class="row"><button class="round" data-close aria-label="${t("back")}">${icon("back", "flip")}</button><div class="grow"><b><bdi>${esc(nameFor(p))}</bdi></b><small id="ls"></small></div>${avatar(p, 42)}</header>
    <div class="msgs" id="ms" role="log" aria-live="polite" tabindex="0"><div class="center2"><div class="spin"></div></div></div>
    <form class="row" id="fm"><button type="button" class="round" id="at" aria-label="${t("photo")}">${icon("clip")}</button><textarea id="tx" rows="1" maxlength="4000" dir="auto" placeholder="${t("msgPh")}" aria-label="${t("msgPh")}"></textarea><button type="button" class="round go2" id="go" aria-label="${t("record")}">${icon("mic")}</button></form>`,
  () => { dead = true; isOpen = false; clearTimeout(timer); rec?.cancel(); playing?.pause(); document.removeEventListener("visibilitychange", poll); vv?.removeEventListener("resize", fit); vv?.removeEventListener("scroll", fit); store.unread = 0; onClose?.(); });
  const list = $("#ms", s), tx = $("#tx", s), go = $("#go", s), vv = window.visualViewport;

  // With the keyboard open, the layer takes only the part of the screen that is left.
  const fit = () => { s.style.height = vv.height + "px"; s.style.top = vv.offsetTop + "px"; };
  vv?.addEventListener("resize", fit); vv?.addEventListener("scroll", fit);

  const sorted = () => [...msgs.values()].sort((a, b) => (a.id || 1e15) - (b.id || 1e15) || a.ts - b.ts);
  const bubble = m => {
    const own = m.author === store.me, body = m.kind === "photo" ? `<img src="${safeThumb(m.thumb)}" alt="${t("photo")}">${m.text ? `<span class="pre" dir="auto">${esc(m.text)}</span>` : ""}`
      : m.kind === "voice" ? `<span class="voice">${icon("play")}<i></i><span>${length(m.secs || 0)}</span></span>` : `<span class="pre" dir="auto">${esc(m.text)}</span>`;
    const state = !own ? "" : m.failed ? `<em class="bad">${t("notSent")}</em>` : !m.id ? icon("clock") : icon(m.id <= read ? "checks" : "check", m.id <= read ? "seen" : "");
    return `<button class="msg ${own ? "own2" : ""} is-${m.kind}" data-k="${esc(m.key)}">${m.kind === "voice" ? `<span class="sr">${t("voice")}</span>` : ""}${body}<small>${clock(m.ts)} ${state}</small></button>`;
  };
  const draw = down => {
    const end = down || list.scrollHeight - list.scrollTop - list.clientHeight < 80, from = list.scrollHeight - list.scrollTop;
    let day = "";
    list.innerHTML = (more ? `<button class="link mid" id="old">↑</button>` : "") + (sorted().map(m => {
      const d = dayOf(m.ts), head = d === day ? "" : `<p class="daysep">${d === today() ? t("todayD") : fmtDate(d)}</p>`;
      day = d;
      return head + bubble(m);
    }).join("") || `<div class="center2">${art.empty()}<p>${t("chatEmpty")}</p></div>`);
    list.scrollTop = end ? list.scrollHeight : list.scrollHeight - from;
    const online = seen && Date.now() - seen < 60000;
    $("#ls", s).textContent = !seen ? "" : online ? t("online") : t("lastSeen", { t: dayOf(seen) === today() ? clock(seen) : fmtDate(dayOf(seen), undefined, false) });
  };
  const take = r => {
    for (const m of r.msgs) if (m.del) msgs.delete(m.key + m.author); else msgs.set(m.key + m.author, m);
    read = r.read || 0; seen = r.seen;
  };
  const poll = async () => {
    clearTimeout(timer);
    if (dead) return;
    if (!document.hidden) try {
      const first = !since, r = await chat({ p_since: since, p_read: true }), before = JSON.stringify([read, Math.floor((seen || 0) / 60000)]);
      if (dead) return;
      const fresh = r.msgs.some(m => { const o = msgs.get(m.key + m.author); return m.del ? o : !o?.id; });
      const theirs = !first && r.msgs.some(m => !m.del && m.author !== store.me && !msgs.has(m.key + m.author));
      take(r); since = r.now;
      if (first) more = r.msgs.length >= PAGE;
      if (first || fresh || before !== JSON.stringify([read, Math.floor((seen || 0) / 60000)])) draw(first);
      if (theirs) buzz();
    } catch (e) { if (!since) { list.innerHTML = `<div class="center2"><p>${errorText(e)}</p></div>`; } }
    timer = setTimeout(poll, POLL_MS);
  };
  const older = async () => {
    const first = sorted().find(m => m.id);
    if (!more || loadingOld || !first) return;
    loadingOld = true;
    try { const r = await chat({ p_before: first.id }); r.msgs.forEach(m => msgs.set(m.key + m.author, m)); more = r.msgs.length >= PAGE; draw(); }
    catch (e) { toast(errorText(e)); }
    loadingOld = false;
  };
  list.addEventListener("scroll", () => { if (list.scrollTop < 60 && since) older(); });

  const deliver = async m => {
    const k = m.key + store.me;
    m.failed = false; msgs.set(k, m); draw(true);
    try {
      const r = await send({ p_key: m.key, p_kind: m.kind, p_text: m.text, p_thumb: m.thumb || null, p_media: m.media || null, p_secs: m.secs ?? null });
      Object.assign(m, r); delete m.media;
      if (msgs.has(k)) msgs.set(k, m);
    } catch (e) { m.failed = true; toast(errorText(e)); }
    draw();
  };
  const post = o => deliver({ key: newId("m"), author: store.me, ts: Date.now(), text: "", ...o });

  const look = () => {
    const text = tx.value.trim();
    go.innerHTML = icon(text || rec ? "send" : "mic", "flip"); go.setAttribute("aria-label", t(text || rec ? "send" : "record"));
    tx.style.height = "auto"; tx.style.height = Math.min(130, tx.scrollHeight) + "px";
  };
  tx.oninput = look;
  tx.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer:fine)").matches) { e.preventDefault(); go.click(); } };
  $("#fm", s).onsubmit = e => e.preventDefault();
  go.onmousedown = e => e.preventDefault();  // keeps the keyboard open
  go.onclick = () => {
    if (rec) return rec.stop();
    const text = tx.value.trim();
    if (!text) return record();
    tx.value = ""; look(); post({ kind: "text", text });
  };
  $("#at", s).onclick = async () => {
    if (rec) return rec.cancel();
    const f = await pickFile();
    if (!f) return;
    let media, thumb;
    try { media = await readPhoto(f, 1280); thumb = await readPhoto(f, 320, { bytes: 20000 }); } catch { return toast(t("badPhoto")); }
    sheet(t("photo"), `<img class="snap" src="${media}" alt=""><input id="cp" maxlength="500" dir="auto" aria-label="${t("snapPh")}" placeholder="${t("snapPh")}">`, x => { post({ kind: "photo", media, thumb, text: $("#cp", x).value.trim() }); }, t("send"));
  };

  async function record() {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast(t("micNo")); }
    const type = ["audio/mp4", "audio/webm;codecs=opus", "audio/ogg;codecs=opus"].find(x => window.MediaRecorder?.isTypeSupported(x));
    const off = () => stream.getTracks().forEach(x => x.stop());
    if (dead || !type) { off(); return dead || toast(t("micNo")); }
    const r = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32000 }), parts = [], t0 = Date.now();
    let keep = false;
    const secs = () => Math.min(MAX_SECS, (Date.now() - t0) / 1000);
    const finish = k => { keep = k; if (r.state !== "inactive") r.stop(); };
    r.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    r.onstop = async () => {
      clearInterval(tick); off(); rec = null;
      const long = secs();
      if (!dead) { tx.disabled = false; tx.value = draft; tx.placeholder = t("msgPh"); s.classList.remove("rec"); $("#at", s).innerHTML = icon("clip"); $("#at", s).setAttribute("aria-label", t("photo")); look(); }
      if (keep && long >= .7) post({ kind: "voice", media: await dataUrl(new Blob(parts, { type: type.split(";")[0] })), secs: Math.round(long) });
    };
    const draft = tx.value, show = () => { tx.placeholder = "● " + length(secs()); if (secs() >= MAX_SECS) finish(true); }, tick = setInterval(show, 250);
    rec = { stop: () => finish(true), cancel: () => finish(false) };
    tx.value = ""; tx.disabled = true; s.classList.add("rec"); $("#at", s).innerHTML = icon("trash"); $("#at", s).setAttribute("aria-label", t("delete"));
    r.start(1000); show(); look(); buzz();
  }

  async function play(m, b) {
    if (playing) { const same = playing.key === m.key; playing.pause(); if (same) return; }
    await attempt(async () => {
      m.url ||= objectUrl(m.media || await image("chat", String(m.id)));
      const a = new Audio(m.url), find = () => $(`[data-k="${CSS.escape(m.key)}"]`, s) || b;  // the list may be redrawn meanwhile
      a.key = m.key; playing = a;
      const paint = () => { const x = $(".voice", find()); if (!x) return; x.style.setProperty("--p", a.ended || a.paused ? 0 : a.currentTime / (m.secs || a.duration || 1)); $(".ic", x).outerHTML = icon(a.paused ? "play" : "stop"); };
      a.ontimeupdate = a.onplay = paint;
      a.onpause = a.onended = () => { if (playing === a) playing = null; paint(); };
      await a.play();
    });
  }
  const menu = m => {
    const own = m.author === store.me;
    if (!own && !m.text) return;
    const x = sheet(t("chat"), `${m.text ? `<p class="pre quote" dir="auto">${esc(m.text)}</p><button class="btn line" id="cy">${t("copyT")}</button>` : ""}${own ? `<button class="btn text danger" id="dl">${icon("trash")} ${t("delete")}</button>` : ""}`);
    if (m.text) $("#cy", x).onclick = () => { copy(m.text); x.close(); };
    if (own) $("#dl", x).onclick = async () => {
      if (!await confirmBox(t("delQ")) || !await attempt(() => unsend(m.id), t("deleted"))) return;
      msgs.delete(m.key + m.author); x.close(); draw();
    };
  };
  list.addEventListener("click", e => {
    if (e.target.closest("#old")) return older();
    const b = e.target.closest("[data-k]"), m = b && sorted().find(x => x.key === b.dataset.k);
    if (!m) return;
    if (m.failed) return deliver(m);
    if (!m.id) return;
    if (m.kind === "voice" && !e.target.closest("small")) return play(m, b);
    if (m.kind === "photo" && e.target.tagName === "IMG") {
      const x = sheet(t("photo"), `<img class="snap" src="${safeThumb(m.thumb)}" alt=""><p class="pre" dir="auto">${esc(m.text)}</p>${m.author === store.me ? `<button class="btn text danger" id="mm">${icon("trash")} ${t("delete")}</button>` : ""}`);
      if (m.author === store.me) $("#mm", x).onclick = () => { x.close(); menu(m); };
      return attempt(async () => { const u = await image("chat", String(m.id)); if (safeThumb(u)) $(".snap", x).src = u; });
    }
    menu(m);
  });
  document.addEventListener("visibilitychange", poll);
  store.unread = 0;
  poll();
}
