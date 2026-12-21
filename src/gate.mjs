// 예약 실행마다 "지금 올릴 차례인가?"를 판단합니다. 외부 패키지 없이 동작.
//   - data/schedule.json 의 목표 시각이 지났고, 그 시간대 마감 전이며, 오늘 그 시간대에 아직 안 올렸으면 → 그 시간대
//   - GitHub 예약 실행은 자주 늦거나 빠지므로, 목표 시각을 놓쳐도 마감 전까지 오는 첫 실행에서 '늦게라도' 올립니다.
//   - 예약 실행이 몇 시간씩 빠지는 일이 잦아서, 목표 시각 5시간 전 안에 실행되면 목표 시각까지 기다렸다가 올립니다.
//     (빠진 실행 때문에 목표 시각 이후 실행이 한참 뒤에야 오는 문제 방지)
//   - 같은 시간대에 이미 2번 실패했으면 더 시도하지 않음 (실패 메일 폭탄 방지)
// 결과는 GitHub Actions 출력 slot=morning|evening|(빈 값) 으로 내보냅니다.
import { appendFileSync, existsSync } from "node:fs";
import { path, readJson, loadConfig, today, nowMinutes, toMinutes, targetTime, dayNumber, SLOTS } from "./common.mjs";

// 시간대별 마감 (한국시간). 아침은 정오 전, 저녁은 자정 전까지 늦게라도 올림
const DEADLINE = { morning: toMinutes("12:00"), evening: toMinutes("23:59") };
const LEAD = 300; // 목표 시각 이만큼(분) 전부터 실행되면 기다렸다가 게시. 예약 실행이 시간대마다 1~2번뿐이라 넓게 (workflow 의 gate timeout 보다 짧게)
const config = await loadConfig();
const schedule = await readJson(path("data/schedule.json"));
const state = await readJson(path("data/state.json"), { nextIndex: 0, history: [] });
const date = process.env.POST_DATE || today(config.timezone);
const now = process.env.NOW ? toMinutes(process.env.NOW) : nowMinutes(config.timezone);

let slot = process.env.SLOT || "";
let reason = slot ? "수동 실행" : "";
let waitMinutes = 0;
if (!slot) {
  for (const s of SLOTS) {
    const { time, explore } = targetTime(schedule, s, date);
    const t = toMinutes(time);
    if (now < t - LEAD || now >= DEADLINE[s]) continue;
    if (state.history.some((h) => h.date === date && (h.slot ?? "morning") === s)) { reason = `${s} 은 오늘 이미 게시함`; continue; }
    const metaFile = path("posts", `${date}-${s}.json`);
    const meta = existsSync(metaFile) ? await readJson(metaFile) : null;
    if ((meta?.attempts ?? 0) >= 2) { reason = `${s} 은 오늘 2번 실패해서 쉼`; continue; }
    slot = s;
    const late = now - t;
    if (late < 0) {
      reason = `${s} 목표 ${time}${explore ? " (시험 시각)" : ""} 까지 ${-late}분 기다린 뒤 게시`;
      waitMinutes = -late;
    } else {
      reason = `${s} 목표 ${time}${explore ? " (시험 시각)" : ""} 지남${late > 45 ? `, ${late}분 늦음` : ""}`;
    }
    break;
  }
}
// 이어달리기: 지금 올릴 게 없으면, 다음 게시의 '기다렸다 올리기' 창(목표 − LEAD)이 열릴 때까지 몇 분 잘지 계산
// (한 번에 최대 RELAY_MAX 분. 더 멀면 잠든 뒤 다시 이어달리기)
const RELAY_MAX = 320;
let relayWait = "";
if (!slot && process.env.RELAY !== "0") {
  const tomorrow = new Date((dayNumber(date) + 1) * 86400000).toISOString().slice(0, 10);
  const opens = [];
  for (const s of SLOTS) {
    if (state.history.some((h) => h.date === date && (h.slot ?? "morning") === s)) continue;
    const t = toMinutes(targetTime(schedule, s, date).time);
    if (now < DEADLINE[s]) opens.push(t - LEAD - now);
  }
  opens.push(1440 + toMinutes(targetTime(schedule, "morning", tomorrow).time) - LEAD - now);
  const next = Math.min(...opens.filter((m) => m > 0));
  if (Number.isFinite(next)) relayWait = String(Math.min(RELAY_MAX, next + 2));
}

const hhmm = `${String(Math.floor(now / 60)).padStart(2, "0")}:${String(now % 60).padStart(2, "0")}`;
console.log(`${date} ${hhmm} → ${slot || "건너뜀"} ${reason ? `(${reason})` : ""}${relayWait ? ` / 이어달리기: ${relayWait}분 뒤 다시 확인` : ""}`);
if (waitMinutes > 0 && !process.env.NO_WAIT) {
  // 분 단위 오차를 없애려고 다음 분 경계까지 맞춰 기다림
  const ms = waitMinutes * 60000 - (Date.now() % 60000);
  await new Promise((r) => setTimeout(r, ms));
  console.log(`기다림 끝 → ${slot} 게시 시작`);
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `slot=${slot}\nrelay_wait=${relayWait}\n`);
