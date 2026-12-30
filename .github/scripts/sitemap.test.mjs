import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate } from './sitemap.mjs';
import { pageDates } from './page-dates.mjs';

const base = 'https://dansasser.github.io/';
const repo = { name: 'new-project', has_pages: true, topics: ['governed-cognition'] };
const html = '<head><title>Project</title></head>';
const urls = xml => [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);

test('included by topic on later API pages, deduplicated and removed on untagging', async () => {
  const first = Array.from({ length: 100 }, (_, i) => ({ ...repo, name: 'p' + i, topics: [] }));
  const second = [repo, repo, { ...repo, private: true, name: 'private' },
    { ...repo, name: 'dansasser.github.io' }, { ...repo, name: 'no-site', has_pages: false },
    { ...repo, name: 'different', topics: ['governed-cognition-extra'] }];
  assert.deepEqual(urls(await generate([first, second], () => html)), [base, base + 'new-project/']);
  assert.deepEqual(urls(await generate([[{ ...repo, topics: [] }]], () => html)), [base]);
});

test('only published, indexable, same-project pages; strip fragments and prefer illustrated Studio', async () => {
  const root = base + 'new-project/';
  const links = ['docs/reference.html#a', 'docs/reference.html#b', 'docs/404.html',
    'https://outside.invalid/doc/a.html', '../other/docs/example.html', 'docs/source.md',
    'docs/blocked.html', 'docs/duplicate.html', 'playbook/Studio.html', 'playbook/STUDIO.html'];
  const read = url => {
    if (url === base) return html;
    assert.ok(url.startsWith(root));
    if (url === root) return html + links.map(href => '<a href="' + href + '">link</a>').join('');
    if (url.endsWith('404.html')) return null;
    if (url.endsWith('blocked.html')) return '<meta content="noindex,follow" name="robots">';
    if (url.endsWith('duplicate.html')) return '<link rel="canonical" href="/">';
    return html;
  };
  assert.deepEqual(urls(await generate([[repo]], read)),
    [base, root, root + 'docs/reference.html', root + 'playbook/Studio.html']);
});

test('unchanged input is stable regardless of repository order', async () => {
  const other = { ...repo, name: 'another' };
  assert.equal(await generate([[repo, other]], () => html), await generate([[other, repo]], () => html));
});

test('incomplete metadata and temporary failures abort generation', async () => {
  await assert.rejects(generate([[]], () => html), /Empty repository/);
  await assert.rejects(generate([[{ name: 'partial' }]], () => html), /Incomplete/);
  await assert.rejects(generate([[repo]], url => {
    if (url !== base) throw new Error('Timeout');
    return html;
  }), /Timeout/);
});

test('follow one level of directory guides and verify extensionless case-study canonicals', async () => {
  const root = base + repo.name + '/';
  const link = path => '<a href="' + path + '">Read</a>';
  const canonical = path => '<link rel="canonical" href="' + path + '">';
  const fixtures = new Map([
    [base, html],
    [root, ['docs/section/', 'case-studies/ONE', 'case-studies/TWO', 'case-studies/THREE',
      'case-studies/FOUR', 'case-studies/FIVE'].map(link).join('')],
    [root + 'docs/section/', ['topic.html#a', '../guide.html', '../../index.html', '../../../other/docs/f.html',
      'topic.html?draft', 'broken.html', 'hidden.html'].map(link).join('')],
    [root + 'docs/section/topic.html', link('deeper.html')],
    [root + 'docs/guide.html', html],
    [root + 'docs/section/broken.html', null],
    [root + 'docs/section/hidden.html', '<meta name="googlebot" content="noindex">'],
    [root + 'case-studies/ONE', canonical('ONE.html')],
    [root + 'case-studies/ONE.html', canonical('ONE.html')],
    [root + 'case-studies/TWO', canonical('https://other.example/TWO.html')],
    [root + 'case-studies/THREE', canonical('THREE.html')],
    [root + 'case-studies/THREE.html', null],
    [root + 'case-studies/FOUR', canonical('FOUR.html')],
    [root + 'case-studies/FOUR.html', canonical('../')],
    [root + 'case-studies/FIVE', html]
  ]);
  const xml = await generate([[repo]], url => {
    assert.ok(fixtures.has(url), 'Unexpected fetch ' + url);
    return fixtures.get(url);
  });
  assert.deepEqual(urls(xml), [base, root, root + 'case-studies/ONE.html', root + 'docs/guide.html',
    root + 'docs/section/', root + 'docs/section/topic.html']);
});

test('dates use the exact source path at a fixed revision bounded by the public build', async () => {
  const root = base + repo.name + '/';
  const links = ['docs/', 'docs/a.html', 'docs/b.html', 'playbook/Studio.html', 'docs/unknown.html'];
  const build = 'Wed, 01 Apr 2026 00:00:00 GMT';
  const read = (url, published) => {
    published.set(url, build);
    return url === root ? links.map(path => '<a href="' + path + '">link</a>').join('') : html;
  };
  let trees = 0;
  const seen = [];
  const api = endpoint => {
    if (endpoint.includes('/git/trees/')) {
      trees++;
      assert.ok(endpoint.endsWith('/git/trees/tree-id?recursive=1'));
      const files = endpoint.includes('dansasser.github.io') ? ['index.html', 'README.md']
        : ['README.md', 'docs/README.md', 'docs/a.md', 'docs/b.md', 'playbook/Studio.html', 'playbook/STUDIO.md'];
      return { sha: 'tree-id', tree: files.map(path => ({ type: 'blob', path })) };
    }
    const args = new URLSearchParams(endpoint.split('?')[1]);
    assert.equal(args.get('until'), new Date(build).toISOString());
    if (!args.has('path')) return [{ sha: 'commit-id', commit: { tree: { sha: 'tree-id' } } }];
    assert.equal(args.get('sha'), 'commit-id');
    const path = args.get('path');
    seen.push(path);
    if (path === 'docs/b.md') return [];
    const date = path === 'docs/a.md' ? '2026-04-02T10:00:00Z' : '2025-06-28T01:15:32Z';
    return [{ commit: { committer: { date } } }];
  };
  const xml = await generate([[repo]], read, (urls, published) => pageDates(urls, published, api));
  assert.equal(trees, 2);
  assert.deepEqual(seen.sort(), ['README.md', 'docs/README.md', 'docs/a.md', 'docs/b.md', 'index.html', 'playbook/Studio.html']);
  assert.match(xml, /xsi:schemaLocation="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9 http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9\/sitemap.xsd"/);
  assert.equal(urls(xml).length, 7);
  assert.equal(xml.match(/<lastmod>2025-06-28<\/lastmod>/g).length, 4);
  assert.equal(xml.match(/<lastmod>/g).length, 4);
  await assert.rejects(pageDates([base], new Map([[base, build]]), () => { throw Error('API offline'); }), /API offline/);
});
