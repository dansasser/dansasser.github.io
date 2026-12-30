import { execFile } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

async function github(endpoint) {
  for (let attempt = 0; ; attempt++) {
    try {
      const { stdout } = await run('gh', ['api', endpoint],
        { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 30000 });
      return JSON.parse(stdout);
    } catch (error) {
      if (attempt === 2) throw error;
      await wait(1000 * (attempt + 1));
    }
  }
}

// GitHub Pages can render a directory README or a Markdown file as HTML.
// Prefer a literal HTML file, keeping e.g. Studio.html distinct from STUDIO.md.
function sourcePath(path, files) {
  const candidates = path === '' || path.endsWith('/')
    ? ['index.html', 'index.md', 'README.md'].map(name => path + name)
    : [path, path.replace(/\.html?$/i, '.md')];
  return candidates.find(candidate => files.has(candidate));
}

async function sources(repo, until, api) {
  const [revision] = await api(repo + '/commits?' + new URLSearchParams({ per_page: 1, until }));
  if (!revision) return null;
  const tree = await api(repo + '/git/trees/' + revision.commit.tree.sha + '?recursive=1');
  if (tree.truncated) return null;
  return { revision: revision.sha, files: new Set(tree.tree.filter(f => f.type === 'blob').map(f => f.path)) };
}

// Use the live build timestamp only as an upper bound. A rebuild or a change to
// the sitemap itself must not reset lastmod across pages.
export async function pageDates(urls, published, api = github) {
  const dates = new Map();
  const trees = new Map();
  async function check(url) {
    const time = Date.parse(published.get(url));
    if (!Number.isFinite(time)) return;
    const [project, ...segments] = new URL(url).pathname.slice(1).split('/');
    const repo = 'repos/dansasser/' + (project || 'dansasser.github.io');
    const until = new Date(time).toISOString();
    const key = repo + '@' + until;
    if (!trees.has(key)) trees.set(key, sources(repo, until, api));
    const tree = await trees.get(key);
    if (!tree) return;
    const path = sourcePath(decodeURIComponent(segments.join('/')), tree.files);
    if (!path) return;
    const query = new URLSearchParams({ path, sha: tree.revision, per_page: 1, until });
    const [commit] = await api(repo + '/commits?' + query);
    const changed = Date.parse(commit?.commit.committer.date);
    if (Number.isFinite(changed) && changed <= time && changed <= Date.now()) {
      dates.set(url, new Date(changed).toISOString().slice(0, 10));
    }
  }
  for (let i = 0; i < urls.length; i += 4) {
    await Promise.all(urls.slice(i, i + 4).map(check));
  }
  return dates;
}
