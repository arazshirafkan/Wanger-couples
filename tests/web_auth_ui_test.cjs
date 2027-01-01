const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const html = fs.readFileSync(require("node:path").join(__dirname, "../web/index.html"), "utf8");
const data = fs.readFileSync(require("node:path").join(__dirname, "../web/data.js"), "utf8");

test("standalone web client has no Telegram runtime dependency", () => {
  assert.doesNotMatch(html, /telegram-web-app\.js|Telegram\.WebApp|initData/);
  assert.doesNotMatch(html, /\/invite/);
});

test("email authentication supports sign-up, verification redirects, password sign-in and recovery", () => {
  assert.match(html, /auth\.signUp/);
  assert.match(html, /emailRedirectTo:location\.href/);
  assert.match(html, /auth\.signInWithPassword/);
  assert.match(html, /auth\.resetPasswordForEmail/);
  assert.match(html, /auth\.updateUser/);
  assert.match(html, /PASSWORD_RECOVERY/);
  assert.match(html, /auth\.getSession/);
  assert.match(html, /auth\.onAuthStateChange/);
  assert.match(html, /auth\.signOut/);
});

test("invitation acceptance is explicit and the token is removed from the address bar", () => {
  assert.match(html, /promptInvitationAcceptance/);
  assert.match(html, /acceptInvite/);
  assert.match(html, /history\.replaceState/);
  assert.match(data, /create_my_invitation/);
  assert.match(data, /accept_couple_invitation/);
  assert.match(data, /sha256Hex/);
  assert.match(data, /crypto\.subtle\.digest/);
});


test("brand, responsive layout and pre-login language switch are present", () => {
  assert.ok(html.includes("<title>Wanger Couples | Private Space for Two</title>"));
  assert.ok(html.includes("@media(min-width:760px)"));
  assert.match(html, /id="authLanguage"/);
  assert.match(html, /A private space for two, independent of Telegram/);
  assert.match(html, /const english=document\.documentElement\.lang==="en"/);
});
