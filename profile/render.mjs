import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import * as simpleIcons from "simple-icons";
import subsetFont from "subset-font";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const CONFIG_PATH = path.join(__dirname, "config.json");
const DATA_PATH = path.join(__dirname, "data", "github.json");
const CARDS_DIR = path.join(__dirname, "cards");
const README_PATH = path.join(ROOT_DIR, "README.md");

const FONT_REGULAR_PATH = path.join(
  ROOT_DIR,
  "node_modules",
  "@fontsource",
  "jetbrains-mono",
  "files",
  "jetbrains-mono-latin-400-normal.woff2"
);
const FONT_BOLD_PATH = path.join(
  ROOT_DIR,
  "node_modules",
  "@fontsource",
  "jetbrains-mono",
  "files",
  "jetbrains-mono-latin-700-normal.woff2"
);

// Build lookup map of simple-icons by slug
const ICONS_BY_SLUG = new Map();
for (const value of Object.values(simpleIcons)) {
  if (value && typeof value === "object" && value.slug && value.path) {
    ICONS_BY_SLUG.set(value.slug, value);
  }
}

// Fallback clean line icons (24x24 viewBox) for brands missing from simple-icons
const FALLBACK_LINE_ICONS = {
  visualstudiocode: `<path d="M17 3l4 2v14l-4 2-9-8-3 2.5L3 14v-4l2-1.5L8 11l9-8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M17 3v18M8 11l9-5M8 13l9 5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>`,
  vscode: `<path d="M17 3l4 2v14l-4 2-9-8-3 2.5L3 14v-4l2-1.5L8 11l9-8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M17 3v18M8 11l9-5M8 13l9 5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>`,
  linkedin: `<rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M7.5 10.5V16.5M7.5 7.5v.01M11.5 16.5v-3.5a2 2 0 0 1 4 0v3.5M11.5 10.5v6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  css: `<path d="M4 3h16l-1.5 14.5L12 20.5l-6.5-3L4 3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8 8h8l-.5 4H8.5l.3 3 3.2 1 3.2-1 .2-2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  mail: `<rect x="3" y="5" width="18" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 7l8 6 8-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  default: `<rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M9 12l2 2 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
};

// Icon aliases for convenience
const ICON_ALIASES = {
  css3: "css",
  css: "css3",
  vscode: "visualstudiocode",
  visualstudiocode: "vscode",
  email: "gmail",
};

function renderIconMarkup(slug, x, y, size, color) {
  const normalized = String(slug || "").toLowerCase();
  const si =
    ICONS_BY_SLUG.get(normalized) ||
    ICONS_BY_SLUG.get(ICON_ALIASES[normalized]);

  if (si) {
    const scale = (size / 24).toFixed(4);
    return `<g transform="translate(${fmt(x)}, ${fmt(y)}) scale(${scale})"><path d="${si.path}" fill="${color}"/></g>`;
  }

  const lineSvg =
    FALLBACK_LINE_ICONS[normalized] ||
    FALLBACK_LINE_ICONS[ICON_ALIASES[normalized]] ||
    FALLBACK_LINE_ICONS.default;
  const scale = (size / 24).toFixed(4);
  return `<g transform="translate(${fmt(x)}, ${fmt(y)}) scale(${scale})" style="color:${color}">${lineSvg}</g>`;
}

// 5x7 crisp bitmap pixel font (each string is 5 chars wide, 7 rows tall)
const PIXEL_FONT_5X7 = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".####", "#....", "#....", "#..##", "#...#", "#...#", ".####"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  J: ["..###", "...#.", "...#.", "...#.", "#..#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  "0": [".###.", "#..##", "#.#.#", "#.#.#", "##..#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "..##.", ".#...", "#....", "#####"],
  "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
  "4": ["#...#", "#...#", "#...#", "#####", "....#", "....#", "....#"],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": [".###.", "#....", "####.", "#...#", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
  "-": [".....", ".....", ".....", ".###.", ".....", ".....", "....."],
  "_": [".....", ".....", ".....", ".....", ".....", ".....", "#####"],
  ".": [".....", ".....", ".....", ".....", ".....", "..#..", "..#.."],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
};

