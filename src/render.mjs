// 글귀 한 개를 1080x1350(4:5) JPEG 이미지로 그립니다.
// 외부 사진은 쓰지 않고 단색·그라데이션·노이즈만 코드로 그립니다.
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { existsSync } from "node:fs";

export const WIDTH = 1080;
export const HEIGHT = 1350;
const MAX_TEXT_WIDTH = 880;

// ---------- 폰트 ----------
// Windows(미리보기)와 Ubuntu(GitHub Actions: fonts-noto-cjk, fonts-noto-core) 둘 다 지원
const FONT_CANDIDATES = {
  KBold: [
    "C:/Windows/Fonts/malgunbd.ttf",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
  ],
  KSerif: [
    "C:/Windows/Fonts/NotoSerifKR-VF.ttf",
    "C:/Windows/Fonts/batang.ttc",
    "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc",
  ],
  EItalic: [
    "C:/Windows/Fonts/georgiai.ttf",
    "/usr/share/fonts/truetype/noto/NotoSerif-Italic.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf",
  ],
};

let fontsLoaded = false;
export function loadFonts() {
  if (fontsLoaded) return;
  for (const [alias, paths] of Object.entries(FONT_CANDIDATES)) {
    const path = paths.find((p) => existsSync(p));
    if (!path) throw new Error(`폰트를 찾을 수 없습니다: ${alias} (${paths.join(", ")})`);
    GlobalFonts.registerFromPath(path, alias);
  }
  fontsLoaded = true;
}

