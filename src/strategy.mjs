// 매일 스스로 개선하는 규칙 (한 번에 한 가지만 바꿔 비교하고, 이기면 새 기본값으로 삼음)
//
//   1) 지금 기본값(champion)과 한 가지만 다른 도전안(challenger)을 릴스마다 번갈아 올립니다.
//      아침·저녁에 고르게 섞여서 시간대 차이가 결과를 흐리지 않습니다.
//   2) 양쪽 다 MIN_EACH 개가 쌓이면 조회수(먼저)와 평균 시청 시간(다음)을 비교합니다.
//   3) 정해 둔 기준을 넘으면 도전안이 새 기본값이 되고, 아니면 버립니다. 그리고 다음 도전안으로 넘어갑니다.
//      끝까지 돌면 바뀐 기본값 위에서 처음부터 다시 시험합니다.
// 바꿀 수 있는 것은 아래 LEVERS 뿐입니다. 글귀, 계정 설정, 게시 횟수는 건드리지 않습니다.
import { dayNumber, slotOffset } from "./common.mjs";

export const LEVERS = {
  intro: { label: "첫 화면 움직임", options: { still: "글자가 처음부터 가만히 보임", reveal: "한 줄씩 차례로 나타남", punch: "글자가 커졌다가 자리 잡음" } },
  music: { label: "배경음", options: { soft: "잔잔한 화음", beat: "잔잔한 화음 + 부드러운 박자" } },
  zoom: { label: "배경 확대", options: { soft: "약하게", strong: "뚜렷하게" } },
  length: { label: "영상 길이", options: { normal: "기본 (6~9초)", longer: "2초 길게", shorter: "1초 짧게" } },
};
export const DEFAULT_STYLE = { intro: "still", music: "soft", zoom: "soft", length: "normal" };
export const RULE = { MIN_EACH: 6, SETTLE_DAYS: 2, VIEWS_LIFT: 1.15, WATCH_LIFT: 1.15, GUARD: 0.9, MAX_P: 0.1 };

export function initialStrategy(date) {
  const s = { champion: { ...DEFAULT_STYLE }, cursor: 0, round: 1, nextId: 1, test: null, log: [] };
  startNext(s, date);
  return s;
}

// 잘못된 값이 들어 있어도 게시가 멈추지 않게 기본값으로 되돌림
export function cleanStyle(style) {
  const out = { ...DEFAULT_STYLE };
  for (const k of Object.keys(LEVERS)) if (style?.[k] in LEVERS[k].options) out[k] = style[k];
  return out;
}

// 이번 릴스에 쓸 모양. 하루마다 아침·저녁의 역할을 맞바꿔 고르게 섞음
export function assign(strategy, date, slot) {
  const champion = cleanStyle(strategy?.champion);
  const t = strategy?.test;
  if (!t || !(t.option in (LEVERS[t.lever]?.options ?? {}))) return { style: champion, testId: null, arm: null };
  const arm = (dayNumber(date) + slotOffset(slot)) % 2 === 0 ? "challenger" : "champion";
  return { style: arm === "challenger" ? { ...champion, [t.lever]: t.option } : champion, testId: t.id, arm };
}

function startNext(s, date) {
  const all = Object.entries(LEVERS).flatMap(([lever, l]) => Object.keys(l.options).map((option) => ({ lever, option })));
  for (let i = 0; i <= all.length; i++) {
    if (s.cursor >= all.length) { s.cursor = 0; s.round += 1; }
    const c = all[s.cursor++];
    if (s.champion[c.lever] === c.option) continue;
    s.test = { id: s.nextId++, ...c, against: s.champion[c.lever], started: date };
    return;
  }
}

const median = (a) => {
  const s = [...a].sort((x, y) => x - y), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

// 순열 검정: 두 묶음을 마구 섞어도 이만큼 차이가 날 확률 (작을수록 우연이 아님). 늘 같은 결과가 나오게 난수는 고정
export function permutationP(a, b, n = 5000) {
  const pool = [...a, ...b], diff = mean(b) - mean(a);
  let seed = 12345, hit = 0;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let k = 0; k < n; k++) {
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    if (mean(pool.slice(a.length)) - mean(pool.slice(0, a.length)) >= diff - 1e-9) hit++;
  }
  return (hit + 1) / (n + 1);
}

// 하루 한 번. strategy 를 고치고 { status, ... } 를 돌려줌
export function step(strategy, history, insights, date) {
  const t = strategy.test;
  if (!t) { startNext(strategy, date); return { status: "started" }; }
  const rows = history
    .filter((h) => h.format === "reel" && !h.trial && h.test?.id === t.id && dayNumber(date) - dayNumber(h.date) >= RULE.SETTLE_DAYS)
    .map((h) => ({ arm: h.test.arm, views: insights[h.mediaId]?.views, watch: insights[h.mediaId]?.ig_reels_avg_watch_time }))
    .filter((r) => typeof r.views === "number");
  const A = rows.filter((r) => r.arm === "champion"), B = rows.filter((r) => r.arm === "challenger");
  const counts = { champion: A.length, challenger: B.length };
  if (A.length < RULE.MIN_EACH || B.length < RULE.MIN_EACH) return { status: "waiting", counts };

  const compare = (key) => {
    const a = A.map((r) => r[key]).filter((v) => typeof v === "number"), b = B.map((r) => r[key]).filter((v) => typeof v === "number");
    if (a.length < RULE.MIN_EACH || b.length < RULE.MIN_EACH) return null;
    const ma = median(a), mb = median(b);
    return { champion: ma, challenger: mb, ratio: ma > 0 ? mb / ma : mb > 0 ? 99 : 1, p: permutationP(a, b) };
  };
  const views = compare("views"), watch = compare("watch");
  const better = (c, lift) => Boolean(c && c.ratio >= lift && c.p <= RULE.MAX_P);
  const notWorse = (c) => !c || c.ratio >= RULE.GUARD;
  const win = (better(views, RULE.VIEWS_LIFT) && notWorse(watch)) || (better(watch, RULE.WATCH_LIFT) && notWorse(views));
  const entry = { date, id: t.id, lever: t.lever, from: t.against, to: t.option, win, counts, views, watch };
  strategy.log.push(entry);
  if (win) strategy.champion[t.lever] = t.option;
  startNext(strategy, date);
  return { status: win ? "win" : "keep", counts, entry };
}
