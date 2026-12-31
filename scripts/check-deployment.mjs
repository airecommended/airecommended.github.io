import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const origin = 'https://airecommended.github.io';
const raw = ['data.json', 'database.json', 'combined-data.json', 'model-leaderboards.json', 'relay-site-details.json'];
const artifact = new URL('../_site/', import.meta.url);
const read = path => readFile(new URL(!path || path.endsWith('/') ? `${path}index.html` : path, artifact), 'utf8');
const date = html => {
  const stamp = html.match(/"dateModified":"(\d{4}-\d{2}-\d{2})"/)?.[1];
  if (!stamp) throw new Error('Missing homepage data date');
  return stamp;
};

async function digest(load) {
  const pages = await Promise.all(['', 'sitemap.xml', 'llms.txt', 'gpt-zhongzhuanzhan/'].map(load));
  if (/\/page\/\d+\//.test(pages[1])) throw new Error('Unexpected pagination in sitemap.xml');
  return createHash('sha256').update(pages.join('\0')).digest('hex');
}

async function request(path, tag) {
  const response = await fetch(`${origin}/${path}?check=${tag}`, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
  if (raw.includes(path)) {
    await response.body?.cancel();
    if (response.status !== 404) throw new Error(`Unexpected ${path}: HTTP ${response.status}`);
    return;
  }
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.text();
}

if (process.argv.includes('--digest')) {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: new URL('../', import.meta.url), encoding: 'utf8' });
  if (tracked.split('\0').some(path => /\.json(?:\.|$)/i.test(path) && path !== 'package.json')) {
    throw new Error('Unexpected JSON in git index');
  }
  for (const entry of await readdir(artifact, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    if (!entry.isFile() || !/^(?:\.nojekyll|index\.html|404\.html|robots\.txt|llms\.txt|[a-f0-9]{32}\.txt|sitemap\.xml|BingSiteAuth\.xml|[\w.-]+\.(?:css|svg|png))$/.test(entry.name)) {
      throw new Error(`Unexpected Pages file: ${entry.name}`);
    }
  }
  if (process.argv.includes('--check-freshness') && date(await read('')) < date(await request('', Date.now()))) {
    throw new Error('Refusing a homepage data date older than production');
  }
  console.log(await digest(read));
} else {
  const expected = process.env.EXPECTED_DIGEST;
  if (!/^[a-f0-9]{64}$/.test(expected ?? '')) throw new Error('Missing build digest');
  for (let attempt = 1; ; attempt++) {
    const load = path => request(path, `${expected.slice(0, 12)}-${attempt}`);
    try {
      if (await digest(load) !== expected) throw new Error('Live pages differ from build');
      await Promise.all(raw.map(load));
      console.log('Live pages match build; raw JSON paths return 404');
      break;
    } catch (error) {
      if (attempt === 6) throw error;
      await delay(20_000);
    }
  }
}
