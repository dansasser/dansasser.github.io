import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate } from './sitemap.mjs';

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