// Utility helpers
function fmt(n) {
  return Number.isInteger(n) ? String(n) : Number(n.toFixed(2)).toString();
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shortHash(text) {
  return createHash("sha1").update(String(text)).digest("hex").slice(0, 7);
}

// Deterministic PRNG (Mulberry32)
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapText(text, maxChars, maxLines = 2) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines = [];
  let line = "";
  for (const word of words) {
    if (!line) {
      line = word;
    } else if ((line + " " + word).length <= maxChars) {
      line += " " + word;
    } else {
      lines.push(line);
      line = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (line && lines.length < maxLines) {
    // Append remaining words if we stopped early
    const consumed = lines.join(" ").split(/\s+/).filter(Boolean).length;
    const rest = words.slice(consumed).join(" ");
    let finalLine = rest || line;
    if (finalLine.length > maxChars) {
      finalLine = finalLine.slice(0, maxChars - 1).trimEnd() + "…";
    }
    lines.push(finalLine);
  }
  return lines;
}

function formatNumber(n) {
  return Number(n || 0).toLocaleString("en-US");
}

function formatDateShort(isoDate) {
  if (!isoDate) return "";
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatMonthDay(isoDate) {
  if (!isoDate) return "";
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function formatDateRange(startIso, endIso) {
  if (!startIso || !endIso) return "—";
  if (startIso === endIso) return formatDateShort(startIso);
  const s = new Date(`${startIso}T00:00:00Z`);
  const e = new Date(`${endIso}T00:00:00Z`);
  if (s.getUTCFullYear() === e.getUTCFullYear()) {
    return `${formatMonthDay(startIso)} – ${formatMonthDay(endIso)}, ${e.getUTCFullYear()}`;
  }
  return `${formatDateShort(startIso)} – ${formatDateShort(endIso)}`;
}

// Compute contribution streaks from GitHub calendar
function computeStreaks(calendar) {
  const days = [];
  for (const week of calendar?.weeks || []) {
    for (const day of week.contributionDays || []) {
      days.push({
        date: day.date,
        count: Number(day.contributionCount || 0),
        level: contributionLevelToIndex(day.contributionLevel, day.contributionCount),
      });
    }
  }
  days.sort((a, b) => a.date.localeCompare(b.date));

  let longest = { length: 0, start: null, end: null, dates: new Set() };
  let runLen = 0;
  let runStart = null;
  let runDates = [];

  for (const day of days) {
    if (day.count > 0) {
      if (runLen === 0) runStart = day.date;
      runLen++;
      runDates.push(day.date);
      if (runLen > longest.length) {
        longest = {
          length: runLen,
          start: runStart,
          end: day.date,
          dates: new Set(runDates),
        };
      }
    } else {
      runLen = 0;
      runStart = null;
      runDates = [];
    }
  }

  // Current streak: allow today to be 0 if yesterday was active
  let current = { length: 0, start: null, end: null };
  let idx = days.length - 1;
  if (idx >= 0 && days[idx].count === 0 && idx - 1 >= 0 && days[idx - 1].count > 0) {
    idx--;
  }
  if (idx >= 0 && days[idx].count > 0) {
    const end = days[idx].date;
    let start = end;
    let count = 0;
    while (idx >= 0 && days[idx].count > 0) {
      start = days[idx].date;
      count++;
      idx--;
    }
    current = { length: count, start, end };
  }

  return {
    total: Number(calendar?.totalContributions ?? days.reduce((s, d) => s + d.count, 0)),
    longest,
    current,
  };
}

function contributionLevelToIndex(level, count = 0) {
  switch (level) {
    case "FIRST_QUARTILE":
      return 1;
    case "SECOND_QUARTILE":
      return 2;
    case "THIRD_QUARTILE":
      return 3;
    case "FOURTH_QUARTILE":
      return 4;
    case "NONE":
      return 0;
    default:
      if (count <= 0) return 0;
      if (count <= 2) return 1;
      if (count <= 5) return 2;
      if (count <= 9) return 3;
      return 4;
  }
}

// Sample fallback data (explicitly badged "Sample data" when used)
function buildSampleData(config) {
  const rng = mulberry32(42077);
  const weeks = [];
  const today = new Date("2026-12-22T00:00:00Z");
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 364);
  // Align to Sunday
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());

  let total = 0;
  let cursor = new Date(start);
  for (let w = 0; w < 53; w++) {
    const contributionDays = [];
    for (let d = 0; d < 7; d++) {
      if (cursor > today) break;
      const inStreak = w >= 28 && w <= 31 && (w !== 31 || d <= 2);
      let count = 0;
      if (inStreak) {
        count = 2 + Math.floor(rng() * 8);
      } else if (rng() > 0.45) {
        count = 1 + Math.floor(rng() * 6);
      }
      total += count;
      contributionDays.push({
        date: cursor.toISOString().slice(0, 10),
        contributionCount: count,
        contributionLevel:
          count === 0
            ? "NONE"
            : count <= 2
            ? "FIRST_QUARTILE"
            : count <= 4
            ? "SECOND_QUARTILE"
            : count <= 6
            ? "THIRD_QUARTILE"
            : "FOURTH_QUARTILE",
        weekday: d,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    if (contributionDays.length) {
      weeks.push({
        firstDay: contributionDays[0].date,
        contributionDays,
      });
    }
  }

  return {
    isSample: true,
    username: config.username,
    stats: {
      commits: 412,
      pullRequests: 28,
      issues: 14,
      stars: 19,
      repos: 20,
      followers: 12,
    },
    calendar: {
      totalContributions: total,
      weeks,
    },
    languages: [
      { name: "JavaScript", size: 480000, percent: 48 },
      { name: "TypeScript", size: 280000, percent: 28 },
      { name: "CSS", size: 140000, percent: 14 },
      { name: "HTML", size: 100000, percent: 10 },
    ],
  };
}

// Convert profile photo into a 40x40 grid of background flags + normalized luminance (0..1)
async function processPortrait(photoPath) {
  const SIZE = 40;
  const img = sharp(photoPath);
  const meta = await img.metadata();
  const w = meta.width || 1000;
  const h = meta.height || 1000;

  // Crop centered square framing hair, face, and top of shirt collar
  const side = Math.min(w, Math.round(h * 0.88));
  const left = Math.max(0, Math.round((w - side) / 2));
  const top = Math.max(0, Math.round(h * 0.05));
  const safeTop = Math.min(top, Math.max(0, h - side));

  const { data } = await img
    .extract({ left, top: safeTop, width: side, height: side })
    .resize(SIZE, SIZE, { kernel: "lanczos3" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const lum = new Float32Array(SIZE * SIZE);
  const chroma = new Float32Array(SIZE * SIZE);

  for (let i = 0; i < SIZE * SIZE; i++) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    chroma[i] = Math.max(r, g, b) - Math.min(r, g, b);
  }

  // Flood-fill near-white studio background from all 4 borders
  const isBg = new Uint8Array(SIZE * SIZE);
  const queue = [];
  const pushIfBg = (x, y) => {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    const idx = y * SIZE + x;
    if (isBg[idx]) return;
    if (lum[idx] >= 246 && chroma[idx] <= 10) {
      isBg[idx] = 1;
      queue.push(idx);
    }
  };

  for (let x = 0; x < SIZE; x++) {
    pushIfBg(x, 0);
    pushIfBg(x, SIZE - 1);
  }
  for (let y = 0; y < SIZE; y++) {
    pushIfBg(0, y);
    pushIfBg(SIZE - 1, y);
  }
  while (queue.length) {
    const idx = queue.pop();
    const x = idx % SIZE;
    const y = Math.floor(idx / SIZE);
    pushIfBg(x + 1, y);
    pushIfBg(x - 1, y);
    pushIfBg(x, y + 1);
    pushIfBg(x, y - 1);
  }

  // Also grab percentile range of foreground luminance for punchy facial contrast
  const fgLums = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (!isBg[i]) fgLums.push(lum[i]);
  }
  fgLums.sort((a, b) => a - b);
  const pLow = fgLums[Math.floor(fgLums.length * 0.04)] ?? 20;
  const pHigh = fgLums[Math.floor(fgLums.length * 0.96)] ?? 235;
  const span = Math.max(1, pHigh - pLow);

  const grid = [];
  for (let y = 0; y < SIZE; y++) {
    const row = [];
    for (let x = 0; x < SIZE; x++) {
      const idx = y * SIZE + x;
      if (isBg[idx]) {
        row.push({ bg: true, shade: -1 });
      } else {
        const norm = Math.max(0, Math.min(1, (lum[idx] - pLow) / span));
        // Gentle gamma to separate facial midtones cleanly
        const curved = Math.pow(norm, 0.92);
        const shade = Math.min(6, Math.max(0, Math.floor(curved * 7)));
        row.push({ bg: false, shade });
      }
    }
    grid.push(row);
  }

  return { size: SIZE, grid };
}

// Font subsetting per card
let cachedFontRegular = null;
let cachedFontBold = null;

async function loadFonts() {
  if (!cachedFontRegular) cachedFontRegular = await readFile(FONT_REGULAR_PATH);
  if (!cachedFontBold) cachedFontBold = await readFile(FONT_BOLD_PATH);
}

async function buildFontFaceCss(regularChars, boldChars) {
  await loadFonts();
  const clean = (str) =>
    Array.from(new Set(String(str || "") + " "))
      .sort()
      .join("");

  const regSet = clean(regularChars);
  const boldSet = clean(boldChars);

  const regBuf = await subsetFont(cachedFontRegular, regSet, {
    targetFormat: "woff2",
  });
  let css = `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:400;font-display:block;src:url(data:font/woff2;base64,${regBuf.toString("base64")}) format('woff2');}`;

  if (boldChars && boldChars.trim().length > 0) {
    const boldBuf = await subsetFont(cachedFontBold, boldSet, {
      targetFormat: "woff2",
    });
    css += `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:700;font-display:block;src:url(data:font/woff2;base64,${boldBuf.toString("base64")}) format('woff2');}`;
  }
  return css;
}

// Wrap finished SVG document with metadata, font-face, card chrome, and reduced-motion guard
async function wrapSvg({
  width,
  height,
  title,
  theme,
  regularText = "",
  boldText = "",
  styles = "",
  body = "",
  defs = "",
  sampleBadge = false,
}) {
  const badgeText = sampleBadge ? "Sample data" : "";
  const fontCss = await buildFontFaceCss(
    `${regularText}${badgeText}`,
    boldText
  );

  const badgeMarkup = sampleBadge
    ? `<g transform="translate(${fmt(width - 108)}, 16)">
        <rect width="90" height="22" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
        <text x="45" y="14.5" text-anchor="middle" font-size="10" fill="${theme.secondary}">Sample data</text>
      </g>`
    : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
  <title>${escapeXml(title)}</title>
  <defs>${defs}</defs>
  <style>
    ${fontCss}
    svg { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    text { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    @media (prefers-reduced-motion: no-preference) {
      ${styles}
    }
    @media (prefers-reduced-motion: reduce) {
      * { animation: none !important; transition: none !important; }
    }
  </style>
  <rect x="0.75" y="0.75" width="${fmt(width - 1.5)}" height="${fmt(height - 1.5)}" rx="16" fill="${theme.card}" stroke="${theme.border}" stroke-width="1.5"/>
  ${body}
  ${badgeMarkup}
</svg>
`;
}

// ---------- Card 1: Header (1280 x 420) ----------
async function renderHeader(config, portrait, mode, theme) {
  const W = 1280;
  const H = 420;
  const dur = "12s";

  // Left: 40x40 rounded-square face portrait
  const pSize = portrait.size; // 40
  const pCell = 7.4;
  const pGap = 1.4;
  const pPitch = pCell + pGap; // 8.8
  const pTotal = pSize * pPitch - pGap; // 350.6
  const pX0 = 46;
  const pY0 = (H - pTotal) / 2;

  const portraitRects = [];
  for (let y = 0; y < pSize; y++) {
    for (let x = 0; x < pSize; x++) {
      const cell = portrait.grid[y][x];
      const rx = pX0 + x * pPitch;
      const ry = pY0 + y * pPitch;
      // Diagonal wave bucket 0..19
      const wave = Math.floor(((x + y) / ((pSize - 1) * 2)) * 19.99);
      let fill;
      if (cell.bg) {
        fill = theme.squares[0];
      } else {
        // Flip shade mapping between light and dark so it always reads as a face:
        // In light mode: dark pixels (shade 0) -> deepest crimson (portrait[6])
        // In dark mode:  bright pixels (shade 6) -> brightest highlight (portrait[6])
        const idx = mode === "light" ? 6 - cell.shade : cell.shade;
        fill = theme.portrait[idx];
      }
      const cls = cell.bg ? "bg-px" : `px w${wave}`;
      portraitRects.push(
        `<rect class="${cls}" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(pCell)}" height="${fmt(pCell)}" rx="1.8" fill="${fill}"/>`
      );
    }
  }

  // Right: 5x7 pixel font name on a square grid
  const rawName = String(config.shortName || config.username || "DEV")
    .toUpperCase()
    .slice(0, 8);
  const chars = Array.from(rawName);
  const textCols = chars.length * 5 + Math.max(0, chars.length - 1);
  // Scale grid width proportionally for short names so letters stay bold and balanced
  const gridCols = Math.max(29, textCols + 6);
  const gridRows = 9;
  const offsetCol = Math.floor((gridCols - textCols) / 2);
  const offsetRow = 1;

  const isLetter = new Uint8Array(gridCols * gridRows);
  chars.forEach((ch, ci) => {
    const glyph = PIXEL_FONT_5X7[ch] || PIXEL_FONT_5X7[" "];
    const startCol = offsetCol + ci * 6;
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 5; c++) {
        if (glyph[r][c] === "#") {
          const gx = startCol + c;
          const gy = offsetRow + r;
          if (gx >= 0 && gx < gridCols && gy >= 0 && gy < gridRows) {
            isLetter[gy * gridCols + gx] = 1;
          }
        }
      }
    }
  });

  const rightX0 = 436;
  const availW = W - rightX0 - 44; // 800
  const maxGridH = 192;
  const nPitch = Math.min(availW / gridCols, maxGridH / gridRows);
  const nGap = Math.max(2.6, nPitch * 0.16);
  const nCell = nPitch - nGap;
  const nY0 = 86 + (maxGridH - gridRows * nPitch) / 2;
  const rng = mulberry32(99117);

  const nameRects = [];
  const nameBgRects = [];
  const nameHighlightColor = mode === "light" ? "#9A0B10" : "#FF5A5E";
  const nameCoreColor = mode === "light" ? "#E1141A" : "#FF5A5E";
  const nameSweepColor = mode === "light" ? "#FF8A8E" : "#FFD4D6";

  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const idx = r * gridCols + c;
      const gx = rightX0 + c * nPitch;
      const gy = nY0 + r * nPitch;
      const randLevel = rng() < 0.36 ? 0 : rng() < 0.66 ? 1 : rng() < 0.88 ? 2 : 3;
      const startColor = theme.squares[randLevel];
      const wave = Math.min(23, Math.floor((c / (gridCols - 1)) * 23.99));

      if (isLetter[idx]) {
        const fill = r === offsetRow || r === offsetRow + 6 ? nameHighlightColor : nameCoreColor;
        nameBgRects.push(
          `<rect class="ng" x="${fmt(gx)}" y="${fmt(gy)}" width="${fmt(nCell)}" height="${fmt(nCell)}" rx="2.4" fill="${startColor}" opacity="0"/>`
        );
        nameRects.push(
          `<rect class="nl nc${wave}" x="${fmt(gx)}" y="${fmt(gy)}" width="${fmt(nCell)}" height="${fmt(nCell)}" rx="2.4" fill="${fill}"/>`
        );
      } else {
        nameBgRects.push(
          `<rect x="${fmt(gx)}" y="${fmt(gy)}" width="${fmt(nCell)}" height="${fmt(nCell)}" rx="2.4" fill="${theme.squares[0]}"/>`
        );
        if (randLevel > 0) {
          nameBgRects.push(
            `<rect class="ng" x="${fmt(gx)}" y="${fmt(gy)}" width="${fmt(nCell)}" height="${fmt(nCell)}" rx="2.4" fill="${startColor}" opacity="0"/>`
          );
        }
      }
    }
  }

  // Right metadata under the name grid
  const metaY = nY0 + gridRows * nPitch + 34;
  const topEyebrow = `@${config.username}  ·  ${config.fullName}`;
  const roleLines = wrapText(config.role, 56, 2);
  const locationParts = [];
  if (config.location) locationParts.push(config.location);
  locationParts.push("open to freelance & collaborations");
  const subMeta = locationParts.join("  ·  ");

  // Soft diagonal light sweep bar clipped to name grid
  const gridW = gridCols * nPitch - nGap;
  const gridH = gridRows * nPitch - nGap;
  const defs = `
    <clipPath id="name-clip-${mode}">
      <rect x="${fmt(rightX0)}" y="${fmt(nY0)}" width="${fmt(gridW)}" height="${fmt(gridH)}" rx="4"/>
    </clipPath>
    <linearGradient id="sweep-${mode}" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${nameSweepColor}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${nameSweepColor}" stop-opacity="${mode === "light" ? "0.55" : "0.62"}"/>
      <stop offset="100%" stop-color="${nameSweepColor}" stop-opacity="0"/>
    </linearGradient>
  `;

  // Keyframes:
  // Portrait: builds 0%..20%, holds 20%..89%, clears 89%..96%
  // Name grid: 0%..12% shows random contribution graph, 12%..28% name lights up L->R while random fades,
  // 34%..52% soft light sweep, holds 28%..89%, clears 89%..96%
  let waveStyles = "";
  for (let w = 0; w < 20; w++) {
    const t0 = (w * 0.65).toFixed(2);
    const t1 = (t0 * 1 + 5.5).toFixed(2);
    const c0 = (88 + w * 0.28).toFixed(2);
    const c1 = (c0 * 1 + 3.2).toFixed(2);
    waveStyles += `
      .w${w} { animation: pxp-${w} ${dur} ease-in-out infinite; }
      @keyframes pxp-${w} {
        0%, ${t0}% { opacity: 0; }
        ${t1}%, ${c0}% { opacity: 1; }
        ${c1}%, 100% { opacity: 0; }
      }`;
  }

  let nameColStyles = "";
  for (let c = 0; c < 24; c++) {
    const t0 = (11 + c * 0.68).toFixed(2);
    const t1 = (t0 * 1 + 3.2).toFixed(2);
    const c0 = (89 + c * 0.22).toFixed(2);
    const c1 = (c0 * 1 + 2.8).toFixed(2);
    nameColStyles += `
      .nc${c} { animation: nlp-${c} ${dur} cubic-bezier(.22,1,.36,1) infinite; }
      @keyframes nlp-${c} {
        0%, ${t0}% { opacity: 0; transform: scale(0.6); }
        ${t1}%, ${c0}% { opacity: 1; transform: scale(1); }
        ${c1}%, 100% { opacity: 0; transform: scale(0.7); }
      }`;
  }

  const styles = `
    .px { transform-box: fill-box; transform-origin: center; }
    .nl { transform-box: fill-box; transform-origin: center; }
    .bg-px { animation: bgFade ${dur} ease-in-out infinite; }
    @keyframes bgFade {
      0%, 4% { opacity: 0.25; }
      14%, 90% { opacity: 1; }
      97%, 100% { opacity: 0.25; }
    }
    .ng { animation: ngCycle ${dur} ease-in-out infinite; }
    @keyframes ngCycle {
      0% { opacity: 0; }
      4%, 13% { opacity: 1; }
      28%, 95% { opacity: 0; }
      100% { opacity: 0; }
    }
    .sweep-bar { animation: sweepAnim ${dur} ease-in-out infinite; }
    @keyframes sweepAnim {
      0%, 34% { transform: translateX(-180px); opacity: 0; }
      38% { opacity: 1; }
      52% { opacity: 1; }
      56% { transform: translateX(${fmt(gridW + 120)}px); opacity: 0; }
      100% { transform: translateX(${fmt(gridW + 120)}px); opacity: 0; }
    }
    .hd-meta { animation: metaAnim ${dur} ease-in-out infinite; }
    @keyframes metaAnim {
      0%, 20% { opacity: 0; transform: translateY(6px); }
      27%, 89% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; transform: translateY(-4px); }
    }
    ${waveStyles}
    ${nameColStyles}
  `;

  // Subtle decorative border corner dots
  const body = `
    <g>
      <rect x="${fmt(pX0 - 12)}" y="${fmt(pY0 - 12)}" width="${fmt(pTotal + 24)}" height="${fmt(pTotal + 24)}" rx="12" fill="none" stroke="${theme.border}" stroke-width="1" stroke-dasharray="4 4"/>
      ${portraitRects.join("")}
    </g>

    <g class="hd-meta">
      <rect x="${fmt(rightX0)}" y="56" width="10" height="10" rx="2" fill="${theme.squares[3]}"/>
      <text x="${fmt(rightX0 + 18)}" y="65" font-size="13" font-weight="700" fill="${theme.secondary}" letter-spacing="0.8">${escapeXml(topEyebrow)}</text>
    </g>

    <g>
      ${nameBgRects.join("")}
      ${nameRects.join("")}
      <g clip-path="url(#name-clip-${mode})">
        <g transform="translate(${fmt(rightX0)}, ${fmt(nY0)}) skewX(-18)">
          <rect class="sweep-bar" x="0" y="-10" width="120" height="${fmt(gridH + 20)}" fill="url(#sweep-${mode})" opacity="0"/>
        </g>
      </g>
    </g>

    <g class="hd-meta">
      ${roleLines
        .map(
          (ln, i) =>
            `<text x="${fmt(rightX0)}" y="${fmt(metaY + i * 24)}" font-size="17" font-weight="700" fill="${theme.text}">${escapeXml(ln)}</text>`
        )
        .join("")}
      <g transform="translate(${fmt(rightX0)}, ${fmt(metaY + roleLines.length * 24 + 10)})">
        <rect x="0" y="0" width="8" height="8" rx="1.5" fill="${theme.squares[4]}"/>
        <rect x="11" y="0" width="8" height="8" rx="1.5" fill="${theme.squares[3]}"/>
        <rect x="22" y="0" width="8" height="8" rx="1.5" fill="${theme.squares[2]}"/>
        <text x="40" y="8.5" font-size="13" fill="${theme.secondary}">${escapeXml(subMeta)}</text>
      </g>
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — GitHub Profile Header`,
    theme,
    regularText: `${subMeta}${topEyebrow}`,
    boldText: `${topEyebrow}${roleLines.join("")}`,
    defs,
    styles,
    body,
  });
}

