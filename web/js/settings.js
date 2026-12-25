import { icon } from "./art.js";
import { REASONS } from "./data.js";
import { daysBetween, today } from "./dates.js";
import { LANGS, n, prefs, t } from "./i18n.js";
import { langSheet } from "./login.js";
import { erase, exportData, inviteCode, inviteLink, join, linkCode, load, logOut, mine, one, setNotify, store, unpair } from "./store.js";
import { $, $$, addToHome, applyPrefs, attempt, choice, confirmBox, copy, esc, opt, seg, sheet, tg, toast, toggle } from "./ui.js";
import { textSheet } from "./onboarding.js";
import { avatar, nameFor } from "./screens.js";
import * as sheets from "./sheets.js";
import { calendarSheet, cycleSheet } from "./cycle.js";
import { circleOpen, circlePage } from "./circle.js";
import { pillSheet, shareSheet } from "./need.js";
import { locked, lockSheet } from "./lock.js";
import { disablePush, enablePush, pushActive, pushProblem } from "./push.js";

const item = (go, ic, key, value = "") => `<button class="item" data-go="${go}">${icon(ic)}<span>${t(key)}</span><small dir="auto">${value}</small>${icon("back", prefs.rtl ? "" : "turn")}</button>`;

export function settingsPage(render) {
  const html = () => {
    const since = one("meta", "couple")?.since;
    return `<button class="card row" data-go="profile">${avatar(store.me, 60)}<span class="grow"><b class="h" dir="auto">${esc(nameFor(store.me))}</b><small dir="ltr">${esc(store.email)}</small><small>${t("editProfile")}</small></span>${icon("back", prefs.rtl ? "" : "turn")}</button>
    <h3>${t("general")}</h3><div class="group">${item("notifs", "bell", "notifs")}${item("lang", "globe", "lang", LANGS.find(l => l[0] === prefs.lang)[1])}
      <div class="item">${icon("cal")}<span>${t("calendar")}</span></div>${seg("cl", [["g", t("greg")], ["j", t("jal")]], prefs.calendar)}
      <div class="item">${icon("sun")}<span>${t("theme")}</span></div>${seg("th", [["", t("system")], ["light", t("light")], ["dark", t("dark")]], prefs.theme)}
      ${item("lock", "lock", "lockT", locked() ? "✓" : "")}${item("home", "home", "addHome")}</div>
    <h3>${t("together")}</h3><div class="group">${item("since", "ring", "since", since ? `${n(Math.max(0, daysBetween(since, today())))} ${t("days")}` : "")}${item("cycle", "drop", "cycleT")}${item("shareS", "lock", "shareT")}${item("pill", "clock", "pillT")}${item("archive", "image", "archive")}${circleOpen() ? item("circle", "chat", "circleT") : ""}${store.partner ? `<div class="item">${icon("heart")}<span>${t("relStatus")}</span><small class="okk">${t("connected")}</small></div><button class="item danger" data-go="unpair">${icon("unlink")}<span>${t("unpair")}</span></button>` : item("code", "key", "invCode") + item("join", "heart", "join")}</div>
    <h3>${t("legal")}</h3><div class="group">${item("privacy", "shield", "privacy")}${item("terms", "doc", "terms")}</div>
    <h3>${t("account")}</h3><div class="group">${item("export", "doc", "exportT")}${item("logout", "exit", "logout")}<button class="item danger" data-go="del">${icon("trash")}<span>${t("deleteAcc")}</span></button></div>`;
  };
  const s = sheet(t("settings"), `<div id="st"></div>`, null, "", true);
  const draw = () => {
    if (!s.isConnected) return;
    $("#st", s).innerHTML = html();
    choice($("#cl", s), v => { prefs.set("cal", v); render(); });
    choice($("#th", s), v => { prefs.set("theme", v); applyPrefs(); });
  };
  const reopen = () => { s.close(); render(); settingsPage(render); };
  const go = {
    profile: sheets.profileSheet, notifs: notifySheet, lang: () => langSheet(reopen), home: addToHome,
    since: sheets.sinceSheet, cycle: () => mine("cycle") ? calendarSheet(store.me) : cycleSheet(), archive: sheets.archiveSheet, code: codeSheet, join: () => joinSheet(reopen),
    privacy: () => textSheet("privacy"), terms: () => textSheet("terms"), del: eraseSheet,
    circle: () => circlePage(), export: download, shareS: shareSheet, pill: pillSheet, lock: () => lockSheet(() => $$(".shade").forEach(x => x.refresh?.())),
    logout: async () => { if (await confirmBox(t("logoutQ")) && await attempt(async () => { await disablePush().catch(() => {}); await logOut(); })) location.reload(); },
    unpair: async () => { if (await confirmBox(t("unpairQ", { name: nameFor(store.partner.id) })) && await attempt(unpair)) reopen(); },
  };
  s.addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b) go[b.dataset.go](); });
  s.refresh = draw;  // a sheet that was opened from here has changed something
  draw();
}

