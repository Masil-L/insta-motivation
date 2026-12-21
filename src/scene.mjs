// 릴스·카드뉴스 장면 그리기: 움직이는 배경 + 훅 띠 + 첫 프레임부터 보이는 큰 자막 + 브랜드 마크 (+ 묶음 게시물의 표지·저장 장)
// 인기 상위 5개 릴스의 공통 형식(research/상위5개-분석.md)을 바탕으로 직접 디자인했습니다.
// 배경은 모두 코드로 그립니다. 외부 영상·사진은 쓰지 않습니다.
import { createCanvas } from "@napi-rs/canvas";
import { loadFonts } from "./render.mjs";

export const THEMES = ["film", "dusk", "rain"];
const ORANGE = "#FF7A1A";
const HAS_HANJA = /[一-鿿]/;

// ---------- 난수 ----------
export function rng(seed) {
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
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(1 - x, 3));
const clamp01 = (x) => Math.max(0, Math.min(1, x));

// ---------- 미리 계산해 두는 재료 (매 프레임 다시 만들지 않음) ----------
function makeGrainTiles(rand, n = 4, w = 360, h = 640) {
  return Array.from({ length: n }, () => {
    const c = createCanvas(w, h);
    const g = c.getContext("2d");
    const img = g.createImageData(w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + (rand() - 0.5) * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  });
}

function makeSkyline(rand, W, H) {
  const buildings = [];
  let x = -40;
  while (x < W + 40) {
    const w = 50 + rand() * 120;
    // 카드뉴스(4:5)는 화면이 짧아 건물이 자막에 닿지 않도록 낮춤
    const h = H * (0.05 + rand() * 0.13) * (rand() < 0.15 ? 1.5 : 1) * (H > 1500 ? 1 : 0.6);
    const windows = [];
    for (let wy = 14; wy < h - 10; wy += 22)
      for (let wx = 10; wx < w - 10; wx += 18) if (rand() < 0.18) windows.push([wx, wy]);
    buildings.push({ x, w, h, windows });
    x += w + rand() * 8;
  }
  return buildings;
}

function makeBokeh(rand, W, H) {
  return Array.from({ length: 26 }, () => ({
    x: rand() * W, y: H * (0.45 + rand() * 0.5), r: 20 + rand() * 70,
    hue: rand() < 0.5 ? "255,170,80" : rand() < 0.5 ? "120,170,255" : "255,90,90",
    a: 0.08 + rand() * 0.18, speed: (rand() - 0.5) * 12,
  }));
}

function makeRain(rand, W, H) {
  return Array.from({ length: 170 }, () => ({
    x: rand() * W, y: rand() * H, len: 30 + rand() * 60, v: 900 + rand() * 700, a: 0.08 + rand() * 0.2,
  }));
}

function makeDust(rand, W, H) {
  return Array.from({ length: 60 }, () => ({
    x: rand() * W, y: rand() * H, r: 1 + rand() * 2.5, vx: (rand() - 0.5) * 14, vy: -6 - rand() * 18, a: 0.15 + rand() * 0.4,
  }));
}

// ---------- 배경 3종 ----------
function bgFilm(g, W, H, t, s) {
  const flick = 1 + Math.sin(t * 23) * 0.015 + Math.sin(t * 7.3) * 0.02;
  const base = g.createRadialGradient(W * 0.5, H * 0.42, 50, W * 0.5, H * 0.5, H * 0.75);
  base.addColorStop(0, `rgb(${70 * flick},${70 * flick},${70 * flick})`);
  base.addColorStop(1, "#050505");
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  // 천천히 지나가는 빛줄기
  const bx = ((t * 0.06) % 1.6 - 0.3) * W;
  g.save();
  g.translate(bx, 0);
  g.rotate(-0.35);
  const beam = g.createLinearGradient(-260, 0, 260, 0);
  beam.addColorStop(0, "rgba(255,255,255,0)");
  beam.addColorStop(0.5, "rgba(255,255,255,0.10)");
  beam.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = beam;
  g.fillRect(-260, -H, 520, H * 3);
  g.restore();
  for (const d of s.dust) {
    const x = (d.x + d.vx * t + W) % W, y = (d.y + d.vy * t + H * 10) % H;
    g.fillStyle = `rgba(255,255,255,${d.a})`;
    g.beginPath(); g.arc(x, y, d.r, 0, Math.PI * 2); g.fill();
  }
}

function bgDusk(g, W, H, t, s) {
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#1b1036");
  sky.addColorStop(0.35, "#6b1f3a");
  sky.addColorStop(0.58, "#d9482b");
  sky.addColorStop(0.72, "#ffa23a");
  sky.addColorStop(1, "#2a0d12");
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  // 해
  const sun = g.createRadialGradient(W * 0.5, H * 0.71, 10, W * 0.5, H * 0.71, 360);
  sun.addColorStop(0, "rgba(255,240,200,0.95)");
  sun.addColorStop(0.15, "rgba(255,200,120,0.6)");
  sun.addColorStop(1, "rgba(255,140,60,0)");
  g.fillStyle = sun;
  g.fillRect(0, 0, W, H);
  // 흘러가는 구름 띠
  for (let i = 0; i < 7; i++) {
    const y = H * (0.12 + i * 0.075);
    const x = ((t * (8 + i * 3) + i * 230) % (W + 800)) - 400;
    g.fillStyle = `rgba(${40 + i * 10},${10 + i * 6},${40},${0.18})`;
    g.beginPath(); g.ellipse(x, y, 420, 26 + i * 3, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(x + 520, y + 18, 300, 18 + i * 2, 0, 0, Math.PI * 2); g.fill();
  }
  // 도시 실루엣 + 창문 불빛
  const ground = H * 0.8;
  for (const b of s.skyline) {
    g.fillStyle = "#0b0508";
    g.fillRect(b.x, ground - b.h, b.w, b.h + H);
    for (const [wx, wy] of b.windows) {
      const on = Math.sin(t * 0.7 + wx * 13 + wy * 7) > -0.6;
      if (!on) continue;
      g.fillStyle = "rgba(255,190,110,0.55)";
      g.fillRect(b.x + wx, ground - b.h + wy, 6, 9);
    }
  }
  g.fillStyle = "#070304";
  g.fillRect(0, ground, W, H - ground);
}

function bgRain(g, W, H, t, s) {
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#02040a");
  sky.addColorStop(0.6, "#0a1326");
  sky.addColorStop(1, "#141018");
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  for (const b of s.bokeh) {
    const x = (b.x + b.speed * t + W) % W;
    const grd = g.createRadialGradient(x, b.y, 0, x, b.y, b.r);
    grd.addColorStop(0, `rgba(${b.hue},${b.a})`);
    grd.addColorStop(1, `rgba(${b.hue},0)`);
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, b.y, b.r, 0, Math.PI * 2); g.fill();
  }
  g.lineCap = "round";
  for (const r of s.rain) {
    const y = (r.y + r.v * t) % (H + 100) - 100;
    const x = r.x - (y / H) * 60;
    g.strokeStyle = `rgba(200,220,255,${r.a})`;
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x - 8, y + r.len); g.stroke();
  }
}

