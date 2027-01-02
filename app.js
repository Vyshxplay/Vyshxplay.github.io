(() => {
  'use strict';

  // Anti-clickjacking frame-busting guard for production host
  try {
    if (window.top !== window.self && location.hostname === 'vyshxplay.github.io') {
      window.top.location.replace(location.href);
    }
  } catch (e) {}

  const FEED_BASE = 'https://gamemonetize.com/feed.php?format=0&num=50&page=';
  // Add any broken/spammy game IDs here to hide them instantly across the entire site:
  const BLOCKED_IDS = new Set([]);
  const STORAGE_RECENT = 'vyshxplay_recent_v1';
  const STORAGE_FAVS_ITEMS = 'vyshxplay_favs_v2';
  const STORAGE_FAVS_LEGACY = 'vyshxplay_favs_v1';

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

  const CATEGORY_KEYWORDS = {
    Action: ['action', 'fight', 'battle', 'hero', 'ninja', 'adventure', 'platform', 'run', 'stickman', 'war'],
    Racing: ['racing', 'race', 'car', 'drift', 'drive', 'driving', 'bike', 'moto', 'truck', 'speed', 'track', 'parking'],
    Puzzle: ['puzzle', 'match', 'merge', 'brain', 'logic', 'sudoku', 'word', 'block', 'tile', 'sort', 'tetris', 'mahjong'],
    Arcade: ['arcade', 'hypercasual', 'casual', 'clicker', 'io', 'endless', 'jump', 'ball', 'snake', 'classic', 'retro'],
    Shooting: ['shoot', 'shooter', 'gun', 'sniper', 'zombie', 'fps', 'tank', 'archery', 'arrow', 'blast', 'space', 'cannon']
  };

  let games = [];
  let currentPage = 0;
  let loading = false;
  let hasMore = true;
  let loadError = '';
  let query = '';
  let viewFavsOnly = false;
  let activeId = null;

  function esc(v) {
    return String(v || '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function safeHttps(raw) {
    try {
      const u = new URL(String(raw || '').trim());
      if (u.protocol !== 'https:' || u.username || u.password) return '';
      const h = u.hostname.toLowerCase();
      if (h === 'localhost' || h.endsWith('.local') || /^(\d+\.){3}\d+$/.test(h)) return '';
      return u.toString();
    } catch (e) { return ''; }
  }

  function normalizeItem(it) {
    const id = String(it && it.id ? it.id : '').trim();
    if (!id || BLOCKED_IDS.has(id)) return null;
    const title = String(it.title || '').trim();
    const url = safeHttps(it.url);
    const thumb = safeHttps(it.thumb);
    if (!title || !url || !thumb) return null;
    const category = String(it.category || 'Arcade').trim();
    const tags = String(it.tags || '').trim();
    const description = String(it.description || '').trim();
    const instructions = String(it.instructions || '').trim();
    return { id, title, url, thumb, category, tags, description, instructions };
  }

  function matchesCategory(g, cat, kws) {
    if (!cat) return true;
    const hay = `${g.category} ${g.title} ${g.tags}`.toLowerCase();
    return g.category.toLowerCase() === cat.toLowerCase() || kws.some(k => hay.includes(k));
  }

  function matchesFilter(g) {
    return isHome || matchesCategory(g, targetCat, keywords);
  }

  function readStore(key) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }

  function writeStore(key, arr) {
    try { localStorage.setItem(key, JSON.stringify(arr)); } catch (e) {}
  }

  function getFavItems() {
    const stored = readStore(STORAGE_FAVS_ITEMS).filter(g => g && g.id && safeHttps(g.url) && safeHttps(g.thumb));
    if (stored.length) return stored;
    const legacyIds = new Set(readStore(STORAGE_FAVS_LEGACY).map(String));
    if (!legacyIds.size) return [];
    const migrated = games.filter(g => legacyIds.has(g.id));
    if (migrated.length) writeStore(STORAGE_FAVS_ITEMS, migrated.slice(0, 60));
    return migrated;
  }

  function getFavIdSet() {
    const set = new Set(getFavItems().map(g => String(g.id)));
    readStore(STORAGE_FAVS_LEGACY).forEach(id => set.add(String(id)));
    return set;
  }

  function toggleFav(id) {
    const key = String(id);
    const items = getFavItems().filter(g => String(g.id) !== key);
    const legacy = new Set(readStore(STORAGE_FAVS_LEGACY).map(String));
    const existed = getFavIdSet().has(key);

    if (existed) {
      legacy.delete(key);
      writeStore(STORAGE_FAVS_ITEMS, items);
      writeStore(STORAGE_FAVS_LEGACY, Array.from(legacy));
      showToast('Removed from Favorites');
    } else {
      const g = findGameById(key);
      if (g) {
        items.unshift({
          id: g.id, title: g.title, category: g.category,
          thumb: g.thumb, url: g.url, tags: g.tags || '',
          description: g.description || '', instructions: g.instructions || ''
        });
      }
      legacy.add(key);
      writeStore(STORAGE_FAVS_ITEMS, items.slice(0, 60));
      writeStore(STORAGE_FAVS_LEGACY, Array.from(legacy).slice(0, 60));
      showToast('Saved to Favorites ♥');
    }
    render();
  }

  function recordRecent(game) {
    const list = readStore(STORAGE_RECENT).filter(g => g && String(g.id) !== String(game.id));
    list.unshift({
      id: game.id, title: game.title, category: game.category,
      thumb: game.thumb, url: game.url, tags: game.tags || '',
      description: game.description || '', instructions: game.instructions || ''
    });
    writeStore(STORAGE_RECENT, list.slice(0, 10));
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  async function fetchOnePage(pageNum) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(`${FEED_BASE}${pageNum}`, {
        method: 'GET',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: ctrl.signal
      });
      if (!res.ok) throw new Error(`Feed HTTP ${res.status}`);
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadPages(startPage = 1, count = isHome ? 2 : 2) {
    if (loading) return;
    loading = true;
    loadError = '';
    render();
    try {
      const pageNums = Array.from({ length: count }, (_, i) => startPage + i);
      const results = await Promise.all(pageNums.map(fetchOnePage));
      const seen = new Set(games.map(g => g.id));
      let added = 0;
      results.forEach(arr => {
        if (arr.length < 50) hasMore = false;
        arr.forEach(raw => {
          const item = normalizeItem(raw);
          if (item && !seen.has(item.id) && matchesFilter(item)) {
            seen.add(item.id);
            games.push(item);
            added++;
          }
        });
      });
      currentPage = startPage + count - 1;
      if (added === 0 && results.every(a => a.length < 50)) hasMore = false;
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
    return games.find(x => x.id === key)
      || getFavItems().find(x => String(x.id) === key)
      || readStore(STORAGE_RECENT).find(x => String(x.id) === key)
      || null;
  }

  function checkUrlGame() {
    const params = new URLSearchParams(location.search);
    const gid = params.get('game');
    if (gid) {
      const found = findGameById(gid);
      if (found) activeId = found.id;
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

  function navPillsHtml(favCount) {
    return `<nav class="pills" aria-label="Game categories">
      <button type="button" id="favTabBtn" class="pill pill-fav ${viewFavsOnly ? 'active' : ''}" aria-pressed="${viewFavsOnly}">
        ♥ Favorites <span class="pill-count">${favCount}</span>
      </button>
      ${NAV_LINKS.map(l => `<a href="${l.href}" class="pill ${!viewFavsOnly && l.key === targetCat ? 'active' : ''}" ${!viewFavsOnly && l.key === targetCat ? 'aria-current="page"' : ''}>${l.label}</a>`).join('')}
    </nav>`;
  }

  function cardHtml(g, favSet) {
    const isFav = favSet.has(String(g.id));
    return `<div class="game-card-wrap">
      <button type="button" class="game-card" data-play="${esc(g.id)}" aria-label="Play ${esc(g.title)}">
        <div class="thumb-box">
          <img src="${esc(g.thumb)}" alt="${esc(g.title)}" loading="lazy" referrerpolicy="no-referrer" />
          <div class="play-overlay" aria-hidden="true">
            <span class="play-circle">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>
            </span>
          </div>
          <span class="card-cat-chip">${esc(g.category)}</span>
        </div>
        <div class="card-body">
          <span class="card-title">${esc(g.title)}</span>
        </div>
      </button>
      <button type="button" class="card-fav-btn ${isFav ? 'is-fav' : ''}" data-fav="${esc(g.id)}" aria-label="${isFav ? 'Remove' : 'Save'} ${esc(g.title)} ${isFav ? 'from' : 'to'} Favorites" aria-pressed="${isFav}">${isFav ? '♥' : '♡'}</button>
    </div>`;
  }

  function skeletonHtml(count = 10) {
    return `<div class="grid">${Array.from({ length: count }).map(() => `
      <div class="game-card" aria-hidden="true">
        <div class="thumb-box shimmer"></div>
        <div class="card-body"><div class="shimmer" style="height:12px;width:72%;border-radius:6px"></div></div>
      </div>`).join('')}</div>`;
  }

  function heroBentoHtml(favSet) {
    if (!isHome || query.trim() || viewFavsOnly || games.length < 4) return '';
    const lead = games[0];
    const side = games.slice(1, 4);
    const isFav = favSet.has(String(lead.id));
    return `<section class="hero-bento" aria-label="Featured games">
      <div class="hero-main">
        <img class="hero-bg" src="${esc(lead.thumb)}" alt="${esc(lead.title)}" referrerpolicy="no-referrer" />
        <div class="hero-scrim" aria-hidden="true"></div>
        <div class="hero-content">
          <span class="hero-tag">Featured · ${esc(lead.category)}</span>
          <h2 class="hero-title">${esc(lead.title)}</h2>
          <p class="hero-desc">${esc(lead.description || 'Jump straight into this free HTML5 browser game with zero downloads or sign-ups.')}</p>
          <div class="hero-actions">
            <button type="button" class="btn btn-primary btn-lg" data-play="${esc(lead.id)}">▶ Play Now</button>
            <button type="button" class="btn ${isFav ? 'btn-fav-active' : 'btn-ghost'} btn-lg" data-fav="${esc(lead.id)}">${isFav ? '♥ Saved' : '♡ Save Game'}</button>
          </div>
        </div>
      </div>
      <div class="hero-side">
        ${side.map((g, i) => `<button type="button" class="hero-mini" data-play="${esc(g.id)}" aria-label="Play ${esc(g.title)}">
          <img src="${esc(g.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" />
          <div class="hero-mini-meta">
            <span class="hero-mini-badge">${i === 0 ? '🔥 Trending' : i === 1 ? '⚡ Quick Pick' : '✨ New'}</span>
            <span class="hero-mini-title">${esc(g.title)}</span>
            <span class="hero-mini-cat">${esc(g.category)}</span>
          </div>
        </button>`).join('')}
      </div>
    </section>`;
  }

  function rowSectionHtml(title, items, favSet, linkHref, linkLabel) {
    if (!items.length) return '';
    return `<section class="stack" style="gap:10px">
      <div class="section-head">
        <h2>${title}</h2>
        ${linkHref ? `<a href="${linkHref}" class="section-link">${linkLabel || 'See all →'}</a>` : ''}
      </div>
      <div class="row-scroll">${items.map(g => cardHtml(g, favSet)).join('')}</div>
    </section>`;
  }

  function renderList() {
    const favItems = getFavItems();
    const favSet = getFavIdSet();
    const q = query.trim().toLowerCase();
    const recent = !q && !viewFavsOnly ? readStore(STORAGE_RECENT).filter(r => r && safeHttps(r.url) && safeHttps(r.thumb)) : [];

    let bodyHtml = '';
    if (viewFavsOnly) {
      const visibleFavs = favItems.filter(g => !q || g.title.toLowerCase().includes(q) || g.category.toLowerCase().includes(q));
      bodyHtml = visibleFavs.length
        ? `<section class="stack" style="gap:14px">
            <div class="section-head">
              <h2>♥ Your Favorites (${visibleFavs.length})</h2>
              <button type="button" id="exitFavBtn" class="section-link" style="border:0;cursor:pointer">← Back to Browse</button>
            </div>
            <div class="grid">${visibleFavs.map(g => cardHtml(g, favSet)).join('')}</div>
          </section>`
        : `<div class="panel center-box">
            <h2>No favorite games yet</h2>
            <p class="lead">Tap the <strong>♡</strong> heart on any game card to save it here for instant access on this device.</p>
            <button type="button" id="exitFavBtn" class="btn btn-primary btn-lg">Browse Games</button>
          </div>`;
    } else if (loading && games.length === 0) {
      bodyHtml = skeletonHtml(isHome ? 15 : 10);
    } else if (loadError && games.length === 0) {
      bodyHtml = `<div class="panel center-box">
        <h2>Couldn't load the live GameMonetize feed</h2>
        <p class="lead">${esc(loadError)} — Try reloading or disabling ad-blockers for this site.</p>
        <button type="button" id="retryBtn" class="btn btn-primary btn-lg">Retry Feed</button>
      </div>`;
    } else {
      const filtered = games.filter(g => !q || g.title.toLowerCase().includes(q) || g.category.toLowerCase().includes(q) || g.tags.toLowerCase().includes(q));

      if (isHome && !q) {
        const trendingRow = rowSectionHtml('🔥 Trending Now', games.slice(4, 16), favSet);
        const favRow = favItems.length ? rowSectionHtml('♥ Your Favorites', favItems.slice(0, 12), favSet) : '';
        const recentRow = recent.length ? rowSectionHtml('⏱ Continue Playing', recent, favSet) : '';

        const catRows = Object.entries(CATEGORY_KEYWORDS).map(([cat, kws]) => {
          const matched = games.filter(g => matchesCategory(g, cat, kws)).slice(0, 10);
          return matched.length >= 3 ? rowSectionHtml(`${cat} Games`, matched, favSet, `${cat.toLowerCase()}.html`, `All ${cat} →`) : '';
        }).join('');

        bodyHtml = `
          ${heroBentoHtml(favSet)}
          ${recentRow}
          ${favRow}
          ${trendingRow}
          ${catRows}
          <section class="stack" style="gap:12px">
            <div class="section-head"><h2>More Games to Explore</h2></div>
            <div class="grid">${games.slice(16).map(g => cardHtml(g, favSet)).join('')}</div>
          </section>
        `;
      } else {
        bodyHtml = filtered.length
          ? `${recent.length && !q ? rowSectionHtml('⏱ Continue Playing', recent.slice(0, 8), favSet) : ''}
             <div class="grid">${filtered.map(g => cardHtml(g, favSet)).join('')}</div>`
          : `<div class="panel center-box">
              <p class="lead">No matching games found yet. Try another keyword or load more games below.</p>
            </div>`;
      }
    }

    const moreBtn = !viewFavsOnly && hasMore && games.length > 0
      ? `<div class="text-center"><button type="button" id="loadMoreBtn" class="btn btn-primary btn-lg" ${loading ? 'disabled' : ''}>${loading ? 'Loading more games...' : 'Load More Games'}</button></div>`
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

      <div class="stack" style="gap:10px">
        ${!isHome ? `<div><h1>${esc(pageTitle)}</h1><p class="lead">${games.length ? `${games.length} real HTML5 games ready — tap ♥ on any card to save favorites.` : 'Loading live catalog from GameMonetize...'}</p></div>` : `<h1 style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">${esc(pageTitle)}</h1>`}
        ${navPillsHtml(favItems.length)}
      </div>

      ${bodyHtml}
      ${moreBtn}
      ${seoSection}
    </div>`;
  }

  function renderPlayer() {
    const g = findGameById(activeId);
    if (!g) { activeId = null; return renderList(); }
    const isFav = getFavIdSet().has(String(g.id));
    const related = games.filter(x => x.id !== g.id).slice(0, 7);

    return `<div class="stack">
      <div class="player-bar">
        <button type="button" id="backBtn" class="btn btn-ghost">← All ${esc(targetCat || 'Games')}</button>
        <span class="status-ok">● Live on Vyshxplay</span>
      </div>

      <div class="player-grid">
        <div class="stack" style="gap:16px">
          <div id="stageBox" class="stage-box">
            <iframe id="gameFrame" src="${esc(g.url)}" title="${esc(g.title)}" referrerpolicy="strict-origin-when-cross-origin" allow="fullscreen; autoplay" allowfullscreen scrolling="no"></iframe>
          </div>

          <div class="panel player-bar">
            <div>
              <h1 style="font-size:21px">${esc(g.title)}</h1>
              <p class="lead" style="margin:2px 0 0">${esc(g.category)}${g.tags ? ' · ' + esc(g.tags.split(',').slice(0, 3).join(', ')) : ''}</p>
            </div>
            <div class="player-actions">
              <button type="button" id="favBtn" class="btn ${isFav ? 'btn-fav-active' : 'btn-ghost'}">${isFav ? '♥ Saved' : '♡ Favorite'}</button>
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
    main.querySelectorAll('[data-fav]').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFav(el.dataset.fav);
      });
    });

    const favTab = document.getElementById('favTabBtn');
    if (favTab) favTab.addEventListener('click', () => { viewFavsOnly = !viewFavsOnly; render(); });

    const exitFav = document.getElementById('exitFavBtn');
    if (exitFav) exitFav.addEventListener('click', () => { viewFavsOnly = false; render(); });

    const retry = document.getElementById('retryBtn');
    if (retry) retry.addEventListener('click', () => loadPages(1, 2));

    const more = document.getElementById('loadMoreBtn');
    if (more) more.addEventListener('click', () => loadPages(currentPage + 1, 2));

    const sm = document.getElementById('searchBoxM');
    if (sm) sm.addEventListener('input', (e) => { query = e.target.value; viewFavsOnly = false; render(); });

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
      viewFavsOnly = false;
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
    loadPages(1, 2);
  });

const STORAGE_TERMS = 'vyshxplay_terms_accepted_v1';

  function showTermsBar() {
    try {
      if (localStorage.getItem(STORAGE_TERMS) === 'yes') return;
    } catch (e) {}
    if (document.getElementById('consentBar')) return;

    const bar = document.createElement('div');
    bar.id = 'consentBar';
    bar.className = 'consent-bar';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', 'Terms and Privacy Notice');
    bar.innerHTML = `<p class="consent-text">By playing on <strong>Vyshxplay</strong>, you agree to our <a href="terms.html">Terms &amp; User Agreement</a> and <a href="privacy.html">Privacy Policy</a> (third-party games and ads may use cookies).</p>
      <div class="consent-actions">
        <a href="terms.html" class="btn btn-ghost">Read Terms</a>
        <button type="button" id="acceptTermsBtn" class="btn btn-primary">I Agree</button>
      </div>`;
    document.body.appendChild(bar);

    const acceptBtn = document.getElementById('acceptTermsBtn');
    if (acceptBtn) {
      acceptBtn.addEventListener('click', () => {
        try { localStorage.setItem(STORAGE_TERMS, 'yes'); } catch (e) {}
        bar.remove();
        showToast('Thanks! Enjoy playing.');
      });
    }
  }

  document.addEventListener('DOMContentLoaded', showTermsBar);

})();
