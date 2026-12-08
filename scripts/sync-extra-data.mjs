import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.env.EXTRA_DATA_BASE || "https://raw.githubusercontent.com/hvoyai/awesome-ai-api/main";
const FILES = ["model-leaderboards.json", "relay-site-details.json"];

async function fetchJson(name) {
  const response = await fetch(`${BASE}/${name}`, {
    headers: { "user-agent": "airecommended-static-builder/1.0" },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const payload = await response.json();
  if (!payload || typeof payload !== "object" || payload.schemaVersion === undefined) {
    throw new Error(`${name}: 响应格式不符合预期`);
  }
  return payload;
}

for (const name of FILES) {
  try {
    const payload = await fetchJson(name);
    await writeFile(path.join(ROOT, name), `${JSON.stringify(payload)}\n`, "utf8");
    const count = name === "model-leaderboards.json"
      ? Object.keys(payload.models || {}).length
      : Object.keys(payload.sites || {}).length;
    process.stdout.write(`已更新 ${name}（${count} 项，生成于 ${payload.generatedAt || "未知"}）\n`);
  } catch (error) {
    // Keep the committed copy so a failed fetch never strips pages of their data.
    process.stderr.write(`跳过 ${name}：${error.message}\n`);
    if (process.env.GITHUB_ACTIONS) process.stderr.write(`::warning::${name} 同步失败，沿用上一次快照\n`);
  }
}
