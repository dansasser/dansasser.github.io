import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { pageDates } from './page-dates.mjs';

const site = 'https://dansasser.github.io/';
const topic = 'governed-cognition';
const noIndex = /\b(?:noindex|none)\b/i;

function taggedProjects(pages) {
  const roots = new Set();
  if (!pages.length || !pages[0].length) throw new Error('Empty repository response');
  for (const page of pages) {
    for (const repo of page) {
      if (!Array.isArray(repo.topics) || typeof repo.has_pages !== 'boolean') {
        throw new Error('Incomplete GitHub repository metadata');
      }
      if (!repo.private && repo.has_pages && repo.topics.includes(topic)
          && repo.name.toLowerCase() !== 'dansasser.github.io') {
        roots.add(site + encodeURIComponent(repo.name) + '/');
      }
    }
  }
  return [...roots].sort();
}

// Inspect static HTML only. Neither redirects nor links outside the project are followed.
function attribute(tag, name) {
  const value = tag.match(new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i'));
  return (value?.[1] ?? value?.[2] ?? value?.[3] ?? '').trim().replaceAll('&amp;', '&');
}

function eligible(html, url) {
  const head = html.split(/<\/head\s*>/i, 1)[0];
  for (const [tag] of head.matchAll(/<(?:link|meta)\s[^>]*>/gi)) {
    if (/^(?:robots|googlebot)$/i.test(attribute(tag, 'name')) && noIndex.test(attribute(tag, 'content'))) return false;
    if (/\bcanonical\b/i.test(attribute(tag, 'rel')) && new URL(attribute(tag, 'href'), url).href !== url) return false;
  }
  return true;
}

function linkedGuides(html, root, from = root) {
  const guides = new Set();
  for (const [tag] of html.matchAll(/<a\s[^>]*>/gi)) {
    const href = attribute(tag, 'href');
    if (!href || !URL.canParse(href, from)) continue;
    const url = new URL(href, from);
    url.hash = '';
    if (url.search || !url.href.startsWith(root)) continue;
    const path = url.href.slice(root.length);
    // Include linked guides, references and research papers, not source files or repository policies.
    if (from !== root && !/^docs?\/.+\.html?$/i.test(path)) continue;
    if (!/^(?:(?:docs?|playbook|case-studies)\/.+\.html?|(?:docs?|playbook)\/(?:.*\/)?|case-studies\/[\w-]+|[^/]+\.html?)$/i.test(path)) continue;
    if (/^(?:authors?|agents|changelog|contributing|security|support|code_of_conduct|migration_plan)\.html?$/i.test(path)) continue;
    guides.add(url.href);
  }
  // The illustrated playbook and Markdown edition have distinct, case-sensitive URLs.
  if (guides.has(root + 'playbook/Studio.html')) guides.delete(root + 'playbook/STUDIO.html');
  return [...guides];
}

async function readPage(url, published) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
      if (response.status >= 500 || [408, 429].includes(response.status)) {
        await response.body?.cancel();
        throw new Error('HTTP ' + response.status);
      }
      if (response.status !== 200 || !/^text\/html\b/i.test(response.headers.get('content-type') || '')
          || noIndex.test(response.headers.get('x-robots-tag') || '')) {
        await response.body?.cancel();
        if (response.status === 401 || response.status === 403) throw new Error('HTTP ' + response.status);
        return null;
      }
      published.set(url, response.headers.get('last-modified'));
      return await response.text();
    } catch (error) {
      if (attempt === 2) throw new Error('Could not check ' + url, { cause: error });
      await wait(1000 * (attempt + 1));
    }
  }
}

async function inspect(urls, task) {
  for (let start = 0; start < urls.length; start += 4) {
    await Promise.all(urls.slice(start, start + 4).map(task));
  }
}

export async function generate(pages, read = readPage, dates = pageDates) {
  const published = new Map();
  const projects = taggedProjects(pages);
  const home = await read(site, published);
  if (!home || !eligible(home, site)) throw new Error('Homepage unavailable or not indexable');
  const urls = new Set([site]);
  const guides = new Map();
  await inspect(projects, async root => {
    const html = await read(root, published);
    if (!html || !eligible(html, root)) return;
    urls.add(root);
    for (const link of linkedGuides(html, root)) guides.set(link, root);
  });
  // One additional hop from documentation indexes. Avoid a recursive site crawl.
  const additional = new Set();
  await inspect([...guides], async ([link, root]) => {
    const html = await read(link, published);
    if (!html) return;
    const path = link.slice(root.length);
    if (/^case-studies\/[\w-]+$/i.test(path)) {
      // Pages also serves extensionless aliases. Check the declared .html URL itself.
      for (const [tag] of html.split(/<\/head\s*>/i, 1)[0].matchAll(/<link\s[^>]*>/gi)) {
        const href = attribute(tag, 'href');
        if (/\bcanonical\b/i.test(attribute(tag, 'rel')) && URL.canParse(href, link)
            && new URL(href, link).href === link + '.html') additional.add(link + '.html');
      }
      return;
    }
    if (!eligible(html, link)) return;
    urls.add(link);
    if (/^docs?\/(?:.*\/)?$/i.test(path)) {
      for (const child of linkedGuides(html, root, link)) additional.add(child);
    }
  });
  await inspect([...additional].filter(link => !guides.has(link)), async link => {
    const html = await read(link, published);
    if (html && eligible(html, link)) urls.add(link);
  });
  const sorted = [...urls].sort();
  const modified = await dates(sorted, published);
  const entries = sorted.map(url => {
    const loc = url.replaceAll('&', '&amp;').replaceAll("'", '&apos;');
    const date = modified.get(url);
    return ['  <url>', '    <loc>' + loc + '</loc>',
      ...(date ? ['    <lastmod>' + date + '</lastmod>'] : []), '  </url>'].join('\n');
  });
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset',
    '  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
    '  xsi:schemaLocation="http://www.sitemaps.org/schemas/sitemap/0.9 http://www.sitemaps.org/schemas/sitemap/0.9/sitemap.xsd"',
    '  xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries, '</urlset>', ''].join('\n');
}

if (import.meta.main) {
  const json = execFileSync('gh', ['api', '--paginate', '--slurp', 'users/dansasser/repos?per_page=100'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const xml = await generate(JSON.parse(json));
  await writeFile('sitemap.xml', xml);
  console.log('Generated sitemap.xml with ' + xml.match(/<loc>/g).length + ' URLs and '
    + (xml.match(/<lastmod>/g) ?? []).length + ' source dates');
}