// ---------- Card 2: About (git log --graph) ----------
async function renderAbout(config, mode, theme) {
  const W = 1280;
  const items = config.about || [];
  const rowH = 48;
  const topY = 82;
  const H = Math.max(240, topY + items.length * rowH + 34);
  const dur = "12s";

  const branchX = 68;
  const lineStartY = topY + 14;
  const lineEndY = topY + (items.length - 1) * rowH + 14;
  const lineLen = Math.max(10, lineEndY - lineStartY);

  const regularChars = ["$ git log --graph --oneline --decorate", "(HEAD -> main)"];
  const boldChars = ["ABOUT"];

  const rowsMarkup = items.map((entry, idx) => {
    const hash = shortHash(`${entry.message}|${entry.date}`);
    const cy = topY + idx * rowH + 14;
    const isHead = idx === 0;
    const msg = entry.message;
    const dateStr = entry.date;
    regularChars.push(hash, msg, dateStr);
    if (isHead) boldChars.push(msg, "HEAD -> main");

    const t0 = 10 + idx * 4.2;
    const t1 = t0 + 4;
    const c0 = 88 + idx * 1.1;
    const c1 = c0 + 3.5;

    const headBadge = isHead
      ? `<text x="206" y="${fmt(cy + 4.5)}" font-size="13" font-weight="700" fill="${theme.squares[mode === "light" ? 3 : 4]}">(HEAD -&gt; main)</text>`
      : "";
    const msgX = isHead ? 344 : 206;
    const nodeColor = isHead ? theme.squares[mode === "light" ? 3 : 4] : theme.squares[2];

    return `
      <g class="gl-r${idx}">
        <rect x="${fmt(branchX - 7)}" y="${fmt(cy - 7)}" width="14" height="14" rx="3" fill="${nodeColor}" stroke="${theme.card}" stroke-width="2"/>
        <text x="108" y="${fmt(cy + 4.5)}" font-size="14" fill="${theme.squares[mode === "light" ? 4 : 4]}">${escapeXml(hash)}</text>
        ${headBadge}
        <text x="${msgX}" y="${fmt(cy + 4.5)}" font-size="14.5" font-weight="${isHead ? "700" : "400"}" fill="${theme.text}">${escapeXml(msg)}</text>
        <text x="${W - 44}" y="${fmt(cy + 4.5)}" text-anchor="end" font-size="13" fill="${theme.secondary}">${escapeXml(dateStr)}</text>
      </g>
      <style>
        @media (prefers-reduced-motion: no-preference) {
          .gl-r${idx} { animation: glRow${idx} ${dur} cubic-bezier(.22,1,.36,1) infinite; }
          @keyframes glRow${idx} {
            0%, ${t0.toFixed(1)}% { opacity: 0; transform: translateX(-10px); }
            ${t1.toFixed(1)}%, ${c0.toFixed(1)}% { opacity: 1; transform: translateX(0); }
            ${c1.toFixed(1)}%, 100% { opacity: 0; transform: translateX(-6px); }
          }
        }
      </style>
    `;
  });

  // Extract inline <style> blocks into main styles so SVG stays clean
  const cleanRows = [];
  const rowStyles = [];
  for (const r of rowsMarkup) {
    const match = r.match(/<style>([\s\S]*?)<\/style>/);
    if (match) {
      rowStyles.push(match[1].replace(/@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*)\}/, "$1"));
      cleanRows.push(r.replace(match[0], ""));
    } else {
      cleanRows.push(r);
    }
  }

  const styles = `
    .gl-line {
      stroke-dasharray: ${fmt(lineLen)};
      stroke-dashoffset: 0;
      animation: glDraw ${dur} ease-in-out infinite;
    }
    @keyframes glDraw {
      0%, 6% { stroke-dashoffset: ${fmt(lineLen)}; opacity: 0.4; }
      26%, 89% { stroke-dashoffset: 0; opacity: 1; }
      95%, 100% { stroke-dashoffset: ${fmt(lineLen)}; opacity: 0.2; }
    }
    .gl-head { animation: glCmd ${dur} ease-in-out infinite; }
    @keyframes glCmd {
      0%, 2% { opacity: 0; }
      8%, 90% { opacity: 1; }
      96%, 100% { opacity: 0; }
    }
    ${rowStyles.join("\n")}
  `;

  // Faint horizontal guide lines
  const guides = items
    .slice(0, -1)
    .map(
      (_, i) =>
        `<line x1="108" y1="${fmt(topY + (i + 1) * rowH - 10)}" x2="${W - 44}" y2="${fmt(topY + (i + 1) * rowH - 10)}" stroke="${theme.border}" stroke-width="1" stroke-dasharray="2 5" opacity="0.55"/>`
    )
    .join("");

  const body = `
    <g class="gl-head">
      <rect x="44" y="26" width="10" height="10" rx="2" fill="${theme.squares[3]}"/>
      <rect x="57" y="26" width="10" height="10" rx="2" fill="${theme.squares[2]}"/>
      <text x="78" y="35.5" font-size="13" font-weight="700" fill="${theme.text}" letter-spacing="1.2">ABOUT</text>
      <text x="150" y="35.5" font-size="13" fill="${theme.secondary}">$ git log --graph --oneline --decorate</text>
      <line x1="44" y1="54" x2="${W - 44}" y2="54" stroke="${theme.border}" stroke-width="1"/>
    </g>

    ${guides}
    <line class="gl-line" x1="${branchX}" y1="${fmt(lineStartY)}" x2="${branchX}" y2="${fmt(lineEndY)}" stroke="${theme.squares[mode === "light" ? 2 : 3]}" stroke-width="3" stroke-linecap="round"/>
    ${cleanRows.join("")}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `About ${config.fullName} — Git Log`,
    theme,
    regularText: regularChars.join(""),
    boldText: boldChars.join(""),
    styles,
    body,
  });
}

// ---------- Card 3: Stack (8 square tiles per row) ----------
async function renderStack(config, mode, theme) {
  const W = 1280;
  const items = (config.stack || []).slice(0, 16);
  const cols = 8;
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const tileW = 136;
  const tileH = 104;
  const gapX = 14;
  const gapY = 14;
  const gridW = cols * tileW + (cols - 1) * gapX;
  const x0 = (W - gridW) / 2;
  const y0 = 72;
  const H = y0 + rows * tileH + (rows - 1) * gapY + 36;
  const dur = "12s";

  const regularChars = ["16 tools & technologies"];
  const boldChars = ["STACK"];

  const tileStyles = [];
  const tiles = items.map((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const tx = x0 + col * (tileW + gapX);
    const ty = y0 + row * (tileH + gapY);
    const cx = tx + tileW / 2;
    const cy = ty + tileH / 2;
    const accent = theme.squares[mode === "light" ? 3 : 4];
    const iconColor = theme.text;

    regularChars.push(item.name);

    const t0 = 5 + idx * 1.4;
    const t1 = t0 + 3.8;
    const c0 = 88 + idx * 0.45;
    const c1 = c0 + 2.6;

    tileStyles.push(`
      .st-t${idx} {
        transform-box: fill-box;
        transform-origin: center;
        animation: stFlip${idx} ${dur} cubic-bezier(.22,1,.36,1) infinite;
      }
      @keyframes stFlip${idx} {
        0%, ${t0.toFixed(1)}% { opacity: 0; transform: scaleX(0.08); }
        ${t1.toFixed(1)}%, ${c0.toFixed(1)}% { opacity: 1; transform: scaleX(1); }
        ${c1.toFixed(1)}%, 100% { opacity: 0; transform: scaleX(0.08); }
      }
    `);

    const iconMarkup = renderIconMarkup(item.icon, cx - 18, ty + 20, 36, iconColor);

    return `
      <g class="st-t${idx}">
        <rect x="${fmt(tx)}" y="${fmt(ty)}" width="${tileW}" height="${tileH}" rx="12" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1.2"/>
        <rect x="${fmt(tx + 10)}" y="${fmt(ty + 10)}" width="6" height="6" rx="1.5" fill="${accent}" opacity="0.85"/>
        ${iconMarkup}
        <text x="${fmt(cx)}" y="${fmt(ty + tileH - 18)}" text-anchor="middle" font-size="12.5" fill="${theme.text}">${escapeXml(item.name)}</text>
      </g>
    `;
  });

  const subtitle = `${items.length} tools & technologies`;
  const styles = tileStyles.join("\n");

  const body = `
    <g>
      <rect x="44" y="26" width="10" height="10" rx="2" fill="${theme.squares[3]}"/>
      <rect x="57" y="26" width="10" height="10" rx="2" fill="${theme.squares[2]}"/>
      <text x="78" y="35.5" font-size="13" font-weight="700" fill="${theme.text}" letter-spacing="1.2">STACK</text>
      <text x="${W - 44}" y="35.5" text-anchor="end" font-size="12.5" fill="${theme.secondary}">${escapeXml(subtitle)}</text>
    </g>
    ${tiles.join("")}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — Tech Stack`,
    theme,
    regularText: `${regularChars.join("")}${subtitle}`,
    boldText: boldChars.join(""),
    styles,
    body,
  });
}

// ---------- Card 4: Stats (630 x 360, half width) ----------
async function renderStats(config, data, mode, theme) {
  const W = 630;
  const H = 360;
  const dur = "11s";
  const stats = data.stats || {};
  const metrics = [
    { label: "Commits", value: Number(stats.commits || 0) },
    { label: "PRs", value: Number(stats.pullRequests || 0) },
    { label: "Issues", value: Number(stats.issues || 0) },
    { label: "Stars", value: Number(stats.stars || 0) },
    { label: "Repos", value: Number(stats.repos || 0) },
  ];

  // Log scale so small counts still display cleanly alongside large counts
  const maxLog = Math.max(
    1,
    ...metrics.map((m) => Math.log10(Math.max(0, m.value) + 1))
  );
  const maxBlocks = 10;
  const blockW = 72;
  const blockH = 16;
  const blockGap = 4;
  const colGap = 32;
  const totalW = metrics.length * blockW + (metrics.length - 1) * colGap;
  const x0 = (W - totalW) / 2;
  const baseY = 294;

  const regularChars = ["log scale", "followers", ...metrics.map((m) => m.label)];
  const boldChars = ["STATS", ...metrics.map((m) => formatNumber(m.value))];

  const blockStyles = [];
  const towers = [];
  let blockCounter = 0;

  metrics.forEach((m, colIdx) => {
    const cx = x0 + colIdx * (blockW + colGap) + blockW / 2;
    const bx = x0 + colIdx * (blockW + colGap);
    const count =
      m.value <= 0
        ? 0
        : Math.max(1, Math.round((Math.log10(m.value + 1) / maxLog) * maxBlocks));

    // Base marker when value is 0 (no ghost slots overlapping the numbers)
    if (count === 0) {
      towers.push(
        `<rect x="${fmt(bx)}" y="${fmt(baseY - 4)}" width="${blockW}" height="4" rx="2" fill="${theme.border}" opacity="0.9"/>`
      );
    }

    // Stacked colored blocks dropping in from bottom up
    for (let s = 0; s < count; s++) {
      const sy = baseY - (s + 1) * (blockH + blockGap) + blockGap;
      const ratio = count <= 1 ? 1 : s / (count - 1);
      const shadeIdx = Math.min(4, Math.max(1, Math.round(1 + ratio * 3)));
      const fill = theme.squares[shadeIdx];
      const cls = `sb-${blockCounter++}`;
      const t0 = 4 + colIdx * 3.2 + s * 1.1;
      const t1 = t0 + 3.6;
      const c0 = 88 + colIdx * 0.9 + s * 0.35;
      const c1 = c0 + 2.6;

      blockStyles.push(`
        .${cls} { animation: sbDrop-${cls} ${dur} cubic-bezier(.22,1,.36,1) infinite; }
        @keyframes sbDrop-${cls} {
          0%, ${t0.toFixed(1)}% { opacity: 0; transform: translateY(-18px); }
          ${t1.toFixed(1)}%, ${c0.toFixed(1)}% { opacity: 1; transform: translateY(0); }
          ${c1.toFixed(1)}%, 100% { opacity: 0; transform: translateY(8px); }
        }
      `);
      towers.push(
        `<rect class="${cls}" x="${fmt(bx)}" y="${fmt(sy)}" width="${blockW}" height="${blockH}" rx="3.5" fill="${fill}"/>`
      );
    }

    // Number resting cleanly on top of the tower
    const topY =
      count === 0
        ? baseY - 14
        : baseY - count * (blockH + blockGap) + blockGap - 12;
    const labelCls = `sn-${colIdx}`;
    const lt0 = 10 + colIdx * 3.2 + count * 0.9;
    const lt1 = lt0 + 3.8;
    blockStyles.push(`
      .${labelCls} { animation: snPop-${colIdx} ${dur} ease-out infinite; }
      @keyframes snPop-${colIdx} {
        0%, ${lt0.toFixed(1)}% { opacity: 0; }
        ${lt1.toFixed(1)}%, 89% { opacity: 1; }
        95%, 100% { opacity: 0; }
      }
    `);

    towers.push(
      `<text class="${labelCls}" x="${fmt(cx)}" y="${fmt(topY)}" text-anchor="middle" font-size="16" font-weight="700" fill="${theme.text}">${escapeXml(formatNumber(m.value))}</text>`
    );
    towers.push(
      `<text x="${fmt(cx)}" y="${baseY + 24}" text-anchor="middle" font-size="12.5" fill="${theme.secondary}">${escapeXml(m.label)}</text>`
    );
  });

  const footerNote = `${formatNumber(stats.followers || 0)} followers  ·  log scale`;
  regularChars.push(footerNote);

  const body = `
    <g>
      <rect x="32" y="24" width="10" height="10" rx="2" fill="${theme.squares[3]}"/>
      <rect x="45" y="24" width="10" height="10" rx="2" fill="${theme.squares[2]}"/>
      <text x="66" y="33.5" font-size="13" font-weight="700" fill="${theme.text}" letter-spacing="1.2">STATS</text>
      ${
        data.isSample
          ? ""
          : `<text x="${W - 32}" y="33.5" text-anchor="end" font-size="11.5" fill="${theme.secondary}">${escapeXml(footerNote)}</text>`
      }
    </g>
    <line x1="32" y1="${baseY + 4}" x2="${W - 32}" y2="${baseY + 4}" stroke="${theme.border}" stroke-width="1.2"/>
    ${towers.join("")}
    ${
      data.isSample
        ? `<text x="32" y="340" font-size="11" fill="${theme.secondary}">${escapeXml(footerNote)}</text>`
        : `<text x="${W / 2}" y="342" text-anchor="middle" font-size="11" fill="${theme.secondary}">public activity · past 12 months</text>`
    }
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — GitHub Stats`,
    theme,
    regularText: `${regularChars.join("")}public activity · past 12 months`,
    boldText: boldChars.join(""),
    styles: blockStyles.join("\n"),
    body,
    sampleBadge: Boolean(data.isSample),
  });
}

// ---------- Card 5: Languages (630 x 360, half width) ----------
async function renderLanguages(config, data, mode, theme) {
  const W = 630;
  const H = 360;
  const dur = "11s";

  const rawLangs = (data.languages || []).filter((l) => Number(l.size || l.percent || 0) > 0);
  const top = rawLangs.slice(0, 4);
  const restSize = rawLangs
    .slice(4)
    .reduce((s, l) => s + Number(l.size || l.percent || 0), 0);
  const entries = top.map((l) => ({
    name: l.name,
    value: Number(l.size || l.percent || 0),
  }));
  if (restSize > 0) entries.push({ name: "Other", value: restSize });

  const sumVal = Math.max(1, entries.reduce((s, e) => s + e.value, 0));
  // Largest-remainder rounding to EXACTLY 100 squares (1 square = 1%)
  const quotas = entries.map((e, i) => {
    const exact = (e.value / sumVal) * 100;
    return {
      i,
      name: e.name,
      exact,
      count: Math.floor(exact),
      rem: exact - Math.floor(exact),
    };
  });
  let remaining = 100 - quotas.reduce((s, q) => s + q.count, 0);
  quotas
    .slice()
    .sort((a, b) => b.rem - a.rem)
    .forEach((q) => {
      if (remaining > 0) {
        q.count++;
        remaining--;
      }
    });

  // Assign distinct monochrome-red palette shades for the top languages
  const langColors =
    mode === "light"
      ? ["#9A0B10", "#E1141A", "#F08A80", "#F7C6BF", "#C8A6A0"]
      : ["#FF5A5E", "#E1141A", "#9A1218", "#5A0D12", "#6E5250"];

  const legend = quotas.map((q, idx) => ({
    name: q.name,
    count: q.count,
    percent: q.exact.toFixed(1),
    color: langColors[idx % langColors.length],
  }));

  // Build 100 cell colors in reading order
  const cells = [];
  for (const item of legend) {
    for (let k = 0; k < item.count; k++) cells.push(item.color);
  }
  while (cells.length < 100) cells.push(theme.squares[0]);

  const gCell = 23;
  const gGap = 4;
  const gX0 = 36;
  const gY0 = 64;

  const waveStyles = [];
  for (let w = 0; w < 20; w++) {
    const t0 = 4 + w * 1.1;
    const t1 = t0 + 3.2;
    const c0 = 88 + w * 0.3;
    const c1 = c0 + 2.4;
    waveStyles.push(`
      .lg-w${w} { transform-box: fill-box; transform-origin: center; animation: lgPop${w} ${dur} cubic-bezier(.22,1,.36,1) infinite; }
      @keyframes lgPop${w} {
        0%, ${t0.toFixed(1)}% { opacity: 0.15; transform: scale(0.5); }
        ${t1.toFixed(1)}%, ${c0.toFixed(1)}% { opacity: 1; transform: scale(1); }
        ${c1.toFixed(1)}%, 100% { opacity: 0.15; transform: scale(0.5); }
      }
    `);
  }

  const gridRects = [];
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gX0 + c * (gCell + gGap);
    const y = gY0 + r * (gCell + gGap);
    const wave = Math.floor((i / 100) * 20);
    gridRects.push(
      `<rect x="${fmt(x)}" y="${fmt(y)}" width="${gCell}" height="${gCell}" rx="4" fill="${theme.squares[0]}" opacity="0.5"/>`
    );
    gridRects.push(
      `<rect class="lg-w${wave}" x="${fmt(x)}" y="${fmt(y)}" width="${gCell}" height="${gCell}" rx="4" fill="${cells[i]}"/>`
    );
  }

  // Right legend
  const legX = gX0 + 10 * (gCell + gGap) + 34;
  const legY0 = 88;
  const regularChars = ["each square = 1%"];
  const boldChars = ["LANGUAGES"];

  const legendMarkup = legend
    .map((item, idx) => {
      const y = legY0 + idx * 44;
      regularChars.push(item.name, `${item.count}%`);
      boldChars.push(`${item.count}%`);
      return `
        <g transform="translate(${legX}, ${y})">
          <rect x="0" y="0" width="16" height="16" rx="4" fill="${item.color}"/>
          <text x="26" y="13" font-size="14" fill="${theme.text}">${escapeXml(item.name)}</text>
          <text x="${W - legX - 36}" y="13" text-anchor="end" font-size="14" font-weight="700" fill="${theme.text}">${item.count}%</text>
          <line x1="0" y1="28" x2="${W - legX - 36}" y2="28" stroke="${theme.border}" stroke-width="1" opacity="0.6"/>
        </g>
      `;
    })
    .join("");

  const body = `
    <g>
      <rect x="32" y="24" width="10" height="10" rx="2" fill="${theme.squares[3]}"/>
      <rect x="45" y="24" width="10" height="10" rx="2" fill="${theme.squares[2]}"/>
      <text x="66" y="33.5" font-size="13" font-weight="700" fill="${theme.text}" letter-spacing="1.2">LANGUAGES</text>
      ${
        data.isSample
          ? ""
          : `<text x="${W - 32}" y="33.5" text-anchor="end" font-size="11.5" fill="${theme.secondary}">each square = 1%</text>`
      }
    </g>
    ${gridRects.join("")}
    ${legendMarkup}
    <text x="${legX}" y="328" font-size="11" fill="${theme.secondary}">${
      data.isSample ? "each square = 1%" : "by repository byte size"
    }</text>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — Top Languages`,
    theme,
    regularText: `${regularChars.join("")}by repository byte size`,
    boldText: boldChars.join(""),
    styles: waveStyles.join("\n"),
    body,
    sampleBadge: Boolean(data.isSample),
  });
}

// ---------- Card 6: Streak (1280 x 292) ----------
async function renderStreak(config, data, mode, theme) {
  const W = 1280;
  const H = 292;
  const dur = "13s";
  const calendar = data.calendar || { totalContributions: 0, weeks: [] };
  const weeks = (calendar.weeks || []).slice(-53);
  const streaks = computeStreaks(calendar);

  const cell = 13;
  const gap = 3;
  const pitch = cell + gap; // 16
  const gX0 = 46;
  const gY0 = 96;

  // Month labels above week columns
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let lastMonth = -1;
  let lastLabelWi = -10;
  const monthLabels = [];
  // Notice: in renderStreak, resting state should show full graph + longest streak highlighted
  const regularChars = ["Less", "More", "Total contributions", "Current streak", "Longest streak", "days", "day", "—"];
  const boldChars = ["STREAK", "CONTRIBUTION"];

  weeks.forEach((week, wi) => {
    const first = week.firstDay || week.contributionDays?.[0]?.date;
    if (!first) return;
    const m = new Date(`${first}T00:00:00Z`).getUTCMonth();
    if (m !== lastMonth) {
      lastMonth = m;
      // Avoid crowding a 1-week partial month at the start (e.g., Dec 23 before Jan)
      if (wi === 0 && weeks.length > 2) {
        const nextFirst = weeks[1]?.firstDay || weeks[2]?.firstDay;
        if (nextFirst && new Date(`${nextFirst}T00:00:00Z`).getUTCMonth() !== m) return;
      }
      if (wi - lastLabelWi < 3) return;
      lastLabelWi = wi;
      const label = monthNames[m];
      regularChars.push(label);
      monthLabels.push(
        `<text x="${fmt(gX0 + wi * pitch)}" y="${gY0 - 12}" font-size="11" fill="${theme.secondary}">${label}</text>`
      );
    }
  });

  // Assign sequential index to longest-streak days for day-by-day light-up
  const longestDatesOrdered = Array.from(streaks.longest.dates).sort();
  const longestIndexMap = new Map();
  longestDatesOrdered.forEach((dt, i) => longestIndexMap.set(dt, i));
  const longestCount = Math.max(1, longestDatesOrdered.length);

  const streakBorderColor = mode === "light" ? "#1E0B0C" : "#FBF3EC";
  const streakGlowFill = mode === "light" ? "#E1141A" : "#FF5A5E";

  const graphRects = [];
  const styleRules = [];

  // Wave classes for week columns (0..25)
  for (let b = 0; b < 26; b++) {
    const t0 = 2 + b * 0.65;
    const t1 = t0 + 2.8;
    const c0 = 89 + b * 0.22;
    const c1 = c0 + 2.4;
    styleRules.push(`
      .sk-c${b} { animation: skCol${b} ${dur} ease-out infinite; }
      @keyframes skCol${b} {
        0%, ${t0.toFixed(1)}% { opacity: 0.08; }
        ${t1.toFixed(1)}%, ${c0.toFixed(1)}% { opacity: 1; }
        ${c1.toFixed(1)}%, 100% { opacity: 0.08; }
      }
    `);
  }

  // Highlight bucket for longest streak days (max 24 buckets so CSS stays tiny)
  const hiBuckets = Math.min(24, longestCount);
  for (let h = 0; h < hiBuckets; h++) {
    const t0 = 25 + (h / Math.max(1, hiBuckets - 1)) * 22;
    const t1 = t0 + 2.5;
    styleRules.push(`
      .sk-h${h} { animation: skHi${h} ${dur} ease-out infinite; }
      @keyframes skHi${h} {
        0%, ${t0.toFixed(1)}% { opacity: 0; }
        ${t1.toFixed(1)}%, 88% { opacity: 1; }
        94%, 100% { opacity: 0; }
      }
    `);
  }

  weeks.forEach((week, wi) => {
    const colBucket = Math.min(25, Math.floor((wi / Math.max(1, weeks.length - 1)) * 25.99));
    for (const day of week.contributionDays || []) {
      const wd = Number(day.weekday ?? new Date(`${day.date}T00:00:00Z`).getUTCDay());
      const x = gX0 + wi * pitch;
      const y = gY0 + wd * pitch;
      const level = contributionLevelToIndex(day.contributionLevel, day.contributionCount);
      const fill = theme.squares[level];

      graphRects.push(
        `<rect class="sk-c${colBucket}" x="${fmt(x)}" y="${fmt(y)}" width="${cell}" height="${cell}" rx="2.5" fill="${fill}"/>`
      );

      if (longestIndexMap.has(day.date)) {
        const ord = longestIndexMap.get(day.date);
        const hb = Math.min(
          hiBuckets - 1,
          Math.floor((ord / Math.max(1, longestCount)) * hiBuckets)
        );
        graphRects.push(
          `<rect class="sk-h${hb}" x="${fmt(x - 0.5)}" y="${fmt(y - 0.5)}" width="${cell + 1}" height="${cell + 1}" rx="3" fill="${streakGlowFill}" stroke="${streakBorderColor}" stroke-width="1.35"/>`
        );
      }
    }
  });

  // Legend below graph
  const legY = gY0 + 7 * pitch + 20;
  const legendMarkup = `
    <g transform="translate(${gX0}, ${legY})">
      <rect x="0" y="0" width="11" height="11" rx="2" fill="${streakGlowFill}" stroke="${streakBorderColor}" stroke-width="1.2"/>
      <text x="18" y="9.5" font-size="11" fill="${theme.secondary}">longest streak highlighted</text>
      <g transform="translate(${fmt(53 * pitch - 148)}, 0)">
        <text x="0" y="9.5" font-size="11" fill="${theme.secondary}">Less</text>
        ${theme.squares
          .map(
            (c, i) =>
              `<rect x="${34 + i * 15}" y="0" width="11" height="11" rx="2" fill="${c}"/>`
          )
          .join("")}
        <text x="114" y="9.5" font-size="11" fill="${theme.secondary}">More</text>
      </g>
    </g>
  `;

  // Right stats panel
  const panelX = gX0 + Math.max(52, weeks.length) * pitch + 36;
  const panelW = W - panelX - 40;
  const totalStr = formatNumber(streaks.total);
  const currStr = `${streaks.current.length} ${streaks.current.length === 1 ? "day" : "days"}`;
  const longStr = `${streaks.longest.length} ${streaks.longest.length === 1 ? "day" : "days"}`;
  const currDates = formatDateRange(streaks.current.start, streaks.current.end);
  const longDates = formatDateRange(streaks.longest.start, streaks.longest.end);

  const yearStart = weeks[0]?.firstDay || "";
  const lastWeekDays = weeks[weeks.length - 1]?.contributionDays || [];
  const yearEnd = lastWeekDays[lastWeekDays.length - 1]?.date || "";
  const totalDates = formatDateRange(yearStart, yearEnd);

  regularChars.push("longest streak highlighted", currDates, longDates, totalDates);
  boldChars.push(totalStr, currStr, longStr);

  const statsCards = [
    { label: "Total contributions", value: totalStr, sub: totalDates },
    { label: "Current streak", value: currStr, sub: currDates },
    { label: "Longest streak", value: longStr, sub: longDates, highlight: true },
  ];

  const panelMarkup = statsCards
    .map((sc, i) => {
      const sy = 64 + i * 69;
      return `
        <g transform="translate(${fmt(panelX)}, ${sy})">
          <rect width="${fmt(panelW)}" height="59" rx="10" fill="${theme.squares[0]}" stroke="${sc.highlight ? streakGlowFill : theme.border}" stroke-width="${sc.highlight ? "1.5" : "1"}"/>
          <text x="14" y="21" font-size="11" fill="${theme.secondary}">${escapeXml(sc.label)}</text>
          <text x="${fmt(panelW - 14)}" y="24" text-anchor="end" font-size="16" font-weight="700" fill="${sc.highlight ? streakGlowFill : theme.text}">${escapeXml(sc.value)}</text>
          <text x="14" y="45" font-size="11" fill="${theme.secondary}">${escapeXml(sc.sub)}</text>
        </g>
      `;
    })
    .join("");

  const body = `
    <g>
      <rect x="44" y="24" width="10" height="10" rx="2" fill="${theme.squares[3]}"/>
      <rect x="57" y="24" width="10" height="10" rx="2" fill="${theme.squares[2]}"/>
      <text x="78" y="33.5" font-size="13" font-weight="700" fill="${theme.text}" letter-spacing="1.2">CONTRIBUTION STREAK</text>
    </g>
    <line x1="${fmt(panelX - 18)}" y1="60" x2="${fmt(panelX - 18)}" y2="${H - 28}" stroke="${theme.border}" stroke-width="1" stroke-dasharray="3 4"/>
    ${monthLabels.join("")}
    ${graphRects.join("")}
    ${legendMarkup}
    ${panelMarkup}
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — Contribution Streak`,
    theme,
    regularText: regularChars.join(""),
    boldText: boldChars.join(""),
    styles: styleRules.join("\n"),
    body,
    sampleBadge: Boolean(data.isSample),
  });
}

// ---------- Card 7a: Projects Heading (1280 x 80) ----------
async function renderProjectsHeading(config, mode, theme) {
  const W = 1280;
  const H = 80;
  const dur = "10s";
  const count = (config.projects || []).length;
  const sub = `${count} featured repositories  ·  click any card to inspect`;

  const squares = [];
  const styles = [];
  for (let i = 0; i < 10; i++) {
    const t0 = 4 + i * 2.2;
    const t1 = t0 + 4;
    const shade = theme.squares[(i % 4) + 1];
    styles.push(`
      .ph-s${i} { animation: phPop${i} ${dur} ease-in-out infinite; }
      @keyframes phPop${i} {
        0%, ${t0.toFixed(1)}% { opacity: 0.25; }
        ${t1.toFixed(1)}%, 88% { opacity: 1; }
        95%, 100% { opacity: 0.25; }
      }
    `);
    squares.push(
      `<rect class="ph-s${i}" x="${W - 44 - (10 - i) * 16}" y="33" width="12" height="12" rx="2.5" fill="${shade}"/>`
    );
  }

  const body = `
    <g>
      <rect x="44" y="34" width="11" height="11" rx="2" fill="${theme.squares[3]}"/>
      <rect x="58" y="34" width="11" height="11" rx="2" fill="${theme.squares[2]}"/>
      <text x="82" y="44.5" font-size="14" font-weight="700" fill="${theme.text}" letter-spacing="1.4">PROJECTS</text>
      <text x="182" y="44.5" font-size="13" fill="${theme.secondary}">${escapeXml(sub)}</text>
      ${squares.join("")}
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.fullName} — Featured Projects`,
    theme,
    regularText: sub,
    boldText: "PROJECTS",
    styles: styles.join("\n"),
    body,
  });
}

// ---------- Card 7b: Single Project Card (630 x 190, half width) ----------
async function renderProjectCard(project, index, mode, theme) {
  const W = 630;
  const H = 190;
  const dur = "11s";

  const descLines = wrapText(project.description, 52, 2);
  const langColor =
    project.language === "TypeScript"
      ? theme.squares[mode === "light" ? 4 : 4]
      : project.language === "JavaScript"
      ? theme.squares[mode === "light" ? 3 : 3]
      : theme.squares[2];

  // Decorative 4x2 square strip top-right
  const stripRects = [];
  const stripStyles = [];
  const rng = mulberry32(101 + index * 37);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 4; c++) {
      const idx = r * 4 + c;
      const lvl = rng() < 0.25 ? 1 : rng() < 0.55 ? 2 : rng() < 0.85 ? 3 : 4;
      const t0 = 6 + index * 2 + idx * 1.4;
      const t1 = t0 + 3.5;
      stripStyles.push(`
        .pj-s${idx} { animation: pjSq${idx} ${dur} ease-in-out infinite; }
        @keyframes pjSq${idx} {
          0%, ${t0.toFixed(1)}% { opacity: 0.2; }
          ${t1.toFixed(1)}%, 88% { opacity: 1; }
          95%, 100% { opacity: 0.2; }
        }
      `);
      stripRects.push(
        `<rect class="pj-s${idx}" x="${W - 32 - (4 - c) * 14}" y="${28 + r * 14}" width="10" height="10" rx="2" fill="${theme.squares[lvl]}"/>`
      );
    }
  }

  // Tags on bottom-right
  let tagX = W - 32;
  const tagsReversed = (project.tags || []).slice(0, 3).reverse();
  const tagMarkup = [];
  const regularChars = [project.language, "↗", ...descLines];

  for (const tag of tagsReversed) {
    regularChars.push(tag);
    const label = `#${tag}`;
    const tw = Math.max(54, label.length * 7.6 + 18);
    tagX -= tw;
    tagMarkup.push(`
      <g transform="translate(${fmt(tagX)}, 138)">
        <rect width="${fmt(tw)}" height="24" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
        <text x="${fmt(tw / 2)}" y="15.5" text-anchor="middle" font-size="11.5" fill="${theme.secondary}">${escapeXml(label)}</text>
      </g>
    `);
    tagX -= 8;
  }

  const contentAnim = `
    .pj-body { animation: pjIn ${dur} cubic-bezier(.22,1,.36,1) infinite; }
    @keyframes pjIn {
      0%, ${(4 + index * 2).toFixed(1)}% { opacity: 0; transform: translateY(5px); }
      ${(10 + index * 2).toFixed(1)}%, 89% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; transform: translateY(-4px); }
    }
  `;

  const body = `
    <g class="pj-body">
      <g transform="translate(32, 30)">
        <rect width="26" height="26" rx="6" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
        <rect x="7" y="7" width="5" height="5" rx="1" fill="${theme.squares[3]}"/>
        <rect x="14" y="7" width="5" height="5" rx="1" fill="${theme.squares[2]}"/>
        <rect x="7" y="14" width="5" height="5" rx="1" fill="${theme.squares[2]}"/>
        <rect x="14" y="14" width="5" height="5" rx="1" fill="${theme.squares[4]}"/>
      </g>
      <text x="70" y="48.5" font-size="17" font-weight="700" fill="${theme.text}">${escapeXml(project.name)}</text>
      ${stripRects.join("")}
      ${descLines
        .map(
          (ln, i) =>
            `<text x="32" y="${88 + i * 22}" font-size="13.5" fill="${theme.secondary}">${escapeXml(ln)}</text>`
        )
        .join("")}
      <line x1="32" y1="126" x2="${W - 32}" y2="126" stroke="${theme.border}" stroke-width="1" stroke-dasharray="2 4" opacity="0.65"/>
      <g transform="translate(32, 144)">
        <rect x="0" y="0" width="11" height="11" rx="2.5" fill="${langColor}"/>
        <text x="19" y="10" font-size="12.5" fill="${theme.text}">${escapeXml(project.language)}</text>
      </g>
      ${tagMarkup.join("")}
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${project.name} — ${project.description}`,
    theme,
    regularText: regularChars.join("") + "#",
    boldText: project.name,
    styles: contentAnim + stripStyles.join("\n"),
    body,
  });
}

