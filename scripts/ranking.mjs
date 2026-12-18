export const RANK_LIMIT = 200;

export function safeUrl(value) {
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
  if (value === true || value === "yes" || value === 1) return true;
  if (value === false || value === "no" || value === 0) return false;
  return null;
}

export function normalizeDate(value) {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const date = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== text ? "" : text;
}

function normalizeSite(site) {
  const models = Array.isArray(site.models) ? site.models.map(String).map((item) => item.trim()).filter(Boolean) : [];
  const payments = Array.isArray(site.paymentMethods)
    ? site.paymentMethods.map(String).map((item) => item.trim()).filter(Boolean)
    : [];
  return {
    rank: finite(site.rank),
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
  };
}

function score(site, sourceRank) {
  // 原榜名次翻倍约扣 10 分；固定尺度不受目录总量影响。
  const base = -10 * Math.log2(sourceRank + 9);
  const uptime = Number.isFinite(site.uptime) && site.uptime >= 0 && site.uptime <= 100
    ? Math.max(-30, (Math.round(site.uptime * 2) / 2 - 88) * 0.75) : 0;
  // 以 3.5 分为中性值，8 条评价时只计一半影响，避免单条五星主导推荐。
  const rating = Number.isFinite(site.userRating) && site.userRating >= 0 && site.userRating <= 5 && site.ratingCount > 0
    ? 6 * (site.userRating - 3.5) * site.ratingCount / (site.ratingCount + 8) : 0;
  const coverage = Math.min(5, site.models.length / 2);
  return base + uptime + rating + coverage + (site.supportsRefund ? 2 : 0) + (site.supportsInvoice ? 1 : 0);
}

export function rankSites(sites) {
  return sites.map(raw => {
    const site = normalizeSite(raw);
    const sourceRank = Number.isSafeInteger(site.rank) && site.rank > 0 ? site.rank : Number.MAX_SAFE_INTEGER;
    return { site, sourceRank, score: score(site, sourceRank) };
  })
    .sort((a, b) => b.score - a.score || a.sourceRank - b.sourceRank
      || (a.site.url < b.site.url ? -1 : a.site.url > b.site.url ? 1 : 0))
    .slice(0, RANK_LIMIT)
    .map(({ site }, index) => ({ ...site, rank: index + 1 }));
}
