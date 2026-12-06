// 미리보기: 앞으로 올라갈 글귀를 previews/ 폴더에 만들어 봅니다.
// 사용법: npm run preview            릴스 커버(정지 화면) 6개
//        npm run preview -- 12      12개
//        npm run preview -- 3 video 릴스 영상까지 3개 (조금 오래 걸림)
import { mkdir, writeFile } from "node:fs/promises";
import { createScene, drawFrame } from "./scene.mjs";
import { renderReel, pickTheme } from "./reel.mjs";
import { path, readJson, loadConfig, buildCaption, pickHook, today, dayNumber } from "./common.mjs";

const count = Number(process.argv[2] ?? 6);
const video = process.argv[3] === "video";
const config = await loadConfig();
const quotes = await readJson(path("data/quotes.json"));
const state = await readJson(path("data/state.json"), { nextIndex: 0 });
await mkdir(path("previews"), { recursive: true });

const start = dayNumber(today(config.timezone)) + 1;
for (let i = 0; i < Math.min(count, quotes.length); i++) {
  const q = quotes[(state.nextIndex + i) % quotes.length];
  const day = start + i;
  const date = new Date(day * 86400000).toISOString().slice(0, 10);
  const theme = pickTheme(q, day);
  const hook = pickHook(config, date);
  const name = path("previews", `${date}-${q.id}-${theme}`);
  if (video) {
    await renderReel(q, { out: `${name}.mp4`, cover: `${name}.jpg`, theme, hook, handle: config.handle, seed: date });
  } else {
    const sc = createScene(q, { theme, hook, handle: config.handle, seed: date });
    drawFrame(sc, 0, true);
    await writeFile(`${name}.jpg`, await sc.canvas.encode("jpeg", 88));
  }
  console.log(`✔ ${name}.${video ? "mp4" : "jpg"}`);
}
const first = quotes[state.nextIndex % quotes.length];
console.log("\n--- 캡션 예시 ---\n" + buildCaption(first, config, today(config.timezone)));