const BACKGROUNDS = { film: bgFilm, dusk: bgDusk, rain: bgRain };

// ---------- 글자 요소 ----------
function wrapToWidth(g, text, maxW) {
  const out = [];
  for (const raw of text.split("\n")) {
    if (g.measureText(raw).width <= maxW) { out.push(raw); continue; }
    // 두 줄이면 되는 경우: 두 줄 길이가 가장 비슷해지는 곳에서 나눔 ("안 / 바뀌는" 같은 어색한 끊김 방지)
    const words = raw.split(" ");
    let best = null;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
      const wa = g.measureText(a).width, wb = g.measureText(b).width;
      if (wa <= maxW && wb <= maxW && (!best || Math.max(wa, wb) < best.w)) best = { a, b, w: Math.max(wa, wb) };
    }
    if (best) { out.push(best.a, best.b); continue; }
    let line = "";
    for (const w of raw.split(" ")) {
      const next = line ? `${line} ${w}` : w;
      if (line && g.measureText(next).width > maxW) { out.push(line); line = w; } else line = next;
    }
    out.push(line);
  }
  return out;
}

function fitLines(g, text, family, start, min, maxW, maxLines) {
  // 글귀에 직접 넣은 줄바꿈(\n)은 뜻 단위라서, 글씨를 조금 줄이더라도 그 줄을 그대로 지키는 쪽을 먼저 시도
  const raw = text.split("\n");
  if (raw.length > 1 && raw.length <= maxLines) {
    for (let size = start; size >= Math.max(min, Math.round(start * 0.75)); size -= 2) {
      g.font = `${size}px ${family}`;
      if (raw.every((l) => g.measureText(l).width <= maxW)) return { size, lines: raw };
    }
  }
  for (let size = start; size >= min; size -= 2) {
    g.font = `${size}px ${family}`;
    const lines = wrapToWidth(g, text, maxW);
    if (lines.length <= maxLines && lines.every((l) => g.measureText(l).width <= maxW)) return { size, lines };
  }
  g.font = `${min}px ${family}`;
  return { size: min, lines: wrapToWidth(g, text, maxW) };
}

