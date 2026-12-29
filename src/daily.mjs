// 하루 두 번 실행되는 게시 스크립트 (아침·저녁 모두 릴스, config.json 의 slots 에서 변경)
//
//   SLOT=morning node src/daily.mjs prepare   그 시간대의 글귀를 골라 파일을 만듭니다.
//        묶음:     posts/날짜-morning.jpg, -2.jpg, -3.jpg (1080×1350, 표지 → 글귀 → 저장 유도)
//        카드뉴스: posts/날짜-morning.jpg (1080×1350)
//        릴스:     posts/날짜-evening.mp4 + 커버 posts/날짜-evening.jpg
//        (이후 GitHub Actions가 이 파일을 저장소에 push → 공개 URL이 생김)
//   SLOT=morning node src/daily.mjs publish   그 URL로 인스타그램 공식 API에 게시하고 data/state.json 을 갱신합니다.
//
// 필요한 환경변수
//   SLOT              morning | evening (없으면 morning)
//   IG_ACCESS_TOKEN   인스타그램 액세스 토큰 (GitHub Secret)
//   IG_USER_ID        인스타그램 사용자 ID (GitHub Secret)
//   IMAGE_BASE_URL    파일이 공개되는 주소. 없으면 GitHub 저장소의 raw 주소를 자동 사용
//   DRY_RUN=1         실제 게시하지 않고 할 일만 출력
//   FORCE=1           이 시간대에 이미 올렸어도 한 번 더 올리기
import { mkdir, writeFile, readdir, rm } from "node:fs/promises";
import { createScene, drawFrame } from "./scene.mjs";
import { renderReel, renderCarousel, CAROUSEL_SLIDES, pickTheme } from "./reel.mjs";
import { assign } from "./strategy.mjs";
import { path, readJson, writeJson, loadConfig, buildCaption, pickHook, today, dayNumber, SLOTS, slotOffset, targetTime, nowMinutes } from "./common.mjs";

const STATE_FILE = path("data/state.json");
const KEEP_DAYS = 7; // 저장소가 커지지 않도록 지난 파일은 7일 뒤 삭제
const config = await loadConfig();
const date = process.env.POST_DATE || today(config.timezone);
const slot = process.env.SLOT || "morning";
if (!SLOTS.includes(slot)) throw new Error(`SLOT 은 ${SLOTS.join(" 또는 ")} 이어야 합니다: ${slot}`);
const format = config.slots?.[slot]?.format ?? (slot === "evening" ? "reel" : "image");
const name = `${date}-${slot}`;
const state = await readJson(STATE_FILE, { nextIndex: 0, history: [] });
// 예전 기록(slot 없음)은 아침 게시로 봅니다
const already = process.env.FORCE ? null : state.history.find((h) => h.date === date && (h.slot ?? "morning") === slot);

const mode = process.argv[2];
if (mode === "prepare") await prepare();
else if (mode === "publish") await publish();
else {
  console.error("사용법: SLOT=morning|evening node src/daily.mjs prepare|publish");
  process.exit(1);
}

