const test = require("node:test");
const assert = require("node:assert/strict");
const data = require("../web/data.js");

test("mood mapping keeps only the newest row for each user", () => {
  const rows = [
    { user_id: "a", emoji: "🙂", label: "Happy", activity: null, note: null, created_at: "2026-12-21T12:00:00Z" },
    { user_id: "b", emoji: "🥰", label: "In Love", activity: "Walking", note: "Hi", created_at: "2026-12-21T11:00:00Z" },
    { user_id: "a", emoji: "😢", label: "Sad", activity: null, note: "Older", created_at: "2026-12-20T12:00:00Z" }
  ];
  const mapped = data.mapMoodRows(rows);
  assert.equal(mapped.length, 2);
  assert.equal(mapped.find((x) => x.id === "a").label, "Happy");
  assert.equal(mapped.find((x) => x.id === "b").act, "Walking");
});

test("diary mapping preserves private visibility and author ownership", () => {
  const mapped = data.mapDiaryRows([{
    id: "entry-1", title: "Private", body: "Only me", category: "Random",
    mood: "🥺", visibility: "private", author_id: "user-a",
    created_at: "2026-12-21T12:00:00Z"
  }]);
  assert.equal(mapped[0].visibility, "private");
  assert.equal(mapped[0].uid, "user-a");
  assert.equal(mapped[0].text, "Only me");
});

test("event mapping uses database date and creator fields", () => {
  const mapped = data.mapEventRows([{
    id: "event-1", title: "Anniversary", event_date: "2026-12-21",
    icon: "❤️", event_type: "birthday", created_by: "user-a", created_at: "2026-12-20T12:00:00Z"
  }]);
  assert.equal(mapped[0].date, "2026-12-21");
  assert.equal(mapped[0].uid, "user-a");
  assert.equal(mapped[0].type, "birthday");
});

test("new diary writes default to private unless sharing is explicitly selected", async () => {
  const calls = [];
  const client = {
    from(table) {
      return {
        insert(payload) {
          calls.push({ table, payload });
          return Promise.resolve({ data: null, error: null });
        }
      };
    }
  };
  await data.save(client, "user-a", "couple-a", "diary", {
    title: "Personal note", text: "Private content"
  });
  assert.equal(calls[0].payload.visibility, "private");
  assert.equal(calls[0].payload.author_id, "user-a");
  assert.equal(calls[0].payload.couple_id, "couple-a");
});

test("sharing a diary entry requires an explicit shared value", async () => {
  const calls = [];
  const client = {
    from(table) {
      return {
        insert(payload) {
          calls.push({ table, payload });
          return Promise.resolve({ data: null, error: null });
        }
      };
    }
  };
  await data.save(client, "user-a", "couple-a", "diary", {
    title: "Shared memory", text: "Together", visibility: "shared"
  });
  assert.equal(calls[0].payload.visibility, "shared");
});

test("consent updates are sent to the authenticated consent RPC", async () => {
  const calls = [];
  const client = { rpc(name, args) { calls.push({ name, args }); return Promise.resolve({ data: null, error: null }); } };
  await data.setConsent(client, "couple-a", "mood", false);
  assert.deepEqual(calls[0], {
    name: "set_consent",
    args: { p_couple: "couple-a", p_scope: "mood", p_granted: false }
  });
});

test("invitation revocation uses only the invitation identifier", async () => {
  const calls = [];
  const client = { rpc(name, args) { calls.push({ name, args }); return Promise.resolve({ data: null, error: null }); } };
  await data.revokeInvitation(client, "invite-a");
  assert.deepEqual(calls[0], { name: "revoke_my_invitation", args: { p_invitation: "invite-a" } });
});

test("leaving a couple and exporting data use dedicated RPCs", async () => {
  const calls = [];
  const client = { rpc(name, args) { calls.push({ name, args }); return Promise.resolve({ data: { ok: true }, error: null }); } };
  await data.leaveCouple(client);
  const exported = await data.exportMyData(client);
  assert.deepEqual(calls.map((x) => x.name), ["leave_my_couple", "export_my_data"]);
  assert.deepEqual(exported, { ok: true });
});

test("profile photo uploads reject unsupported formats and oversized files", async () => {
  const client = {};
  await assert.rejects(
    data.uploadProfilePhoto(client, "user-a", { type: "image/svg+xml", size: 10 }),
    /photo_type_invalid/
  );
  await assert.rejects(
    data.uploadProfilePhoto(client, "user-a", { type: "image/jpeg", size: 5 * 1024 * 1024 + 1 }),
    /photo_too_large/
  );
});


test("profile writes persist locale and IANA timezone", async () => {
  const calls = [];
  const client = {
    from(table) {
      return {
        update(payload) {
          calls.push({ table, payload });
          return { eq: async (key, value) => ({ data: null, error: null, key, value }) };
        }
      };
    }
  };
  await data.save(client, "user-a", null, "profile", {
    name: "A", nick: "B", bday: "2000-01-01", tz: "Europe/Paris", locale: "fa"
  });
  assert.equal(calls[0].payload.tz, "Europe/Paris");
  assert.equal(calls[0].payload.locale, "fa");
});