// 자막 한 줄 (강조 단어는 주황색). 배경이 어둡고 단순해서 상자 없이 그림자만 둡니다.
// (상위 5개 중 상자 자막은 5위 하나뿐, 비슷한 배경의 3·4위는 상자 없는 자막 → research/상위5개-분석.md)
// 흰색 → 주황색 사이 색 (k=0 흰색, k=1 주황색). 강조가 서서히 켜지고 꺼지게.
function mixOrange(k) {
  const c = [255, 122, 26];
  const m = (v) => Math.round(255 + (v - 255) * clamp01(k));
  return `rgb(${m(c[0])},${m(c[1])},${m(c[2])})`;
}

function subtitle(g, line, cx, cy, size, alpha, highlight, family = "KBold", shadow = 0.75, hlAmount = 1) {
  g.font = `${size}px ${family}`;
  g.textBaseline = "middle";
  g.textAlign = "left";
  const w = g.measureText(line).width;
  const idx = highlight ? line.indexOf(highlight) : -1;
  const hc = hlAmount >= 1 ? ORANGE : mixOrange(hlAmount);
  const parts = idx < 0 ? [[line, "#fff"]] : [[line.slice(0, idx), "#fff"], [highlight, hc], [line.slice(idx + highlight.length), "#fff"]];
  g.save();
  g.globalAlpha = alpha;
  // 넓게 번지는 그림자 + 바로 아래 짙은 그림자: 밝은 배경(노을)에서도 읽히게
  for (const [blur, dy, a] of [[size * 0.6, 0, shadow * 0.8], [size * 0.12, size * 0.05, shadow]]) {
    g.shadowColor = `rgba(0,0,0,${a})`;
    g.shadowBlur = blur;
    g.shadowOffsetY = dy;
    let x = cx - w / 2;
    for (const [txt, c] of parts) {
      g.fillStyle = c;
      g.fillText(txt, x, cy + size * 0.04);
      x += g.measureText(txt).width;
    }
  }
  g.restore();
}

function hookBand(g, W, text, alpha, top = 230) {
  const { size, lines } = fitLines(g, text, "KBold", 76, 44, W - 140, 2);
  const lh = size * 1.25;
  const h = lh * lines.length + 60;
  g.globalAlpha = alpha;
  g.fillStyle = "rgba(0,0,0,0.88)";
  g.fillRect(0, top, W, h);
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  lines.forEach((l, i) => {
    g.save();
    g.translate(W / 2, top + 30 + lh * (i + 0.5));
    g.transform(1, 0, -0.18, 1, 0, 0); // 굵은 기울임체 느낌
    g.font = `${size}px KBold`;
    g.fillText(l, 0, 0);
    g.restore();
  });
  g.globalAlpha = 1;
}

function brandMark(g, W, H, handle, alpha) {
  if (!handle) return;
  // 릴스는 화면 아래쪽 약 20%를 캡션·버튼이 덮으므로 그 위에 둠
  const cy = H > 1500 ? H - 430 : H - 170;
  g.globalAlpha = alpha * 0.9;
  g.strokeStyle = ORANGE;
  g.lineWidth = 3;
  g.beginPath(); g.arc(W / 2, cy, 30, 0, Math.PI * 2); g.stroke();
  g.fillStyle = "#fff";
  g.font = "30px KBold";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(handle.replace(/^@/, "")[0].toUpperCase(), W / 2, cy + 1);
  g.font = "26px KBold";
  g.fillStyle = "rgba(255,255,255,0.85)";
  g.fillText(handle, W / 2, cy + 62);
  g.globalAlpha = 1;
}

