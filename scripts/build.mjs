import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { detectionSummary } from "./detection-summary.mjs";
import { mergeSources } from "./data-sources.mjs";
import { loadModelLeaderboards, loadSiteDetails, siteMetrics } from "./extra-data.mjs";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_PATH = path.join(ROOT, "data.json");
const DATABASE_PATH = path.join(ROOT, "database.json");
const PAGE_ROOT = path.join(ROOT, "page");
const STYLES_PATH = path.join(ROOT, "assets", "styles.css");
const MINIFIED_STYLES_PATH = path.join(ROOT, "assets", "styles.min.css");
const SOURCE_URL = process.env.DATA_SOURCE_URL
  || "https://raw.githubusercontent.com/hvoyai/awesome-ai-api/main/data.json";
const ORIGIN = "https://airecommended.github.io";
const SITE_NAME = "2026 API 中转站推荐";
const BAIDU_TONGJI_SCRIPT = [
  "<script>",
  "var _hmt = _hmt || [];",
  "(function() {",
  "  var hm = document.createElement(\"script\");",
  "  hm.src = \"https://hm.baidu.com/hm.js?bac81b3d5c24340ed0a078e8c4cbc0c4\";",
  "  var s = document.getElementsByTagName(\"script\")[0];",
  "  s.parentNode.insertBefore(hm, s);",
  "})();",
  "</script>",
].join("\n");
const DISPLAY_DATE = process.env.SITE_DATE || new Date().toISOString().slice(0, 10);
const PAGE_SIZE = 100;
let MODEL_NAMES = new Map();
let SITE_DETAILS = {};
function modelName(slug) { return MODEL_NAMES.get(slug) || String(slug || "").replace(/(\d)/g, " $1").trim(); }
let sourceSummary = "";
const SHOULD_SYNC = process.argv.includes("--sync");
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });

const TOPICS = [
  {
    slug: "gpt-zhongzhuanzhan",
    label: "GPT 中转站",
    short: "GPT / OpenAI",
    terms: ["gpt", "openai", "chatgpt"],
    intro: "GPT 中转站通常提供 OpenAI 兼容接口，适合对话、代码、结构化输出、工具调用和多模态任务。除了模型名称，还要核对 Responses API、Chat Completions、上下文长度、缓存和具体版本映射。",
    focus: ["确认 GPT 具体版本与上下文长度", "测试 Responses API 和工具调用", "验证图片、文件与结构化输出", "分别复算输入、输出和缓存费用"],
  },
  {
    slug: "claude-zhongzhuanzhan",
    label: "Claude 中转站",
    short: "Claude / Anthropic",
    terms: ["claude", "anthropic"],
    intro: "Claude 中转站常用于长文本、代码和 Agent 任务。选择时应确认 Anthropic 原生协议或兼容层差异，并重点测试 Prompt Caching、工具调用、长输出稳定性以及 Sonnet、Opus 等版本映射。",
    focus: ["核对 Claude 版本和模型映射", "测试长输出与工具调用断流", "检查缓存写入和读取明细", "确认 Anthropic 原生协议兼容性"],
  },
  {
    slug: "codex-zhongzhuanzhan",
    label: "Codex 中转站",
    short: "Codex",
    terms: ["codex"],
    intro: "Codex 中转站面向代码生成、仓库分析和编程 Agent。普通聊天可用不代表长任务稳定，应使用真实代码仓库测试工具调用、上下文缓存、并发、错误恢复以及 Codex 客户端所需的接口能力。",
    focus: ["验证 Codex 客户端接入方式", "用多文件任务测试完整成功率", "检查长上下文、缓存和并发", "准备可快速切换的备用接口"],
  },
  {
    slug: "gemini-zhongzhuanzhan",
    label: "Gemini 中转站",
    short: "Gemini / Google",
    terms: ["gemini"],
    intro: "Gemini 中转站常用于多模态、长上下文、代码和文档处理。需要区分 Gemini 原生接口与 OpenAI 兼容接口，并分别测试图片、文件、工具调用、安全过滤和具体模型版本。",
    focus: ["确认原生 Gemini 或兼容协议", "测试图片、文件和多模态输入", "核对安全过滤与错误返回", "检查模型版本和上下文限制"],
  },
  {
    slug: "glm-zhongzhuanzhan",
    label: "GLM 中转站",
    short: "GLM / 智谱",
    terms: ["glm", "智谱"],
    intro: "GLM 中转站主要提供智谱 GLM 系列模型的统一 API 接入。应确认具体型号、工具调用、结构化输出、视觉能力和上下文限制，并检查兼容接口是否完整保留智谱原生能力。",
    focus: ["核对 GLM 具体型号", "测试工具调用、JSON 和视觉能力", "确认上下文、并发与限流", "检查原生能力在兼容层的差异"],
  },
  {
    slug: "qwen-zhongzhuanzhan",
    label: "Qwen 中转站",
    short: "Qwen / 通义千问",
    terms: ["qwen", "通义", "千问"],
    intro: "Qwen 中转站覆盖通义千问文本、代码和多模态模型。选择时要区分不同尺寸与用途，确认上下文、视觉或音频能力、工具调用、兼容协议和实际调用价格。",
    focus: ["区分 Qwen 不同尺寸和用途", "测试文本、代码与多模态能力", "确认原生协议和兼容层差异", "核对上下文、限流和调用价格"],
  },
  {
    slug: "kimi-zhongzhuanzhan",
    label: "Kimi 中转站",
    short: "Kimi / 月之暗面",
    terms: ["kimi", "moonshot", "月之暗面"],
    intro: "Kimi 中转站常用于中文长文本、文件处理和对话场景。应核对 Moonshot 或 Kimi 具体模型、上下文长度、文件能力、工具调用和费用，避免直接用网页会员体验推断 API 能力。",
    focus: ["确认 Kimi 与 Moonshot 模型映射", "测试中文长文本和文件处理", "检查上下文长度与超限行为", "区分网页会员能力和 API 计费"],
  },
];

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function decodeHtml(value) {
  return String(value || "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#039;", "'");
}

function safeUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function finite(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeBoolean(value) {
  return value === true ? true : value === false ? false : null;
}

function normalizeDate(value) {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const date = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== text ? "" : text;
}

function formatChineseDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return `${year}年${month}月${day}日`;
}

function normalizeSite(site, index) {
  const models = Array.isArray(site.models) ? site.models.map(String).map((item) => item.trim()).filter(Boolean) : [];
  const payments = Array.isArray(site.paymentMethods)
    ? site.paymentMethods.map(String).map((item) => item.trim()).filter(Boolean)
    : [];
  return {
    historicalOnly: site.historicalOnly === true,
    sources: site.sources || [],
    detection: site.detection,
    legacyFoot: String(site.legacyFoot || ""),
    rank: Math.max(1, Math.round(finite(site.rank) || index + 1)),
    name: String(site.name || "未命名站点").trim(),
    url: safeUrl(site.url),
    description: String(site.description || "").trim(),
    establishedDate: normalizeDate(site.establishedDate),
    modelCount: Math.max(0, Math.round(finite(site.modelCount) || models.length)),
    models: [...new Set(models)],
    uptime: finite(site.uptime),
    latencyMs: finite(site.latencyMs),
    userRating: finite(site.userRating),
    ratingCount: Math.max(0, Math.round(finite(site.ratingCount) || 0)),
    paymentMethods: [...new Set(payments)],
    supportsRefund: normalizeBoolean(site.supportsRefund),
    supportsInvoice: normalizeBoolean(site.supportsInvoice),
    domain: String(site.domain || "").trim(),
    priceCatalog: site.priceCatalog && typeof site.priceCatalog === "object" ? site.priceCatalog : null,
  };
}

function validatePayload(payload) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.sites) || !payload.sites.length) {
    throw new Error("data.json 缺少非空 sites 数组");
  }
  payload.sites.forEach((site, index) => {
    if (!site || typeof site !== "object" || !String(site.name || "").trim()) {
      throw new Error(`第 ${index + 1} 条站点缺少名称`);
    }
    if (!safeUrl(site.url)) throw new Error(`第 ${index + 1} 条站点链接无效`);
  });
}

