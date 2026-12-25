// key: [fa, en]
const T = {
  app: ["ما", "Us"],
  save: ["ذخیره", "Save"], close: ["بستن", "Close"], back: ["برگشت", "Back"], next: ["بعدی", "Next"], delete: ["حذف", "Delete"], create: ["بساز", "Create"], edit: ["ویرایش", "Edit"],
  you: ["تو", "You"], partner: ["پارتنرت", "Your partner"], all: ["همه", "All"],
  retry: ["تلاش دوباره", "Try again"], loading: ["یه لحظه…", "One moment…"],
  openBot: ["این اپ رو باید از داخل ربات تلگرام باز کنی.", "Open this app from its bot in Telegram."],
  expired: ["نشست تموم شده. اپ رو ببند و دوباره از ربات باز کن.", "Your session has ended. Close the app and open it from the bot again."],
  notReady: ["اپ هنوز راه‌اندازی نشده. ربات باید یک بار اجرا بشه.", "The app is not set up yet. The bot has to run once first."],
  offline: ["به سرور وصل نشدیم. اینترنتت رو چک کن.", "Could not reach the server. Check your connection."],
  notSaved: ["ذخیره نشد. دوباره امتحان کن.", "Could not save. Please try again."],
  tooBig: ["حجمش زیاده.", "That is too large."],
  badPhoto: ["این عکس باز نشد. یه عکس دیگه انتخاب کن.", "Could not open that photo. Try another one."],
  saved: ["ذخیره شد", "Saved"], deleted: ["حذف شد", "Deleted"], copied: ["لینک کپی شد", "Link copied"],

  heroTitle: ["دور از هم، کنار هم", "Close, however far"],
  heroSub: ["حال‌وهوا، عکس‌ها و لحظه‌های کوچیکتون رو با هم شریک بشید.", "Share your moods, photos and small moments with each other."],
  begin: ["شروع کنیم", "Get started"],
  viaTg: ["حسابت همون حساب تلگرامته؛ رمز لازم نیست.", "Your Telegram account is your login. No password."],
  nameQ: ["چی صدات کنیم؟", "What's your name?"], nameS: ["پارتنرت همین اسم رو می‌بینه.", "Your partner will see this name."], yourName: ["اسمت", "Your name"], hiIm: ["سلام، من", "Hello, I'm"],
  bdayQ: ["تولدت کِیه؟", "When were you born?"], bdayS: ["تا روز تولدت رو به پارتنرت یادآوری کنیم.", "So we can remind your partner of the day."],
  greg: ["میلادی", "Gregorian"], jal: ["شمسی", "Solar Hijri"],
  aboutQ: ["یه کم از خودت", "A little about you"], aboutS: ["هر دو اختیاریه.", "Both are optional."],
  gender: ["جنسیت", "Gender"], male: ["مرد", "Male"], female: ["زن", "Female"], otherG: ["دیگر", "Other"],
  trackCycle: ["پیگیری چرخه‌ی قاعدگی", "Track my cycle"],
  photoQ: ["یه عکس بذار", "Add your photo"], photoS: ["کنار حال‌وهوات نشون داده می‌شه.", "It appears beside your mood."], changePhoto: ["انتخاب عکس", "Choose photo"],
  srcQ: ["از کجا با ما آشنا شدی؟", "How did you find us?"], srcS: ["اختیاریه.", "Optional."],
  moodQ: ["الان حالت چطوره؟", "How do you feel now?"], moodS: ["وقتی وصل بشید، پارتنرت می‌بینه.", "Your partner sees it once you connect."],
  termsQ: ["قبل از شروع", "Before you start"],
  termsS: ["با ادامه دادن، قبول می‌کنی که اطلاعاتت طبق توضیح زیر ذخیره بشه.", "By continuing you agree to how your data is kept, as explained below."],
  privacy: ["حریم خصوصی و قوانین", "Privacy & terms"], agree: ["قبول دارم، بریم", "I agree, continue"],
  privacyText: [
    "چی ذخیره می‌شه: شناسه و اسم تلگرامت و هر چیزی که خودت وارد می‌کنی (تولد، جنسیت، عکس، حال‌وهوا، یادداشت، رویداد، خاطره، و اگه بخوای تاریخ پریود)، به‌علاوه‌ی جواب‌هایی که به سؤال روزانه‌ی ربات می‌دی.\n\nکی می‌بینه: فقط تو و پارتنری که با لینک دعوت وصل شده. ربات برای خبر دادن، بخشی از اون رو تو تلگرام برای پارتنرت می‌فرسته. گرداننده‌ی اپ به دیتابیس دسترسی فنی داره.\n\nچرخه: فقط وقتی فاز چرخه‌ات برای پارتنرت دیده می‌شه که خودت روشنش کنی. این محاسبه تخمینیه و جای نظر پزشک یا روش پیشگیری رو نمی‌گیره.\n\nحذف: از تنظیمات، «قطع اتصال و حذف داده‌ها» هر چی نوشتی رو از دیتابیس پاک می‌کنه. پیام‌هایی که قبلاً تو تلگرام فرستاده شده می‌مونه.\n\nلطفاً فقط چیزی رو بفرست که حق فرستادنش رو داری.",
    "What is stored: your Telegram ID and name, and whatever you enter (birthday, gender, photo, moods, notes, events, memories and, if you choose, period dates), plus your answers to the bot's daily question.\n\nWho sees it: only you and the partner who joined with your invite link. To notify your partner, the bot sends parts of it to them in Telegram. The app's operator has technical access to the database.\n\nCycle: your partner sees your phase only if you turn sharing on. It is an estimate, not medical advice or birth control.\n\nDeleting: “Disconnect and delete my data” in Settings erases what you wrote from the database. Messages already sent in Telegram stay there.\n\nPlease send only what you have the right to share."],
  i1: ["حالت رو بگو", "Say how you feel"], i1s: ["یه حال انتخاب کن؛ پارتنرت همون لحظه خبردار می‌شه.", "Pick a mood and your partner hears about it right away."],
  i2: ["یه عکس فوری بفرست", "Send a quick photo"], i2s: ["از دوربین تو، مستقیم به تلگرامش.", "From your camera straight to their Telegram."],
  i3: ["خاطره‌ها رو نگه دار", "Keep your memories"], i3s: ["قرارها، سفرها و لحظه‌های کوچیک، یک‌جا.", "Dates, trips and small moments in one place."],
  i4: ["با هم روزشماری کنید", "Look forward together"], i4s: ["یه برنامه بذارید و کم شدن روزها رو ببینید.", "Make a plan and see the days go down."],
  letsGo: ["بزن بریم", "Let's go"],

  home: ["خانه", "Home"], status: ["حال", "Mood"], events: ["رویدادها", "Events"], diary: ["دفترچه", "Diary"],
  writeNote: ["یه یادداشت بنویس", "Leave a note"], noteTitle: ["یادداشت برای پارتنرت", "A note for your partner"], notePh: ["یه چیز قشنگ بنویس…", "Write something sweet…"],
  streak: ["{n} روز پیاپی", "{n}-day streak"],
  connectT: ["به پارتنرت وصل شو", "Connect your partner"], connectS: ["یه لینک یک‌بارمصرف براش بفرست تا حال‌وهوا و خاطره‌هاتون یکی بشه.", "Send a one-time link to bring your moods and memories together."],
  invite: ["دعوت از پارتنر", "Invite partner"], inviteMsg: ["بیا تو این اپ به هم وصل بشیم 💞", "Come connect with me here 💞"],
  isFeeling: ["حال {name}", "{name} feels"], noStatus: ["{name} هنوز حالش رو نگفته.", "{name} has not shared a mood yet."], noteFrom: ["یادداشت {name}", "Note from {name}"],
  missT: ["دلم تنگ شده", "I miss you"], missS: ["{name} امروز: {a} · تو: {b}", "{name} today: {a} · You: {b}"], missSent: ["فرستاده شد 🥺 (امروز {n})", "Sent 🥺 ({n} today)"], needPartner: ["اول پارتنرت رو دعوت کن.", "Invite your partner first."],
  cycleOf: ["چرخه‌ی {name}", "{name}'s cycle"], myCycle: ["چرخه‌ی من", "My cycle"], dayOf: ["روز {a} از {b}", "Day {a} of {b}"], estimate: ["فقط تخمینه، نه توصیه‌ی پزشکی.", "Estimate only, not medical advice."],
  period: ["پریود", "Period"], follicular: ["فولیکولار", "Follicular"], ovulation: ["تخمک‌گذاری", "Ovulation"], luteal: ["لوتئال", "Luteal"], pms: ["PMS", "PMS"],
  periodTip: ["ممکنه خستگی یا درد باشه. نوشیدنی گرم و مهربونی کمک می‌کنه.", "Tiredness or cramps are common. Warmth and kindness help."],
  follicularTip: ["انرژی داره بالا می‌ره؛ وقت خوبیه برای برنامه‌ی مشترک.", "Energy is rising. A good time for plans together."],
  ovulationTip: ["معمولاً روزهای پرانرژی‌تریه.", "Often the more energetic days."],
  lutealTip: ["انرژی ممکنه کمتر بشه؛ آروم بگیرید.", "Energy may dip. Keep things calm."],
  pmsTip: ["حال‌وهوا ممکنه نوسان داشته باشه. صبر، خوراکی و بغل.", "Moods can swing. Patience, snacks and hugs."],
  thisWeek: ["این هفته", "This week"], newEvent: ["رویداد جدید", "New event"], noWeek: ["این هفته رویدادی نیست", "Nothing this week"],
  snaps: ["عکس‌های فوری", "Quick photos"], snapT: ["عکس فوری", "Quick photo"], snapPh: ["یه جمله کنارش…", "Add a line…"], send: ["بفرست", "Send"], sent: ["فرستاده شد", "Sent"], gone: ["این عکس دیگه نیست.", "This photo is gone."],
  now: ["همین الان", "just now"], minAgo: ["{n} دقیقه پیش", "{n} min ago"], hAgo: ["{n} ساعت پیش", "{n} h ago"], dAgo: ["{n} روز پیش", "{n} d ago"],

  feeling: ["حالت: {m}", "Feeling {m}"], pickMood: ["یه حال انتخاب کن", "Pick a mood"], ready: ["آماده‌ی فرستادن", "Ready to share"], sharedAt: ["فرستاده‌شده، {t}", "Shared {t}"],
  searchMoods: ["جست‌وجوی حال…", "Search moods…"], searchActs: ["جست‌وجوی فعالیت…", "Search activities…"], noMatch: ["چیزی پیدا نشد", "Nothing found"],
  ownMood: ["حال مخصوص خودت", "Your own mood"], ownMoodS: ["یه ایموجی و یه اسم", "An emoji and a name"], ownAct: ["فعالیت خودتون", "Your own activity"], ownActS: ["هر کاری که دوتایی می‌کنید", "Whatever the two of you do"],
  customName: ["اسمش", "Name"], pickEmoji: ["یه ایموجی انتخاب کن", "Pick an emoji"], needName: ["یه اسم بنویس.", "Add a name."], share: ["فرستادن حال", "Share mood"], shared: ["حالت فرستاده شد 💕", "Mood shared 💕"], sharedSolo: ["ذخیره شد؛ بعد از وصل شدن دیده می‌شه", "Saved. Your partner sees it once connected"],

  upcoming: ["پیش رو", "Upcoming"], past: ["گذشته", "Past"], noEvents: ["هنوز رویدادی نیست. یه سالگرد یا سفر اضافه کن.", "No events yet. Add an anniversary or a trip."], noPast: ["هنوز چیزی اینجا نیست.", "Nothing here yet."],
  days: ["روز", "days"], todayW: ["امروز!", "Today!"], evTitle: ["عنوان، مثلاً سالگردمون", "Title, e.g. Our anniversary"], yearly: ["هر سال تکرار بشه", "Repeat every year"], needTitle: ["یه عنوان بنویس.", "Add a title."], pastOnce: ["این تاریخ گذشته. تکرار سالانه رو روشن کن یا تاریخ دیگه‌ای بذار.", "That date has passed. Turn on repeat or pick another date."],
  bdayOf: ["تولد {name}", "{name}'s birthday"], everyYear: ["هر سال", "Yearly"],
  delQ: ["حذف بشه؟ برگشتی نداره.", "Delete this? It cannot be undone."],

  searchDiary: ["جست‌وجو تو خاطره‌ها…", "Search memories…"], noDiary: ["دفترچه‌تون هنوز خالیه. اولین خاطره رو بنویس.", "Your diary is empty. Write the first memory."],
  newEntry: ["خاطره‌ی جدید", "New memory"], entryTitle: ["عنوان", "Title"], entryText: ["امروز…", "Today…"], category: ["دسته", "Category"], felt: ["چه حسی داشت؟", "How did it feel?"], needBoth: ["عنوان و متن رو بنویس.", "Add a title and some text."], publish: ["ثبت", "Publish"],

  settings: ["تنظیمات", "Settings"], profile: ["پروفایل من", "My profile"], nick: ["اسم خودمونی (پارتنرت می‌بینه)", "Nickname (your partner sees it)"], birthday: ["تولد", "Birthday"], pickDate: ["انتخاب تاریخ", "Choose a date"],
  since: ["با هم از", "Together since"], sinceS: ["تاریخ شروعتون رو بذار تا روزها رو بشماریم.", "Set your start date to count your days."], daysTogether: ["{n} روز با هم", "{n} days together"],
  silver: ["حلقه‌ی نقره", "Silver ring"], rose: ["حلقه‌ی رزگلد", "Rose gold ring"], gold: ["حلقه‌ی طلا", "Gold ring"], toNext: ["{n} روز تا {r}", "{n} days to {r}"], sinceFuture: ["تاریخ نمی‌تونه تو آینده باشه.", "The date cannot be in the future."],
  lang: ["زبان", "Language"], calendar: ["تقویم", "Calendar"], theme: ["ظاهر", "Theme"], system: ["خودکار", "Auto"], light: ["روشن", "Light"], dark: ["تیره", "Dark"],
  addHome: ["افزودن به صفحه‌ی اصلی گوشی", "Add to phone home screen"], cantHome: ["نسخه‌ی تلگرامت این امکان رو نداره.", "Your Telegram version does not support this."],
  leave: ["قطع اتصال و حذف داده‌ها", "Disconnect and delete my data"], leaveQ: ["اتصال قطع می‌شه و هر چی نوشتی برای همیشه پاک می‌شه. مطمئنی؟", "You will be disconnected and everything you wrote will be erased for good. Are you sure?"],
  cycleT: ["چرخه‌ی من", "My cycle"], cycleStart: ["روز اول آخرین پریود", "First day of your last period"], cycleLen: ["طول چرخه (روز)", "Cycle length (days)"], shareCycle: ["پارتنرم فاز چرخه‌ام رو ببینه", "Let my partner see my phase"], stopCycle: ["توقف پیگیری و حذف", "Stop tracking and delete"],
};
const MONTHS = {
  j: { fa: ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"], en: ["Farvardin", "Ordibehesht", "Khordad", "Tir", "Mordad", "Shahrivar", "Mehr", "Aban", "Azar", "Dey", "Bahman", "Esfand"] },
  g: { fa: ["ژانویه", "فوریه", "مارس", "آوریل", "مه", "ژوئن", "ژوئیه", "اوت", "سپتامبر", "اکتبر", "نوامبر", "دسامبر"], en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] },
};
const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

export const prefs = {
  lang: get("lang") || "fa", cal: get("cal"), theme: get("theme") || "",
  chosen: !!get("lang"),
  set(k, v) { this[k] = v; if (k === "lang") this.chosen = true; set(k, v); },
  get calendar() { return this.cal || (this.lang === "fa" ? "j" : "g"); },
};
/** Digits in the current language. */
export const n = x => prefs.lang === "fa" ? String(x).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]) : String(x);
/** Text in the current language. Names are bidi-isolated: they may run the other way. */
export function t(key, vars) {
  const s = T[key][prefs.lang === "fa" ? 0 : 1];
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => k === "name" ? "\u2068" + vars[k] + "\u2069" : vars[k]) : s;
}
export const months = cal => MONTHS[cal][prefs.lang];
export const nameOf = row => row[prefs.lang === "fa" ? 2 : 3];
