// 미리보기: 처음 몇 개 글귀를 세 가지 템플릿으로 그려 previews/ 폴더에 저장합니다.
// 사용법: npm run preview            (기본 6개)
//        npm run preview -- 12      (12개)
import { mkdir, writeFile } from "node:fs/promises";
import { renderQuote, pickTemplate } from "./render.mjs";
import { path, readJson, loadConfig, buildCaption, today, dayNumber } from "./common.mjs";

const count = Number(process.argv[2] ?? 6);
const config = await loadConfig();
const quotes = await readJson(path("data/quotes.json"));
await mkdir(path("previews"), { recursive: true });

const start = dayNumber(today(config.timezone));
for (let i = 0; i < Math.min(count, quotes.length); i++) {
  const q = quotes[i];
  const template = pickTemplate(q, start + i);
  const file = path("previews", `${String(i + 1).padStart(2, "0")}-${q.id}-${template}.jpg`);
  await writeFile(file, await renderQuote(q, { template, handle: config.handle }));
  console.log(`✔ ${file}`);
}
console.log("\n--- 캡션 예시 ---\n" + buildCaption(quotes[0], config, today(config.timezone)));
