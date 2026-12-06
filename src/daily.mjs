// 하루 한 번 실행되는 게시 스크립트 (두 단계)
//
//   node src/daily.mjs prepare   오늘의 글귀를 골라 posts/날짜.jpg 와 posts/날짜.json 을 만듭니다.
//                                (이후 GitHub Actions가 이 파일을 저장소에 push → 공개 URL이 생김)
//   node src/daily.mjs publish   그 이미지 URL로 인스타그램 공식 API에 게시하고 data/state.json 을 갱신합니다.
//
// 필요한 환경변수 (publish 단계)
//   IG_ACCESS_TOKEN   인스타그램 장기 액세스 토큰 (GitHub Secret)
//   IG_USER_ID        인스타그램 사용자 ID (없으면 "me")
//   IMAGE_BASE_URL    이미지가 공개되는 주소. 없으면 GitHub 저장소의 raw 주소를 자동 사용
//   DRY_RUN=1         실제 게시하지 않고 할 일만 출력
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { renderQuote, pickTemplate } from "./render.mjs";
import { path, readJson, writeJson, loadConfig, buildCaption, today, dayNumber } from "./common.mjs";

const STATE_FILE = path("data/state.json");
const config = await loadConfig();
const date = process.env.POST_DATE || today(config.timezone);
const state = await readJson(STATE_FILE, { nextIndex: 0, history: [] });
const already = state.history.find((h) => h.date === date);

const mode = process.argv[2];
if (mode === "prepare") await prepare();
else if (mode === "publish") await publish();
else {
  console.error("사용법: node src/daily.mjs prepare|publish");
  process.exit(1);
}

async function prepare() {
  if (already) return console.log(`오늘(${date})은 이미 게시했습니다: ${already.quoteId}`);
  const quotes = await readJson(path("data/quotes.json"));
  const quote = quotes[state.nextIndex % quotes.length];
  if (state.nextIndex > 0 && state.nextIndex % quotes.length === 0) {
    console.warn("⚠ 글귀를 한 바퀴 다 썼습니다. data/quotes.json 에 새 글귀를 추가해 주세요.");
  }
  const template = pickTemplate(quote, dayNumber(date));
  await mkdir(path("posts"), { recursive: true });
  await writeFile(path("posts", `${date}.jpg`), await renderQuote(quote, { template, handle: config.handle }));
  await writeJson(path("posts", `${date}.json`), {
    date,
    quoteId: quote.id,
    template,
    caption: buildCaption(quote, config, date),
  });
  console.log(`✔ 준비 완료: posts/${date}.jpg (${quote.id}, ${template})`);
}

async function publish() {
  if (already) return console.log(`오늘(${date})은 이미 게시했습니다: ${already.mediaId}`);
  const meta = await readJson(path("posts", `${date}.json`));
  const base = (process.env.IMAGE_BASE_URL || defaultBaseUrl()).replace(/\/$/, "");
  const imageUrl = `${base}/posts/${date}.jpg`;
  console.log(`이미지 URL: ${imageUrl}`);

  if (process.env.DRY_RUN) {
    console.log("[DRY_RUN] 아래 캡션으로 게시할 예정입니다:\n" + meta.caption);
    return;
  }

  const token = need("IG_ACCESS_TOKEN");
  const userId = process.env.IG_USER_ID || "me";
  // "IG"로 시작하는 토큰 = 인스타그램 로그인 토큰 → graph.instagram.com
  // 그 외(시스템 사용자 토큰 등) = graph.facebook.com
  const host = token.startsWith("IG") ? "graph.instagram.com" : "graph.facebook.com";
  const api = `https://${host}/${config.graphApiVersion}`;

  await waitForUrl(imageUrl);

  // 1) 게시물 컨테이너 만들기
  const container = await call(`${api}/${userId}/media`, {
    image_url: imageUrl,
    caption: meta.caption,
    access_token: token,
  });
  console.log(`컨테이너 생성: ${container.id}`);

  // 2) 인스타가 이미지를 가져갈 때까지 대기
  for (let i = 0; i < 20; i++) {
    const s = await call(`${api}/${container.id}?fields=status_code&access_token=${encodeURIComponent(token)}`);
    if (s.status_code === "FINISHED") break;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(`컨테이너 상태 ${s.status_code}`);
    await sleep(5000);
  }

  // 3) 게시
  const published = await call(`${api}/${userId}/media_publish`, {
    creation_id: container.id,
    access_token: token,
  });
  console.log(`✔ 게시 완료: media id ${published.id}`);

  state.history.push({ date, quoteId: meta.quoteId, template: meta.template, mediaId: published.id });
  state.nextIndex += 1;
  await writeJson(STATE_FILE, state);
}

// ---------- 보조 ----------
function defaultBaseUrl() {
  const repo = process.env.GITHUB_REPOSITORY; // 예: myname/insta-motivation
  const branch = process.env.GITHUB_REF_NAME || "main";
  if (!repo) throw new Error("IMAGE_BASE_URL 또는 GITHUB_REPOSITORY 가 필요합니다.");
  return `https://raw.githubusercontent.com/${repo}/${branch}`;
}

function need(name) {
  const v = process.env[name];
  if (!v) throw new Error(`환경변수 ${name} 가 없습니다. GitHub Secrets 에 등록했는지 확인하세요.`);
  return v;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForUrl(url) {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(url, { method: "HEAD" }).catch(() => null);
    if (res?.ok) return;
    await sleep(10000);
  }
  throw new Error(`이미지가 5분 안에 공개되지 않았습니다: ${url}`);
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