async function atomicWrite(target, content) {
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.tmp`;
  await writeFile(temporary, content, "utf8");
  await rename(temporary, target);
}

async function readLegacySites() {
  const files = [path.join(ROOT, "index.html")];
  try {
    const entries = await readdir(PAGE_ROOT, { withFileTypes: true });
    files.push(...entries
      .filter(entry => entry.isDirectory() && /^\d+$/.test(entry.name))
      .sort((a, b) => Number(a.name) - Number(b.name))
      .map(entry => path.join(PAGE_ROOT, entry.name, "index.html")));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const sites = [];
  const cardPattern = /<article class="station-card" id="rank-(\d+)"[\s\S]*?<h2 id="station-\d+">\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<span aria-hidden="true">↗\s*<\/span>\s*<\/a>\s*<\/h2>\s*<p class="compact-description">([\s\S]*?)<\/p>\s*<p class="compact-card-foot">([\s\S]*?)<\/p>\s*<\/article>/g;
  for (const file of files) {
    let html;
    try { html = await readFile(file, "utf8"); } catch (error) {
      if (error?.code === "ENOENT") continue;
      throw error;
    }
    for (const match of html.matchAll(cardPattern)) {
      const [, rank, url, name, description, footer] = match;
      sites.push({
        rank: Number(rank),
        name: decodeHtml(name.replace(/\s+$/, "")),
        url: decodeHtml(url),
        description: decodeHtml(description),
        legacyFoot: decodeHtml(footer),
        models: [],
        paymentMethods: [],
        supportsRefund: null,
        modelCount: 0,
        uptime: null,
        latencyMs: null,
        userRating: null,
        ratingCount: 0,
      });
    }
  }
  return sites.sort((a, b) => a.rank - b.rank);
}

function siteKey(site) {
  try {
    const url = new URL(site.url);
    const slug = url.pathname.match(/^\/sites\/([^/]+)\/?$/)?.[1];
    if (slug) return `slug:${slug.toLowerCase()}`;
    return `host:${url.hostname.toLowerCase()}${url.pathname}`;
  } catch {
    return `name:${String(site.name || "").trim().toLowerCase()}`;
  }
}

function mergeLegacySites(primarySites, legacySites) {
  const primaryKeys = new Set(primarySites.map(siteKey));
  const replacedPrimaryKeys = new Set();
  const preserved = legacySites.filter(site => {
    const key = siteKey(site);
    const matchedPrimaryKey = primaryKeys.has(key) ? `key:${key}` : "";
    if (matchedPrimaryKey && !replacedPrimaryKeys.has(matchedPrimaryKey)) {
      replacedPrimaryKeys.add(matchedPrimaryKey);
      return false;
    }
    return true;
  });
  return [...primarySites, ...preserved.map((site, index) => ({ ...site, rank: primarySites.length + index + 1 }))];
}

async function fetchAndSaveSnapshot() {
  const response = await fetch(SOURCE_URL, {
    headers: { "user-agent": "airecommended-static-builder/1.0" },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`同步失败：HTTP ${response.status}`);
  const text = await response.text();
  const incoming = JSON.parse(text);
  const capped = incoming;
  validatePayload(capped);
  // An unchanged upstream snapshot is a normal outcome once the repo already
  // carries it (the daily job commits data.json), so it must not fail the build.
  // Only an older upstream — which would overwrite newer local data — is skipped.
  try {
    const current = JSON.parse(await readFile(DATA_PATH, "utf8"));
    const olderDate = current.updatedDate && capped.updatedDate && capped.updatedDate < current.updatedDate;
    const sameOrOlder = current.generatedAt && capped.generatedAt
      && Date.parse(capped.generatedAt) <= Date.parse(current.generatedAt);
    if (olderDate || sameOrOlder) return "unchanged";
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  await atomicWrite(DATA_PATH, `${JSON.stringify(capped, null, 2)}\n`);
  return "updated";
}

async function syncData() {
  let failure;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const result = await fetchAndSaveSnapshot();
      if (result === "unchanged") {
        process.stdout.write("上游快照与本地一致，沿用当前数据继续构建\n");
      }
      return;
    } catch (error) {
      failure = error;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 1200));
    }
  }
  throw new Error(`每日数据同步失败：${failure?.message || "未知错误"}`);
}

function formatDate(value) {
  if (!value) return "暂未收录";
  const [year, month, day] = value.split("-").map(Number);
  return `${year} 年 ${month} 月 ${day} 日`;
}

function formatUptime(value) {
  return value === null ? "暂无" : `${number.format(value)}%`;
}

function formatLatency(value) {
  if (value === null) return "暂无";
  return value >= 1000 ? `${number.format(value / 1000)} 秒` : `${Math.round(value)} 毫秒`;
}

function status(value) {
  return value === true ? "支持" : value === false ? "不支持" : "待确认";
}

function rankSites(sites) {
  return sites
    .slice()
    .sort((a, b) => a.rank - b.rank)
    .map((site, index) => ({ ...site, sourceRank: site.rank, rank: index + 1 }));
}

function descriptionSummary(text, limit = 86) {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.length > limit ? `${compact.slice(0, limit).trim()}…` : compact;
}

function renderSite(site, slug = "") {
  const detection = detectionSummary(site.detection);
  const summary = site.description ? descriptionSummary(site.description, 66)
    : detection ? detection.text
    : site.models.length ? `收录 ${site.models.slice(0, 3).join('、')} 等模型，可前往站点了解接入方式。` : '公开站点目录收录，可前往站点查看服务介绍。';
  const priced = (SITE_DETAILS[slug]?.models || []).filter((row) => Number.isFinite(row.price?.input));
  const cheapest = priced.length ? priced.slice().sort((a, b) => a.price.input - b.price.input)[0] : null;
  const priceHint = cheapest ? `输入价 ¥${cheapest.price.input}/1M（约官方 ${(cheapest.officialPriceRatio?.input * 100).toFixed(1)}%）` : '';
  const detail = priceHint ? `${priceHint} · ${detection ? detection.text : '逐模型报价'}` : (detection ? `${detection.text} 最近检测 ${DISPLAY_DATE}`
    : site.legacyFoot || (site.supportsRefund ? '支持退款' : site.paymentMethods.slice(0, 2).join(' / ') || '公开站点资料'));
  return `<article class="station-card" id="rank-${site.rank}" aria-labelledby="station-${site.rank}"><div class="compact-card-top"><span class="catalog-number">${String(site.rank).padStart(4, '0')}</span><span class="catalog-kind">${detection ? '检测统计' : '公开站点'}</span></div><h2 id="station-${site.rank}">${slug ? `<a href="/sites/${slug}/">${escapeHtml(site.name)}</a> <a class="detail-link" href="${escapeHtml(site.url)}" target="_blank" rel="nofollow noopener" aria-label="打开 ${escapeHtml(site.name)} 官网">官网 ↗</a>` : `<a href="${escapeHtml(site.url)}" target="_blank" rel="nofollow noopener">${escapeHtml(site.name)} <span aria-hidden="true">↗</span></a>`}</h2><p class="compact-description">${escapeHtml(descriptionSummary(summary, 84))}</p><p class="compact-card-foot">${escapeHtml(detail)}</p></article>`;
}

function pagePath(page) {
  return page === 1 ? "/" : `/page/${page}/`;
}

function relativeRoot(page) {
  return page === 1 ? "." : "../..";
}

function renderBreadcrumbs(page, root) {
  if (page === 1) {
    return `<nav class="breadcrumbs" aria-label="面包屑"><span aria-current="page">${SITE_NAME}</span></nav>`;
  }
  return `<nav class="breadcrumbs" aria-label="面包屑"><a href="${root}/">${SITE_NAME}</a><span aria-hidden="true">/</span><span aria-current="page">第 ${page} 页</span></nav>`;
}

function renderPagination(current, total, pathForPage = pagePath) {
  const pages = new Set([1, total]);
  for (let page = Math.max(1, current - 2); page <= Math.min(total, current + 2); page += 1) pages.add(page);
  const sorted = [...pages].sort((a, b) => a - b);
  const links = [];
  let previous = 0;
  for (const page of sorted) {
    if (page - previous > 1) links.push('<span class="page-gap" aria-hidden="true">…</span>');
    links.push(page === current
      ? `<span class="page-number is-current" aria-current="page">${page}</span>`
      : `<a class="page-number" href="${pathForPage(page)}" aria-label="前往第 ${page} 页">${page}</a>`);
    previous = page;
  }
  return `<nav class="pagination" aria-label="榜单分页">
            ${current > 1 ? `<a class="page-step" href="${pathForPage(current - 1)}">← 上一页</a>` : '<span class="page-step is-disabled">← 上一页</span>'}
            <div class="page-numbers">${links.join("")}</div>
            ${current < total ? `<a class="page-step" href="${pathForPage(current + 1)}">下一页 →</a>` : '<span class="page-step is-disabled">下一页 →</span>'}
          </nav>`;
}

function topicMatches(site, topic) {
  const searchable = [site.name, site.description, ...site.models].join(" ").toLowerCase();
  return topic.terms.some((term) => searchable.includes(term.toLowerCase()));
}

function renderPage({ page, totalPages, sites, allSites, updatedDate, topic = null, slugByRank = new Map() }) {
  const pathForPage = topic ? n => `/${topic.slug}/${n === 1 ? '' : `page/${n}/`}` : pagePath;
  const canonical = `${ORIGIN}${pathForPage(page)}`;
  const title = topic
    ? `${topic.label}推荐｜${number.format(allSites.length)} 家相关站点目录与检测成功率${page > 1 ? ` · 第 ${page} 页` : ''}`
    : (page === 1
      ? `AI 中转站导航｜${number.format(allSites.length)} 家 API 中转站目录与检测成功率对比`
      : `AI 中转站导航第 ${page} 页｜${number.format(sites[0]?.rank || 0)}–${number.format(sites.at(-1)?.rank || 0)} 名站点目录`);
  const description = topic
    ? `${topic.label}相关站点目录，收录 ${number.format(allSites.length)} 家公开资料匹配的 AI API 中转站，展示检测成功率、检测次数、模型覆盖、支付方式与服务特色，可按成功率排序后再小额实测。`
    : (page === 1
      ? `AI 中转站导航收录 ${number.format(allSites.length)} 家 API 中转站（AI 中转站 / GPT 中转站 / Claude 中转站等），逐家展示检测成功率、检测次数、模型覆盖与支付方式，可按模型筛选、按成功率排序。`
      : `AI 中转站导航第 ${page} 页，列出排名 ${number.format(sites[0]?.rank || 0)}–${number.format(sites.at(-1)?.rank || 0)} 的 API 中转站，含检测成功率、检测次数、模型覆盖与支付方式，方便按需筛选。`);
  const schema = JSON.stringify({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, url: canonical, dateModified: updatedDate,
    mainEntity: { '@type': 'ItemList', numberOfItems: sites.length, itemListElement: sites.map(site => ({ '@type': 'ListItem', position: site.rank, name: site.name, url: site.url })) } }).replaceAll('<', '\\u003c');
  const hero = topic
    ? `<div><p class="eyebrow">API RELAY DIRECTORY / 2026</p><h1>${escapeHtml(topic.label)}<span>模型相关站点目录</span></h1><p>AI API 站点目录汇集公开榜单与逐次检测记录，用成功率和样本数量比较站点表现。</p><p class="update-note">更新时间：<strong><time datetime="${updatedDate}">${formatDate(updatedDate)}</time></strong></p></div><aside><strong>${number.format(allSites.length)}</strong><span>个独立站点 · ${totalPages} 页</span></aside>`
    : `<div><p class="eyebrow">API RELAY DIRECTORY / 2026</p><h1>AI 中转站导航<span><strong>${number.format(allSites.length)}</strong> 个中转站已收录，按成功率排序</span></h1><p class="directory-hero__tagline">公开榜单 <i aria-hidden="true">·</i> 逐次检测记录</p><p>AI API 站点目录汇集公开榜单与逐次检测记录，用成功率和样本数量比较站点表现。</p><p class="update-note">更新时间：<strong><time datetime="${updatedDate}">${formatDate(updatedDate)}</time></strong></p></div><aside><strong>${number.format(allSites.length)}</strong><span>实时目录 · ${totalPages} 页</span></aside>`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="bytedance-verification-code" content="T89SYNrZynau25fc7R+a" /><meta http-equiv="content-language" content="zh-CN"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1"><link rel="canonical" href="${canonical}"><link rel="alternate" hreflang="zh-CN" href="${canonical}"><link rel="alternate" hreflang="x-default" href="${canonical}"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${canonical}"><meta property="og:image" content="${ORIGIN}/assets/og-image.png"><link rel="icon" href="/assets/favicon.svg"><link rel="stylesheet" href="/assets/styles.min.css"><script type="application/ld+json">${schema}</script>${BAIDU_TONGJI_SCRIPT}</head><body class="directory-page"><a class="skip-link" href="#main">跳到主要内容</a><header class="topbar"><a class="wordmark" href="/"><span>API 中转站</span><strong>推荐</strong></a><nav aria-label="主要导航"><a href="/#ranking">站点目录</a><a href="/#topics">模型专题</a><a href="/guides/channel-groups/">渠道类型</a><a href="/about/">关于本站</a></nav></header><main id="main">${topic ? `<nav class="breadcrumbs" aria-label="面包屑"><a href="/">站点目录</a><span>${escapeHtml(topic.label)} · 第 ${page} 页</span></nav>` : renderBreadcrumbs(page, relativeRoot(page))}<section class="directory-hero${topic ? '' : ' directory-hero--home'}">${hero}</section><nav class="directory-topics" id="topics" aria-label="模型专题"><a href="/" ${!topic ? 'aria-current="page"' : ''}>全部站点</a>${TOPICS.map(t => `<a href="/${t.slug}/" ${topic?.slug === t.slug ? 'aria-current="page"' : ''}>${escapeHtml(t.short)}</a>`).join('')}</nav><section id="ranking" class="directory-ranking"><div class="ranking-head"><h2>全部站点 <span>/ 第 ${page} 页</span></h2><p>${sites[0]?.rank || 0}–${sites.at(-1)?.rank || 0} · 每页 ${PAGE_SIZE} 家</p></div>${renderPagination(page, totalPages, pathForPage)}<div class="station-list">${sites.map((site) => renderSite(site, slugByRank.get(site.rank) || '')).join('')}</div>${renderPagination(page, totalPages, pathForPage)}</section><section id="guide" class="directory-note"><h2>用数据比较站点表现</h2><p>结合成功率和检测次数选择站点，再按所需模型、价格与支付方式筛选。</p></section><section id="faq" class="directory-note"><h2>检测结果</h2><p>页面展示已完成检测的成功次数、总次数和成功率，便于直接比较不同站点的检测表现。</p></section></main><footer class="footer"><p>API 中转站推荐 · 站点目录</p><a href="#main">返回顶部 ↑</a></footer></body></html>`;
}

