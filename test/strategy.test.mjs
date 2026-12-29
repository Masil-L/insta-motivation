import test from "node:test";
import assert from "node:assert/strict";
import { initialStrategy, assign, step, cleanStyle, DEFAULT_STYLE } from "../src/strategy.mjs";

const day = (i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
// 며칠치 게시를 흉내 냄: views/watch 는 (방식, 순번) → 값
function run(strategy, days, views, watch = () => 2000) {
  const history = [], insights = {};
  for (let i = 0; i < days; i++) for (const slot of ["morning", "evening"]) {
    const a = assign(strategy, day(i), slot), id = `${i}-${slot}`;
    history.push({ date: day(i), slot, format: "reel", mediaId: id, test: { id: a.testId, arm: a.arm } });
    insights[id] = { views: views(a.arm, i, slot), ig_reels_avg_watch_time: watch(a.arm, i) };
  }
  return { history, insights };
}
const noise = (i) => (i * 7) % 11;

test("아침·저녁에 두 방식이 똑같이 나뉘고 한 가지만 다름", () => {
  const s = initialStrategy(day(0)), c = {};
  for (let i = 0; i < 10; i++) for (const slot of ["morning", "evening"]) {
    const a = assign(s, day(i), slot);
    c[slot + a.arm] = (c[slot + a.arm] ?? 0) + 1;
    assert.equal(Object.keys(DEFAULT_STYLE).filter((k) => a.style[k] !== DEFAULT_STYLE[k]).length, a.arm === "challenger" ? 1 : 0);
  }
  assert.deepEqual(Object.values(c), [5, 5, 5, 5]);
});
test("표본이 모자라면 기다림", () => {
  const s = initialStrategy(day(0)), d = run(s, 5, () => 100);
  assert.equal(step(s, d.history, d.insights, day(20)).status, "waiting");
});
test("올린 지 이틀이 안 된 게시물은 세지 않음", () => {
  const s = initialStrategy(day(0)), d = run(s, 6, () => 100);
  assert.equal(step(s, d.history, d.insights, day(6)).status, "waiting");
});
test("확실히 좋으면 채택하고 그 위에서 다음 실험", () => {
  const s = initialStrategy(day(0)), d = run(s, 6, (a, i) => (a === "challenger" ? 150 : 100) + noise(i));
  assert.equal(step(s, d.history, d.insights, day(10)).status, "win");
  assert.equal(s.champion.intro, "reveal");
  assert.deepEqual([s.test.id, s.test.option, s.test.against], [2, "punch", "reveal"]);
});
test("비슷하면 유지", () => {
  const s = initialStrategy(day(0)), d = run(s, 6, (a, i) => 100 + noise(i));
  assert.equal(step(s, d.history, d.insights, day(10)).status, "keep");
  assert.equal(s.champion.intro, "still");
});
test("한 개만 터진 것은 채택하지 않음", () => {
  const s = initialStrategy(day(0)), d = run(s, 6, (a, i) => (a === "challenger" && i === 2 ? 9000 : 100 + noise(i)));
  assert.equal(step(s, d.history, d.insights, day(10)).status, "keep");
});
test("시청 시간이 좋아도 조회수가 크게 떨어지면 채택하지 않음", () => {
  const s = initialStrategy(day(0));
  const d = run(s, 6, (a, i) => (a === "challenger" ? 60 : 100) + noise(i), (a, i) => (a === "challenger" ? 4000 : 2000) + i);
  assert.equal(step(s, d.history, d.insights, day(10)).status, "keep");
});
test("진 실험만 이어져도 멈추지 않고 다음 바퀴로 감", () => {
  const s = initialStrategy(day(0)), seen = new Set();
  for (let k = 0; k < 14; k++) {
    seen.add(`${s.test.lever}:${s.test.option}`);
    const d = run(s, 6, (a, i) => 100 + noise(i));
    step(s, d.history, d.insights, day(10));
  }
  assert.equal(seen.size, 6);
  assert.ok(s.round >= 3);
});
test("이상한 설정은 기본값으로", () => {
  assert.deepEqual(cleanStyle({ intro: "x", music: "beat" }), { ...DEFAULT_STYLE, music: "beat" });
  assert.deepEqual(assign(null, day(0), "morning").style, DEFAULT_STYLE);
});
