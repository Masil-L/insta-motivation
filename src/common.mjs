import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const path = (...p) => join(ROOT, ...p);

export async function readJson(file, fallback) {
  if (fallback !== undefined && !existsSync(file)) return fallback;
  return JSON.parse((await readFile(file, "utf8")).replace(/^﻿/, "")); // 메모장 저장 시 붙는 BOM 무시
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
  // 캡션 구조: 본문 → 풀이(note) → 댓글을 부르는 질문(question) → 저장/공유 유도 한 줄 → 검색 키워드 문장 → 계정 → 해시태그 소수(5개 이하)
  // 인스타 검색은 해시태그보다 캡션 문장의 키워드를 더 많이 봅니다. 해시태그는 인스타가 게시물당 5개로 줄이는 중.
  const pick = (list) => (list?.length ? list[n % list.length] : "");
  const body = quote.text;
  const credit = quote.author ? `\n— ${quote.author}${quote.source ? `, ${quote.source}` : ""}` : "";
  // 글귀마다 적어둔 풀이와 질문을 먼저 씁니다. question 이 없는 글귀만 config.json 의 questionLines 를 돌려 씀
  const note = quote.note ?? "";
  const question = quote.question ? `💬 ${quote.question}` : pick(config.questionLines);
  const cta = pick(config.ctaLines);
  const keywords = pick(config.keywordLines);
  const count = Math.min(5, config.hashtagsPerPost ?? 4);
  const tags = pickSome(config.hashtagPool, count, n).join(" ");
  return [`${body}${credit}`, note, question, cta, keywords, config.handle, tags].filter(Boolean).join("\n\n");
}

// ---------- 게시 시각 (data/schedule.json) ----------
// 지금 시각을 하루 중 몇 분째인지로 (설정한 시간대 기준)
export function nowMinutes(timezone, at = new Date()) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(at).split(":").map(Number);
  return h * 60 + m;
}
export const toMinutes = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

// 그날 그 시간대에 올릴 목표 시각. 주 2일(dayNumber%7 이 2, 5)은 후보 시각을 번갈아 시험해서
// 실제 내 계정 데이터로 더 나은 시각을 찾을 수 있게 합니다 (src/tune.mjs 가 매주 비교).
export function targetTime(schedule, slot, date) {
  const s = schedule[slot];
  const d = dayNumber(date);
  const explore = s.explore ?? [];
  if (explore.length && (d % 7 === 2 || d % 7 === 5)) {
    const k = Math.floor(d / 7) * 2 + (d % 7 === 5 ? 1 : 0);
    return { time: explore[k % explore.length], explore: true };
  }
  return { time: s.time, explore: false };
}

// 후킹 문구: 글귀마다 내용에 맞춘 hook(data/quotes.json)을 우선 씁니다.
// 문구와 내용이 어긋나면 바로 넘겨버리기 때문. hook 이 없는 글귀만 config.json 의 hooks 를 돌려 씁니다.
export function pickHook(config, date, slot = "morning", quote = null) {
  if (quote?.hook) return quote.hook;
  const hooks = config.hooks ?? [];
  return hooks.length ? hooks[(dayNumber(date) * 2 + slotOffset(slot)) % hooks.length] : null;
}
