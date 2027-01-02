(() => {
  'use strict';

  // Live-domain clickjacking guard (still lets local/preview viewers work)
  if (location.hostname === 'vyshxplay.github.io' && window.top !== window.self) {
    try { window.top.location.replace(window.location.href); }
    catch (e) { document.documentElement.style.display = 'none'; return; }
  }

  const FEED_BASE = 'https://gamemonetize.com/feed.php?format=0&num=50&page=';
  // Add any broken/spammy game IDs here to hide them instantly across the entire site:
  const BLOCKED_IDS = new Set([]);
  const STORAGE_RECENT = 'vyshxplay_recent_v1';
  const STORAGE_FAVS = 'vyshxplay_favs_v1';

  const body = document.body;
  const pageTitle = body.dataset.title || 'Free Online Games';
  const targetCat = (body.dataset.cat || '').trim();
  const keywords = (body.dataset.keywords || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  const seoHeading = body.dataset.seoHeading || '';
  const seoText = body.dataset.seoText || '';
  const faqQ = body.dataset.faqQ || '';
  const faqA = body.dataset.faqA || '';
  const isHome = !targetCat;

  const NAV_LINKS = [
    { href: 'index.html', label: 'All Games', key: '' },
    { href: 'action.html', label: 'Action', key: 'Action' },
    { href: 'racing.html', label: 'Racing', key: 'Racing' },
    { href: 'puzzle.html', label: 'Puzzle', key: 'Puzzle' },
    { href: 'arcade.html', label: 'Arcade', key: 'Arcade' },
    { href: 'shooting.html', label: 'Shooting', key: 'Shooting' }
  ];

  let games = [];
  let currentPage = 0;
  let loading = false;
  let loadError = '';
  let hasMore = true;
  let query = '';
  let activeId = null;

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const safeHttps = (u) => {
    try {
      const p = new URL(String(u || '').trim());
      if (p.protocol !== 'https:' || p.username || p.password) return '';
      if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(p.hostname)) return '';
      return p.href;
    } catch (e) { return ''; }
  };

  function readStore(key) {
    try {
      const raw = localStorage.getItem(key);
      const val = raw ? JSON.parse(raw) : [];
      return Array.isArray(val) ? val : [];
    } catch (e) { return []; }
  }

  function writeStore(key, arr) {
    try { localStorage.setItem(key, JSON.stringify(arr)); } catch (e) {}
  }

  function getFavs() { return new Set(readStore(STORAGE_FAVS).map(String)); }

  function toggleFav(id) {
    const favs = getFavs();
    const key = String(id);
    if (favs.has(key)) { favs.delete(key); showToast('Removed from Favorites'); }
    else { favs.add(key); showToast('Saved to Favorites'); }
    writeStore(STORAGE_FAVS, Array.from(favs).slice(0, 60));
    render();
  }

  function recordRecent(game) {
    const list = readStore(STORAGE_RECENT).filter(g => g && String(g.id) !== String(game.id));
    list.unshift({ id: game.id, title: game.title, category: game.category, thumb: game.thumb, url: game.url });
    writeStore(STORAGE_RECENT, list.slice(0, 8));
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function matchesCategory(g) {
    if (isHome) return true;
    const hay = (g.category + ' ' + g.title + ' ' + g.tags).toLowerCase();
    if (g.category.toLowerCase() === targetCat.toLowerCase()) return true;
    return keywords.some(k => hay.includes(k));
  }

  async function fetchOnePage(page) {
    const res = await fetch(FEED_BASE + page, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error('Feed returned HTTP ' + res.status);
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data;
  }

  async function loadPages(startPage = 1, count = isHome ? 1 : 2) {
    if (loading) return;
    loading = true;
    loadError = '';
    render();
    try {
      const pageNums = Array.from({ length: count }, (_, i) => startPage + i);
      const results = await Promise.all(pageNums.map(fetchOnePage));
      const seen = new Set(games.map(g => g.id));
      let added = 0;
      let anyShort = false;

      results.forEach(data => {
        if (data.length < 50) anyShort = true;
        data.forEach(item => {
          const id = String(item.id || item.url || '').trim();
          if (!id || BLOCKED_IDS.has(id) || seen.has(id)) return;
          const g = {
            id,
            title: String(item.title || 'Untitled Game'),
            category: String(item.category || 'Arcade').trim() || 'Arcade',
            description: String(item.description || ''),
            instructions: String(item.instructions || 'Use mouse, keyboard, or touch controls to play.'),
            tags: String(item.tags || ''),
            url: safeHttps(item.url),
            thumb: safeHttps(item.thumb)
          };
          if (g.url && g.thumb && matchesCategory(g)) {
            seen.add(id);
            games.push(g);
            added++;
          }
        });
      });

      currentPage = startPage + count - 1;
      if (anyShort && added === 0) hasMore = false;
      checkUrlGame();
    } catch (err) {
      loadError = (err && err.message) ? err.message : 'Network error loading game feed.';
    } finally {
      loading = false;
      render();
    }
  }

  function findGameById(id) {
    const key = String(id || '');
    return games.find(x => x.id === key) || readStore(STORAGE_RECENT).find(x => String(x.id) === key) || null;
  }

  function checkUrlGame() {
    const params = new URLSearchParams(location.search);
    const gid = params.get('game');
    if (gid && findGameById(gid)) {
      activeId = gid;
    }
  }

  function openGame(id, pushHistory = true) {
    const g = findGameById(id);
    if (!g) return;
    activeId = g.id;
    recordRecent(g);
    if (pushHistory) {
      const url = new URL(location.href);
      url.searchParams.set('game', g.id);
      history.pushState({ gameId: g.id }, '', url.toString());
    }
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function closeGame(pushHistory = true) {
    activeId = null;
    if (pushHistory) {
      const url = new URL(location.href);
      url.searchParams.delete('game');
      history.pushState({}, '', url.pathname + url.search);
    }
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  window.addEventListener('popstate', () => {
    const gid = new URLSearchParams(location.search).get('game');
    activeId = gid && findGameById(gid) ? gid : null;
    render();
  });

  function navPillsHtml() {
    return `<nav class="pills" aria-label="Game categories">
      ${NAV_LINKS.map(l => `<a href="${l.href}" class="pill ${l.key === targetCat ? 'active' : ''}" ${l.key === targetCat ? 'aria-current="page"' : ''}>${l.label}</a>`).join('')}
    </nav>`;
  }

  function cardHtml(g, favs) {
    return `<button type="button" class="game-card" data-play="${esc(g.id)}" aria-label="Play ${esc(g.title)}">
      <div class="thumb-box">
        <img src="${esc(g.thumb)}" alt="${esc(g.title)}" loading="lazy" referrerpolicy="no-referrer" />
        <span class="badge-free">FREE</span>
        ${favs.has(g.id) ? '<span class="fav-dot" aria-hidden="true">★</span>' : ''}
      </div>
      <div class="card-body">
        <span class="card-title">${esc(g.title)}</span>
        <span class="card-cat">${esc(g.category)}</span>
      </div>
    </button>`;
  }

  function skeletonHtml(count = 10) {
    return `<div class="grid">${Array.from({ length: count }).map(() => `
      <div class="game-card" aria-hidden="true">
        <div class="thumb-box shimmer"></div>
        <div class="card-body"><div class="shimmer" style="height:12px;width:72%;border-radius:6px"></div></div>
      </div>`).join('')}</div>`;
  }

  function renderList() {
    const favs = getFavs();
    const q = query.trim().toLowerCase();
    const list = games.filter(g => !q || g.title.toLowerCase().includes(q) || g.category.toLowerCase().includes(q) || g.tags.toLowerCase().includes(q));
    const recent = isHome && !q ? readStore(STORAGE_RECENT).filter(r => safeHttps(r.url) && safeHttps(r.thumb)) : [];

    let gridHtml = '';
    if (loading && games.length === 0) {
      gridHtml = skeletonHtml(isHome ? 15 : 10);
    } else if (loadError && games.length === 0) {
      gridHtml = `<div class="panel center-box">
        <h2>Couldn't load the live GameMonetize feed</h2>
        <p class="lead">${esc(loadError)} — Try reloading or disabling ad-blockers for this site.</p>
        <button type="button" id="retryBtn" class="btn btn-primary btn-lg">Retry Feed</button>
      </div>`;
    } else if (list.length === 0) {
      gridHtml = `<div class="panel center-box">
        <p class="lead">No matching games found yet. Try another keyword or load more games below.</p>
      </div>`;
    } else {
      gridHtml = `<div class="grid">${list.map(g => cardHtml(g, favs)).join('')}</div>`;
    }

    const moreBtn = hasMore && games.length > 0
      ? `<div class="text-center"><button type="button" id="loadMoreBtn" class="btn btn-primary btn-lg" ${loading ? 'disabled' : ''}>${loading ? 'Loading more games...' : 'Load More Games'}</button></div>`
      : '';

    const recentSection = recent.length
      ? `<section class="stack" style="gap:12px">
          <div class="section-head"><h2>Recently Played</h2></div>
          <div class="grid">${recent.map(g => cardHtml(g, favs)).join('')}</div>
        </section>`
      : '';

    const seoSection = seoHeading
      ? `<section class="panel prose">
          <h2>${esc(seoHeading)}</h2>
          <p>${esc(seoText)}</p>
          ${faqQ ? `<div class="faq-item"><h3>${esc(faqQ)}</h3><p>${esc(faqA)}</p></div>` : ''}
          <div class="link-row">
            ${NAV_LINKS.filter(l => l.key !== targetCat).map(l => `<a href="${l.href}" class="pill">${l.label} Games →</a>`).join('')}
          </div>
        </section>`
      : '';

    return `<div class="stack">
      <div class="mobile-search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input id="searchBoxM" class="search-input" type="search" value="${esc(query)}" placeholder="Search free games..." aria-label="Search free games" />
      </div>

      ${!isHome ? `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="index.html">Home</a><span>/</span><span>${esc(targetCat)} Games</span></nav>` : ''}

      <div class="stack" style="gap:12px">
        <div>
          <h1>${esc(pageTitle)}</h1>
          <p class="lead">${games.length ? `${games.length} real HTML5 games ready — instant play, zero downloads, zero accounts.` : 'Loading live catalog from GameMonetize...'}</p>
        </div>
        ${navPillsHtml()}
      </div>

      ${recentSection}
      ${gridHtml}
      ${moreBtn}
      ${seoSection}
    </div>`;
  }

  function renderPlayer() {
    const g = findGameById(activeId);
    if (!g) { activeId = null; return renderList(); }
    const favs = getFavs();
    const isFav = favs.has(g.id);
    const related = games.filter(x => x.id !== g.id).slice(0, 6);

    return `<div class="stack">
      <div class="player-bar">
        <button type="button" id="backBtn" class="btn btn-ghost">← All ${esc(targetCat || 'Games')}</button>
        <span class="status-ok">● Powered by GameMonetize</span>
      </div>

      <div class="player-grid">
        <div class="stack" style="gap:16px">
          <div id="stageBox" class="stage-box">
            <iframe id="gameFrame" src="${esc(g.url)}" title="${esc(g.title)}" referrerpolicy="strict-origin-when-cross-origin" allow="fullscreen; autoplay" allowfullscreen scrolling="no"></iframe>
          </div>

          <div class="panel player-bar">
            <div>
              <h1 style="font-size:20px">${esc(g.title)}</h1>
              <p class="lead" style="margin:2px 0 0">${esc(g.category)}${g.tags ? ' · ' + esc(g.tags.split(',').slice(0, 3).join(', ')) : ''}</p>
            </div>
            <div class="player-actions">
              <button type="button" id="favBtn" class="btn btn-ghost">${isFav ? '★ Saved' : '☆ Favorite'}</button>
              <button type="button" id="shareBtn" class="btn btn-ghost">Share Link</button>
              <button type="button" id="reloadBtn" class="btn btn-ghost">Reload</button>
              <button type="button" id="fsBtn" class="btn btn-primary">Fullscreen</button>
            </div>
          </div>

          <div class="panel prose">
            ${g.description ? `<p>${esc(g.description)}</p>` : ''}
            <p><strong>How to play:</strong> ${esc(g.instructions || 'Use mouse, keyboard, or touch controls to play.')}</p>
          </div>
        </div>

        <aside class="panel stack" style="gap:10px;align-self:start">
          <h2>Play Next</h2>
          ${related.map(r => `<button type="button" class="related-btn" data-play="${esc(r.id)}">
            <img src="${esc(r.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" />
            <div class="related-meta">
              <div class="related-title">${esc(r.title)}</div>
              <div class="related-cat">${esc(r.category)}</div>
            </div>
          </button>`).join('')}
        </aside>
      </div>
    </div>`;
  }

  function render() {
    const main = document.getElementById('appMain');
    if (!main) return;
    main.innerHTML = activeId ? renderPlayer() : renderList();

    main.querySelectorAll('[data-play]').forEach(el => {
      el.addEventListener('click', () => openGame(el.dataset.play));
    });

    const retry = document.getElementById('retryBtn');
    if (retry) retry.addEventListener('click', () => loadPages(1, isHome ? 1 : 2));

    const more = document.getElementById('loadMoreBtn');
    if (more) more.addEventListener('click', () => loadPages(currentPage + 1, isHome ? 1 : 2));

    const sm = document.getElementById('searchBoxM');
    if (sm) sm.addEventListener('input', (e) => { query = e.target.value; render(); });

    if (activeId) {
      const back = document.getElementById('backBtn');
      const fav = document.getElementById('favBtn');
      const share = document.getElementById('shareBtn');
      const reload = document.getElementById('reloadBtn');
      const fs = document.getElementById('fsBtn');

      if (back) back.addEventListener('click', () => closeGame());
      if (fav) fav.addEventListener('click', () => toggleFav(activeId));
      if (share) share.addEventListener('click', () => {
        const shareUrl = location.href;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(shareUrl).then(() => showToast('Game link copied!')).catch(() => showToast('Copy URL from address bar'));
        } else {
          showToast('Copy URL from address bar');
        }
      });
      if (reload) reload.addEventListener('click', () => {
        const f = document.getElementById('gameFrame');
        if (f) f.src = f.src;
        showToast('Game reloaded!');
      });
      if (fs) fs.addEventListener('click', () => {
        const box = document.getElementById('stageBox');
        if (box && box.requestFullscreen) box.requestFullscreen().catch(() => showToast('Fullscreen blocked by browser'));
      });
    }
  }

  const desktopSearch = document.getElementById('searchBox');
  if (desktopSearch) {
    desktopSearch.addEventListener('input', (e) => {
      query = e.target.value;
      if (activeId) { activeId = null; const u = new URL(location.href); u.searchParams.delete('game'); history.replaceState({}, '', u.pathname + u.search); }
      render();
    });
  }

  const randomBtn = document.getElementById('randomPlayBtn');
  if (randomBtn) {
    randomBtn.addEventListener('click', () => {
      if (!games.length) { showToast('Games are still loading...'); return; }
      const pick = games[Math.floor(Math.random() * games.length)];
      openGame(pick.id);
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    checkUrlGame();
    render();
    loadPages(1, isHome ? 1 : 2);
  });
})();