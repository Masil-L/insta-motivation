// 매일: 내 게시물의 실제 성과를 인스타그램 API로 모아 비교 리포트를 만듭니다.
//   data/insights.json        게시물별 최신 수치 (조회수, 도달, 저장, 공유, 좋아요, 댓글, 평균 시청 시간)
//   research/성과-리포트.md    형식·배경·체험용 릴스·게시 시각별 비교 + 게시물 표
//
// 시각만 비교하던 tune.mjs 와 달리 "무엇을 바꾸면 조회수가 오르는지"를 봅니다.
// 표본이 적을 때(그룹당 3개 미만)는 결론을 내지 않고 '표본 부족'으로 표시합니다.
//
// 환경변수: IG_ACCESS_TOKEN (필수, instagram_business_manage_insights 권한), DRY_RUN=1 (저장 안 함)
import { mkdir, writeFile } from "node:fs/promises";
import { path, readJson, writeJson, loadConfig, today, dayNumber } from "./common.mjs";

const LOOKBACK_DAYS = 60, MIN_GROUP = 3;
const config = await loadConfig();
const state = await readJson(path("data/state.json"), { history: [] });
const store = await readJson(path("data/insights.json"), {});
const token = process.env.IG_ACCESS_TOKEN;
if (!token) throw new Error("IG_ACCESS_TOKEN 이 없습니다.");
const host = token.startsWith("IG") ? "graph.instagram.com" : "graph.facebook.com";
const api = `https://${host}/${config.graphApiVersion}`;
const todayStr = today(config.timezone);
const todayN = dayNumber(todayStr);

const COMMON = ["views", "reach", "saved", "shares", "likes", "comments", "total_interactions"];
const REEL_ONLY = ["ig_reels_avg_watch_time"];

const posts = state.history.filter((h) => h.mediaId && todayN - dayNumber(h.date) <= LOOKBACK_DAYS);
console.log(`게시물 ${posts.length}개 수집`);
for (const h of posts) {
  const metrics = h.format === "reel" ? [...COMMON, ...REEL_ONLY] : COMMON;
  const m = await insights(h.mediaId, metrics);
  if (m) store[h.mediaId] = { date: h.date, fetched: todayStr, ...m };
}

// ---------- 비교 ----------
const rows = posts.map((h) => {
  const m = store[h.mediaId] ?? {};
  const watch = m.ig_reels_avg_watch_time != null ? m.ig_reels_avg_watch_time / 1000 : null;
  return {
    ...h, ...m,
    format: h.format ?? "image",
    age: todayN - dayNumber(h.date),
    watch,
    watchRatio: watch != null && h.duration ? watch / h.duration : null,
    late: h.postedAt && h.plannedTime ? toMin(h.postedAt) - toMin(h.plannedTime) : null,
  };
}).filter((r) => r.views != null || r.reach != null);
// 올린 지 하루가 안 된 게시물은 아직 퍼지는 중이라 비교에서 뺌
const settled = rows.filter((r) => r.age >= 1);

const lines = [];
lines.push(`# 게시물 성과 리포트`, ``, `${todayStr} 기준 · 최근 ${LOOKBACK_DAYS}일 · 게시물 ${rows.length}개 (비교는 올린 지 하루 지난 ${settled.length}개)`, ``);
lines.push(`> 중앙값으로 비교합니다 (한두 개가 튀어도 흔들리지 않게). 그룹에 게시물이 ${MIN_GROUP}개 미만이면 '표본 부족'.`, ``);

group("형식별", (r) => ({ reel: "릴스", carousel: "묶음", image: "사진 한 장" })[r.format] ?? r.format);
group("배경별", (r) => r.template ?? "?");
group("체험용 릴스 vs 일반 릴스", (r) => (r.format !== "reel" ? null : r.trial ? "체험용" : "일반"));
group("릴스 길이", (r) => (r.format !== "reel" || !r.duration ? null : r.duration <= 9 ? "9초 이하(새 형식)" : "10초 이상(옛 형식)"));
group("게시 시각 (계획)", (r) => (r.plannedTime ? `${r.slot === "evening" ? "저녁" : "아침"} ${r.plannedTime}` : null));
group("제시간 게시 여부", (r) => (r.late == null ? null : r.late <= 45 ? "제시간" : "45분 넘게 늦음"));