function vignette(g, W, H, strength = 0.75) {
  const v = g.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.75);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, `rgba(0,0,0,${strength})`);
  g.fillStyle = v;
  g.fillRect(0, 0, W, H);
}

// ---------- 장면 준비 ----------
export function createScene(quote, { W = 1080, H = 1920, theme, hook, handle, seed } = {}) {
  loadFonts();
  const rand = rng(seed ?? quote.id);
  const s = {
    W, H, quote, hook, handle,
    theme: theme ?? "film",
    grain: makeGrainTiles(rand),
    skyline: makeSkyline(rand, W, H),
    bokeh: makeBokeh(rand, W, H),
    rain: makeRain(rand, W, H),
    dust: makeDust(rand, W, H),
  };
  const canvas = createCanvas(W, H);
  const g = canvas.getContext("2d");

  // 자막 줄 나누기
  // 피드·릴스에서 엄지로 넘기다 멈추게 하려면 글씨가 커야 함 (예전 58px → 88px)
  g.font = "88px KBold";
  const ko = fitLines(g, quote.text, "KBold", H > 1500 ? 88 : 80, 48, W - 150, 6);
  s.koSize = ko.size;
  s.koLines = ko.lines;
  if (quote.en) {
    const fam = HAS_HANJA.test(quote.en) ? "KSerif" : "EItalic";
    const en = fitLines(g, quote.en, fam, 40, 26, W - 200, 4);
    s.en = { ...en, fam };
  }
  // 길이: 끝까지 보는 비율이 확산의 핵심 신호. 글귀를 한 번 읽고 끝날 만큼만 (6~9초).
  // 첫 프레임부터 모든 글자가 보이고, 끝 화면 = 첫 화면이라 자연스럽게 반복 재생됩니다.
  const chars = quote.text.replace(/\s/g, "").length + (quote.en ? quote.en.length * 0.25 : 0);
  s.duration = Math.min(9, Math.max(6, Math.ceil(2.5 + chars * 0.12)));
  s.hlOn = 0.9; // 강조 단어가 주황색으로 켜지는 시점
  return { canvas, g, s };
}

// 배경 (반복 재생에 맞게: 확대가 처음 크기로 돌아옴)
function drawBackground({ g, s }, t, still) {
  const { W, H } = s;
  const p = still ? 0 : t / s.duration;
  g.save();
  const z = 1 + 0.05 * Math.sin(Math.PI * p);
  g.translate(W / 2, H / 2);
  g.scale(z, z);
  g.translate(-W / 2, -H / 2);
  BACKGROUNDS[s.theme](g, W, H, still ? 4 : t, s);
  g.restore();
  if (s.theme === "film") {
    // 흑백 필름 톤 유지
    g.globalCompositeOperation = "saturation";
    g.fillStyle = "#000";
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";
  }
  vignette(g, W, H, s.theme === "dusk" ? 0.55 : 0.75);

  // 필름 입자
  const tile = s.grain[Math.floor((still ? 0 : t) * 24) % s.grain.length];
  g.globalAlpha = 0.07;
  g.globalCompositeOperation = "overlay";
  g.drawImage(tile, 0, 0, W, H);
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;
}

// 묶음 게시물(아침) 첫 장: 큰 후킹 문구 + "넘겨보기" 표시
export function drawHookSlide(sc) {
  const { g, s } = sc;
  const { W, H } = s;
  drawBackground(sc, 0, true);
  const text = s.hook ?? "";
  const { size, lines } = fitLines(g, text, "KBold", 112, 64, W - 180, 3);
  const lh = size * 1.3;
  const top = H * 0.45 - (lh * (lines.length - 1)) / 2;
  // 문구 아래 주황 밑줄
  g.fillStyle = ORANGE;
  g.fillRect(W / 2 - 60, top + lh * (lines.length - 1) + size * 0.85, 120, 8);
  lines.forEach((l, i) => subtitle(g, l, W / 2, top + i * lh, size, 1, null, "KBold", 0.9));
  g.font = "38px KBold";
  g.fillStyle = "rgba(255,255,255,0.85)";
  g.textAlign = "right";
  g.textBaseline = "middle";
  g.fillText("넘겨서 보기  →", W - 70, H - 90);
  brandMark(g, W, H, s.handle, 1);
}