test("event writes preserve birthday and anniversary types", async () => {
  const calls = [];
  const client = {
    from(table) {
      return { insert(payload) { calls.push({ table, payload }); return Promise.resolve({ data: null, error: null }); } };
    }
  };
  await data.save(client, "user-a", "couple-a", "event", {
    title: "Kimia's birthday", date: "2027-01-10", type: "birthday"
  });
  assert.equal(calls[0].payload.event_type, "birthday");
});

test("daily miss-you action uses the authenticated RPC without sending partner content", async () => {
  const calls = [];
  const client = { rpc(name, args) { calls.push({ name, args }); return Promise.resolve({ data: [{ my_count: 2, partner_count: 3, sent_today: true }], error: null }); } };
  const result = await data.sendMissYou(client);
  assert.deepEqual(calls, [{ name: "send_miss_you", args: undefined }]);
  assert.equal(result[0].sent_today, true);
});


test("settings use one validated server-side preferences RPC", async () => {
  const calls = [];
  const client = { rpc(name, args) { calls.push({ name, args }); return Promise.resolve({ data: null, error: null }); } };
  await data.save(client, "user-a", null, "settings", {
    tz: "Europe/Paris", locale: "fa", since: null
  });
  assert.deepEqual(calls, [{
    name: "update_my_preferences",
    args: { p_timezone: "Europe/Paris", p_locale: "fa", p_relationship_start_date: null }
  }]);
});


test("profile edits do not reset existing locale or timezone", async () => {
  let payload;
  const client = {
    from() {
      return {
        update(value) {
          payload = value;
          return { eq: async () => ({ data: null, error: null }) };
        }
      };
    }
  };
  await data.save(client, "user-a", null, "profile", { name: "A", nick: "B", bday: "2000-01-01" });
  assert.equal(Object.hasOwn(payload, "tz"), false);
  assert.equal(Object.hasOwn(payload, "locale"), false);
});


test("daily answer submission uses the authenticated RPC and trims input", async () => {
  const calls = [];
  const client = { rpc(name,args) { calls.push({name,args}); return Promise.resolve({data:{completed:false},error:null}); } };
  const result = await data.submitDailyAnswer(client,"  honest answer  ");
  assert.deepEqual(calls[0],{name:"submit_daily_answer",args:{p_body:"honest answer"}});
  assert.deepEqual(result,{completed:false});
});

test("daily answer submission rejects empty and oversized answers before network calls", async () => {
  const client = { rpc() { throw new Error("should_not_call"); } };
  await assert.rejects(data.submitDailyAnswer(client,"   "),/answer_invalid/);
  await assert.rejects(data.submitDailyAnswer(client,"x".repeat(2001)),/answer_invalid/);
});

test("question preferences validate time and use the shared settings RPC", async () => {
  const calls = [];
  const client = { rpc(name,args) { calls.push({name,args}); return Promise.resolve({data:null,error:null}); } };
  await data.setQuestionPreferences(client,"Europe/Paris","09:30",true);
  assert.deepEqual(calls[0],{
    name:"set_question_preferences",
    args:{p_timezone:"Europe/Paris",p_delivery_time:"09:30:00",p_enabled:true}
  });
  await assert.rejects(data.setQuestionPreferences(client,"Europe/Paris","25:00",true),/question_preferences_invalid/);
});

test("web invitation creation sends only a SHA-256 token hash to the RPC", async () => {
  const calls = [];
  const originalCrypto = global.crypto;
  const webcrypto = require("node:crypto").webcrypto;
  global.crypto = webcrypto;
  const client = {
    rpc(name, args) {
      calls.push({ name, args });
      return Promise.resolve({ data: [{ invitation_id: "invite-a", couple_id: "couple-a", expires_at: "2027-01-02T00:00:00Z" }], error: null });
    }
  };
  try {
    const result = await data.createInvitation(client);
    assert.equal(result.invitationId, "invite-a");
    assert.match(result.token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(calls[0].name, "create_my_invitation");
    assert.match(calls[0].args.p_token_hash, /^[a-f0-9]{64}$/);
    assert.equal(calls[0].args.p_ttl_seconds, 172800);
    assert.equal(JSON.stringify(calls[0]).includes(result.token), false);
  } finally {
    global.crypto = originalCrypto;
  }
});

test("web invitation acceptance hashes the one-time token before calling the RPC", async () => {
  const calls = [];
  const originalCrypto = global.crypto;
  global.crypto = require("node:crypto").webcrypto;
  const client = { rpc(name, args) { calls.push({ name, args }); return Promise.resolve({ data: "couple-a", error: null }); } };
  try {
    const result = await data.acceptInvitation(client, "A".repeat(43));
    assert.equal(result, "couple-a");
    assert.equal(calls[0].name, "accept_couple_invitation");
    assert.match(calls[0].args.p_token_hash, /^[a-f0-9]{64}$/);
    assert.notEqual(calls[0].args.p_token_hash, "A".repeat(43));
    await assert.rejects(data.acceptInvitation(client, "short"), /invitation_invalid/);
  } finally {
    global.crypto = originalCrypto;
  }
});
