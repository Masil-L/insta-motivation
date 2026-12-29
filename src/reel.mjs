// 글귀 하나로 세로 릴스(1080x1920, 30fps, H.264 + AAC)와 커버 이미지를 만듭니다.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile, rm } from "node:fs/promises";
import { createScene, drawFrame, drawHookSlide, drawSaveSlide, THEMES } from "./scene.mjs";
import { makeMusic } from "./audio.mjs";

const FPS = 30;

async function ffmpegPath() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try {
    const m = await import("ffmpeg-static"); // 내 컴퓨터 미리보기용 (devDependency)
    if (m.default && existsSync(m.default)) return m.default;
  } catch {}
  return "ffmpeg"; // GitHub Actions 에서는 apt 로 설치한 ffmpeg
}

// 묶음 게시물(캐러셀) 3장, 4:5 피드 비율: ① 후킹 문구 표지 → ② 글귀 → ③ 저장·팔로우 유도
// 파일: base.jpg, base-2.jpg, base-3.jpg  (이 순서대로 게시)
export const CAROUSEL_SLIDES = 3;
export const slideFile = (base, i) => (i === 0 ? `${base}.jpg` : `${base}-${i + 1}.jpg`);
export async function renderCarousel(quote, { base, theme, hook, handle, seed }) {
  const opts = { W: 1080, H: 1350, theme, handle, seed };
  const cover = createScene(quote, { ...opts, hook });
  drawHookSlide(cover);
  await writeFile(slideFile(base, 0), await cover.canvas.encode("jpeg", 90));
  const main = createScene(quote, { ...opts, hook: null }); // 후킹은 표지에 있으니 글귀 장은 글귀만 크게
  drawFrame(main, 0, true);
  await writeFile(slideFile(base, 1), await main.canvas.encode("jpeg", 90));
  const save = createScene(quote, { ...opts, hook: null });
  drawSaveSlide(save);
  await writeFile(slideFile(base, 2), await save.canvas.encode("jpeg", 90));
  return Array.from({ length: CAROUSEL_SLIDES }, (_, i) => slideFile(base, i));
}

// 배경 고르기: ① 글귀에 직접 적은 theme ② 글귀 내용(낱말)에 어울리는 배경 후보 ③ 계절(겨울엔 비 → 눈)
// 후보 중에서 날짜로 돌아가며 고르고, 바로 전 게시물과 같은 배경은 피합니다.
const MOODS = [
  { words: ["오르막", "정상", "한계", "천 리", "끝까지", "위대한", "시련", "가로막"], themes: ["mountain", "road"] },
  { words: ["길", "걸음", "속도", "느려", "뒤로", "계절", "시작", "멈추지"], themes: ["road", "dawn", "mountain"] },
  { words: ["땀", "노력", "반복", "습관", "실천", "행동", "핑계", "변명", "다짐", "증명", "의지", "1%", "불편", "견뎌"], themes: ["ember", "film"] },
  { words: ["물방울", "쌓", "꾸준", "조용히", "매일", "쉬어", "쉬", "천천히"], themes: ["ocean", "rain"] },
  { words: ["불안", "두려", "잠", "지치", "아무도", "인정", "믿어", "의심", "포기", "이유가"], themes: ["stars", "rain", "ocean"] },
  { words: ["아침", "오늘", "내일", "미루", "하루", "지금", "기회", "운이"], themes: ["dawn", "dusk", "film"] },
];
const DEFAULT_THEMES = ["dusk", "stars", "film", "ocean"];

export function themeCandidates(quote, date) {
  if (quote.theme && THEMES.includes(quote.theme)) return [quote.theme];
  const text = quote.text;
  let list = MOODS.find((m) => m.words.some((w) => text.includes(w)))?.themes ?? DEFAULT_THEMES;
  if (quote.en) list = ["film", ...list.filter((t) => t !== "film")]; // 고전 명언은 흑백 필름도 후보로
  const month = date ? Number(date.slice(5, 7)) : 0;
  if ([12, 1, 2].includes(month)) list = list.map((t) => (t === "rain" ? "snow" : t)); // 겨울엔 눈
  return list;
}

export function pickTheme(quote, n, { prev, date } = {}) {
  const list = themeCandidates(quote, date);
  for (let i = 0; i < list.length; i++) {
    const t = list[(n + i) % list.length];
    if (t !== prev || list.length === 1) return t;
  }
  return list[0];
}

export async function renderReel(quote, { out, cover, theme, hook, handle, seed, style }) {
  const scene = createScene(quote, { theme, hook, handle, seed, style });
  const { W, H, duration } = scene.s;

  // 1) 배경음
  const wav = `${out}.wav`;
  await makeMusic(wav, duration, seed ?? quote.id, style?.music);

  // 2) 프레임을 ffmpeg 로 바로 흘려보내 인코딩
  const ff = spawn(await ffmpegPath(), [
    "-y", "-loglevel", "error",
    "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "-",
    "-i", wav,
    "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p", "-profile:v", "high",
    "-c:a", "aac", "-b:a", "128k", "-ar", "44100",
    "-shortest", "-movflags", "+faststart", out,
  ], { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise((res, rej) => ff.on("close", (c) => (c === 0 ? res() : rej(new Error(`ffmpeg 종료 코드 ${c}`)))));

  const frames = Math.round(duration * FPS);
  for (let f = 0; f < frames; f++) {
    drawFrame(scene, f / FPS);
    const px = scene.g.getImageData(0, 0, W, H).data;
    if (!ff.stdin.write(Buffer.from(px.buffer, px.byteOffset, px.byteLength))) {
      await new Promise((r) => ff.stdin.once("drain", r));
    }
  }
  ff.stdin.end();
  await done;
  await rm(wav, { force: true });

  // 3) 커버(모든 자막이 나온 정지 화면)
  if (cover) {
    drawFrame(scene, duration, true);
    await writeFile(cover, await scene.canvas.encode("jpeg", 90));
  }
  return { duration, theme: scene.s.theme };
}
