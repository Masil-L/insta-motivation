// 릴스 배경음을 코드로 직접 작곡합니다 (저작권 걱정 없는 오리지널 음원).
// 잔잔한 패드 화음 + 저음 + 피아노 느낌의 아르페지오 + 간단한 잔향.
// 날짜(seed)마다 조성·진행·템포가 조금씩 달라집니다.
import { writeFile } from "node:fs/promises";
import { rng } from "./scene.mjs";

const SR = 44100;
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

// 감성적인 진행 몇 가지 (근음 기준 반음 간격, 단조 느낌 위주)
const PROGRESSIONS = [
  [[0, 3, 7], [-4, 0, 3], [-9, -5, -2], [-2, 2, 5]], // i - VI - III - VII
  [[0, 3, 7], [-2, 2, 5], [-4, 0, 3], [-5, -1, 2]], // i - VII - VI - V
  [[0, 3, 7, 10], [5, 8, 12], [-4, 0, 3, 7], [-2, 2, 5]],
];

export async function makeMusic(file, seconds, seed, style = "soft") {
  const rand = rng(`music-${seed}`);
  const root = 57 + Math.floor(rand() * 5); // A3 ~ C#4 근처
  const prog = PROGRESSIONS[Math.floor(rand() * PROGRESSIONS.length)];
  const chordLen = 3 + Math.floor(rand() * 2); // 화음 하나 3~4초
  const n = Math.floor(SR * seconds);
  const L = new Float32Array(n), R = new Float32Array(n);

  const add = (i, v, pan) => {
    if (i < 0 || i >= n) return;
    L[i] += v * (1 - pan) ;
    R[i] += v * (1 + pan) ;
  };

  // 1) 패드: 화음마다 부드럽게 켜졌다 꺼지는 사인파 묶음 (살짝 어긋난 두 음으로 풍성하게)
  const chords = Math.ceil(seconds / chordLen) + 1;
  for (let c = 0; c < chords; c++) {
    const notes = prog[c % prog.length];
    const start = c * chordLen * SR;
    const len = (chordLen + 1.5) * SR;
    for (const iv of notes) {
      const f = midi(root + iv);
      for (const det of [-0.12, 0.12]) {
        const ff = f * Math.pow(2, det / 12);
        const pan = det > 0 ? 0.35 : -0.35;
        for (let k = 0; k < len; k++) {
          const tt = k / SR;
          const env = Math.min(1, tt / 1.2) * Math.min(1, (len / SR - tt) / 1.5);
          const v = Math.sin(2 * Math.PI * ff * tt) * 0.6 + Math.sin(2 * Math.PI * ff * 2 * tt) * 0.12;
          add(start + k, v * env * 0.045, pan);
        }
      }
    }
    // 2) 저음
    const bf = midi(root + notes[0] - 24);
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      const env = Math.min(1, tt / 0.8) * Math.min(1, (len / SR - tt) / 1.2);
      add(start + k, Math.sin(2 * Math.PI * bf * tt) * env * 0.09, 0);
    }
    // 3) 피아노 느낌 아르페지오 (빠르게 줄어드는 소리)
    const step = chordLen / 6;
    for (let a = 0; a < 6; a++) {
      if (rand() < 0.25) continue;
      const iv = notes[Math.floor(rand() * notes.length)] + 12 * (rand() < 0.5 ? 1 : 2);
      const f = midi(root + iv);
      const s0 = start + Math.floor((a * step + rand() * 0.05) * SR);
      const pan = (rand() - 0.5) * 0.8;
      const dur = 2.2 * SR;
      for (let k = 0; k < dur; k++) {
        const tt = k / SR;
        const env = Math.exp(-tt * 2.4) * Math.min(1, tt / 0.004);
        const v = Math.sin(2 * Math.PI * f * tt) + 0.3 * Math.sin(2 * Math.PI * f * 2 * tt) * Math.exp(-tt * 4) + 0.1 * Math.sin(2 * Math.PI * f * 3 * tt) * Math.exp(-tt * 6);
        add(s0 + k, v * env * 0.05, pan);
      }
    }
  }

  // 부드러운 박자 (style = beat): 첫 순간부터 둥근 킥, 사이사이 작은 셰이커. 화음이 6박마다 바뀌게 맞춤
  if (style === "beat") {
    const beat = chordLen / (chordLen === 3 ? 4 : 6);
    for (let b = 0; b * beat < seconds; b++) {
      if (b % 2 === 0) for (let k = 0; k < 0.28 * SR; k++) {
        const tt = k / SR;
        add(Math.floor(b * beat * SR) + k, Math.sin(2 * Math.PI * (48 * tt + 3 * (1 - Math.exp(-tt * 28)))) * Math.exp(-tt * 13) * 0.32, 0);
      }
      for (let k = 0; k < 0.05 * SR; k++) add(Math.floor((b + 0.5) * beat * SR) + k, (rand() - 0.5) * Math.exp((-k / SR) * 90) * 0.07, 0.2);
    }
  }

  // 4) 간단한 잔향 (여러 지연선 섞기)
  const delays = [0.137, 0.211, 0.293, 0.371].map((d) => Math.floor(d * SR));
  for (const buf of [L, R]) {
    const src = Float32Array.from(buf);
    for (const [j, d] of delays.entries()) {
      const g = 0.28 - j * 0.05;
      for (let i = d; i < n; i++) buf[i] += src[i - d] * g + buf[i - d] * 0.12;
    }
  }

  // 앞뒤 페이드, 정규화
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const tt = i / SR;
    const fade = Math.min(1, tt / 0.15) * Math.min(1, (seconds - tt) / 0.4); // 짧은 페이드: 반복 재생 때 소리가 끊겨 보이지 않게
    L[i] *= fade; R[i] *= fade;
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  }
  const VOLUME = 0.18; // 최고 음량 (최대 1). 0.6 이 너무 커서 30%로 낮춤
  const gain = peak > 0 ? VOLUME / peak : 1;

  // 16비트 스테레오 WAV로 저장
  const data = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * gain)) * 32767), i * 4);
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * gain)) * 32767), i * 4 + 2);
  }
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVE", 8);
  head.write("fmt ", 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22);
  head.writeUInt32LE(SR, 24); head.writeUInt32LE(SR * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34);
  head.write("data", 36); head.writeUInt32LE(data.length, 40);
  await writeFile(file, Buffer.concat([head, data]));
}
