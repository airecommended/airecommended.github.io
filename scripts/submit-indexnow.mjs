import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOST = "airecommended.github.io";
const ORIGIN = `https://${HOST}`;
const KEY = "5836b1430f34518fe341ac848e78b797";
const KEY_LOCATION = `${ORIGIN}/${KEY}.txt`;

export async function submitIndexNow(request = fetch) {
  let xml = "";
  try {
    xml = await readFile(path.join(ROOT, "sitemap.xml"), "utf8");
  } catch {
    const smRes = await request(`${ORIGIN}/sitemap.xml`, { signal: AbortSignal.timeout(30_000) });
    if (!smRes.ok) throw new Error(`Failed to fetch sitemap.xml: HTTP ${smRes.status}`);
    xml = await smRes.text();
  }
  const urlList = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  if (!urlList.length || !urlList.every((u) => u.startsWith(`${ORIGIN}/`))) {
    throw new Error("sitemap.xml contains no valid canonical URLs");
  }
  const verify = await request(KEY_LOCATION, { redirect: "error", signal: AbortSignal.timeout(30_000) });
  if (verify.status !== 200 || (await verify.text()).trim() !== KEY) {
    throw new Error(`IndexNow key check failed: HTTP ${verify.status}`);
  }
  const res = await request("https://api.indexnow.org/indexnow", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: HOST, key: KEY, keyLocation: KEY_LOCATION, urlList }),
  });
  if (![200, 202].includes(res.status)) throw new Error(`IndexNow failed: HTTP ${res.status}`);
  return `IndexNow HTTP ${res.status}: submitted ${urlList.length} URLs for ${HOST}`;
}

if (process.argv[1] && process.argv[1].endsWith("submit-indexnow.mjs")) {
  console.log(await submitIndexNow());
}
