import { readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

// Optional per-model measurement files published by the upstream dataset.
// They are refreshed daily upstream; local copies keep builds deterministic and
// let the site rebuild when the network is unavailable.
export const DETAILS_PATH = path.join(ROOT, "relay-site-details.json");
export const LEADERBOARDS_PATH = path.join(ROOT, "model-leaderboards.json");

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

export async function loadSiteDetails() {
  const payload = await readJson(DETAILS_PATH);
  if (!payload || typeof payload.sites !== "object") return { sites: {}, generatedAt: "", measurementWindow: null };
  return {
    sites: payload.sites,
    generatedAt: String(payload.generatedAt || ""),
    measurementWindow: payload.measurementWindow || null,
  };
}

export async function loadModelLeaderboards() {
  const payload = await readJson(LEADERBOARDS_PATH);
  if (!payload || typeof payload.models !== "object") return { models: {}, generatedAt: "", measurementWindow: null };
  return {
    models: payload.models,
    generatedAt: String(payload.generatedAt || ""),
    measurementWindow: payload.measurementWindow || null,
  };
}

export function siteMetrics(details) {
  const rows = details?.models || [];
  const latencies = rows
    .flatMap((row) => row.latencyHistory || [])
    .map((point) => Number(point.avgLatencyMs))
    .filter(Number.isFinite);
  const tests = rows.filter((row) => row.lastTestResult);
  const passed = tests.filter((row) => row.lastTestResult === "pass").length;
  return {
    rows: rows.length,
    models: new Set(rows.map((row) => row.modelSlug)).size,
    channels: new Set(rows.map((row) => row.channel).filter(Boolean)).size,
    medianLatencyMs: latencies.length ? latencies.sort((a, b) => a - b)[Math.floor(latencies.length / 2)] : null,
    tests: tests.length,
    passed,
  };
}
