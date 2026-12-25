// Original characters: Coral (leaf sprout) and Mint (daisy). Everything is drawn here as SVG.
const INK = "#2b2130";
let uid = 0;

const EYES = {
  dot: `<ellipse cx="-20" cy="-14" rx="5.5" ry="7.5"/><ellipse cx="20" cy="-14" rx="5.5" ry="7.5"/><circle cx="-18" cy="-17" r="2" fill="#fff"/><circle cx="22" cy="-17" r="2" fill="#fff"/>`,
  happy: `<path d="M-29-11q9-12 18 0M11-11q9-12 18 0" class="l"/>`,
  wink: `<ellipse cx="-20" cy="-14" rx="5.5" ry="7.5"/><circle cx="-18" cy="-17" r="2" fill="#fff"/><path d="M11-12q9-10 18 0" class="l"/>`,
  star: `<g fill="#ffd34d" stroke="${INK}" stroke-width="1.5">${star(-20, -14, 11)}${star(20, -14, 11)}</g>`,
};
const MOUTH = {
  smile: `<path d="M-13 4q13 14 26 0" class="l"/>`,
  open: `<path d="M-13 2h26q-2 17-13 17T-13 2z"/><path d="M-6 14q6-5 12 0-2 5-6 5t-6-5z" fill="#ff8fa0"/>`,
  o: `<ellipse cx="0" cy="8" rx="5" ry="6"/>`,
};
function star(x, y, r) {
  const p = [...Array(10)].map((_, i) => { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? r * .48 : r; return `${(x + q * Math.cos(a)).toFixed(1)},${(y + q * Math.sin(a)).toFixed(1)}`; });
  return `<polygon points="${p.join(" ")}" stroke-linejoin="round"/>`;
}
const heart = (x, y, s, c = "#f4516c") => `<path transform="translate(${x} ${y}) scale(${s})" fill="${c}" d="M0 9C-14-1-11-11-5-11-2-11 0-8 0-6 0-8 2-11 5-11 11-11 14-1 0 9z"/>`;
const bits = `<g class="float">${heart(58, 60, 1.5)}<g fill="#ffc83d">${star(330, 52, 12)}</g><circle cx="110" cy="34" r="5" fill="#6d7bf0"/><circle cx="352" cy="112" r="5" fill="#f4516c"/><g fill="#41c4b6">${star(36, 126, 9)}</g></g>`;

/** arms: two end points [x,y] relative to the body centre; w: 0 Coral, 1 Mint */
function buddy(x, y, s, { w = 0, eyes = "dot", mouth = "smile", arms = [[-78, 34], [78, 34]], over = "", tilt = 0, legs = true } = {}) {
  const g = "b" + ++uid, [hi, mid, lo] = w ? ["#c9f7ec", "#6fd8c8", "#2fa99b"] : ["#ffd9cf", "#ff9b8c", "#e9605f"];
  const arm = ([ax, ay], side) => `<path d="M${side * 52} 14Q${(side * 52 + ax) / 2 + side * 12} ${(14 + ay) / 2 + 12} ${ax} ${ay}" stroke="${mid}" stroke-width="15" stroke-linecap="round" fill="none"/><circle cx="${ax}" cy="${ay}" r="10" fill="${mid}"/>`;
  const top = w
    ? `<g transform="translate(6 -72)">${[0, 72, 144, 216, 288].map(a => `<ellipse cx="0" cy="-10" rx="7" ry="9" fill="#fff" stroke="#efc9d6" stroke-width="1.5" transform="rotate(${a})"/>`).join("")}<circle r="6" fill="#ffc83d"/></g>`
    : `<path d="M0-66q0-12 3-18" stroke="#4d9a4a" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M3-84q4-20 28-18-4 20-28 18z" fill="#6cc067"/><path d="M3-82q-6-16-26-12 6 17 26 12z" fill="#86d27f"/>`;
  return `<g transform="translate(${x} ${y}) scale(${s}) rotate(${tilt})"><defs><radialGradient id="${g}" cx=".36" cy=".26" r=".85"><stop offset="0" stop-color="${hi}"/><stop offset=".5" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/></radialGradient></defs>
  ${legs ? `<ellipse cx="0" cy="96" rx="58" ry="7" fill="#000" opacity=".1"/><path d="M-22 60v28M22 60v28" stroke="${lo}" stroke-width="17" stroke-linecap="round"/>` : ""}
  ${arm(arms[0], -1)}${arm(arms[1], 1)}${top}
  <path d="M0-68C38-68 50-42 58-6 68 40 44 72 0 72S-68 40-58-6C-50-42-38-68 0-68z" fill="url(#${g})"/>
  <ellipse cx="-24" cy="-42" rx="13" ry="7" fill="#fff" opacity=".5" transform="rotate(-32 -24 -42)"/>
  <g fill="${INK}"><g>${EYES[eyes]}</g>${MOUTH[mouth]}</g>
  <g fill="#f4516c" opacity=".35"><ellipse cx="-37" cy="3" rx="8" ry="5.5"/><ellipse cx="37" cy="3" rx="8" ry="5.5"/></g>${over}</g>`;
}
const svg = (body, w = 390, h = 300, cls = "art") => `<svg class="${cls}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${body}</svg>`;