function minifyHtml(html) {
  return html
    .replace("<!doctype html>", "<!DOCTYPE html>")
    .replace(/<(meta|link|br)([^>]*) \/>/g, "<$1$2>")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("")
    .replace(/>\s+</g, "><")
    .concat("\n");
}

function minifyCss(css) {
  const strings = [];
  const protectedCss = css.replace(/(["'])(?:\\.|(?!\1)[^\\])*\1/g, (match) => {
    const token = `___CSS_STRING_${strings.length}___`;
    strings.push(match);
    return token;
  });
  let minified = protectedCss
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([{}:;,])\s*/g, "$1")
    .replace(/;}/g, "}")
    .trim();
  strings.forEach((value, index) => {
    minified = minified.replace(`___CSS_STRING_${index}___`, value);
  });
  return `${minified}\n`;
}

function renderSitemap(totalPages, lastmodDate, topicUrls = [], stationUrls = []) {
  const urls = [
    ...Array.from({ length: totalPages }, (_, index) => `${ORIGIN}${pagePath(index + 1)}`),
    ...topicUrls.map(url => `${ORIGIN}${url}`),
    ...stationUrls.map(url => `${ORIGIN}${url}`),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url, index) => `  <url>
    <loc>${url}</loc>
    <lastmod>${lastmodDate}</lastmod>
    <changefreq>daily</changefreq>
    <priority>${index === 0 ? "1.0" : index < totalPages ? "0.8" : "0.9"}</priority>
  </url>`).join("\n")}