async function prepare() {
  if (already) return console.log(`${date} ${slot} 은 이미 게시했습니다: ${already.quoteId}`);
  const quotes = await readJson(path("data/quotes.json"));
  const quote = quotes[state.nextIndex % quotes.length];
  if (state.nextIndex > 0 && state.nextIndex % quotes.length === 0) {
    console.warn("⚠ 글귀를 한 바퀴 다 썼습니다. data/quotes.json 에 새 글귀를 추가해 주세요.");
  }
  await mkdir(path("posts"), { recursive: true });
  await cleanupOldPosts();

  // 배경: 글귀 내용·계절에 맞는 후보 중에서 고르고, 바로 전 게시물과 같은 배경은 피함
  const theme = pickTheme(quote, dayNumber(date) * 2 + slotOffset(slot), { prev: state.history.at(-1)?.template, date });
  const hook = pickHook(config, date, slot, quote);
  const prev = await readJson(path("posts", `${name}.json`), null);
  const schedule = await readJson(path("data/schedule.json"), null);
  const planned = schedule ? targetTime(schedule, slot, date) : { time: null, explore: false };
  // 자동 개선: 기본값과 도전안을 번갈아 씀 (릴스만)
  const pick = format === "reel" ? assign(await readJson(path("data/strategy.json"), null), date, slot) : null;
  const meta = {
    date, slot, quoteId: quote.id, format, template: theme, hook,
    plannedTime: planned.time, explore: planned.explore,
    // gate.mjs 가 2번 실패하면 멈추는 데 사용 (테스트 실행은 세지 않음)
    attempts: process.env.DRY_RUN ? (prev?.attempts ?? 0) : process.env.FORCE ? 1 : (prev?.attempts ?? 0) + 1,
    caption: buildCaption(quote, config, date, slot),
    // 체험용 릴스: 팔로워가 아닌 사람에게 먼저 보여주고, 반응이 좋으면 인스타가 자동으로 공개 (격일)
    // 일반 릴스와 성과를 비교하려고 하루씩 번갈아 씁니다 (src/report.mjs 가 비교).
    trial: format === "reel" && isTrialDay(config, date),
    ...(pick ? { style: pick.style, ...(pick.testId ? { test: { id: pick.testId, arm: pick.arm } } : {}) } : {}),
  };

  if (format === "reel") {
    const r = await renderReel(quote, {
      out: path("posts", `${name}.mp4`),
      cover: path("posts", `${name}.jpg`),
      theme, hook, handle: config.handle, seed: name, style: pick.style,
    });
    meta.duration = r.duration;
  } else if (format === "carousel") {
    await renderCarousel(quote, { base: path("posts", name), theme, hook, handle: config.handle, seed: name });
    meta.slides = CAROUSEL_SLIDES;
  } else {
    // 카드뉴스: 릴스와 같은 디자인의 정지 화면, 피드에 맞는 4:5 비율
    const sc = createScene(quote, { W: 1080, H: 1350, theme, hook, handle: config.handle, seed: name });
    drawFrame(sc, 0, true);
    await writeFile(path("posts", `${name}.jpg`), await sc.canvas.encode("jpeg", 90));
  }
  await writeJson(path("posts", `${name}.json`), meta);
  console.log(`✔ 준비 완료: ${slot} ${format} (${quote.id}, ${theme})`);
}

