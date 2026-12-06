// 예약 실행마다(20분 간격) "지금 올릴 차례인가?"를 판단합니다. 외부 패키지 없이 동작.
//   - data/schedule.json 의 목표 시각이 지났고, 3시간 안이며, 오늘 그 시간대에 아직 안 올렸으면 → 그 시간대
//   - 같은 시간대에 이미 2번 실패했으면 더 시도하지 않음 (실패 메일 폭탄 방지)
// 결과는 GitHub Actions 출력 slot=morning|evening|(빈 값) 으로 내보냅니다.
import { appendFileSync, existsSync } from "node:fs";
import { path, readJson, loadConfig, today, nowMinutes, toMinutes, targetTime, SLOTS } from "./common.mjs";

const WINDOW = 180; // 목표 시각 이후 이 시간(분) 안에만 게시
const config = await loadConfig();
const schedule = await readJson(path("data/schedule.json"));
const state = await readJson(path("data/state.json"), { nextIndex: 0, history: [] });
const date = process.env.POST_DATE || today(config.timezone);
const now = process.env.NOW ? toMinutes(process.env.NOW) : nowMinutes(config.timezone);

let slot = process.env.SLOT || "";
let reason = slot ? "수동 실행" : "";
if (!slot) {
  for (const s of SLOTS) {
    const { time, explore } = targetTime(schedule, s, date);
    const t = toMinutes(time);
    if (now < t || now >= t + WINDOW) continue;
    if (state.history.some((h) => h.date === date && (h.slot ?? "morning") === s)) { reason = `${s} 은 오늘 이미 게시함`; continue; }
    const metaFile = path("posts", `${date}-${s}.json`);
    const meta = existsSync(metaFile) ? await readJson(metaFile) : null;
    if ((meta?.attempts ?? 0) >= 2) { reason = `${s} 은 오늘 2번 실패해서 쉼`; continue; }
    slot = s;
    reason = `${s} 목표 ${time}${explore ? " (시험 시각)" : ""} 지남`;
    break;
  }
}
const hhmm = `${String(Math.floor(now / 60)).padStart(2, "0")}:${String(now % 60).padStart(2, "0")}`;
console.log(`${date} ${hhmm} → ${slot || "건너뜀"} ${reason ? `(${reason})` : ""}`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `slot=${slot}\n`);
