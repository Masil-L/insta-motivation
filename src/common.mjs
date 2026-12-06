import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const path = (...p) => join(ROOT, ...p);

export async function readJson(file, fallback) {
  if (fallback !== undefined && !existsSync(file)) return fallback;
  return JSON.parse(await readFile(file, "utf8"));
}
export const writeJson = (file, data) => writeFile(file, JSON.stringify(data, null, 2) + "\n", "utf8");

export async function loadConfig() {
  const config = await readJson(path("config.json"));
  // GitHub 변수 IG_HANDLE이 있으면 config.json의 handle보다 우선
  if (process.env.IG_HANDLE) config.handle = process.env.IG_HANDLE;
  return config;
}

// 설정한 시간대 기준 오늘 날짜 (YYYY-MM-DD)
export function today(timezone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
}

export function dayNumber(date) {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
}

// 날짜로 섞되 같은 날엔 늘 같은 결과가 나오도록
function pickSome(list, count, seed) {
  const arr = [...list];
  let s = seed;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, count);
}

export const SLOTS = ["morning", "evening"];
// 하루 중 몇 번째 게시인지 (아침 0, 저녁 1) — 문구·해시태그·배경이 아침/저녁 다르게 나오도록
export const slotOffset = (slot) => Math.max(0, SLOTS.indexOf(slot));

export function buildCaption(quote, config, date, slot = "morning") {
  const n = dayNumber(date) * 2 + slotOffset(slot);
  // 인기 릴스 캡션 구조: 본문 → 여백 → 좋아요/저장/공유 유도 → 계정 → 해시태그 소수
  const body = quote.text;
  const credit = quote.author ? `\n— ${quote.author}${quote.source ? `, ${quote.source}` : ""}` : "";
  const cta = config.ctaLines[n % config.ctaLines.length];
  const tags = pickSome(config.hashtagPool, config.hashtagsPerPost, n).join(" ");
  return `${body}${credit}\n.\n.\n${cta}\n\n${config.handle}\n\n${tags}`;
}

export function pickHook(config, date, slot = "morning") {
  const hooks = config.hooks ?? [];
  return hooks.length ? hooks[(dayNumber(date) * 2 + slotOffset(slot)) % hooks.length] : null;
}
