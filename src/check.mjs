// 인스타그램 연결 상태 점검 (게시하지 않음). 토큰은 출력하지 않습니다.
//   어느 단계에서 막혔는지 보여줍니다: 토큰 → 계정 조회 → 게시 한도 조회
import { loadConfig } from "./common.mjs";

const config = await loadConfig();
const token = process.env.IG_ACCESS_TOKEN;
if (!token) throw new Error("IG_ACCESS_TOKEN 이 없습니다. GitHub Secrets 를 확인하세요.");
const kind = token.startsWith("IG") ? "인스타그램 로그인 토큰" : "페이스북(비즈니스) 토큰";
const host = token.startsWith("IG") ? "graph.instagram.com" : "graph.facebook.com";
const api = `https://${host}/${config.graphApiVersion}`;
const userId = process.env.IG_USER_ID || "me";
console.log(`토큰 종류: ${kind} / API: ${host} ${config.graphApiVersion} / IG_USER_ID ${process.env.IG_USER_ID ? "있음" : "없음(me 사용)"}`);

let bad = 0;
async function step(name, path) {
  const sep = path.includes("?") ? "&" : "?";
  const res = await fetch(`${api}/${path}${sep}access_token=${encodeURIComponent(token)}`);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    bad++;
    const e = json.error ?? {};
    console.log(`✘ ${name}: ${e.message ?? res.statusText} (HTTP ${res.status}, code ${e.code ?? "-"}, subcode ${e.error_subcode ?? "-"}, type ${e.type ?? "-"})`);
    if (e.error_user_msg) console.log(`  안내: ${e.error_user_msg}`);
    return null;
  }
  console.log(`✔ ${name}: ${JSON.stringify(json)}`);
  return json;
}

await step("토큰으로 내 계정 조회", "me?fields=id,username");
await step("게시 대상 계정 조회", `${userId}?fields=id,username,account_type`);
await step("게시 한도(24시간) 조회", `${userId}/content_publishing_limit?fields=quota_usage,config`);
console.log(bad ? `\n${bad}개 단계 실패 — 위 메시지를 확인하세요.` : "\n모든 단계 정상");
process.exit(bad ? 1 : 0);