</urlset>
`;
}

async function cleanOldPages(totalPages) {
  let entries = [];
  try { entries = await readdir(PAGE_ROOT, { withFileTypes: true }); } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  await Promise.all(entries
    .filter((entry) => entry.isDirectory() && /^\d+$/.test(entry.name) && Number(entry.name) > totalPages)
    .map((entry) => rm(path.join(PAGE_ROOT, entry.name), { recursive: true, force: true })));
}

const STATION_PAGE_LIMIT = 400;

function stationSlug(site) {
  // Prefer the stable profile slug used by the upstream site link, then a real domain,
  // then the station name. CJK-only names fall back to a rank-based slug.
  try {
    const parsed = new URL(site.url);
    if (/(^|\.)hvoyai\.com$/.test(parsed.hostname)) {
      const segment = parsed.pathname.split("/").filter(Boolean).pop();
      const cleaned = String(segment || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      if (cleaned) return cleaned;
    }
    if (site.domain && !/hvoyai\.com$/.test(site.domain)) {
      const cleaned = site.domain.toLowerCase().replace(/^www\./, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      if (cleaned) return cleaned;
    }
  } catch {
    /* fall through to the name-based slug */
  }
  const cleaned = (site.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || `station-${site.rank}`;
}

function buildStationSlugs(sites, measuredDetails = {}) {
  const slugByRank = new Map();
  const used = new Set();
  const usedIdentity = new Set();
  // Sites with per-model measurements get a profile first: those pages can show
  // real prices, a seven-day latency curve and the last test result. Stations that
  // only have a one-line description come second, and empty rows get none.
  const measured = [];
  const described = [];
  for (const site of sites) {
    const slug = stationSlug(site);
    const runs = site.detection ? finite(site.detection.runs) : null;
    const hasDetails = Boolean(measuredDetails?.[slug]);
    if (hasDetails || (runs && runs > 0)) measured.push(site);
    else if (site.description && site.modelCount > 0) described.push(site);
  }
  const ordered = [...measured, ...described];
  for (const site of ordered) {
    if (slugByRank.size >= STATION_PAGE_LIMIT) break;
    const slug = stationSlug(site);
    // Two upstream records can describe the same station; keep the better-ranked one only.
    const identity = (site.domain || site.name || "").toLowerCase().replace(/^www\./, "");
    if (used.has(slug) || usedIdentity.has(identity)) continue;
    used.add(slug);
    usedIdentity.add(identity);
    slugByRank.set(site.rank, slug);
  }
  return slugByRank;
}

function renderStationPage(site, slug, related, updatedDate, details = null) {
  const canonical = `${ORIGIN}/sites/${slug}/`;
  const detection = site.detection || {};
  const runs = finite(detection.runs);
  const passed = finite(detection.passed);
  const successRate = runs && passed !== null ? passed / runs : null;
  const domainText = site.domain && !/hvoyai\.com$/.test(site.domain) ? site.domain : "";
  const titleLabel = domainText ? `${site.name}（${domainText}）` : `${site.name}（收录第 ${site.rank} 位）`;
  const rows = details?.models || [];
  const metrics = details ? siteMetrics(details) : null;
  const priced = rows.filter((row) => Number.isFinite(row.price?.input));
  const cheapest = priced.slice().sort((a, b) => a.price.input - b.price.input)[0] || null;
  const cheapestOutput = priced.slice().sort((a, b) => a.price.output - b.price.output)[0] || null;
  const ratioPct = (row) => {
    const ratio = row?.officialPriceRatio?.input;
    return Number.isFinite(ratio) ? `${(ratio * 100).toFixed(1)}%` : "—";
  };
  const hasPriceTable = Boolean(metrics && metrics.rows);
  const title = hasPriceTable
    ? `${site.name} 中转站怎么样｜${metrics.models} 模型报价与延迟（2026）`
    : `${site.name} 中转站资料｜在线率与退款政策`;
  const robotsContent = hasPriceTable
    ? "index, follow, max-image-preview:large, max-snippet:-1"
    : "noindex, follow";
  const description = metrics && metrics.rows
    ? `${site.name}（${domainText || "公开站点"}）的中转站档案：记录 ${metrics.rows} 条通道报价、${metrics.models} 个模型，`
      + (cheapest ? `输入价最低 ¥${cheapest.price.input}/1M（约为官方 ${ratioPct(cheapest)}），` : "")
      + (metrics.medianLatencyMs ? `近 7 天样本延迟中位数 ${formatLatency(metrics.medianLatencyMs)}，` : "")
      + `最近 ${metrics.tests} 次测试通过 ${metrics.passed} 次；含退款发票政策与接入检查清单。`
    : `${site.name}（${domainText || "公开站点"}）的中转站档案：`
      + (runs ? `检测 ${runs} 次、成功 ${passed ?? 0} 次，` : "")
      + `公开在线率 ${formatUptime(site.uptime)}、平均延迟 ${formatLatency(site.latencyMs)}、收录模型 ${site.modelCount} 个，`
      + `退款${status(site.supportsRefund)}、发票${status(site.supportsInvoice)}，附接入前检查清单和同类站点。`;
  const metric = (label, value, note) => `<div><dt>${label}</dt><dd>${value}</dd><small>${note}</small></div>`;
  const relatedLinks = related.map((item) => `<a href="/sites/${item.slug}/">${escapeHtml(item.name)}</a>`).join("");
  const modelChips = site.models.slice(0, 24).map((model) => `<span class="chip">${escapeHtml(model)}</span>`).join("")
    || '<span class="chip chip--quiet">未记录具体模型</span>';
  const checks = [
    ["先确认连通", "用站点文档里的 Base URL 和模型名发一次最小请求，确认鉴权与计费正常。"],
    ["用真实任务压测", "用平时的长文档、代码仓库或工具调用连续跑 20 次，记录成功率与首字等待。"],
    ["复算一次账单", "核对充值换算、输入输出单价、缓存计费，以及失败请求是否扣费。"],
    ["留好退路", "确认退款与开票规则、日志政策、客服入口，并准备一条备用线路。"]
  ];
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebPage", "@id": `${canonical}#webpage`, url: canonical, name: title, description, inLanguage: "zh-CN", dateModified: updatedDate, isPartOf: { "@id": `${ORIGIN}/#website` } },
      { "@type": "BreadcrumbList", "@id": `${canonical}#breadcrumb`, itemListElement: [
        { "@type": "ListItem", position: 1, name: "AI 中转站导航", item: `${ORIGIN}/` },
        { "@type": "ListItem", position: 2, name: site.name, item: canonical }
      ] }
    ]
  }).replaceAll("<", "\\u003c");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="bytedance-verification-code" content="T89SYNrZynau25fc7R+a" /><meta http-equiv="content-language" content="zh-CN"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><meta name="robots" content="${robotsContent}"><link rel="canonical" href="${canonical}"><link rel="alternate" hreflang="zh-CN" href="${canonical}"><link rel="alternate" hreflang="x-default" href="${canonical}"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${canonical}"><meta property="og:image" content="${ORIGIN}/assets/og-image.png"><link rel="icon" href="/assets/favicon.svg"><link rel="stylesheet" href="/assets/styles.min.css"><script type="application/ld+json">${jsonLd}</script>${BAIDU_TONGJI_SCRIPT}</head><body class="directory-page"><a class="skip-link" href="#main">跳到主要内容</a><header class="topbar"><a class="wordmark" href="/"><span>API 中转站</span><strong>导航</strong></a><nav aria-label="主要导航"><a href="/#ranking">站点目录</a><a href="/#topics">模型专题</a><a href="/guides/channel-groups/">渠道类型</a><a href="/about/">关于本站</a></nav></header><main id="main"><nav class="breadcrumbs" aria-label="面包屑"><a href="/">站点目录</a><span aria-hidden="true">/</span><span aria-current="page">${escapeHtml(site.name)}</span></nav>
