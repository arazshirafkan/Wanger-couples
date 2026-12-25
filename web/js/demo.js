// What the preview (?demo) uses in place of the server. Nothing leaves the browser.
export function fakeServer() {
  const now = Date.now(), d = n => new Date(now + n * 864e5).toISOString().slice(0, 10);
  const moods = ["inlove", "happy", "calm", "tired", "loved", "silly", "sad"], days = Object.fromEntries(Array.from({ length: 26 }, (_, i) => [d(-i), moods[i * 5 % 7]]));
  const pic = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path fill="#8fd0ff" d="M0 0h9v9H0z"/><circle cx="6.5" cy="2.5" r="1" fill="#ffe48f"/><path fill="#6cc067" d="M0 7q3-4 5-1t4-1v4H0z"/></svg>`);
  const row = (coll, id, data, author = "2") => ({ coll, id, data, author, u: now, del: false });
  const rows = [
    row("meta", "u2", { name: "Nika", done: true }), row("meta", "couple", { since: d(-212) }),
    row("status", "2", { emoji: "🥰", label: "inlove", act: "coffee", ts: now - 9e5, hist: ["😴", "😊", "🥺", "🤪", "🥰"], days }), row("note", "2", { text: "☕️ + 🌧️ = ❤️", ts: now }),
    row("cycle", "2", { start: d(-2), end: null, len: 28, per: 5, share: true, base: { len: 28, per: 5 }, periods: [{ s: d(-58), e: d(-54) }, { s: d(-30), e: d(-26) }, { s: d(-2), e: null }] }),
    row("events", "e1", { title: "Shiraz", plan: "Hafez, then faloodeh", date: d(5), icon: "✈️", repeat: "none" }),
    row("events", "e2", { title: "First date", date: d(-190), icon: "❤️", repeat: "year" }),
    row("diary", "d1", { title: "Rainy walk", text: "We got soaked and laughed all the way home.", cat: "date", mood: "🥰", date: d(-2), ts: now - 2e8, photos: [{ id: "p1", thumb: pic }] }),
  ];
  rows.push(row("need", "n1", { k: "hug", text: "", ts: now - 6e5 }), row("body", "2", { day: d(0), sym: ["y_cramps", "y_sensitive"], ts: now }), row("place", "2", { city: "Berlin", lat: 52.5, lon: 13.4 }),
    row("wish", "w1", { kind: "dream", text: "See the northern lights", done: false, ts: now }), row("wish", "w2", { kind: "dream", text: "Learn to dance", done: true, ts: now - 1 }), row("wish", "w3", { kind: "shop", text: "Oat milk", done: false, ts: now }),
    row("letter", "l1", { open: d(-1), ts: now - 3e9 }), row("letter", "l2", { open: d(40), ts: now }),
    row("quiz", "know1_2", { a: [0, 1, 1, 0, 0, 1, 0, 1], g: [1, 1, 0, 0, 1, 1, 0, 0] }), row("quiz", "love_2", { a: [0, 1, 1, 0, 1, 0, 0, 1, 1, 0] }));
  const talk = [["2", "Did you get home?"], ["1", "Yes, just now 🏡"], ["2", "Good. Sleep well ❤️"]].map(([author, text], i) => ({ id: i + 1, author, kind: "text", text, key: "k" + i, ts: now - 9e5 + i * 6e4 }));
  const question = { day: d(0), q: 2, mine: null, ready: true, theirs: null };
  let me = null, next = 100, loaded = false, vote = null;
  const loadedNeeds = [];  // rows for the next load
  const post = (id, circle, handle, face, text, hearts, more) => ({ id, circle, parent: null, handle, face, text, hearts, hearted: false, mine: false, hidden: false, owner: false, ts: now - id * 36e5, ...more });
  let posts = [
    post(1, 1, "Moonlight", "🌙", "Heat pad on the first day, then a slow walk. What helps you?", 12), post(2, 1, "Quiet Sea", "🌊", "My cramps got worse this year, so I finally saw a doctor. I wish I had gone sooner.", 27),
    post(3, 1, "Olive", "🌿", "Ginger tea works for me, and sleeping early the night before.", 5, { parent: 1 }), post(4, 9, "Olive", "🌿", "Welcome everyone 💛", 3)];
  let own = [{ id: 9, name: "Book club girls", about: "Cycle talk after chapter two", code: "DEMOCIRCLE22", owner: false, members: 7 }];
  const find = id => posts.find(p => p.id === id), kids = id => posts.filter(p => p.parent === id);
  const server = {
    app_load: () => { const docs = loaded ? loadedNeeds.splice(0) : rows; loaded = true; return { me: "1", couple: "demo", now, bot: "demo_bot", lang: null, email: "you@gmail.com", notify: {}, unread: 1, seen: now, push: "", tz: "-", circle: true, question: { ...question }, partner: { id: "2", name: "Nika", tz: "Europe/Berlin" }, docs }; },
    app_chat: a => ({ now, msgs: a.p_since || a.p_before ? [] : talk, read: 2, seen: Date.now() }),
    app_send: () => ({ id: Date.now(), ts: Date.now() }), app_put: a => {
      if (a.p_id === "ttt" && a.p_data.next === "2" && !a.p_data.win) {  // the other one answers with any free square
        const b = [...a.p_data.b], free = b.map((x, i) => x === "-" ? i : -1).filter(i => i >= 0);
        b[free[Math.floor(Math.random() * free.length)]] = a.p_data.x === "2" ? "x" : "o";
        loadedNeeds.push({ ...row("game", "ttt", { ...a.p_data, b: b.join(""), next: "1" }), u: Date.now() + 1 });
      }
      return Date.now();
    }, app_invite: () => "DEMOCODE2345",
    app_need: a => { loadedNeeds.push(row("need", "n" + ++next, { k: a.p_kind, text: a.p_text, ts: Date.now() }, "1")); }, app_need_reply: a => { const d = rows.find(r => r.id === a.p_id); loadedNeeds.push({ ...d, u: Date.now(), data: { ...d.data, re: a.p_re, at: Date.now() } }); return true; },
    app_letter: () => "If you are reading this, a month has passed and I still think of you first thing in the morning.",
    app_poll: a => { if (a.p_choice !== null) vote = a.p_choice; return { q: 3, mine: vote, theirs: vote === null ? null : 1, counts: vote === null ? null : [41, 63, 22] }; }, app_recap: () => ({ messages: 128, answers: 6 }),
    app_answer: a => { question.mine = a.p_text; question.theirs = "Breakfast by the sea, then nothing at all."; },
    app_answers: () => [{ day: d(-1), q: 0, mine: "Your laugh on the phone.", theirs: "Our song in the taxi." }],
    app_export: () => ({ demo: true }),
    app_circles: () => ({ me, rooms: ["pain", "irregular", "mood", "pcos", "products", "care", "love", "ask"].map((topic, i) => ({ id: i + 1, topic, posts: posts.filter(p => p.circle === i + 1 && !p.parent).length })), own }),
    app_circle_name: a => { me = { handle: a.p_handle, face: a.p_face, blocked: 0 }; },
    app_circle_new: a => { own.push({ id: ++next, name: a.p_name, about: a.p_about, code: "DEMOCODE2345", owner: true, members: 1 }); return next; },
    app_circle_join: () => null, app_circle_leave: a => { own = own.filter(c => c.id !== a.p_circle); },
    app_posts: a => a.p_before ? [] : (a.p_parent ? kids(a.p_parent) : posts.filter(p => p.circle === a.p_circle && !p.parent).sort((x, y) => y.ts - x.ts)).map(p => ({ ...p, replies: kids(p.id).length })),
    app_post: a => { posts.push(post(++next, a.p_circle, me.handle, me.face, a.p_text, 0, { parent: a.p_parent, mine: true, ts: Date.now() })); return next; },
    app_heart: a => { const p = find(a.p_post); p.hearted = !p.hearted; p.hearts += p.hearted ? 1 : -1; return p.hearted; },
    app_block: a => { const h = find(a.p_post).handle; posts = posts.filter(p => p.handle !== h); me.blocked++; }, app_unblock: () => { me.blocked = 0; },
    app_post_delete: a => { posts = posts.filter(p => p.id !== a.p_post && p.parent !== a.p_post); },
  };
  return async (name, args) => server[name]?.(args) ?? null;
}