// ---------- Card 8: Link Button (305 x 104, quarter width 23%) ----------
async function renderLinkButton(link, index, mode, theme) {
  const W = 305;
  const H = 104;
  const dur = "10s";

  const accent = theme.squares[mode === "light" ? 3 : 4];
  const barRects = [];
  const barStyles = [];
  for (let i = 0; i < 6; i++) {
    const t0 = 5 + index * 2 + i * 1.4;
    const t1 = t0 + 3.5;
    barStyles.push(`
      .lk-b${i} { animation: lkBar${i} ${dur} ease-in-out infinite; }
      @keyframes lkBar${i} {
        0%, ${t0.toFixed(1)}% { opacity: 0.2; }
        ${t1.toFixed(1)}%, 88% { opacity: 1; }
        95%, 100% { opacity: 0.2; }
      }
    `);
    barRects.push(
      `<rect class="lk-b${i}" x="${22 + i * 12}" y="${H - 18}" width="8" height="5" rx="1.5" fill="${theme.squares[Math.min(4, 1 + (i % 4))]}"/>`
    );
  }

  const body = `
    <g>
      <rect x="20" y="20" width="46" height="46" rx="11" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
      ${renderIconMarkup(link.icon, 31, 31, 24, theme.text)}
      <text x="80" y="40" font-size="15.5" font-weight="700" fill="${theme.text}">${escapeXml(link.label)}</text>
      <text x="80" y="59" font-size="11.5" fill="${theme.secondary}">${escapeXml(link.handle)}</text>
      <rect x="${W - 30}" y="22" width="10" height="10" rx="2" fill="${accent}"/>
      ${barRects.join("")}
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `${link.label}: ${link.handle}`,
    theme,
    regularText: link.handle,
    boldText: link.label,
    styles: barStyles.join("\n"),
    body,
  });
}

// ---------- Card 9: Footer (1280 x 108) ----------
async function renderFooter(config, mode, theme) {
  const W = 1280;
  const H = 108;
  const dur = "10s";
  const barCount = 36;
  const sqW = 14;
  const sqGap = 4;
  const barX0 = 330;
  const barY = 38;

  const cmd = "$ git push origin main";
    const doneMsg = "Everything up-to-date";
  const sub = `@${config.username}  ·  built with squares & CSS`;

  const barRects = [];
  const barStyles = [];
  for (let i = 0; i < barCount; i++) {
    const t0 = 6 + i * 0.9;
    const t1 = t0 + 2.5;
    const c0 = 89 + i * 0.14;
    const c1 = c0 + 2.2;
    const ratio = i / (barCount - 1);
    const shade = theme.squares[Math.min(4, Math.max(1, Math.round(1 + ratio * 3)))];
    barStyles.push(`
      .ft-b${i} { animation: ftSq${i} ${dur} ease-out infinite; }
      @keyframes ftSq${i} {
        0%, ${t0.toFixed(1)}% { opacity: 0.14; }
        ${t1.toFixed(1)}%, ${c0.toFixed(1)}% { opacity: 1; }
        ${c1.toFixed(1)}%, 100% { opacity: 0.14; }
      }
    `);
    barRects.push(
      `<rect x="${fmt(barX0 + i * (sqW + sqGap))}" y="${barY}" width="${sqW}" height="14" rx="2.5" fill="${theme.squares[0]}"/>`
    );
    barRects.push(
      `<rect class="ft-b${i}" x="${fmt(barX0 + i * (sqW + sqGap))}" y="${barY}" width="${sqW}" height="14" rx="2.5" fill="${shade}"/>`
    );
  }

  const doneStyle = `
    .ft-done { animation: ftDone ${dur} ease-out infinite; }
    @keyframes ftDone {
      0%, 38% { opacity: 0; transform: translateX(-6px); }
      44%, 89% { opacity: 1; transform: translateX(0); }
      95%, 100% { opacity: 0; transform: translateX(-4px); }
    }
  `;

  const body = `
    <g>
      <text x="44" y="50" font-size="14.5" font-weight="700" fill="${theme.text}">${escapeXml(cmd)}</text>
      ${barRects.join("")}
      <g class="ft-done">
        <rect x="${fmt(barX0 + barCount * (sqW + sqGap) + 22)}" y="39" width="12" height="12" rx="2.5" fill="${theme.squares[mode === "light" ? 3 : 4]}"/>
        <text x="${fmt(barX0 + barCount * (sqW + sqGap) + 42)}" y="50" font-size="14" font-weight="700" fill="${theme.squares[mode === "light" ? 3 : 4]}">${escapeXml(doneMsg)}</text>
      </g>
      <text x="${W / 2}" y="84" text-anchor="middle" font-size="11.5" fill="${theme.secondary}">${escapeXml(sub)}</text>
    </g>
  `;

  return wrapSvg({
    width: W,
    height: H,
    title: `Footer — ${cmd} — ${doneMsg}`,
    theme,
    regularText: sub,
    boldText: `${cmd}${doneMsg}`,
    styles: barStyles.join("\n") + doneStyle,
    body,
  });
}

// Generate README.md with <picture> light/dark switching and exact GitHub widths
function buildReadme(config) {
  const pic = (name, alt, width) => `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./profile/cards/${name}-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./profile/cards/${name}-light.svg" />
  <img alt="${escapeXml(alt)}" src="./profile/cards/${name}-light.svg" width="${width}" />
</picture>`;

  const projects = (config.projects || []).slice(0, 4);
  const links = (config.links || []).slice(0, 4);

  const projectLink = (p, i) =>
    `<a href="${escapeXml(p.url)}">${pic(`project-${i + 1}`, `${p.name}: ${p.description}`, "49%")}</a>`;
  const linkBtn = (l, i) =>
    `<a href="${escapeXml(l.url)}">${pic(`link-${i + 1}`, `${l.label}: ${l.handle}`, "23%")}</a>`;

  return `<p align="center">
${pic("header", `${config.fullName} — ${config.role}`, "100%")}
</p>

<p align="center">
${pic("about", `About ${config.fullName} — git log`, "100%")}
</p>

<p align="center">
${pic("stack", `${config.fullName} — Tech Stack`, "100%")}
</p>

<p align="center">
${pic("stats", `${config.fullName} — GitHub Stats`, "49%")}
${pic("languages", `${config.fullName} — Top Languages`, "49%")}
</p>

<p align="center">
${pic("streak", `${config.fullName} — Contribution Streak`, "100%")}
</p>

<p align="center">
${pic("projects-heading", `${config.fullName} — Featured Projects`, "100%")}
</p>

<p align="center">
${projectLink(projects[0], 0)}
${projectLink(projects[1], 1)}
</p>

<p align="center">
${projectLink(projects[2], 2)}
${projectLink(projects[3], 3)}
</p>

<p align="center">
${links.map((l, i) => linkBtn(l, i)).join("\n")}
</p>

<p align="center">
${pic("footer", `git push origin main — Everything up-to-date`, "100%")}
</p>
`;
}

async function main() {
  const config = JSON.parse(await readFile(CONFIG_PATH, "utf8"));

  let data = null;
  try {
    await access(DATA_PATH);
    data = JSON.parse(await readFile(DATA_PATH, "utf8"));
    data.isSample = false;
    console.log(`Loaded real GitHub data from profile/data/github.json (fetched ${data.fetchedAt}).`);
  } catch {
    data = buildSampleData(config);
    console.log("No profile/data/github.json found — using sample data with 'Sample data' badge.");
  }

  const photoPath = path.join(ROOT_DIR, config.photo);
  const portrait = await processPortrait(photoPath);

  await mkdir(CARDS_DIR, { recursive: true });

  const written = [];
  for (const mode of ["light", "dark"]) {
    const theme = config.palette[mode];
    const outputs = [
      ["header", await renderHeader(config, portrait, mode, theme)],
      ["about", await renderAbout(config, mode, theme)],
      ["stack", await renderStack(config, mode, theme)],
      ["stats", await renderStats(config, data, mode, theme)],
      ["languages", await renderLanguages(config, data, mode, theme)],
      ["streak", await renderStreak(config, data, mode, theme)],
      ["projects-heading", await renderProjectsHeading(config, mode, theme)],
      ["footer", await renderFooter(config, mode, theme)],
    ];

    const projects = (config.projects || []).slice(0, 4);
    for (let i = 0; i < projects.length; i++) {
      outputs.push([
        `project-${i + 1}`,
        await renderProjectCard(projects[i], i, mode, theme),
      ]);
    }

    const links = (config.links || []).slice(0, 4);
    for (let i = 0; i < links.length; i++) {
      outputs.push([
        `link-${i + 1}`,
        await renderLinkButton(links[i], i, mode, theme),
      ]);
    }

    for (const [name, svg] of outputs) {
      const filePath = path.join(CARDS_DIR, `${name}-${mode}.svg`);
      await writeFile(filePath, svg, "utf8");
      written.push(`${name}-${mode}.svg`);
    }
  }

  await writeFile(README_PATH, buildReadme(config), "utf8");
  console.log(`Rendered ${written.length} SVG cards into profile/cards/ and updated README.md.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