// ---------- 보조 함수 ----------
function seededRandom(seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 줄바꿈(\n)을 지키고, 너무 긴 줄은 띄어쓰기 단위로 다시 나눕니다.
function wrapLines(ctx, text, maxWidth) {
  const out = [];
  for (const raw of text.split("\n")) {
    const words = raw.split(" ");
    let line = "";
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (line && ctx.measureText(next).width > maxWidth) {
        out.push(line);
        line = w;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

// 가장 긴 줄이 maxWidth 안에 들어오도록 글자 크기를 줄입니다.
// 먼저 글귀에 적힌 줄바꿈(\n) 그대로 글자만 줄여 보고, 그래도 안 되면 자동 줄바꿈합니다.
function fitFont(ctx, text, family, startSize, minSize, maxWidth, maxLines) {
  const given = text.split("\n");
  for (let size = startSize; size >= minSize; size -= 2) {
    ctx.font = `${size}px ${family}`;
    if (given.every((l) => ctx.measureText(l).width <= maxWidth)) return { size, lines: given };
  }
  for (let size = startSize; size >= minSize; size -= 2) {
    ctx.font = `${size}px ${family}`;
    const lines = wrapLines(ctx, text, maxWidth);
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (widest <= maxWidth && lines.length <= maxLines) return { size, lines };
  }
  ctx.font = `${minSize}px ${family}`;
  return { size: minSize, lines: wrapLines(ctx, text, maxWidth) };
}

// 한 줄을 가운데 정렬로 그리되 강조 단어만 다른 색으로 칠합니다.
function drawLine(ctx, line, cx, y, color, highlight, highlightColor) {
  ctx.textAlign = "left";
  const idx = highlight ? line.indexOf(highlight) : -1;
  const parts =
    idx < 0
      ? [[line, color]]
      : [
          [line.slice(0, idx), color],
          [highlight, highlightColor],
          [line.slice(idx + highlight.length), color],
        ];
  const total = parts.reduce((w, [t]) => w + ctx.measureText(t).width, 0);
  let x = cx - total / 2;
  for (const [t, c] of parts) {
    ctx.fillStyle = c;
    ctx.fillText(t, x, y);
    x += ctx.measureText(t).width;
  }
}

function drawBlock(ctx, lines, size, centerY, opts = {}) {
  const lh = size * (opts.lineHeight ?? 1.55);
  const top = centerY - (lh * (lines.length - 1)) / 2;
  ctx.textBaseline = "middle";
  lines.forEach((l, i) =>
    drawLine(ctx, l, WIDTH / 2, top + i * lh, opts.color ?? "#fff", opts.highlight, opts.highlightColor),
  );
  return { top, bottom: top + lh * (lines.length - 1), lineHeight: lh };
}

function drawHandle(ctx, handle, color = "#6b6b6b") {
  if (!handle) return;
  ctx.font = "26px KBold";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillStyle = color;
  ctx.fillText(handle.split("").join(" "), WIDTH / 2, HEIGHT - 110);
}

function addGrain(ctx, seed, amount = 14) {
  const rand = seededRandom(seed);
  const img = ctx.getImageData(0, 0, WIDTH, HEIGHT);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * amount;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

const HAS_HANJA = /[\u4e00-\u9fff]/;

// ---------- 템플릿 ----------
// 1) noir: 순검정 배경, 가운데 작은 흰 글씨
function noir(ctx, q, { handle }) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const { size, lines } = fitFont(ctx, q.text, "KBold", 50, 34, MAX_TEXT_WIDTH, 6);
  drawBlock(ctx, lines, size, HEIGHT / 2 - 20, { color: "#f2f2f2" });
  drawHandle(ctx, handle);
}

// 2) accent: 짙은 그라데이션 + 노이즈, 핵심 단어 주황색
function accent(ctx, q, { handle, seed }) {
  const g = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  g.addColorStop(0, "#141418");
  g.addColorStop(1, "#050506");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const v = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, 200, WIDTH / 2, HEIGHT / 2, 900);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.65)");
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  addGrain(ctx, seed);

  const { size, lines } = fitFont(ctx, q.text, "KBold", 66, 40, MAX_TEXT_WIDTH, 6);
  const { top } = drawBlock(ctx, lines, size, HEIGHT / 2, {
    color: "#ffffff",
    highlight: q.highlight,
    highlightColor: "#FF7A1A",
    lineHeight: 1.5,
  });
  ctx.fillStyle = "#FF7A1A";
  ctx.fillRect(WIDTH / 2 - 28, top - size - 60, 56, 5);
  drawHandle(ctx, handle, "#8a8a8a");
}

// 3) bilingual: 원문(회색 이탤릭) + 한글 번역 + 출처. 저작권 만료 명언 전용
function bilingual(ctx, q, { handle }) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const origFamily = HAS_HANJA.test(q.en) ? "KSerif" : "EItalic";
  const en = fitFont(ctx, `“${q.en}”`, origFamily, 36, 24, MAX_TEXT_WIDTH, 4);
  const ko = fitFont(ctx, `“${q.text}”`, "KSerif", 46, 30, MAX_TEXT_WIDTH, 5);
  const enH = en.size * 1.5 * en.lines.length;
  const koH = ko.size * 1.6 * ko.lines.length;
  const gap = 56;
  const total = enH + gap + koH + 40 + 30;
  let y = HEIGHT / 2 - total / 2 - 20;

  ctx.font = `${en.size}px ${origFamily}`;
  drawBlock(ctx, en.lines, en.size, y + enH / 2, { color: "#8c8c8c", lineHeight: 1.5 });
  y += enH + gap;
  ctx.font = `${ko.size}px KSerif`;
  drawBlock(ctx, ko.lines, ko.size, y + koH / 2, { color: "#f4f4f4", lineHeight: 1.6 });
  y += koH + 40;

  ctx.font = "28px KSerif";
  ctx.textAlign = "center";
  ctx.fillStyle = "#7a7a7a";
  ctx.fillText(`— ${q.author}${q.source ? `, ${q.source}` : ""}`, WIDTH / 2, y + 15);
  drawHandle(ctx, handle);
}

export const TEMPLATES = { noir, accent, bilingual };

// 글귀 종류와 날짜에 따라 템플릿을 고릅니다.
export function pickTemplate(quote, dayNumber) {
  if (quote.en && quote.author) return "bilingual";
  return dayNumber % 2 === 0 ? "accent" : "noir";
}

export function renderQuote(quote, { template, handle, seed } = {}) {
  loadFonts();
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext("2d");
  const name = template ?? pickTemplate(quote, 0);
  TEMPLATES[name](ctx, quote, { handle, seed: seed ?? quote.id });
  return canvas.encode("jpeg", 92); // 인스타 API는 JPEG만 받습니다
}
