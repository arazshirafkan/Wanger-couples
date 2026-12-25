import { icon } from "./art.js";
import { CATS, EVENT_ICONS, MOODS, PICK_EMOJI } from "./data.js";
import { oldEnough, today } from "./dates.js";
import { n, t } from "./i18n.js";
import { all, answer, answers, image, inviteCode, inviteLink, mine, newId, one, put, remove, store, uploadPhoto } from "./store.js";
import { $, attempt, buzz, choice, chosen, confirmBox, copy, datePicker, esc, fmtDate, opt, pickFile, readPhoto, seg, sheet, tg, toast, toggle } from "./ui.js";
import { strip } from "./onboarding.js";
import { nameFor } from "./screens.js";
import { takePhoto } from "./camera.js";

const need = key => { toast(t(key)); return false; };
const delButton = `<button class="btn text danger" data-del>${icon("trash")} `;
const wireDelete = (s, coll, id) => { $("[data-del]", s).onclick = async () => { if (await confirmBox(t("delQ")) && await attempt(() => remove(coll, id), t("deleted"))) s.close(); }; };
const field = (label, input) => `<label class="fld">${esc(label)}${input}</label>`;

export async function invite() {
  await attempt(async () => {
    const link = inviteLink(await inviteCode()), url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(t("inviteMsg"))}`;
    if (tg()?.initData && tg().isVersionAtLeast("6.1")) tg().openTelegramLink(url);
    else if (navigator.share) await navigator.share({ text: t("inviteMsg"), url: link }).catch(e => { if (e.name !== "AbortError") return copy(link); });
    else await copy(link);
  });
}

/** The question of the day: write an answer, or read both. */
export function questionSheet() {
  const q = store.question;
  if (!q) return need("needPartner");
  if (q.mine) return pastAnswers();
  sheet(t("dq"), `<h1 class="ask">${esc(t("q" + q.q))}</h1><textarea id="an" maxlength="2000" dir="auto" aria-label="${t("dqPh")}" placeholder="${t("dqPh")}"></textarea><p class="mute small">${icon("lock")} ${t("dqHidden")}</p>`, s => {
    const text = $("#an", s).value.trim();
    return text ? attempt(() => answer(text), t("sent")) : false;
  }, t("send"));
}
export function pastAnswers() {
  attempt(async () => {
    const list = await answers();
    sheet(t("dqPast"), list.map(a => `<section class="card"><small>${fmtDate(a.day)}</small><b>${esc(t("q" + a.q))}</b><p class="pre qa" dir="auto"><small>${t("you")}</small>${esc(a.mine)}</p><p class="pre qa" dir="auto"><small>${esc(nameFor(store.partner?.id))}</small>${esc(a.theirs)}</p></section>`).join("") || `<p class="mute mid">${t("dqHidden")}</p>`, null, "", true);
  });
}

export async function miss() {
  if (!store.partner) return need("needPartner");
  const m = mine("miss"), day = today(), count = (m?.day === day ? m.count : 0) + 1;
  buzz("medium");
  await attempt(() => put("miss", store.me, { count, day, ts: Date.now() }), t("missSent", { n: n(count) }));
}

export function noteSheet() {
  sheet(t("noteTitle"), `<textarea id="nt" maxlength="300" dir="auto" placeholder="${t("notePh")}">${esc(mine("note")?.text)}</textarea>`, s => {
    const text = $("#nt", s).value.trim();
    if (text === (mine("note")?.text || "")) return true;
    return attempt(() => text ? put("note", store.me, { text, ts: Date.now() }) : remove("note", store.me), t("saved"));
  });
}

/** title, plan: what a new event starts with */
export function eventSheet(id, title = "", plan = "") {
  const e = id ? one("events", id) : null, bday = id?.startsWith("bday_"), own = !e || e.author === store.me;
  const s = sheet(e ? t("edit") : t("newEvent"), `${bday ? "" : `<input id="ti" maxlength="80" dir="auto" aria-label="${t("evTitle")}" placeholder="${t("evTitle")}" value="${esc(e?.title || title)}"><textarea id="pl" class="short" maxlength="500" dir="auto" aria-label="${t("evPlan")}" placeholder="${t("evPlan")}">${esc(e?.plan || plan)}</textarea>`}<div class="lbl">${t("date")}</div><div id="dp"></div><div class="lbl">${t("icon")}</div><div class="chips" id="ic">${EVENT_ICONS.map(i => opt(i, i, i === (e?.icon || "❤️"))).join("")}</div>${bday ? "" : toggle("yr", t("yearly"), e && e.repeat !== "none")}${bday || !own ? "" : toggle("su", `🤫 ${t("surprise")}`, e?.surprise, "", t("surpriseS"))}`, async s => {
    const title = bday ? "" : $("#ti", s).value.trim(), repeat = bday || $("#yr", s).checked ? "year" : "none", surprise = !!$("#su", s)?.checked;
    if (!bday && !title) return need("needTitle");
    if (repeat === "none" && dp.value < today() && dp.value !== e?.date) return need("pastOnce");
    return attempt(() => put("events", id || newId("e"), { title, date: dp.value, icon: chosen($("#ic", s)), repeat, cal: dp.cal, ...(!bday && { plan: $("#pl", s).value.trim() }), ...(surprise && { surprise }) }), t("saved"));
  });
  const dp = datePicker($("#dp", s), { value: e?.date || today(), from: -100, to: 20 });
  choice($("#ic", s));
  if (e) { $(".sheet", s).insertAdjacentHTML("beforeend", delButton + t("delete") + "</button>"); wireDelete(s, "events", id); }
}

const MAX_PHOTOS = 4;
export function diarySheet(id) {
  const d = id ? one("diary", id) : null, key = id || newId("d");
  let photos = (d?.photos || []).slice();  // {id, thumb, img?}: img only until it is uploaded
  const s = sheet(d ? t("edit") : t("newEntry"), `<div class="thumbs" id="th"></div><input id="ti" maxlength="100" dir="auto" aria-label="${t("entryTitle")}" placeholder="${t("entryTitle")}" value="${esc(d?.title)}"><textarea id="tx" maxlength="6000" dir="auto" aria-label="${t("entryText")}" placeholder="${t("entryText")}">${esc(d?.text)}</textarea><details><summary class="lbl">${t("date")}: <b id="dt"></b></summary><div id="dp"></div></details><div class="lbl">${t("category")}</div><div class="chips" id="cg">${CATS.map(c => opt(c[0], `${c[1]} ${t("c_" + c[0])}`, d?.cat === c[0])).join("")}</div><div class="lbl">${t("felt")}</div><div class="emojis" id="mg">${MOODS.map(m => opt(m[1], m[1], d?.mood === m[1], "em")).join("")}</div>`, async s => {
    const title = $("#ti", s).value.trim(), text = $("#tx", s).value.trim();
    if (!title || !text) return need("needBoth");
    if (dp.value > today()) return need("sinceFuture");
    return attempt(async () => {
      for (const p of photos) if (p.img) { await uploadPhoto(p.id, { img: p.img, of: key }); delete p.img; }
      await put("diary", key, { title, text, cat: chosen($("#cg", s)), mood: chosen($("#mg", s)), date: dp.value, photos: photos.map(({ id, thumb }) => ({ id, thumb })), ts: d?.ts || Date.now() });
    }, t("saved"));
  }, t(d ? "save" : "publish"));
  const show = () => { $("#dt", s).textContent = fmtDate(dp.value); };
  const dp = datePicker($("#dp", s), { value: d ? d.date || today(new Date(d.ts)) : today(), from: -70, to: 0, onChange: () => show() });
  show();
  // The wheels cannot scroll to their value while they are hidden.
  $("details", s).ontoggle = e => { if (e.target.open) dp.show(); };
  const draw = () => {
    $("#th", s).innerHTML = photos.map((p, i) => `<span><img src="${esc(p.thumb)}" alt=""><button data-rm="${i}" aria-label="${t("delete")}">${icon("x")}</button></span>`).join("") + (photos.length < MAX_PHOTOS ? `<button class="addp" data-add>${icon("image")}<small>${t("addPhotos", { a: n(photos.length), b: n(MAX_PHOTOS) })}</small></button>` : "");
  };
  draw();
  $("#th", s).onclick = async e => {
    const rm = e.target.closest("[data-rm]");
    if (rm) { photos = photos.filter((_, i) => i !== +rm.dataset.rm); return draw(); }
    if (!e.target.closest("[data-add]")) return;
    for (const f of await pickFile(false, true) || []) {
      if (photos.length >= MAX_PHOTOS) break;
      try { photos.push({ id: newId("p"), img: await readPhoto(f, 1280), thumb: await readPhoto(f, 320, { square: true, bytes: 12000 }) }); } catch { toast(t("badPhoto")); }
      draw();
    }
  };
  choice($("#cg", s), null, { optional: true }); choice($("#mg", s), null, { optional: true });
  if (d) { $(".sheet", s).insertAdjacentHTML("beforeend", delButton + t("delete") + "</button>"); wireDelete(s, "diary", id); }
}
export function viewPhoto(entry, id) {
  const p = one("diary", entry)?.photos?.find(x => x.id === id);
  if (p) full(sheet(one("diary", entry).title, `<img class="snap" src="${esc(p.thumb)}" alt="">`), "photo", id);
}
/** Replaces the thumbnail in sheet s with the full picture. */
function full(s, coll, id) {
  attempt(async () => { const img = await image(coll, id); if (/^data:image\/jpeg;base64,/.test(img || "")) $(".snap", s).src = img; else if (!store.demo) toast(t("gone")); });
}

/** Which moods or activities the picker offers. kind: "mood" | "act", list: the built-in ones. */
export function manageSheet(kind, list, done) {
  const m = one("meta", "u" + store.me) || {}, off = new Set(m.hide?.[kind] || []);
  let tab = "in";
  const s = sheet(t("manage"), `<p class="mute">${t("manageS")}</p>${seg("tb", [["in", t("builtIn")], ["own", t("customL")]], tab)}<div id="ls"></div>`, () =>
    attempt(() => put("meta", "u" + store.me, { ...strip(m), hide: { ...m.hide, [kind]: [...off] } }), t("saved")));
  const draw = () => {
    const rows = tab === "in" ? list.map(([k, e]) => [k, e, t(k)]) : all(kind).map(c => [c.name, c.emoji, c.name, c.id]);
    const part = (title, hidden) => { const x = rows.filter(q => off.has(q[0]) === hidden); return `<div class="lbl">${t(title)} · ${n(x.length)}</div><div class="acts">${x.map(([k, e, name, id]) => `<span class="act ${hidden ? "dimmed" : ""}"><button class="grow row" data-k="${esc(k)}" aria-pressed="${!hidden}"><span>${esc(e)}</span><b class="grow" dir="auto">${esc(name)}</b>${icon(hidden ? "plus" : "minus")}</button>${id ? `<button class="round sm2" data-rm="${esc(id)}" aria-label="${t("delete")} ${esc(name)}">${icon("trash")}</button>` : ""}</span>`).join("")}</div>`; };
    $("#ls", s).innerHTML = rows.length ? part("shown", false) + part("hiddenL", true) : `<p class="mute mid">${t("noMatch")}</p>`;
  };
  choice($("#tb", s), v => { tab = v; draw(); });
  $("#ls", s).onclick = async e => {
    const k = e.target.closest("[data-k]"), rm = e.target.closest("[data-rm]");
    if (k) { const v = k.dataset.k; if (!off.delete(v)) off.add(v); buzz(); draw(); }
    if (rm && await confirmBox(t("delQ")) && await attempt(() => remove(kind, rm.dataset.rm), t("deleted"))) { draw(); done(); }
  };
  draw();
}

/** kind: "mood" | "act" */
export function customSheet(kind, onDone) {
  const own = all(kind);
  const s = sheet(t(kind === "mood" ? "ownMood" : "ownAct"), `${own.length ? `<div class="chips">${own.map(c => `<button class="chip" data-rm="${esc(c.id)}" aria-label="${t("delete")} ${esc(c.name)}">${esc(c.emoji)} <span dir="auto">${esc(c.name)}</span> ${icon("x")}</button>`).join("")}</div>` : ""}${field(t("customName"), `<input id="nm" maxlength="24" dir="auto">`)}<div class="lbl">${t("pickEmoji")}</div><div class="emojis" id="em">${PICK_EMOJI.map((e, i) => opt(e, e, !i, "em")).join("")}</div>`, async s => {
    const name = $("#nm", s).value.trim(), emoji = chosen($("#em", s));
    if (!name) return need("needName");
    if (!await attempt(() => put(kind, newId("c"), { emoji, name }), t("saved"))) return false;
    onDone({ emoji, name });
  }, t("create"));
  choice($("#em", s));
  s.addEventListener("click", async e => { const b = e.target.closest("[data-rm]"); if (b && await confirmBox(t("delQ")) && await attempt(() => remove(kind, b.dataset.rm), t("deleted"))) b.remove(); });
}

export function sinceSheet() {
  const c = one("meta", "couple");
  const s = sheet(t("since"), `<p class="mute">${t("sinceS")}</p><div id="dp"></div>`, async () => {
    if (dp.value > today()) return need("sinceFuture");
    return attempt(() => put("meta", "couple", { since: dp.value, ...(c?.meet && { meet: c.meet }) }), t("saved"));
  });
  const dp = datePicker($("#dp", s), { value: c?.since || today(), from: -70, to: 0 });
}
export function profileSheet() {
  const m = one("meta", "u" + store.me) || {};
  let photo = m.photo || "", dp = null;
  const s = sheet(t("profile"), `<button class="photo mini" id="ph" aria-label="${t("changePhoto")}"><span id="pv"></span><em>${icon("camera")}</em></button>${field(t("yourName"), `<input id="nm" maxlength="40" dir="auto" value="${esc(m.name)}">`)}${field(t("nick"), `<input id="nk" maxlength="40" dir="auto" value="${esc(m.nick)}">`)}<div class="lbl">${t("gender")}</div><div class="three" id="gd">${["male", "female", "otherG"].map(g => opt(g, t(g), m.gender === g, "tile")).join("")}</div>${store.email ? `<label class="fld">${t("email")}<span class="inp">${icon("lock")}<input readonly dir="ltr" value="${esc(store.email)}"></span></label>` : ""}<div class="lbl">${t("birthday")}</div><div id="dp"></div>`, async s => {
    const name = $("#nm", s).value.trim(), bday = dp.value;
    if (!name) return need("needName");
    if (!oldEnough(bday)) return need("tooYoung");
    return attempt(async () => {
      await put("meta", "u" + store.me, { ...strip(m), name, nick: $("#nk", s).value.trim(), gender: chosen($("#gd", s)), bday, photo });
      if (bday && bday !== m.bday) await put("events", "bday_" + store.me, { title: "", date: bday, icon: "🎂", repeat: "year", cal: dp.cal });
    }, t("saved"));
  });
  choice($("#gd", s), null, { optional: true });
  dp = datePicker($("#dp", s), { value: m.bday });
  const show = () => { $("#pv", s).innerHTML = photo ? `<img src="${esc(photo)}" alt="">` : esc([...(m.name || "?")][0]); };
  show();
  $("#ph", s).onclick = async () => { const f = await pickFile(); if (!f) return; try { photo = await readPhoto(f, 256, { square: true, bytes: 60000 }); show(); } catch { toast(t("badPhoto")); } };
}

export async function snapSheet() {
  if (!store.partner) return need("needPartner");
  const f = await takePhoto();
  if (!f) return;
  let img, thumb;
  try { img = await readPhoto(f, 1280); thumb = await readPhoto(f, 144, { square: true, bytes: 12000 }); } catch { return toast(t("badPhoto")); }
  sheet(t("snaps"), `<img class="snap" src="${img}" alt=""><input id="cp" maxlength="200" dir="auto" aria-label="${t("snapPh")}" placeholder="${t("snapPh")}">`,
    s => attempt(() => put("snap", newId("s"), { img, thumb, text: $("#cp", s).value.trim(), ts: Date.now() }), t("sent")), t("send"));
}
export function viewSnap(id) {
  const p = one("snap", id);
  if (!p) return;
  const s = sheet(t("snaps"), `<img class="snap" src="${esc(p.thumb)}" alt=""><p dir="auto">${esc(p.text)}</p><small>${fmtDate(today(new Date(p.ts)))}</small>${p.author === store.me ? delButton + t("delete") + "</button>" : ""}`);
  if (p.author === store.me) wireDelete(s, "snap", id);
  full(s, "snap", id);
}
export function archiveSheet() {
  const list = all("snap").sort((a, b) => b.ts - a.ts);
  const s = sheet(t("archive"), list.length ? `<div class="grid">${list.map(x => `<button data-snap="${esc(x.id)}" aria-label="${fmtDate(today(new Date(x.ts)))}"><img src="${esc(x.thumb)}" alt=""></button>`).join("")}</div>` : `<p class="mute mid">${t("noSnaps")}</p>`);
  s.addEventListener("click", e => { const b = e.target.closest("[data-snap]"); if (b) { s.close(); viewSnap(b.dataset.snap); } });
}
