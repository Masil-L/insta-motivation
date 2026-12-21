// 미리보기: 앞으로 올라갈 게시물(아침 카드뉴스 / 저녁 릴스 순서)을 previews/ 폴더에 만들어 봅니다.
// 사용법: npm run preview            6개 (릴스는 커버 정지 화면만)
//        npm run preview -- 12      12개
//        npm run preview -- 4 video 릴스는 영상까지 만들기 (조금 오래 걸림)
import { mkdir, writeFile } from "node:fs/promises";
import { createScene, drawFrame } from "./scene.mjs";
import { renderReel, renderCarousel, pickTheme } from "./reel.mjs";
import { path, readJson, loadConfig, buildCaption, pickHook, today, dayNumber, SLOTS, slotOffset } from "./common.mjs";

const count = Number(process.argv[2] ?? 6);
const video = process.argv[3] === "video";
const config = await loadConfig();
const quotes = await readJson(path("data/quotes.json"));
const state = await readJson(path("data/state.json"), { nextIndex: 0 });
await mkdir(path("previews"), { recursive: true });

const start = dayNumber(today(config.timezone)) + 1;
let prev = state.history?.at(-1)?.template;
for (let i = 0; i < count; i++) {
  const q = quotes[(state.nextIndex + i) % quotes.length];
  const day = start + Math.floor(i / 2);
  const slot = SLOTS[i % 2];
  const format = config.slots?.[slot]?.format ?? (slot === "evening" ? "reel" : "image");
  const date = new Date(day * 86400000).toISOString().slice(0, 10);
  const theme = pickTheme(q, day * 2 + slotOffset(slot), { prev, date });
  prev = theme;
  const hook = pickHook(config, date, slot, q);
  const name = path("previews", `${date}-${slot}-${q.id}-${theme}`);
  const seed = `${date}-${slot}`;
  if (format === "carousel") {
    await renderCarousel(q, { base: name, theme, hook, handle: config.handle, seed });
    console.log(`✔ 묶음 ${name}.jpg, -2.jpg, -3.jpg`);
    continue;
  }
  if (format === "reel" && video) {
    await renderReel(q, { out: `${name}.mp4`, cover: `${name}.jpg`, theme, hook, handle: config.handle, seed });
  } else {
    const sc = createScene(q, { W: 1080, H: format === "reel" ? 1920 : 1350, theme, hook, handle: config.handle, seed });
    drawFrame(sc, 0, true);
    await writeFile(`${name}.jpg`, await sc.canvas.encode("jpeg", 88));
  }
  console.log(`✔ ${format === "reel" ? "릴스" : "카드뉴스"} ${name}.${format === "reel" && video ? "mp4" : "jpg"}`);
}
const first = quotes[state.nextIndex % quotes.length];
console.log("\n--- 캡션 예시 ---\n" + buildCaption(first, config, today(config.timezone)));
