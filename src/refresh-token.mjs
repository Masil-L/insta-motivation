// 인스타그램 장기 토큰은 약 60일 뒤 만료됩니다. 만료 전에 갱신해 새 토큰을 출력합니다.
// GitHub Actions(refresh-token.yml)가 이 출력을 받아 Secret 을 자동으로 바꿉니다.
const token = process.env.IG_ACCESS_TOKEN;
if (!token) throw new Error("IG_ACCESS_TOKEN 이 없습니다.");
if (!token.startsWith("IG")) {
  // 시스템 사용자 토큰은 만료되지 않으므로 갱신할 필요가 없습니다.
  console.error("만료되지 않는 토큰이라 갱신을 건너뜁니다.");
  process.exit(0);
}

const url = new URL("https://graph.instagram.com/refresh_access_token");
url.searchParams.set("grant_type", "ig_refresh_token");
url.searchParams.set("access_token", token);

const res = await fetch(url);
const json = await res.json();
if (!res.ok || json.error) {
  console.error(`토큰 갱신 실패: ${json.error?.message ?? res.statusText}`);
  process.exit(1);
}
const days = Math.round(json.expires_in / 86400);
console.error(`✔ 토큰 갱신 완료 (약 ${days}일 유효)`);
process.stdout.write(json.access_token); // stdout 에는 토큰만 (워크플로가 받아 씀)