async function publish() {
  if (already) return console.log(`${date} ${slot} 은 이미 게시했습니다: ${already.mediaId}`);
  const meta = await readJson(path("posts", `${name}.json`));
  const base = (process.env.IMAGE_BASE_URL || defaultBaseUrl()).replace(/\/$/, "");
  const imageUrl = `${base}/posts/${name}.jpg`;
  const videoUrl = `${base}/posts/${name}.mp4`;
  const isReel = meta.format === "reel";
  const isCarousel = meta.format === "carousel";
  const slideUrls = isCarousel
    ? Array.from({ length: meta.slides ?? CAROUSEL_SLIDES }, (_, i) => `${base}/posts/${i === 0 ? name : `${name}-${i + 1}`}.jpg`)
    : [];
  console.log(`형식: ${isReel ? "릴스" : isCarousel ? `묶음 ${slideUrls.length}장` : "카드뉴스"} / ${isReel ? videoUrl : imageUrl}`);

  if (process.env.DRY_RUN) {
    console.log("[DRY_RUN] 아래 캡션으로 게시할 예정입니다:\n" + meta.caption);
    return;
  }

  const token = need("IG_ACCESS_TOKEN");
  const userId = process.env.IG_USER_ID || "me";
  // "IG"로 시작하는 토큰 = 인스타그램 로그인 토큰 → graph.instagram.com, 그 외 = graph.facebook.com
  const host = token.startsWith("IG") ? "graph.instagram.com" : "graph.facebook.com";
  const api = `https://${host}/${config.graphApiVersion}`;

  if (isCarousel) for (const u of slideUrls) await waitForUrl(u);
  else await waitForUrl(isReel ? videoUrl : imageUrl);
  if (isReel) await waitForUrl(imageUrl);

  // 인스타가 파일을 가져가 처리할 때까지 대기 (영상은 1~3분 걸릴 수 있음)
  const waitFinished = async (id, video) => {
    let status = "";
    for (let i = 0; i < (video ? 60 : 20); i++) {
      const s = await call(`${api}/${id}?fields=status_code,status&access_token=${encodeURIComponent(token)}`);
      status = s.status_code;
      if (status === "FINISHED") return;
      if (status === "ERROR" || status === "EXPIRED") throw new Error(`컨테이너 상태 ${status}: ${s.status ?? ""}`);
      await sleep(video ? 10000 : 5000);
    }
    throw new Error(`처리가 끝나지 않았습니다 (마지막 상태: ${status})`);
  };

  // 1) 게시물 컨테이너 만들기 (묶음은 장마다 컨테이너를 만든 뒤 하나로 묶음)
  let params;
  if (isCarousel) {
    const children = [];
    for (const u of slideUrls) {
      const c = await call(`${api}/${userId}/media`, { image_url: u, is_carousel_item: "true", access_token: token });
      await waitFinished(c.id, false);
      children.push(c.id);
    }
    params = { media_type: "CAROUSEL", children: children.join(","), caption: meta.caption, access_token: token };
  } else if (isReel) {
    params = { media_type: "REELS", video_url: videoUrl, cover_url: imageUrl, caption: meta.caption, access_token: token };
    if (meta.trial) params.trial_params = JSON.stringify({ graduation_strategy: "SS_PERFORMANCE" });
    else params.share_to_feed = "true";
  } else {
    params = { image_url: imageUrl, caption: meta.caption, access_token: token };
  }
  let trial = Boolean(params.trial_params);
  let container;
  try {
    container = await call(`${api}/${userId}/media`, params);
  } catch (e) {
    if (!trial) throw e;
    // 계정이 체험용 릴스를 쓸 수 없으면 일반 릴스로 올림 (게시가 빠지지 않게)
    console.warn(`체험용 릴스 거절 → 일반 릴스로 게시: ${e.message}`);
    delete params.trial_params;
    params.share_to_feed = "true";
    trial = false;
    container = await call(`${api}/${userId}/media`, params);
  }
  console.log(`컨테이너 생성: ${container.id}${trial ? " (체험용 릴스)" : ""}`);

  // 2) 처리 대기
  await waitFinished(container.id, isReel);

  // 3) 게시
  const published = await call(`${api}/${userId}/media_publish`, { creation_id: container.id, access_token: token });
  console.log(`✔ 게시 완료: media id ${published.id}`);

  state.history.push({
    date, slot, quoteId: meta.quoteId, format: meta.format, template: meta.template,
    plannedTime: meta.plannedTime, explore: meta.explore, postedAt: hhmm(nowMinutes(config.timezone)), mediaId: published.id,
    hook: meta.hook, ...(meta.duration ? { duration: meta.duration } : {}), ...(isReel ? { trial } : {}),
    ...(meta.style ? { style: meta.style } : {}), ...(meta.test ? { test: meta.test } : {}),
  });
  state.nextIndex += 1;
  await writeJson(STATE_FILE, state);
}

// ---------- 보조 ----------
async function cleanupOldPosts() {
  const cutoff = dayNumber(date) - KEEP_DAYS;
  for (const f of await readdir(path("posts"))) {
    const m = f.match(/^(\d{4}-\d\d-\d\d)[.-]/);
    if (m && dayNumber(m[1]) < cutoff) await rm(path("posts", f), { force: true });
  }
}

function defaultBaseUrl() {
  const repo = process.env.GITHUB_REPOSITORY; // 예: myname/insta-motivation
  const branch = process.env.GITHUB_REF_NAME || "main";
  if (!repo) throw new Error("IMAGE_BASE_URL 또는 GITHUB_REPOSITORY 가 필요합니다.");
  return `https://raw.githubusercontent.com/${repo}/${branch}`;
}

function isTrialDay(config, date) {
  const t = config.trialReels;
  if (!t?.enabled) return false;
  return dayNumber(date) % (t.every ?? 2) === 0;
}

function need(name) {
  const v = process.env[name];
  if (!v) throw new Error(`환경변수 ${name} 가 없습니다. GitHub Secrets 에 등록했는지 확인하세요.`);
  return v;
}

function hhmm(min) {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

// 함수 선언으로 둬야 위쪽 top-level await 실행 중에도 사용 가능 (const 는 초기화 전 접근 오류)
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForUrl(url) {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(url, { method: "HEAD" }).catch(() => null);
    if (res?.ok) return;
    await sleep(10000);
  }
  throw new Error(`파일이 5분 안에 공개되지 않았습니다: ${url}`);
}

async function call(url, body) {
  const res = await fetch(url, body ? { method: "POST", body: new URLSearchParams(body) } : undefined);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const msg = json.error ? `${json.error.message} (code ${json.error.code})` : res.statusText;
    throw new Error(`인스타그램 API 오류: ${msg}`); // 토큰은 출력하지 않습니다
  }
  return json;
}
