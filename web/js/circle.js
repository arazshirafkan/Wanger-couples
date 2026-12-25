// The women's circles: topic rooms in one's language, small circles by code, posts and replies under a made-up name.
import { icon } from "./art.js";
import { n, prefs, t } from "./i18n.js";
import { circle, mine, one, store } from "./store.js";
import { $, attempt, buzz, choice, chosen, confirmBox, copy, esc, opt, sheet, toast } from "./ui.js";
import { ago } from "./screens.js";

const ROOMS = { pain: ["🌡️", "r_pain"], irregular: ["📆", "r_irregular"], mood: ["🌧️", "r_mood"], pcos: ["🎗️", "r_pcos"], products: ["🩸", "r_products"], care: ["🧘", "r_care"], love: ["💞", "r_love"], ask: ["💬", "r_ask"] };
const FACES = ["🌙", "🌊", "🌿", "🌸", "🦋", "🐚", "🍓", "☁️", "🦊", "🐱", "🌻", "⭐"];
const REASONS = [["abuse", "p_abuse"], ["sexual", "p_sexual"], ["medical", "p_medical"], ["harm", "p_harm"], ["spam", "p_spam"], ["other", "rOther"]];

/** The server checks the same. */
export const circleOpen = () => store.circle && (one("meta", "u" + store.me)?.gender === "female" || !!mine("cycle"));
export const circleCard = () => `<button class="card row circ" data-do="circle"><span class="evi">🌸</span><span class="grow"><b>${t("circleT")}</b><small>${t("circleS")}</small></span></button>`;

/** Rules and the made-up name. */
function nameSheet(me, done) {
  const s = sheet(t(me ? "nickT" : "circleT"), `${me ? "" : `<p class="pre">${esc(t("rulesText"))}</p>`}<label class="fld">${t("nickT")}<input id="nk" maxlength="20" autocomplete="off" dir="auto" value="${esc(me?.handle)}"></label><p class="mute small">${t("nickS")}</p><div class="emojis" id="fc">${FACES.map((f, i) => opt(f, f, me ? f === me.face : !i, "em")).join("")}</div>`, async () => {
    if (!await attempt(() => circle("circle_name", { p_handle: $("#nk", s).value, p_face: chosen($("#fc", s)) || FACES[0] }))) return false;
    done();
  }, t(me ? "save" : "agree"));
  choice($("#fc", s));
}

export async function circlePage() {
  let d;
  if (!await attempt(async () => { d = await circle("circles", { p_lang: prefs.lang }); })) return;
  if (!d.me) return nameSheet(null, circlePage);
  const s = sheet(t("circleT"), `<div id="ci"></div>`, null, "", true);
  const draw = () => {
    $("#ci", s).innerHTML = `<div class="card row"><span class="evi">${esc(d.me.face)}</span><span class="grow"><b dir="auto">${esc(d.me.handle)}</b><small>${t("circleS")}</small></span><button class="link" data-a="name">${t("edit")}</button></div>
      <h3>${t("rooms")}</h3><div class="group">${d.rooms.map(r => `<button class="item" data-c="${r.id}"><i class="emo">${ROOMS[r.topic][0]}</i><span>${t(ROOMS[r.topic][1])}</span><small>${t("postsN", { n: n(r.posts) })}</small></button>`).join("")}</div>
      <h3>${t("myCircles")}</h3>${d.own.length ? `<div class="group">${d.own.map(c => `<button class="item" data-c="${c.id}"><i class="emo">🔒</i><span dir="auto">${esc(c.name)}</span><small>${t("membersN", { n: n(c.members) })}</small></button>`).join("")}</div>` : `<p class="mute">${t("circleP")}</p>`}
      <button class="btn" data-a="new">${icon("plus")} ${t("newCircle")}</button><button class="btn line" data-a="join">${icon("key")} ${t("join")}</button>${d.me.blocked ? `<button class="btn text" data-a="unblock">${t("unblock", { n: n(d.me.blocked) })}</button>` : ""}`;
  };
  const reload = () => attempt(async () => { d = await circle("circles", { p_lang: prefs.lang }); draw(); });
  s.addEventListener("click", e => {
    const b = e.target.closest("[data-c],[data-a]"), a = b?.dataset.a;
    if (!b) return;
    if (a === "name") nameSheet(d.me, reload);
    else if (a === "unblock") attempt(() => circle("unblock")).then(reload);
    else if (a === "new") sheet(t("newCircle"), `<label class="fld">${t("customName")}<input id="cn" maxlength="40" dir="auto"></label><label class="fld">${t("circleAbout")}<textarea id="ca" class="short" maxlength="200" dir="auto"></textarea></label><p class="mute small">${icon("lock")} ${t("circleP")}</p>`, async x => {
      const name = $("#cn", x).value.trim();
      if (!name) { toast(t("needName")); return false; }
      if (!await attempt(() => circle("circle_new", { p_name: name, p_about: $("#ca", x).value.trim() }))) return false;
      reload();
    }, t("create"));
    else if (a === "join") sheet(t("join"), `<input id="jc" class="code" dir="ltr" maxlength="20" autocapitalize="characters" autocomplete="off" aria-label="${t("invCode")}" placeholder="${t("invCode")}">`, async x => {
      let id;
      if (!await attempt(async () => { id = await circle("circle_join", { p_code: $("#jc", x).value.replace(/[^a-z0-9]/gi, "") }); })) return false;
      if (!id) { toast(t("joinBad")); return false; }
      reload();
    }, t("join"));
    else {
      const id = +b.dataset.c, room = d.rooms.find(r => r.id === id), own = d.own.find(c => c.id === id);
      postsPage(id, room ? t(ROOMS[room.topic][1]) : own.name, own, reload);
    }
  });
  draw();
}

