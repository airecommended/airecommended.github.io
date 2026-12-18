import assert from "node:assert/strict";
import test from "node:test";
import { rankSites } from "./ranking.mjs";

const site = (rank, fields = {}) => ({ rank, url: `https://s${rank}.example/`, ...fields });

test("全量评分后取 200 家，连续编号且不依赖输入顺序", () => {
  const sites = Array.from({ length: 201 }, (_, i) => site(i + 1));
  sites[200].supportsRefund = true;
  const top = rankSites(sites);
  assert.deepEqual(top, rankSites(sites.toReversed()));
  assert.deepEqual(top.map(s => s.rank), Array.from({ length: 200 }, (_, i) => i + 1));
  assert.ok(top.some(s => s.url === sites[200].url));
  assert.ok(!top.some(s => s.url === sites[199].url));
});

test("多条好评优先于单条五星，实测离线不等于缺测", () => {
  const sites = [site(1, { userRating: 5, ratingCount: 1 }), site(2, { userRating: 4.8, ratingCount: 30 }),
    site(3, { uptime: 0, userRating: 5, ratingCount: 100 }), site(4)];
  assert.deepEqual(rankSites(sites).map(s => s.url), [sites[1].url, sites[0].url, sites[3].url, sites[2].url]);
});

test("来源同名次按链接排序，来源名次缺失不因输入位置置顶", () => {
  const sites = [site(null), site(1, { url: 'https://b.example/' }), site(1, { url: 'https://a.example/' })];
  assert.deepEqual(rankSites(sites).map(s => s.url), sites.toReversed().map(s => s.url));
});