export const art = {
  hero: () => svg(`${bits}<path d="M108 176Q195 60 282 176" stroke="#c9a77d" stroke-width="3" fill="none"/>
    ${[[140, 139], [168, 122], [195, 117], [222, 122], [250, 139]].map(([x, y], i) => heart(x, y + 13, 1.25, ["#ffc83d", "#6d7bf0", "#f4516c", "#41c4b6", "#ff9b8c"][i])).join("")}
    ${buddy(78, 200, .85, { eyes: "happy", mouth: "open", arms: [[-74, 38], [36, -28]] })}${buddy(312, 200, .85, { w: 1, eyes: "wink", arms: [[-36, -28], [74, 38]] })}`),
  card: () => svg(`${bits}${buddy(195, 118, 1.05, { eyes: "happy", legs: false, arms: [[-88, 66], [88, 66]] })}
    <rect x="88" y="158" width="214" height="112" rx="20" fill="#fff" stroke="#0001"/><path d="M88 196v-18q0-20 20-20h174q20 0 20 20v18z" fill="#f0706b"/><circle cx="96" cy="200" r="13" fill="#ff9b8c"/><circle cx="294" cy="200" r="13" fill="#ff9b8c"/>`),
  cake: () => svg(`${buddy(270, 140, 1.15, { w: 1, eyes: "happy", arms: [[-92, 62], [-30, 66]] })}
    <g><ellipse cx="150" cy="232" rx="82" ry="11" fill="#e7e3ea"/><path d="M92 178h116v44q0 10-58 10t-58-10z" fill="#ffe3b0"/><path d="M88 172q0-18 62-18t62 18v14q-6 14-13 0-8 18-17 0-8 14-16 0-8 18-17 0-8 14-16 0-9 16-17 0-7 14-14 0-8 10-14 0z" fill="#b7a1f5"/>
    ${[118, 150, 182].map((x, i) => `<rect x="${x - 4}" y="124" width="8" height="36" rx="3" fill="${["#41c4b6", "#ffc83d", "#f0706b"][i]}"/><path class="flame" d="M${x} 102q9 12 0 20-9-8 0-20z" fill="#ff9d2e"/>`).join("")}</g>`),
  about: () => svg(`${bits}${buddy(195, 158, 1.25, { arms: [[-80, 24], [70, -52]], mouth: "open" })}`),
  photo: () => svg(`${buddy(120, 130, 1.2, { arms: [[-46, 34], [56, 34]], legs: false, over: `<g transform="translate(4 10)"><rect x="-50" y="-10" width="100" height="62" rx="14" fill="#6d5fd6"/><rect x="-20" y="-20" width="40" height="16" rx="6" fill="#5648bd"/><circle cy="21" r="22" fill="#fff"/><circle cy="21" r="15" fill="#8fd0ff"/><circle cx="-5" cy="15" r="4" fill="#fff"/><rect x="28" y="-3" width="13" height="8" rx="3" fill="#ffc83d"/></g>` })}`, 240, 200),
  look: () => svg(buddy(70, 80, .75, { w: 1, eyes: "wink", mouth: "o", arms: [[-70, 34], [48, -18]], over: `<circle cx="22" cy="-16" r="21" fill="#cfeaff" opacity=".65"/><circle cx="22" cy="-16" r="21" fill="none" stroke="#6d5fd6" stroke-width="7"/><path d="M36 0l20 22" stroke="#6d5fd6" stroke-width="9" stroke-linecap="round"/>` }), 140, 160, "art small"),
  sign: emoji => svg(`${buddy(160, 160, 1, { arms: [[-76, 34], [84, 6]], eyes: "happy" })}<path d="M246 172V96" stroke="#c9a77d" stroke-width="8" stroke-linecap="round"/><rect x="196" y="16" width="100" height="92" rx="26" fill="#fff" stroke="#f0706b" stroke-width="7"/><text x="246" y="80" font-size="48" text-anchor="middle">${emoji}</text>`, 390, 270),
  i1: () => svg(`${buddy(100, 190, 1, { eyes: "happy", mouth: "open", arms: [[-74, 34], [74, -8]] })}${[[196, 152, 1.3], [222, 124, 1.6], [252, 92, 2]].map(([x, y, s]) => heart(x, y, s)).join("")}${buddy(312, 150, .8, { w: 1, arms: [[-74, -20], [74, 34]] })}`),
  i2: () => svg(`<g transform="rotate(-4 195 150)"><rect x="60" y="22" width="270" height="256" rx="18" fill="#fff"/><rect x="78" y="40" width="234" height="188" rx="10" fill="#8fd0ff"/><path d="M78 190q60-40 120-10t114-14v52q0 10-10 10H88q-10 0-10-10z" fill="#86d27f"/>${buddy(150, 146, .72, { eyes: "happy", mouth: "open", arms: [[-72, -40], [60, 30]] })}${buddy(236, 146, .72, { w: 1, eyes: "wink", arms: [[-60, 30], [72, -40]] })}${heart(195, 252, 1.4)}</g>`),
  i3: () => svg(`${buddy(195, 100, 1, { eyes: "star", mouth: "open", legs: false, arms: [[-70, 52], [70, 52]] })}<path d="M195 160q-60-24-140-10v112q80-12 140 10 60-22 140-10V150q-80-14-140 10z" fill="#fff"/><path d="M195 160v112" stroke="#0002" stroke-width="3"/>${heart(122, 196, 2.4)}<path d="M84 236q40-6 84 2M226 190q40-10 82-6M226 210q40-10 82-6M226 230q30-8 56-7" stroke="#c9a77d" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M318 226l34-86 13 5-34 86-14 9z" fill="#6d5fd6"/><path d="M318 226l13 5-14 9z" fill="#ffe3b0"/>`),
  i4: n => svg(`<rect x="104" y="30" width="182" height="180" rx="22" fill="#fff"/><path d="M104 80V52q0-22 22-22h138q22 0 22 22v28z" fill="#f0706b"/><path d="M150 18v26M240 18v26" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><text x="195" y="170" text-anchor="middle" font-size="82" font-weight="800" fill="#6d5fd6" font-family="Nunito,Vazirmatn">${n}</text>${buddy(76, 208, .72, { eyes: "happy", mouth: "open", arms: [[-70, -44], [70, -44]] })}${buddy(314, 208, .72, { w: 1, eyes: "happy", arms: [[-70, -44], [70, -44]] })}`),
  create: () => svg(buddy(75, 82, .72, { mouth: "open", arms: [[-72, -40], [72, -40]] }), 150, 160, "art small"),
  paint: () => svg(`${buddy(160, 84, .75, { w: 1, eyes: "happy", arms: [[-72, 34], [80, -22]] })}<path d="M214 78l22-54" stroke="#c9a77d" stroke-width="7" stroke-linecap="round"/><path d="M233 30q-4-18 12-28 6 20-4 32z" fill="#f0706b"/>${heart(80, 40, 1.3)}`, 320, 160),
  empty: () => svg(`${buddy(80, 90, .75, { eyes: "dot", mouth: "o" })}`, 160, 170, "art small"),
  phase: key => { const [eyes, mouth, w] = { period: ["dot", "o", 0], follicular: ["happy", "smile", 1], ovulation: ["star", "open", 0], luteal: ["dot", "smile", 1], pms: ["wink", "o", 0] }[key]; return `<g transform="translate(100 104) scale(.52)">${buddy(0, 0, 1, { eyes, mouth, w, legs: false, arms: [[-72, 30], [72, 30]] })}</g>`; },
  missing: () => svg(`${bits}${buddy(195, 160, 1.3, { eyes: "happy", arms: [[-26, 40], [26, 40]], over: heart(0, 44, 2.6) })}`),
  logo: () => svg(`<circle cx="40" cy="40" r="40" fill="#ffe9e4"/>${buddy(28, 46, .36, { eyes: "happy", legs: false, arms: [[-60, 30], [60, 30]] })}${buddy(54, 46, .36, { w: 1, legs: false, arms: [[-60, 30], [60, 30]] })}`, 80, 80, "logo"),
};

const I = {
  home: `<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>`, smile: `<circle cx="12" cy="12" r="9"/><path d="M8.5 14q3.5 3.5 7 0M9 9.5v.5M15 9.5v.5"/>`,
  cal: `<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8 3v4M16 3v4"/>`, book: `<path d="M12 6q-4-2.5-9-1.5V18q5-1 9 1.5 4-2.5 9-1.5V4.5Q16 3.5 12 6zM12 6v13.5"/>`,
  camera: `<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`, x: `<path d="M6 6l12 12M18 6L6 18"/>`, next: `<path d="M5 12h14M13 6l6 6-6 6"/>`, back: `<path d="M15 5l-7 7 7 7"/>`,
  search: `<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>`, user: `<circle cx="12" cy="8" r="4"/><path d="M4.5 20q1-6 7.5-6t7.5 6z"/>`,
  drop: `<path d="M12 3q7 8 7 12a7 7 0 0 1-14 0q0-4 7-12z"/>`, heart: `<path d="M12 20C3 14 3 5 8 5c2.5 0 4 2 4 3 0-1 1.5-3 4-3 5 0 5 9-4 15z"/>`,
  ring: `<circle cx="12" cy="15.5" r="5.5"/><path d="M9 2.5h6l2.5 3L12 10 6.5 5.5z"/>`, send: `<path d="M21 3L3 10.5l7 3 3 7zM10 13.5L21 3"/>`,
  gear: `<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>`, share: `<path d="M12 15V3M8 7l4-4 4 4M6 11H5v9h14v-9h-1"/>`,
  flame: `<path d="M12 3q6 5 6 11a6 6 0 0 1-12 0q0-3 2-5 1 2 2 2 2-3 2-8z"/>`, trash: `<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>`,
  shield: `<path d="M12 3l8 3v6q0 6-8 9-8-3-8-9V6zM8.5 12l2.5 2.5 4.5-5"/>`, at: `<circle cx="12" cy="12" r="4"/><path d="M16 12q0 3 2.5 3T21 12a9 9 0 1 0-4 7.5"/>`,
  globe: `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3q5 4 5 9t-5 9q-5-4-5-9t5-9z"/>`, phone: `<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>`,
  bell: `<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>`, sun: `<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>`,
  key: `<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l3 3"/>`, exit: `<path d="M10 4H5v16h5M9 12h11M16 8l4 4-4 4"/>`,
  image: `<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.5"/><path d="M4 17l5-4 3 2 4-4 4.5 4"/>`, doc: `<path d="M6 3h8l4 4v14H6zM9 12h6M9 16h6"/>`,
  chat: `<path d="M4 5h16v11h-9l-4 4v-4H4zM8 9.5h8M8 12.5h5"/>`, clip: `<path d="M19 11l-7.5 7.5a4.5 4.5 0 0 1-6.4-6.4L13 4.3a3 3 0 0 1 4.3 4.3l-7.7 7.7a1.5 1.5 0 0 1-2.2-2.2L14 7.6"/>`,
  mic: `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>`, play: `<path d="M8 5l11 7-11 7z"/>`, stop: `<rect x="7" y="7" width="10" height="10" rx="1.5"/>`,
  check: `<path d="M5 12.5l4.5 4.5L19 7.5"/>`, checks: `<path d="M2 12.5L6.5 17 15 8M11 16l1 1 9.5-9.5"/>`, clock: `<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>`,
  flash: `<path d="M13 3L6 13.5h5L10 21l8-11h-5.500z"/>`, turncam: `<path d="M4 11a8 8 0 0 1 14-4.500L20 8.500M20 4v4.500h-4.500M20 13a8 8 0 0 1-14 4.500L4 15.500M4 20v-4.500h4.5"/>`,
  lock: `<rect x="5.5" y="10.5" width="13" height="10" rx="2.5"/><path d="M8.5 10.500V8a3.5 3.5 0 0 1 7 0v2.5"/>`, unlink: `<path d="M10 14l-2.5 2.500a3.5 3.5 0 0 1-5-5L5 9M14 10l2.5-2.500a3.5 3.5 0 0 1 5 5L19 15M9 4v2.500M4.5 5.500L6 7M15 20v-2.500M19.5 18.500L18 17"/>`,
  pulse: `<path d="M3 12h4l2.5-6 4.5 12 2.5-6H21"/>`, mail: `<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="M4 8l8 5.500L20 8"/>`,
  copy: `<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.500H6A2.500 2.500 0 0 0 3.500 6v7A2.500 2.500 0 0 0 6 15.500h2.500"/>`,
  back2: `<path d="M9 7l-5 5 5 5M4 12h10a5 5 0 0 1 5 5v1"/>`,
  minus: `<path d="M5 12h14"/>`,
  dots: `<path d="M5 12h.01M12 12h.01M19 12h.01"/>`,
};
export const icon = (n, cls = "") => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;
