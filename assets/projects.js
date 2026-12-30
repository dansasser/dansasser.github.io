(() => {
  const index = document.getElementById('ds-groups');
  const expand = document.getElementById('ds-expand');
  const message = document.getElementById('ds-message');
  const viewAll = document.querySelector('.all-work');
  const groups = () => [...index.querySelectorAll('details')];

  function updateButton() {
    const sections = groups();
    expand.hidden = !sections.length;
    expand.textContent = sections.every(section => section.open) ? 'Collapse all' : 'Expand all';
  }

  function setOpen(open) {
    for (const section of groups()) section.open = open;
    updateButton();
  }

  index.addEventListener('toggle', updateButton, true);
  expand.addEventListener('click', () => setOpen(!groups().every(section => section.open)));
  viewAll.addEventListener('click', () => setOpen(true));
  updateButton();

  // Keep built-in links available to crawlers and when GitHub is unavailable.
  // Only a complete response can establish that a project lost its topic.
  async function loadProjects(repos) {
    let url = 'https://api.github.com/users/dansasser/repos?per_page=100';
    while (url) {
      const response = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } });
      if (!response.ok) throw new Error('GitHub returned ' + response.status);
      const page = await response.json();
      for (const repo of page) {
        if (repo.private || !Array.isArray(repo.topics) || !repo.topics.includes('governed-cognition')) continue;
        const key = repo.name.toLowerCase();
        if (key !== 'dansasser.github.io') repos.set(key, repo);
      }
      const links = response.headers.get('Link') || '';
      url = links.match(/<([^>]+)>;\s*rel="next"/)?.[1];
    }
  }

  const projectKey = link => new URL(link.href).pathname.split('/')[1].toLowerCase();
  const sourceURL = repo => 'https://github.com/dansasser/' + encodeURIComponent(repo.name);
  const projectURL = repo => repo.has_pages
    ? 'https://dansasser.github.io/' + encodeURIComponent(repo.name) + '/'
    : sourceURL(repo);

  function setLinks(row, repo) {
    row.querySelector('.detail').href = projectURL(repo);
    const source = row.querySelector('.source');
    if (repo.has_pages) {
      source.href = sourceURL(repo);
    } else {
      // The main link goes to GitHub until the project has a Pages site.
      source.remove();
    }
  }

  function syncProjects(repos, complete) {
    const sample = index.querySelector('li').cloneNode(true);
    for (const link of document.querySelectorAll('.project, .intro a')) {
      const repo = repos.get(projectKey(link));
      if (repo) {
        link.href = projectURL(repo);
      } else if (complete) {
        if (link.classList.contains('project')) link.remove();
        else link.replaceWith(link.textContent);
      }
    }
    if (!document.querySelector('.project')) {
      document.getElementById('ds-selected').hidden = true;
      document.querySelector('.nav-work').hidden = true;
      document.querySelector('.browse').href = '#ds-index';
    }

    // The existing HTML provides curated descriptions and grouping, never an allowlist.
    for (const row of index.querySelectorAll('li')) {
      const key = projectKey(row.querySelector('.detail'));
      const repo = repos.get(key);
      if (repo) {
        setLinks(row, repo);
        repos.delete(key);
      } else if (complete) {
        row.remove();
      }
    }

    if (repos.size) {
      const more = document.getElementById('ds-more').content.cloneNode(true);
      const list = more.querySelector('ul');
      for (const repo of repos.values()) {
        const row = sample.cloneNode(true);
        row.querySelector('b').textContent = repo.name;
        row.querySelector('small').textContent = repo.description || (repo.has_pages ? 'Visit project' : 'View on GitHub');
        row.querySelector('.source').setAttribute('aria-label', 'View ' + repo.name + ' on GitHub');
        setLinks(row, repo);
        list.appendChild(row);
      }
      index.appendChild(more);
    }

    let total = 0;
    for (const group of groups()) {
      const count = group.querySelectorAll('li').length;
      if (!count) {
        group.remove();
        continue;
      }
      const unit = document.createElement('span');
      unit.className = 'unit';
      unit.textContent = count === 1 ? ' project' : ' projects';
      group.querySelector('.n').replaceChildren(String(count), unit);
      total += count;
    }
    document.getElementById('ds-total').textContent = total;
    document.getElementById('ds-index-total').textContent = '(' + total + ')';
    viewAll.querySelector('.extra').textContent = total === 1 ? ' project' : ' projects';
    updateButton();
    if (!total || !complete) {
      message.textContent = !complete
        ? 'GitHub could not refresh the full list. Some projects may be missing.'
        : 'No public projects currently have the governed-cognition topic.';
      message.hidden = false;
    }
  }

  async function refresh() {
    const repos = new Map();
    try {
      await loadProjects(repos);
    } catch (error) {
      console.warn('Could not load all projects', error);
      syncProjects(repos, false);
      return;
    }
    syncProjects(repos, true);
  }
  refresh();
})();
