// 매일 성과 리포트 다음에 실행: 실험 결과를 판정하고 다음 릴스에 쓸 모양(data/strategy.json)을 고칩니다.
// 규칙은 src/strategy.mjs, 사람이 읽는 기록은 research/개선-일지.md. DRY_RUN=1 이면 저장하지 않음.
import { writeFile } from "node:fs/promises";
import { path, readJson, writeJson, loadConfig, today } from "./common.mjs";
import { LEVERS, RULE, initialStrategy, step } from "./strategy.mjs";

const config = await loadConfig();
const date = process.env.POST_DATE || today(config.timezone);
const file = path("data/strategy.json");
const strategy = (await readJson(file, null)) ?? initialStrategy(date);
const state = await readJson(path("data/state.json"), { history: [] });
const insights = await readJson(path("data/insights.json"), {});
const r = step(strategy, state.history, insights, date);

const name = (lever, o) => LEVERS[lever].options[o];
const pct = (c) => (c ? `${c.ratio >= 1 ? "+" : ""}${Math.round((c.ratio - 1) * 100)}%` : "-");
const t = strategy.test;
const n = r.status === "waiting" ? r.counts : { champion: 0, challenger: 0 };
const md = [
  "# 자동 개선 일지", "", `${date} 기준 · ${strategy.round}번째 바퀴`, "",
  "## 지금 시험 중", "",
  `**${LEVERS[t.lever].label}**: "${name(t.lever, t.against)}" 와 "${name(t.lever, t.option)}" 비교 (${t.started} 시작)`, "",
  `모인 릴스: 기존 ${n.champion}개, 새 방식 ${n.challenger}개 (각각 ${RULE.MIN_EACH}개가 되면 판정)`, "",
  "## 지금 기본값", "",
  ...Object.entries(strategy.champion).map(([k, v]) => `- ${LEVERS[k].label}: ${name(k, v)}`), "",
  "## 지난 결과", "",
  "| 날짜 | 바꾼 것 | 기존 → 새 방식 | 조회수 | 시청 시간 | 결정 |", "|---|---|---|---|---|---|",
  ...[...strategy.log].reverse().map((e) => `| ${e.date} | ${LEVERS[e.lever].label} | ${name(e.lever, e.from)} → ${name(e.lever, e.to)} | ${pct(e.views)} | ${pct(e.watch)} | ${e.win ? "**새 방식 채택**" : "기존 유지"} |`), "",
  `판정 기준: 조회수나 시청 시간이 ${Math.round((RULE.VIEWS_LIFT - 1) * 100)}% 이상 높고, 우연일 확률이 ${RULE.MAX_P * 100}% 이하이며, 다른 쪽이 10% 넘게 나빠지지 않을 때만 바꿉니다.`,
];
console.log(`결과: ${r.status} ${JSON.stringify(r.counts ?? {})}\n` + md.join("\n"));
if (!process.env.DRY_RUN) {
  await writeJson(file, strategy);
  await writeFile(path("research", "개선-일지.md"), md.join("\n") + "\n", "utf8");
}
