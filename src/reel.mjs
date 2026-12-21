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

export function pickTheme(quote, dayNumber) {
  if (quote.en) return "film"; // 고전 명언은 흑백 필름 톤
  return THEMES[dayNumber % THEMES.length];
}

export async function renderReel(quote, { out, cover, theme, hook, handle, seed }) {
  const scene = createScene(quote, { theme, hook, handle, seed });
  const { W, H, duration } = scene.s;

  // 1) 배경음
  const wav = `${out}.wav`;
  await makeMusic(wav, duration, seed ?? quote.id);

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