// 묶음 게시물(아침) 마지막 장: 저장·팔로우 유도
export function drawSaveSlide(sc) {
  const { g, s } = sc;
  const { W, H } = s;
  drawBackground(sc, 0, true);
  const lines = ["흔들릴 때", "다시 꺼내 보세요"];
  const size = 96, lh = size * 1.3, top = H * 0.27;
  lines.forEach((l, i) => subtitle(g, l, W / 2, top + i * lh, size, 1, i === 1 ? "다시 꺼내" : null, "KBold", 0.9));
  // 목록은 반투명 검은 판 위에: 노을 배경의 건물·해와 겹쳐도 읽히게
  const items = ["저장해 두고 지칠 때 보기", "필요한 친구에게 공유하기", "매일 아침·밤 한 줄, 팔로우"];
  const y0 = top + lh * 2 + 60, gap = 84;
  g.fillStyle = "rgba(0,0,0,0.55)";
  g.beginPath(); g.roundRect(W / 2 - 330, y0 - 60, 660, gap * items.length + 36, 28); g.fill();
  g.font = "44px KBold";
  g.textAlign = "left";
  g.textBaseline = "middle";
  items.forEach((t, i) => {
    const y = y0 + i * gap;
    g.fillStyle = ORANGE;
    g.beginPath(); g.arc(W / 2 - 270, y, 9, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#fff";
    g.fillText(t, W / 2 - 236, y + 2);
  });
  brandMark(g, W, H, s.handle, 1);
}

// t초 시점의 한 프레임을 그립니다. still=true 이면 모든 글자가 다 나온 정지 화면.
export function drawFrame({ g, s }, t, still = false) {
  const { W, H } = s;
  drawBackground({ g, s }, t, still);

  // 상단 훅: 첫 프레임부터 보임 (엄지를 멈추게 하는 첫 1초)
  if (s.hook) hookBand(g, W, s.hook, 1, H > 1500 ? 250 : 120);

  // 자막: 첫 프레임부터 전부 보임. 강조 단어만 0.9초에 주황색으로 켜졌다가 끝에서 다시 흰색 → 반복 재생 이음새 없음
  const size = s.koSize;
  const lh = size * 1.45;
  const enH = s.en ? s.en.size * 1.6 * s.en.lines.length + 40 : 0;
  const blockH = lh * (s.koLines.length - 1) + enH;
  const top = H * (H > 1500 ? 0.47 : 0.52) - blockH / 2;
  const hlAmount = still ? 1 : Math.min(ease((t - s.hlOn) / 0.5), 1 - ease((t - (s.duration - 0.6)) / 0.5));
  s.koLines.forEach((line, i) => {
    const hl = s.quote.highlight && line.includes(s.quote.highlight) ? s.quote.highlight : null;
    subtitle(g, line, W / 2, top + i * lh, size, 1, hl, s.quote.en ? "KSerif" : "KBold", s.theme === "dusk" ? 0.95 : 0.75, hlAmount);
  });
  if (s.en) {
    const k = 1;
    {
      g.globalAlpha = k * 0.9;
      g.fillStyle = "#e8e8e8";
      g.font = `${s.en.size}px ${s.en.fam}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const y0 = top + (s.koLines.length - 1) * lh + size + 40;
      s.en.lines.forEach((l, i) => g.fillText(l, W / 2, y0 + i * s.en.size * 1.6));
      if (s.quote.author) {
        g.font = `${Math.round(s.en.size * 0.85)}px KSerif`;
        g.fillStyle = "#bdbdbd";
        g.fillText(`— ${s.quote.author}`, W / 2, y0 + s.en.lines.length * s.en.size * 1.6 + 16);
      }
      g.globalAlpha = 1;
    }
  }
  brandMark(g, W, H, s.handle, 1);
}
