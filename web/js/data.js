// The keys are the text keys in i18n/. [key, emoji, card colour]
export const MOODS = [
  ["loved", "😍", "#ffc9d2"], ["inlove", "🥰", "#ffc9d2"], ["happy", "😊", "#ffe48f"], ["funny", "😆", "#ffe48f"], ["cool", "😎", "#bfe3ff"],
  ["hug", "🤗", "#ffd9b0"], ["star", "🤩", "#ffe48f"], ["grateful", "🥹", "#d5efb0"], ["hopeful", "🙂", "#d5efb0"], ["silly", "🤪", "#d5efb0"],
  ["calm", "😌", "#bdebe5"], ["party", "🥳", "#e0d2ff"], ["lovecat", "😻", "#ffc9d2"], ["happycat", "😸", "#ffe48f"], ["missing", "🥺", "#e0d2ff"],
  ["tired", "😴", "#cfd8ea"], ["meh", "😑", "#dcdad6"], ["sad", "😢", "#bfdcf7"], ["annoyed", "😤", "#ffcbb5"], ["angry", "😡", "#ffb9ae"],
  ["anxious", "😰", "#cfd8ea"], ["sick", "🤒", "#d8e6c5"], ["hot", "🥵", "#ffcbb5"], ["cold", "🥶", "#bfe3ff"], ["dizzy", "😵‍💫", "#dcdad6"], ["naughty", "😈", "#e0d2ff"],
  ["wink", "😉", "#ffe48f"], ["laughing", "😂", "#ffe48f"], ["romantic", "😘", "#ffc9d2"], ["shy", "😳", "#ffd9b0"], ["proud", "🏅", "#ffe48f"],
  ["motivated", "💪", "#d5efb0"], ["peaceful", "😇", "#bdebe5"], ["relieved", "😮‍💨", "#bdebe5"], ["focused", "🧐", "#cfd8ea"], ["curious", "🤔", "#e0d2ff"],
  ["hungry", "🤤", "#ffd9b0"], ["bored", "🥱", "#dcdad6"], ["lonely", "🫥", "#cfd8ea"], ["confused", "😕", "#dcdad6"], ["worried", "😟", "#cfd8ea"],
  ["scared", "😱", "#bfe3ff"], ["stressed", "🤯", "#ffcbb5"], ["exhausted", "😫", "#cfd8ea"], ["overwhelmed", "😵", "#ffcbb5"], ["awkward", "😬", "#dcdad6"],
  ["disappointed", "😞", "#bfdcf7"], ["crying", "😭", "#bfdcf7"], ["heartbroken", "💔", "#ffb9ae"], ["madcat", "😾", "#ffb9ae"], ["sadcat", "😿", "#bfdcf7"],
  ["shockcat", "🙀", "#bfe3ff"],
];
export const ACTS = [
  ["sleeping", "🛌"], ["working", "💼"], ["studying", "📝"], ["eating", "🍽️"], ["cooking", "🍳"], ["coffee", "☕"], ["commuting", "🚌"], ["gym", "🏋️"], ["walking", "🚶"],
  ["movie", "🍿"], ["gaming", "🎮"], ["reading", "📚"], ["shopping", "🛒"], ["cleaning", "🧹"], ["chilling", "🛋️"], ["pet", "🐾"], ["thinking", "💭"], ["call", "📱"],
];
/** Diary categories; their text keys start with c_ */
export const CATS = [["date", "🌹"], ["travel", "✈️"], ["milestone", "🏆"], ["gift", "🎁"], ["makeup", "🤝"], ["random", "✨"]];
/** [key, icon, brand name or text key] */
export const SOURCES = [["instagram", "camera", "Instagram"], ["telegram", "send", "Telegram"], ["x", "at", "X"], ["friend", "heart", "s_friend"], ["store", "phone", "s_store"], ["search", "search", "s_search"], ["other", "dots", "s_other"]];
/** [stored reason, text key] */
export const REASONS = [["breakup", "rBreakup"], ["pause", "rPause"], ["switch", "rSwitch"], ["privacy", "rPrivacy"], ["other", "rOther"]];
export const EVENT_ICONS = ["❤️", "🎂", "💍", "🌹", "🎁", "✈️", "🎉", "🍽️", "🎬", "🏖️", "🎓", "🏠", "🍷", "💼", "🏋️", "✨"];
export const PICK_EMOJI = ["😀", "😇", "🤠", "🤓", "🫠", "🤯", "👻", "🐱", "🐻", "🐣", "🌈", "🔥", "⚡", "🌙", "🎨", "🎸", "⚽", "🏖️", "🧩", "🍰", "🧋", "🚗", "💃", "🌸"];
export const FLOWS = [["f_spot", "·"], ["f_light", "💧"], ["f_med", "💧💧"], ["f_heavy", "💧💧💧"]];
export const SYMPTOMS = [["y_cramps", "😖"], ["y_head", "🤕"], ["y_back", "🦴"], ["y_bloat", "🎈"], ["y_breast", "🌡️"], ["y_acne", "🔴"], ["y_tired", "🥱"], ["y_crave", "🍫"], ["y_sleep", "🌙"], ["y_nausea", "🤢"],
  ["y_sensitive", "🫧"], ["y_cry", "😢"], ["y_irrit", "🌩️"], ["y_heavy", "🪨"], ["y_energy", "⚡"], ["y_glow", "✨"], ["y_calm", "🕊️"]];
export const PHASES = { period: "#f0706b", follicular: "#8ed3b0", ovulation: "#ffc83d", luteal: "#b7a1f5", pms: "#ff9f7a" };
/** Which kind of help a symptom calls for; the texts are z_<group>. */
export const SYMPTOM_GROUPS = { pain: ["y_cramps", "y_head", "y_back", "y_breast"], tummy: ["y_bloat", "y_nausea", "y_crave"], tired: ["y_tired", "y_sleep", "y_heavy"], mood: ["y_sensitive", "y_cry", "y_irrit"], good: ["y_energy", "y_glow", "y_calm"] };
/** Moods that make a good day */
export const GOOD = "loved inlove happy funny cool hug star grateful hopeful silly calm party lovecat happycat wink laughing romantic proud motivated peaceful relieved focused curious naughty".split(" ");
/** One-tap needs [kind, emoji, answers that fit]; texts: k_<kind>, and kt_<kind> for the one who is asked. bot/bot.py has the same. */
export const NEEDS = [["sweet", "🍫", "buying coming ok later"], ["hug", "🫂", "coming hugs ok later"], ["space", "🌿", "ok"], ["listen", "👂", "coming hugs ok later"], ["gentle", "🤍", "coming hugs ok later"], ["pain", "💊", "buying coming ok later"], ["hungry", "🍜", "buying coming ok later"], ["warm", "🔥", "buying coming ok later"], ["call", "📞", "coming hugs ok later"], ["here", "💞", "hugs ok"]];
export const REPLIES = { ok: "👌", coming: "🏃", buying: "🛍️", hugs: "🫂", later: "⏳" };