const postHtml = (p, open) => `<article class="card post" data-p="${p.id}"><div class="row"><span class="evi">${esc(p.face)}</span><span class="grow"><b dir="auto">${esc(p.handle)}</b><small>${ago(p.ts)}${p.mine ? " · " + t("you") : ""}</small></span><button class="round" data-more aria-label="${t("edit")}">${icon("dots")}</button></div>${p.hidden ? `<p class="hint">${t("inReview")}</p>` : ""}<p class="pre" dir="auto">${esc(p.text)}</p>
  <div class="row acts2"><button class="pillh${p.hearted ? " on" : ""}" data-hug aria-pressed="${p.hearted}" aria-label="${t("hugs")}">🤗 ${n(p.hearts)}</button>${open ? "" : `<button class="link" data-open>${t("repliesN", { n: n(p.replies) })}</button>`}</div></article>`;

/** The posts of a circle, or with parent one post and its replies. */
function postsPage(id, title, own, done, parent) {
  const s = sheet(title, `${own && !parent ? `<div class="card"><p dir="auto">${esc(own.about)}</p><small>${t("membersN", { n: n(own.members) })}</small><button class="btn line" data-a="code">${icon("copy")} ${t("invCode")}: <bdi>${esc(own.code)}</bdi></button><button class="btn text danger" data-a="leave">${t(own.owner ? "closeC" : "leaveC")}</button></div>` : ""}<div id="up"></div><div class="compose"><textarea id="tx" class="short" maxlength="2000" dir="auto" aria-label="${t(parent ? "replyPh" : "postPh")}" placeholder="${t(parent ? "replyPh" : "postPh")}"></textarea><button class="round go2" id="go" aria-label="${t("send")}">${icon("send", "flip")}</button></div><div id="ps"><div class="spin mid"></div></div><button class="btn text" id="mr" hidden>${t("loadMore")}</button>`, null, "", true);
  let list = [];
  const get = before => circle("posts", { p_circle: id, p_parent: parent?.id ?? null, p_before: before ?? null });
  const draw = () => {
    if (parent) $("#up", s).innerHTML = postHtml(parent, true);
    $("#ps", s).innerHTML = list.map(p => postHtml(p, !!parent)).join("") || (parent ? "" : `<p class="mute mid">${t("noPosts")}</p>`);
  };
  const reload = async () => { if (!await attempt(async () => { list = await get(); })) return s.close(); draw(); $("#mr", s).hidden = !!parent || list.length < 20; };
  if (parent) { const close = s.close; s.close = () => { close(); done(); }; }
  s.addEventListener("click", async e => {
    const b = e.target.closest("button"), p = b && [parent, ...list].find(x => x && x.id === +b.closest("[data-p]")?.dataset.p);
    if (!b) return;
    if (b.dataset.a === "code") copy(own.code);
    else if (b.dataset.a === "leave") { if (await confirmBox(t(own.owner ? "delQ" : "leaveC") + (own.owner ? "" : "?")) && await attempt(() => circle("circle_leave", { p_circle: id }))) { s.close(); done(); } }
    else if (b.id === "mr") attempt(async () => { const more = await get(list.at(-1).id); list = [...list, ...more]; draw(); b.hidden = more.length < 20; });
    else if (b.id === "go") {
      const text = $("#tx", s).value.trim();
      if (!text) return $("#tx", s).focus();
      b.disabled = true;
      if (await attempt(() => circle("post", { p_circle: id, p_text: text, p_parent: parent?.id ?? null }), t("sent"))) { $("#tx", s).value = ""; await reload(); }
      b.disabled = false;
    } else if (p && "hug" in b.dataset) { b.disabled = true; await attempt(async () => { const on = await circle("heart", { p_post: p.id }); if (on !== p.hearted) { p.hearted = on; p.hearts += on ? 1 : -1; } buzz(); }); draw(); }
    else if (p && "open" in b.dataset) postsPage(id, title, own, reload, p);
    else if (p && "more" in b.dataset) menu(p, own, () => p === parent ? s.close() : reload());
  });
  reload();
}

function menu(p, own, done) {
  const act = (name, label, danger) => `<button class="btn text${danger ? " danger" : ""}" data-m="${name}">${label}</button>`;
  const s = sheet(p.handle, `${p.mine ? "" : act("report", t("report")) + act("block", t("block"))}${own?.owner && !p.mine ? act("kick", t("kick"), true) : ""}${p.mine || own?.owner ? act("del", t("delete"), true) : ""}`);
  s.addEventListener("click", async e => {
    const m = e.target.closest("[data-m]")?.dataset.m;
    if (!m) return;
    if (m === "report") {
      s.close();
      const r = sheet(t("reportQ"), `<div class="list" id="rs">${REASONS.map(([k, key]) => opt(k, t(key), false, "tile")).join("")}</div>`, () => {
        const why = chosen($("#rs", r));
        return why ? attempt(() => circle("report", { p_post: p.id, p_reason: why }), t("reported")) : false;
      }, t("report"));
      return choice($("#rs", r));
    }
    if (m !== "block" && !await confirmBox(t("delQ"))) return;
    const ok = await attempt(() => m === "del" ? circle("post_delete", { p_post: p.id }) : circle("block", { p_post: p.id, p_kick: m === "kick" }), m === "block" ? t("blockedT") : t("deleted"));
    if (ok) { s.close(); done(); }
  });
}