/** Everything this person entered, as a file. Telegram's browser cannot save files. */
async function download() {
  if (tg()?.initData) return toast(t("exportWeb"));
  await attempt(async () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(await exportData(), null, 2)], { type: "application/json" }));
    a.download = "my-data.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  });
}

function notifySheet() {
  const kinds = [["chat", "chat"], ["status", "nStatus"], ["miss", "nMiss"], ["need", "nNeed"], ["duo", "nDuo"], ["snap", "snaps"], ["diary", "diary"], ["events", "events"], ["question", "nQuestion"], ["reminder", "nReminder"], ["cycle", "nCycle"], ...(circleOpen() ? [["circle", "nCircle"]] : [])];
  const on = k => store.notify[k] !== false;
  const no = pushProblem();
  const s = sheet(t("notifs"), `${no === "none" ? "" : toggle("push", t("pushT"), pushActive(), "phone", no ? t(no) : "")}${store.telegram || store.demo ? "" : `<div class="card"><p>${t("connectTgS")}</p><button class="btn" id="ct">${icon("send", "flip")} ${t("connectTg")}</button></div>`}${toggle("n_all", t("notifs"), on("all"), "bell")}<div class="lbl">${t("nMsg")}</div><div id="kinds">${toggle("n_morning", t("nMorning"), store.notify.morning === true, "sun", t("nMorningS"))}${kinds.map(([k, key]) => toggle("n_" + k, t(key), on(k))).join("")}</div>`);
  const dim = () => { $("#kinds", s).inert = !on("all"); };
  dim();
  if (no && no !== "none") $("#push", s).disabled = true;
  s.addEventListener("change", async e => {
    if (e.target.id === "push") {
      const want = e.target.checked;
      e.target.disabled = true;
      const ok = await attempt(async () => { if (want) { if (!await enablePush()) toast(t("pushDenied")); } else await disablePush(); });
      e.target.checked = pushActive(); e.target.disabled = false;
      return ok;
    }
    const k = e.target.id.slice(2), v = { ...store.notify };
    if (k === "morning") { if (e.target.checked) v[k] = true; else delete v[k]; }  // the only one that has to be asked for
    else if (e.target.checked) delete v[k]; else v[k] = false;
    e.target.disabled = true;
    if (!await attempt(() => setNotify(v))) e.target.checked = !e.target.checked;
    e.target.disabled = false; dim();
  });
  if ($("#ct", s)) $("#ct", s).onclick = () => attempt(async () => { const r = await linkCode(); location.href = `https://t.me/${r.bot}?start=g_${r.code}`; });
}

function codeSheet() {
  attempt(async () => {
    const code = await inviteCode();
    const s = sheet(t("invCode"), `<button class="code" id="cd" dir="ltr">${esc(code)}</button><p class="mute mid">${t("invCodeS")}</p><button class="btn" id="sl">${icon("share")} ${t("shareLink")}</button><button class="btn text" id="cp">${t("copyLink")}</button>`);
    $("#cd", s).onclick = () => copy(code);
    $("#sl", s).onclick = sheets.invite; $("#cp", s).onclick = () => copy(inviteLink(code));
  });
}
function joinSheet(done) {
  sheet(t("join"), `<input id="jc" class="code" dir="ltr" maxlength="20" autocapitalize="characters" autocomplete="off" aria-label="${t("joinPh")}" placeholder="${t("joinPh")}">`, async s => {
    const code = $("#jc", s).value.replace(/[^a-z0-9]/gi, "");
    if (!code) return false;
    let r;
    if (!await attempt(async () => { r = await join(code); if (r === "joined") await load(); })) return false;
    if (r !== "joined" && r !== "paired") { toast(t("joinBad")); return false; }
    toast(t("joined")); done();
  }, t("next"));
}

/** Why → what happens → type DELETE. */
function eraseSheet() {
  let reason = "";
  const s = sheet(t("deleteAcc"), `<div class="lbl">${t("whyDel")}</div><div class="list" id="rs">${REASONS.map(([k, key]) => opt(k, t(key), false, "tile")).join("")}</div><p class="warn">${t("delText")}</p><label class="fld">${t("delType")}<input id="dc" dir="ltr" autocomplete="off" autocapitalize="characters"></label><button class="btn red" id="ok" disabled>${t("deleteAcc")}</button>`);
  choice($("#rs", s), v => { reason = v; });
  $("#dc", s).oninput = e => { $("#ok", s).disabled = e.target.value.trim().toUpperCase() !== "DELETE"; };
  $("#ok", s).onclick = async e => { e.target.disabled = true; if (await attempt(() => erase(reason || null))) location.reload(); else e.target.disabled = false; };
}
