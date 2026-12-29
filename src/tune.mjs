// 매주 한 번: 내 게시물의 실제 성과를 시각별로 비교해서 data/schedule.json 의 게시 시각을 조정합니다.
//
// 방식
//   - 평소엔 schedule.json 의 time 에 올리고, 주 2일은 explore 후보 시각에 올립니다 (common.mjs targetTime).
//   - 최근 35일 게시물(올린 지 2일 넘은 것)의 조회수를 인스타그램 API로 가져와 시각별 중앙값을 비교합니다.
//     조회수 권한(instagram_business_manage_insights)이 없으면 좋아요+댓글로 대신 비교합니다.
//   - 후보 시각이 지금 시각보다 15% 이상 좋고 표본이 충분하면(지금 4개, 후보 3개 이상) 바꿉니다.
//     기존 시각은 후보 목록으로 들어가 계속 비교됩니다.
//
// 환경변수: IG_ACCESS_TOKEN (필수), DRY_RUN=1 (결과만 출력하고 저장 안 함)
import { path, readJson, writeJson, loadConfig, today, dayNumber, SLOTS, toMinutes } from "./common.mjs";

const LOOKBACK_DAYS = 35, SETTLE_DAYS = 2, LIFT = 1.15, MIN_MAIN = 4, MIN_CAND = 3;
const config = await loadConfig();
const schedule = await readJson(path("data/schedule.json"));
const state = await readJson(path("data/state.json"), { history: [] });
const token = process.env.IG_ACCESS_TOKEN;
if (!token) throw new Error("IG_ACCESS_TOKEN 이 없습니다.");
const host = token.startsWith("IG") ? "graph.instagram.com" : "graph.facebook.com";
const api = `https://${host}/${config.graphApiVersion}`;
const todayN = dayNumber(today(config.timezone));

// 목표 시각보다 45분 넘게 늦게 올라간 게시물은 그 시각의 성과로 볼 수 없어 제외
const onTime = (h) => !h.postedAt || Math.abs(toMinutes(h.postedAt) - toMinutes(h.plannedTime)) <= 45;
const recent = state.history.filter((h) => h.mediaId && h.plannedTime && onTime(h) && todayN - dayNumber(h.date) >= SETTLE_DAYS && todayN - dayNumber(h.date) <= LOOKBACK_DAYS);
console.log(`비교 대상 게시물 ${recent.length}개`);

let metricName = "views";
// 권한 확인용: 가장 최근 게시물로 조회수를 읽을 수 있는지 먼저 알려줌
const last = [...state.history].reverse().find((h) => h.mediaId);
if (last) {
  const r = await get(`${api}/${last.mediaId}/insights?metric=views&access_token=${encodeURIComponent(token)}`);
  console.log(r ? `조회수 읽기 가능 (최근 게시물 조회수 ${JSON.stringify(r.data?.[0]?.values?.[0]?.value ?? r.data?.[0]?.total_value?.value)})` : "조회수 읽기 불가 → 좋아요+댓글로 비교합니다 (토큰에 instagram_business_manage_insights 권한 필요)");
  if (!r) metricName = "likes+comments";
}
for (const h of recent) h.score = await score(h.mediaId);

// 형식이 바뀌면(예: 묶음 → 릴스) 조회수 수준이 달라서, 지금 형식의 게시물끼리만 비교
const report = [];
let changed = false;
for (const slot of SLOTS) {
  const s = schedule[slot];
  const groups = {};
  for (const h of recent.filter((x) => (x.slot ?? "morning") === slot && (x.format ?? "image") === config.slots[slot].format && x.score != null)) (groups[h.plannedTime] ??= []).push(h.score);
  const stat = Object.entries(groups).map(([time, v]) => ({ time, n: v.length, median: median(v) })).sort((a, b) => b.median - a.median);
  report.push(`[${slot}] 지금 ${s.time} / ` + (stat.map((x) => `${x.time}: 중앙값 ${Math.round(x.median)} (${x.n}개)`).join(", ") || "데이터 없음"));
  const main = stat.find((x) => x.time === s.time);
  const best = stat.find((x) => x.time !== s.time && x.n >= MIN_CAND);
  if (main && main.n >= MIN_MAIN && best && best.median > main.median * LIFT) {
    report.push(`  → ${slot} 시각 변경: ${s.time} → ${best.time} (${metricName} ${Math.round((best.median / main.median - 1) * 100)}% 높음)`);
    s.explore = [...(s.explore ?? []).filter((t) => t !== best.time), s.time];
    s.time = best.time;
    changed = true;
  }
}
console.log(`기준: ${metricName}\n` + report.join("\n"));

schedule.lastTuned = today(config.timezone);
schedule.log = [...(schedule.log ?? []), `${schedule.lastTuned} ${changed ? "시각 변경" : "유지"} (${metricName}, ${recent.length}개)`].slice(-12);
if (process.env.DRY_RUN) console.log("[DRY_RUN] 저장하지 않습니다.");
else await writeJson(path("data/schedule.json"), schedule);

// ---------- 보조 ----------
async function score(id) {
  if (metricName === "views") {
    const r = await get(`${api}/${id}/insights?metric=views&access_token=${encodeURIComponent(token)}`);
    const v = r?.data?.[0]?.values?.[0]?.value ?? r?.data?.[0]?.total_value?.value;
    if (typeof v === "number") return v;
    console.log("조회수 권한이 없거나 값이 없어 좋아요+댓글로 비교합니다.");
    metricName = "likes+comments";
  }
  const r = await get(`${api}/${id}?fields=like_count,comments_count&access_token=${encodeURIComponent(token)}`);
  return r ? (r.like_count ?? 0) + (r.comments_count ?? 0) * 3 : null;
}

async function get(url) {
  const res = await fetch(url).catch(() => null);
  const j = await res?.json().catch(() => null);
  if (!res?.ok || j?.error) return null; // 토큰은 출력하지 않습니다
  return j;
}

function median(a) {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}