const top = [...settled].sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
lines.push(`## 조회수 상위 5개`, ``, ...table(top.slice(0, 5)), ``);
lines.push(`## 전체 게시물 (최신순)`, ``, ...table([...rows].reverse()), ``);
lines.push(`---`, `수치 설명: 조회수 = views, 도달 = 본 사람 수(reach), 시청 = 릴스 평균 시청 시간(초), 시청률 = 평균 시청 시간 ÷ 영상 길이 (100% 넘으면 반복 재생).`);

if (process.env.DRY_RUN) {
  console.log(lines.join("\n"));
  console.log("[DRY_RUN] 저장하지 않습니다.");
} else {
  await writeJson(path("data/insights.json"), store);
  await mkdir(path("research"), { recursive: true });
  await writeFile(path("research", "성과-리포트.md"), lines.join("\n") + "\n", "utf8");
  console.log("✔ research/성과-리포트.md 갱신");
}

// ---------- 보조 ----------
function group(title, keyOf) {
  const g = {};
  for (const r of settled) {
    const k = keyOf(r);
    if (k != null) (g[k] ??= []).push(r);
  }
  const entries = Object.entries(g).sort((a, b) => median(b[1].map((r) => r.views ?? 0)) - median(a[1].map((r) => r.views ?? 0)));
  if (!entries.length) return;
  lines.push(`## ${title}`, ``, `| 그룹 | 게시물 | 조회수 | 도달 | 저장 | 공유 | 시청률 | 판단 |`, `|---|---|---|---|---|---|---|---|`);
  const best = entries.find(([, v]) => v.length >= MIN_GROUP);
  for (const [k, v] of entries) {
    const med = (f) => { const x = v.map(f).filter((n) => n != null); return x.length ? median(x) : null; };
    const wr = med((r) => r.watchRatio);
    const note = v.length < MIN_GROUP ? "표본 부족" : best && best[0] === k && entries.filter(([, x]) => x.length >= MIN_GROUP).length > 1 ? "**가장 좋음**" : "";
    lines.push(`| ${k} | ${v.length} | ${fmt(med((r) => r.views))} | ${fmt(med((r) => r.reach))} | ${fmt(med((r) => r.saved))} | ${fmt(med((r) => r.shares))} | ${wr == null ? "-" : Math.round(wr * 100) + "%"} | ${note} |`);
  }
  lines.push(``);
}

function table(list) {
  const out = [`| 날짜 | 시간대 | 형식 | 배경 | 후킹 문구 | 조회수 | 도달 | 저장 | 공유 | 시청(초) |`, `|---|---|---|---|---|---|---|---|---|---|`];
  for (const r of list) {
    const kind = r.format === "reel" ? (r.trial ? "릴스(체험)" : "릴스") : r.format === "carousel" ? "묶음" : "사진";
    out.push(`| ${r.date} | ${r.slot === "evening" ? "저녁" : "아침"} ${r.postedAt ?? ""} | ${kind} | ${r.template ?? ""} | ${r.hook ?? ""} | ${fmt(r.views)} | ${fmt(r.reach)} | ${fmt(r.saved)} | ${fmt(r.shares)} | ${r.watch == null ? "-" : r.watch.toFixed(1)} |`);
  }
  return out;
}

async function insights(id, metrics) {
  // 한 번에 요청하고, 지원하지 않는 지표가 섞여 실패하면 하나씩 다시 요청
  const all = await get(`${api}/${id}/insights?metric=${metrics.join(",")}&access_token=${encodeURIComponent(token)}`);
  const out = {};
  if (all?.data) {
    for (const d of all.data) out[d.name] = valueOf(d);
    return out;
  }
  for (const m of metrics) {
    const r = await get(`${api}/${id}/insights?metric=${m}&access_token=${encodeURIComponent(token)}`);
    if (r?.data?.[0]) out[m] = valueOf(r.data[0]);
  }
  return Object.keys(out).length ? out : null;
}

function valueOf(d) {
  return d.values?.[0]?.value ?? d.total_value?.value ?? null;
}

async function get(url) {
  const res = await fetch(url).catch(() => null);
  if (!res) return null;
  const json = await res.json().catch(() => null);
  return res.ok && json && !json.error ? json : null; // 토큰은 출력하지 않습니다
}

function median(a) {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function fmt(n) {
  return n == null ? "-" : Math.round(n).toLocaleString("ko-KR");
}
function toMin(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}