<section class="directory-hero"><div><p class="eyebrow">STATION PROFILE · ${updatedDate.replaceAll("-", ".")}</p><h1>${escapeHtml(site.name)}<span>${escapeHtml(domainText || "公开站点")}</span></h1><p>${escapeHtml(description)}</p><p class="update-note">目录排名 <strong>${site.rank}</strong> · 收录日期 <strong>${formatDate(site.establishedDate)}</strong> · 数据快照 <strong>${updatedDate}</strong></p><p><a class="detail-link" href="${escapeHtml(site.url)}" target="_blank" rel="nofollow noopener">打开站点官网 ↗</a></p></div><aside><strong>${metrics && metrics.rows ? (cheapest ? `¥${cheapest.price.input}` : "--") : formatUptime(site.uptime)}</strong><span>${metrics && metrics.rows ? "最低输入价 · 每 100 万 tokens" : "公开在线率"}</span></aside></section>
<dl class="topic-stat-grid">${metrics && metrics.rows
  ? metric("记录通道", `${metrics.rows} 条`, `${metrics.channels} 个分组`)
    + metric("输入价低至", cheapest ? `¥${cheapest.price.input}` : "—", "每 100 万 tokens")
    + metric("输出价低至", cheapestOutput ? `¥${cheapestOutput.price.output}` : "—", "每 100 万 tokens")
    + metric("7 天延迟中位数", metrics.medianLatencyMs ? formatLatency(metrics.medianLatencyMs) : "—", `${metrics.tests} 条测试记录`)
  : metric("公开在线率", formatUptime(site.uptime), "来自公开快照")
    + metric("平均延迟", formatLatency(site.latencyMs), "探测点差异较大")
    + metric("收录模型", `${site.modelCount} 个`, "不证明当前可用")
    + metric("用户评分", site.userRating === null ? "暂无" : `${number.format(site.userRating)} / 5`, `${site.ratingCount} 条评价`)}</dl>
