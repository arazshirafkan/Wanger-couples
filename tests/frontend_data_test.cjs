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
    icon: "❤️", created_by: "user-a", created_at: "2026-12-20T12:00:00Z"
  }]);
  assert.equal(mapped[0].date, "2026-12-21");
  assert.equal(mapped[0].uid, "user-a");
});
