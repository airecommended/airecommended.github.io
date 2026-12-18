import test from 'node:test';
import { rankSites } from '../scripts/ranking.mjs';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const text = name => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
const { sites } = JSON.parse(await text('data.json'));
const details = JSON.parse(await text('relay-site-details.json')).sites;
const profiles = (await readdir(new URL('../sites/', import.meta.url), { withFileTypes: true }))
  .filter(entry => entry.isDirectory()).map(entry => entry.name);

test('目录仅展示当前榜单，档案与目录链接一一对应', async () => {
  assert.ok(sites.length >= 500 && sites.length <= 3000, `站点池异常：${sites.length} 家`);
  const ranked = rankSites(sites);
  assert.equal(ranked.length, 200);
  const urls = [];
  const linked = [];
  for (let page = 1; page <= Math.ceil(ranked.length / 100); page++) {
    const html = await text(page === 1 ? 'index.html' : `page/${page}/index.html`);
    assert.ok(!/按成功率排序|累计检测|最近检测|检测成功率/.test(html), `第 ${page} 页仍展示旧检测统计`);
    for (const [, card] of html.matchAll(/<article class="station-card"[^>]*>(.*?)<\/article>/gs)) {
      urls.push(card.match(/href="(https?:[^"]+)"/)?.[1].replaceAll('&amp;', '&'));
      const slug = card.match(/href="\/sites\/([^/]+)\/"/)?.[1];
      if (slug) linked.push(slug);
    }
  }
  assert.ok(urls.length === ranked.length && urls.every((url, i) => url === ranked[i].url), '目录站点或顺序与榜单不符');
  assert.ok(profiles.length > 0 && profiles.length <= ranked.length);
  assert.deepEqual(linked.sort(), profiles.slice().sort());
});

test('模型专题只展示推荐榜内站点，沿用总榜名次和顺序', async () => {
  const ranked = rankSites(sites);
  const topics = (await readdir(new URL('../', import.meta.url))).filter(name => name.endsWith('-zhongzhuanzhan'));
  for (const topic of topics) {
    const pages = await readdir(new URL(`../${topic}/`, import.meta.url), { recursive: true });
    let previous = 0;
    for (const page of pages.filter(p => p.endsWith('index.html')).sort()) {
      const html = await text(`${topic}/${page}`);
      const schema = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
      for (const { position, url } of schema.mainEntity.itemListElement) {
        assert.ok(position > previous && position <= ranked.length, `${topic}: ${position}`);
        assert.equal(url, ranked[position - 1].url);
        previous = position;
      }
    }
  }
});

test('档案按通道明细展示测试结果，缺少记录时不编造统计', async () => {
  const indexed = [];
  for (const slug of profiles) {
    const html = await text(`sites/${slug}/index.html`);
    const rows = details[slug]?.models || [];
    const tested = rows.filter(row => row.lastTestResult);
    const passed = tested.filter(row => row.lastTestResult === 'pass').length;
    const expected = tested.length ? `${tested.length} 条记录中有 ${passed} 条通过` : '暂无逐模型通道测试记录';
    assert.ok(html.includes(expected), `档案测试记录不符：${slug}`);
    assert.equal(html.includes('id="pricing"'), rows.length > 0, slug);
    if (rows.length) indexed.push(slug);
  }
  assert.ok(indexed.length > 0, '没有生成包含报价的档案');
  const sitemap = await text('sitemap.xml');
  const listed = Array.from(sitemap.matchAll(/<loc>https:\/\/airecommended\.github\.io\/sites\/([^/]+)\/<\/loc>/g), match => match[1]);
  assert.deepEqual(listed.sort(), indexed.sort());
});