<section class="directory-note"><h2>检测记录</h2>${runs
  ? `<p>检测由第三方节点周期性发起，记录的是探测点到站点的可连通情况，不等于你本地的真实体验。本站共记录 ${runs} 次检测，成功 ${passed ?? 0} 次、失败 ${finite(detection.failed) ?? 0} 次、异常 ${finite(detection.errors) ?? 0} 次${detection.latestAt ? `，最近一次检测时间 ${String(detection.latestAt).slice(0, 10)}` : ""}。样本量与检测时间都会影响结论，建议自己在不同时段复测。</p>`
  : '<p>本站暂未采集到这个站点的连通性检测样本。没有样本不等于不稳定，但意味着你无法用第三方数据判断它的可用性，只能自己在不同时段实测。</p>'}</section>
<section class="directory-note"><h2>服务政策与支付</h2><dl class="metric-grid"><div><dt>退款</dt><dd>${status(site.supportsRefund)}</dd></div><div><dt>发票</dt><dd>${status(site.supportsInvoice)}</dd></div><div><dt>支付方式</dt><dd>${site.paymentMethods.length ? site.paymentMethods.map(escapeHtml).join(" / ") : "未记录"}</dd></div><div><dt>价格通道</dt><dd>${site.priceCatalog && finite(site.priceCatalog.activeChannels) ? `${site.priceCatalog.activeChannels} 条公开通道` : "未采集"}</dd></div></dl><p>政策类字段来自公开资料，可能已经变化。充值前请以站点当前页面为准，尤其是退款时限、发票类型和开票主体。</p></section>
<section class="directory-note"><h2>已记录的模型</h2><div class="chip-list">${modelChips}</div><p>模型清单只说明公开资料里提到过这些模型，不证明每条通道当前可用，也不证明参数与上下文完整。正式接入前请针对具体型号测试。</p></section>
${metrics && metrics.rows ? `<section class="directory-note" id="pricing"><h2>逐模型报价</h2><p>下表来自公开采集的通道报价，单位为人民币 / 100 万 tokens（¥/1M）。「约为官方」是该通道输入价与官方标价的比值，比值越低越便宜，但低价通常对应不同的上游渠道，不能直接当成同等服务。</p><div class="table-wrap"><table class="price-table"><caption class="price-caption">${escapeHtml(site.name)} 已记录的 <strong>${metrics.rows}</strong> 条通道报价</caption><thead><tr><th>模型</th><th>通道</th><th>输入 ¥/1M</th><th>输出 ¥/1M</th><th>约为官方</th><th>7 天平均延迟</th><th>最近测试</th></tr></thead><tbody>${rows.slice(0, 40).map((row) => {
  const history = (row.latencyHistory || []).map((point) => Number(point.avgLatencyMs)).filter(Number.isFinite);
  const avg = history.length ? history.reduce((sum, value) => sum + value, 0) / history.length : null;
  return `<tr><td>${escapeHtml(modelName(row.modelSlug))}</td><td>${escapeHtml(row.channel || "—")}</td><td>${Number.isFinite(row.price?.input) ? `¥${row.price.input}` : "—"}</td><td>${Number.isFinite(row.price?.output) ? `¥${row.price.output}` : "—"}</td><td>${ratioPct(row)}</td><td>${avg === null ? "—" : formatLatency(avg)}</td><td>${row.lastTestResult === "pass" ? "通过" : row.lastTestResult === "fail" ? "未通过" : "—"}</td></tr>`;
}).join("")}</tbody></table></div><p>记录条数超过 40 时只展示前 40 条；完整报价页由运营方持续更新。报价会随上游调整，下单前请以站点账单页为准。</p></section>` : ""}
<section class="directory-note"><h2>接入前建议完成的四项检查</h2><ol class="test-list">${checks.map(([title, detail]) => `<li><strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail)}</span></li>`).join("")}</ol></section>
<section class="directory-note"><h2>同类站点</h2><p>${relatedLinks || "暂无同类记录"}</p><p><a href="/#ranking">返回完整站点目录 →</a></p></section>
</main><footer class="footer"><p>AI 中转站导航 · 站点档案</p><a href="#main">返回顶部 ↑</a></footer></body></html>`;
}

async function build() {
  if (SHOULD_SYNC) await syncData();
  const primary = JSON.parse(await readFile(DATA_PATH, "utf8"));
  let payload;
  try {
    const database = JSON.parse(await readFile(DATABASE_PATH, "utf8"));
    payload = mergeSources(primary, database);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    // The public snapshot is the required daily source. A local verification
    // database is optional, so Pages can still rebuild when it is unavailable.
    //
    // This branch used to re-ingest every station card from the previously
    // generated HTML (readLegacySites) and keep whatever the snapshot no longer
    // listed. That made the directory monotonically grow — from roughly 1,000
    // real stations to 12,000 mostly empty rows — because a page can never
    // forget a station it once published. The directory now reflects the
    // snapshot only; a station that leaves the upstream list leaves the site.
    const primaryUpdatedDate = normalizeDate(primary.updatedDate)
      || normalizeDate(String(primary.generatedAt || "").slice(0, 10))
      || new Date().toISOString().slice(0, 10);
    payload = {
      ...primary,
      updatedDate: primaryUpdatedDate,
      sites: primary.sites.map(normalizeSite),
      sources: [{ name: "data.json", updatedAt: primary.generatedAt || primary.updatedDate, count: primary.sites.length }],
    };
  }
  sourceSummary = "";
  await atomicWrite(path.join(ROOT, "combined-data.json"), JSON.stringify(payload, null, 2) + "\n");
  validatePayload(payload);
  const updatedDate = normalizeDate(payload.updatedDate) || new Date().toISOString().slice(0, 10);
  const normalizedSites = payload.sites.map(normalizeSite).sort((a, b) => a.rank - b.rank);
  const sites = rankSites(normalizedSites);
  const siteDetails = await loadSiteDetails();
  const leaderboards = await loadModelLeaderboards();
  MODEL_NAMES = new Map(Object.entries(leaderboards.models).map(([slug, model]) => [slug, model.name || slug]));
  SITE_DETAILS = siteDetails.sites;
  const slugByRank = buildStationSlugs(sites, siteDetails.sites);
  const totalPages = Math.ceil(sites.length / PAGE_SIZE);
  const topicPages = TOPICS.flatMap(topic => {
    const matches = sites.filter(site => topicMatches(site, topic));
    return Array.from({ length: Math.max(1, Math.ceil(matches.length / PAGE_SIZE)) }, (_, index) => {
      const page = index + 1;
      return { topic, path: `/${topic.slug}/${page === 1 ? '' : `page/${page}/`}`, html: renderPage({ topic, page, totalPages: Math.max(1, Math.ceil(matches.length / PAGE_SIZE)), sites: matches.slice(index * PAGE_SIZE, page * PAGE_SIZE), allSites: matches, updatedDate }) };
    });
  });
  // Regenerate nested topic pagination so shrinking datasets cannot leave stale pages.
  for (const topic of TOPICS) await rm(path.join(ROOT, topic.slug, 'page'), { recursive: true, force: true });
  await cleanOldPages(totalPages);
  await atomicWrite(MINIFIED_STYLES_PATH, minifyCss(await readFile(STYLES_PATH, "utf8")));

  for (let page = 1; page <= totalPages; page += 1) {
    const target = page === 1 ? path.join(ROOT, 'index.html') : path.join(PAGE_ROOT, String(page), 'index.html');
    await atomicWrite(target, minifyHtml(renderPage({ page, totalPages, sites: sites.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), allSites: sites, updatedDate, slugByRank })));
  }
  for (const { path: pageUrl, html } of topicPages) {
    await atomicWrite(path.join(ROOT, pageUrl.slice(1), "index.html"), minifyHtml(html));
  }
  const indexedStationUrls = [];
  for (const [rank, slug] of slugByRank) {
    const site = sites.find((item) => item.rank === rank);
    if (!site) continue;
    const related = sites
      .filter((item) => item.rank !== rank && item.models.some((model) => site.models.includes(model)))
      .slice(0, 6)
      .map((item) => ({ slug: slugByRank.get(item.rank) || "", name: item.name }))
      .filter((item) => item.slug);
    const details = siteDetails.sites[slug];
    const metrics = details ? siteMetrics(details) : null;
    if (metrics && metrics.rows) indexedStationUrls.push(`/sites/${slug}/`);
    await atomicWrite(path.join(ROOT, "sites", slug, "index.html"), minifyHtml(renderStationPage(site, slug, related, updatedDate, details)));
  }
  // Drop profiles for stations that left the directory so no orphan pages stay live.
  try {
    const keep = new Set(slugByRank.values());
    const entries = await readdir(path.join(ROOT, "sites"), { withFileTypes: true });
    await Promise.all(entries.filter((entry) => entry.isDirectory() && !keep.has(entry.name))
      .map((entry) => rm(path.join(ROOT, "sites", entry.name), { recursive: true, force: true })));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const llmsTxt = `# AI 中转站导航（airecommended.github.io）

