import { icon } from "./art.js";
import { CATS, EVENT_ICONS, MOODS, PICK_EMOJI } from "./data.js";
import { daysBetween, today } from "./dates.js";
import { n, nameOf, prefs, t } from "./i18n.js";
import { inviteLink, leave, mine, newId, one, put, remove, snapImage, store } from "./store.js";
import { $, applyPrefs, attempt, buzz, choice, chosen, confirmBox, datePicker, esc, opt, pickFile, readPhoto, seg, sheet, tg, toast, toggle } from "./ui.js";
import { privacySheet, strip } from "./onboarding.js";

const need = key => { toast(t(key)); return false; };
const delButton = `<button class="btn text danger" data-del>${icon("trash")} `;
const wireDelete = (s, coll, id) => { $("[data-del]", s).onclick = async () => { if (await confirmBox(t("delQ")) && await attempt(() => remove(coll, id), t("deleted"))) s.close(); }; };
const field = (label, input) => `<label class="fld">${esc(label)}${input}</label>`;

export async function invite() {
  await attempt(async () => {
    const link = await inviteLink(), url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(t("inviteMsg"))}`;
    if (tg()?.initData && tg().isVersionAtLeast("6.1")) tg().openTelegramLink(url);
    else { await navigator.clipboard.writeText(link); toast(t("copied")); }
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

export function eventSheet(id) {
  const e = id ? one("events", id) : null, bday = id?.startsWith("bday_");
  const s = sheet(e ? t("edit") : t("newEvent"), `${bday ? "" : `<input id="ti" maxlength="80" dir="auto" aria-label="${t("evTitle")}" placeholder="${t("evTitle")}" value="${esc(e?.title)}">`}<div id="dp"></div>${bday ? "" : toggle("yr", t("yearly"), e && e.repeat !== "none")}<div class="chips" id="ic">${EVENT_ICONS.map(i => opt(i, i, i === (e?.icon || "❤️"))).join("")}</div>`, async s => {
    const title = bday ? "" : $("#ti", s).value.trim(), repeat = bday || $("#yr", s).checked ? "year" : "none";
    if (!bday && !title) return need("needTitle");
    if (repeat === "none" && dp.value < today()) return need("pastOnce");
    return attempt(() => put("events", id || newId("e"), { title, date: dp.value, icon: chosen($("#ic", s)), repeat, cal: dp.cal }), t("saved"));
  });
  const dp = datePicker($("#dp", s), { value: e?.date || today(), from: -100, to: 20 });
  choice($("#ic", s));
  if (e) { $(".sheet", s).insertAdjacentHTML("beforeend", delButton + t("delete") + "</button>"); wireDelete(s, "events", id); }
}

export function diarySheet(id) {
  const d = id ? one("diary", id) : null;
  const s = sheet(d ? t("edit") : t("newEntry"), `<input id="ti" maxlength="100" dir="auto" aria-label="${t("entryTitle")}" placeholder="${t("entryTitle")}" value="${esc(d?.title)}"><textarea id="tx" maxlength="6000" dir="auto" aria-label="${t("entryText")}" placeholder="${t("entryText")}">${esc(d?.text)}</textarea><div class="lbl">${t("category")}</div><div class="chips" id="cg">${CATS.map(c => opt(c[0], `${c[1]} ${esc(nameOf(c))}`, d?.cat === c[0])).join("")}</div><div class="lbl">${t("felt")}</div><div class="emojis" id="mg">${MOODS.slice(0, 18).map(m => opt(m[1], m[1], d?.mood === m[1], "em")).join("")}</div>`, async s => {
    const title = $("#ti", s).value.trim(), text = $("#tx", s).value.trim();
    if (!title || !text) return need("needBoth");
    return attempt(() => put("diary", id || newId("d"), { title, text, cat: chosen($("#cg", s)), mood: chosen($("#mg", s)), ts: d?.ts || Date.now() }), t("saved"));
  }, t(d ? "save" : "publish"));
  choice($("#cg", s), null, { optional: true }); choice($("#mg", s), null, { optional: true });
  if (d) { $(".sheet", s).insertAdjacentHTML("beforeend", delButton + t("delete") + "</button>"); wireDelete(s, "diary", id); }
}

/** kind: "mood" | "act" */
export function customSheet(kind, onDone) {
  const s = sheet(t(kind === "mood" ? "ownMood" : "ownAct"), `${field(t("customName"), `<input id="nm" maxlength="24" dir="auto">`)}<div class="lbl">${t("pickEmoji")}</div><div class="emojis" id="em">${PICK_EMOJI.map((e, i) => opt(e, e, !i, "em")).join("")}</div>`, async s => {
    const name = $("#nm", s).value.trim(), emoji = chosen($("#em", s));
    if (!name) return need("needName");
    if (!await attempt(() => put(kind, newId("c"), { emoji, name }), t("saved"))) return false;
    onDone({ emoji, name });
  }, t("create"));
  choice($("#em", s));
}

export function cycleSheet(onClose) {
  const c = mine("cycle");
  const s = sheet(t("cycleT"), `<div class="lbl">${t("cycleStart")}</div><div id="dp"></div>${field(t("cycleLen"), `<input id="ln" type="number" inputmode="numeric" min="21" max="45" value="${c?.len || 28}">`)}${toggle("sh", t("shareCycle"), c?.share === true)}<p class="mute small">${t("estimate")}</p>`, async s => {
    const len = Math.min(45, Math.max(21, Math.round(+$("#ln", s).value) || 28));
    if (dp.value > today()) return need("sinceFuture");
    return attempt(() => put("cycle", store.me, { start: dp.value, len, share: $("#sh", s).checked }), t("saved"));
  });
  const dp = datePicker($("#dp", s), { value: c?.start || today(), from: -1, to: 0 });
  if (c) { $(".sheet", s).insertAdjacentHTML("beforeend", delButton + t("stopCycle") + "</button>"); wireDelete(s, "cycle", store.me); }
  if (onClose) { const close = s.close; s.close = () => { close(); onClose(); }; }
}

export function sinceSheet() {
  const c = one("meta", "couple");
  const s = sheet(t("since"), `<p class="mute">${t("sinceS")}</p><div id="dp"></div>`, async () => {
    if (dp.value > today()) return need("sinceFuture");
    return attempt(() => put("meta", "couple", { since: dp.value }), t("saved"));
  });
  const dp = datePicker($("#dp", s), { value: c?.since || today(), from: -70, to: 0 });
}
export function ringOf(since) {
  const d = Math.max(0, daysBetween(since, today()));
  const [tier, next, goal] = d >= 365 ? ["gold"] : d >= 150 ? ["rose", "gold", 365] : ["silver", "rose", 150];
  return { d, tier, note: next ? t("toNext", { n: n(goal - d), r: t(next) }) : "" };
}

export function profileSheet() {
  const m = one("meta", "u" + store.me) || {};
  let photo = m.photo || "", dp = null;
  const s = sheet(t("profile"), `<button class="photo mini" id="ph" aria-label="${t("changePhoto")}"><span id="pv"></span><em>${icon("camera")}</em></button>${field(t("yourName"), `<input id="nm" maxlength="40" dir="auto" value="${esc(m.name)}">`)}${field(t("nick"), `<input id="nk" maxlength="40" dir="auto" value="${esc(m.nick)}">`)}<div class="lbl">${t("birthday")}</div><div id="dp"></div>`, async s => {
    const name = $("#nm", s).value.trim(), bday = dp.value;
    if (!name) return need("needName");
    if (bday > today()) return need("sinceFuture");
    return attempt(async () => {
      await put("meta", "u" + store.me, { ...strip(m), name, nick: $("#nk", s).value.trim(), bday, photo });
      if (bday && bday !== m.bday) await put("events", "bday_" + store.me, { title: "", date: bday, icon: "🎂", repeat: "year", cal: dp.cal });
    }, t("saved"));
  });
  dp = datePicker($("#dp", s), { value: m.bday });
  const show = () => { $("#pv", s).innerHTML = photo ? `<img src="${esc(photo)}" alt="">` : esc([...(m.name || "?")][0]); };
  show();
  $("#ph", s).onclick = async () => { const f = await pickFile(); if (!f) return; try { photo = await readPhoto(f, 256, { square: true, bytes: 60000 }); show(); } catch { toast(t("badPhoto")); } };
}

export function settingsSheet(refresh) {
  const s = sheet(t("settings"), `<div class="list"><button class="tile" data-go="profile">${icon("user")}${t("profile")}</button><button class="tile" data-go="since">${icon("ring")}${t("since")}</button><button class="tile" data-go="cycle">${icon("drop")}${t("cycleT")}</button></div>
    <div class="lbl">${t("lang")}</div>${seg("lg", [["fa", "فارسی"], ["en", "English"]], prefs.lang)}<div class="lbl">${t("calendar")}</div>${seg("cl", [["g", t("greg")], ["j", t("jal")]], prefs.calendar)}<div class="lbl">${t("theme")}</div>${seg("th", [["", t("system")], ["light", t("light")], ["dark", t("dark")]], prefs.theme)}
    <div class="list"><button class="tile" data-go="add">${icon("plus")}${t("addHome")}</button><button class="tile" data-go="privacy">${icon("shield")}${t("privacy")}</button><button class="tile danger" data-go="leave">${icon("trash")}${t("leave")}</button></div>`);
  choice($("#lg", s), v => { prefs.set("lang", v); applyPrefs(); refresh(); s.close(); settingsSheet(refresh); });
  choice($("#cl", s), v => { prefs.set("cal", v); refresh(); });
  choice($("#th", s), v => { prefs.set("theme", v); applyPrefs(); });
  const go = {
    profile: () => { s.close(); profileSheet(); }, since: () => { s.close(); sinceSheet(); }, cycle: () => { s.close(); cycleSheet(); }, privacy: privacySheet,
    add: () => tg()?.initData && tg().isVersionAtLeast("8.0") ? tg().addToHomeScreen() : toast(t("cantHome")),
    leave: async () => { if (await confirmBox(t("leaveQ")) && await attempt(leave)) location.reload(); },
  };
  s.addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b) go[b.dataset.go](); });
}

export async function snapSheet() {
  if (!store.partner) return need("needPartner");
  const f = await pickFile(true);
  if (!f) return;
  let img, thumb;
  try { img = await readPhoto(f, 1280); thumb = await readPhoto(f, 144, { square: true, bytes: 12000 }); } catch { return toast(t("badPhoto")); }
  sheet(t("snapT"), `<img class="snap" src="${img}" alt=""><input id="cp" maxlength="200" dir="auto" aria-label="${t("snapPh")}" placeholder="${t("snapPh")}">`,
    s => attempt(() => put("snap", newId("s"), { img, thumb, text: $("#cp", s).value.trim(), ts: Date.now() }), t("sent")), t("send"));
}
export function viewSnap(id) {
  const p = one("snap", id);
  if (!p) return;
  const s = sheet(t("snapT"), `<img class="snap" src="${esc(p.thumb)}" alt=""><p dir="auto">${esc(p.text)}</p>${p.author === store.me ? delButton + t("delete") + "</button>" : ""}`);
  if (p.author === store.me) wireDelete(s, "snap", id);
  attempt(async () => { const img = await snapImage(id); if (/^data:image\/jpeg;base64,/.test(img || "")) $(".snap", s).src = img; else if (!store.demo) toast(t("gone")); });
}