> 收录 ${sites.length} 家 AI API 中转站公开资料、连通性检测统计、7 大模型专题，以及 ${indexedStationUrls.length} 家含实测逐模型报价的深度站点档案（数据日期：${updatedDate}）。

## 核心入口
- [首页：${sites.length} 家 AI 中转站完整目录](${ORIGIN}/)
- [中转站渠道分组指南：官转、订阅池、Kiro 与逆向区分](${ORIGIN}/guides/channel-groups/)
- [关于本站与数据口径](${ORIGIN}/about/)

## 模型专题
${TOPICS.map((t) => `- [${t.label}推荐](${ORIGIN}/${t.slug}/)`).join("\n")}
`;
  await atomicWrite(path.join(ROOT, "llms.txt"), llmsTxt);
  await atomicWrite(path.join(ROOT, "sitemap.xml"), renderSitemap(totalPages, updatedDate, topicPages.map(p => p.path), indexedStationUrls));
  process.stdout.write(`已生成 ${totalPages} 页站点目录、${TOPICS.length} 个模型专题（${topicPages.length} 页）、${slugByRank.size} 个站点档案页（其中 ${indexedStationUrls.length} 个含逐模型报价入 Sitemap）；数据池 ${sites.length} 家，数据日期 ${updatedDate}\n`);
}

await build();
