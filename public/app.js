/**
 * MediaVault - Frontend
 * Handles listing, auth, uploads, playback and admin actions.
 */
(() => {
  'use strict';

  // ---------- State ----------
  const state = {
    items: [],
    filter: 'all',
    query: '',
    isAdmin: false,
    user: null,
    currentDetail: null,
    confirmAction: null,
  };

  // ---------- Helpers ----------
  const $ = (id) => document.getElementById(id);
  const qs = (sel, ctx = document) => ctx.querySelector(sel);
  const qsa = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function typeLabel(type) {
    const map = { movie: 'Película', series: 'Serie', book: 'Libro' };
    return map[type] || type;
  }

  function badgeClass(type) {
    const map = { movie: 'badge-movie', series: 'badge-series', book: 'badge-book' };
    return map[type] || '';
  }

  function showToast(msg, kind = '') {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast show ' + (kind || '');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => { t.classList.remove('show'); }, 3200);
  }

  function openModal(id) {
    const m = $(id);
    if (!m) return;
    m.classList.add('show');
    m.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    // focus first input/button
    requestAnimationFrame(() => {
      const focusable = m.querySelector('button:not(.modal-close):not([data-close]), input, select, textarea, [href]');
      if (focusable) focusable.focus({ preventScroll: true });
    });
  }

  function closeModal(id) {
    const m = $(id);
    if (!m) return;
    m.classList.remove('show');
    m.setAttribute('aria-hidden', 'true');
    // if no other modals open, restore scroll
    if (!qsa('.modal.show').length) document.body.style.overflow = '';
  }

  function closeAllModals() {
    qsa('.modal.show').forEach(m => {
      m.classList.remove('show');
      m.setAttribute('aria-hidden', 'true');
    });
    document.body.style.overflow = '';
  }

  // ---------- API ----------
  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Accept': 'application/json', ...(options.headers || {}) },
      credentials: 'same-origin',
      ...options,
    });
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json().catch(() => ({})) : null;
    if (!res.ok) {
      const msg = (data && data.error) || `Error ${res.status}`;
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function uploadWithProgress(url, formData, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.withCredentials = true;
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && typeof onProgress === 'function') {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
      xhr.onload = () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText || '{}'); } catch (_) {}
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else reject(new Error(data.error || `Error ${xhr.status}`));
      };
      xhr.onerror = () => reject(new Error('Error de red al subir los archivos'));
      xhr.send(formData);
    });
  }

  // ---------- Auth ----------
  async function loadMe() {
    try {
      const data = await api('/api/me');
      state.isAdmin = !!data.authenticated;
      state.user = data.user || null;
    } catch (_) {
      state.isAdmin = false;
      state.user = null;
    }
    syncAuthUI();
  }

  function syncAuthUI() {
    const btnText = $('adminBtnText');
    const addBtn = $('addBtn');
    if (state.isAdmin) {
      btnText.textContent = 'Salir';
      addBtn.classList.remove('hidden');
    } else {
      btnText.textContent = 'Admin';
      addBtn.classList.add('hidden');
    }
  }

  async function handleAdminButton() {
    if (state.isAdmin) {
      try {
        await api('/api/logout', { method: 'POST' });
        state.isAdmin = false;
        state.user = null;
        syncAuthUI();
        showToast('Sesión cerrada', 'success');
        // Refresh detail modal if open so admin controls hide
        if (state.currentDetail) openDetail(state.currentDetail.id);
      } catch (e) {
        showToast(e.message, 'error');
      }
    } else {
      $('loginError').textContent = '';
      $('loginForm').reset();
      openModal('loginModal');
    }
  }

  // ---------- Data ----------
  async function loadMedia() {
    try {
      const params = new URLSearchParams();
      if (state.filter !== 'all') params.set('type', state.filter);
      if (state.query) params.set('q', state.query);
      const url = '/api/media' + (params.toString() ? '?' + params.toString() : '');
      state.items = await api(url);
      renderGrid();
    } catch (e) {
      console.error(e);
      showToast('No se pudo cargar la colección: ' + e.message, 'error');
      renderGrid();
    }
  }

  function renderGrid() {
    const grid = $('grid');
    const empty = $('emptyState');
    const count = $('countLabel');
    const n = state.items.length;
    count.textContent = n === 1 ? '1 elemento' : `${n} elementos`;

    if (!n) {
      grid.innerHTML = '';
      empty.classList.remove('hidden');
      $('emptyMsg').textContent = state.isAdmin
        ? 'Pulsa "Agregar" para subir tu primera película, serie o libro.'
        : 'Cuando el administrador agregue contenido, aparecerá aquí.';
      return;
    }

    empty.classList.add('hidden');
    grid.innerHTML = state.items.map(item => cardHTML(item)).join('');
  }

  function coverFallbackHTML(item) {
    const icon = iconForType(item.type);
    return `
      <div class="card-cover-fallback">
        <div class="fallback-icon">${icon}</div>
        <div class="fallback-title">${escapeHtml(item.title)}</div>
        <div class="fallback-type">${escapeHtml(typeLabel(item.type))}</div>
      </div>`;
  }

  function iconForType(type) {
    if (type === 'movie') return '<svg width="34" height="34" viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" stroke-width="1.3"/><path d="M8 9L14 12L8 15V9Z" fill="currentColor"/></svg>';
    if (type === 'series') return '<svg width="34" height="34" viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="18" height="12" rx="2" stroke="currentColor" stroke-width="1.3"/><path d="M8 20H16" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
    return '<svg width="34" height="34" viewBox="0 0 24 24" fill="none"><path d="M6 4.5H18V19.5H7C6.44772 19.5 6 19.0523 6 18.5V4.5Z" stroke="currentColor" stroke-width="1.3"/><path d="M6 16.5H18" stroke="currentColor" stroke-width="1.3"/></svg>';
  }

  function cardHTML(item) {
    const metaParts = [item.year, item.genre].filter(Boolean);
    const meta = metaParts.length ? escapeHtml(metaParts.join(' · ')) : '&nbsp;';
    const desc = item.description ? escapeHtml(item.description) : 'Sin descripción.';
    const cover = item.cover_url
      ? `<img src="${escapeHtml(item.cover_url)}" alt="Portada de ${escapeHtml(item.title)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';">
         <div class="card-cover-fallback" style="display:none">
           <div class="fallback-icon">${iconForType(item.type)}</div>
           <div class="fallback-title">${escapeHtml(item.title)}</div>
           <div class="fallback-type">${escapeHtml(typeLabel(item.type))}</div>
         </div>`
      : coverFallbackHTML(item);

    return `
      <article class="card" data-id="${item.id}" tabindex="0" role="button" aria-label="Ver ${escapeHtml(item.title)}">
        <div class="card-cover">
          <span class="card-badge ${badgeClass(item.type)}">${escapeHtml(typeLabel(item.type))}</span>
          ${cover}
        </div>
        <div class="card-body">
          <p class="card-meta">${meta}</p>
          <h3 class="card-title">${escapeHtml(item.title)}</h3>
          <p class="card-desc">${desc}</p>
        </div>
      </article>`;
  }

  // ---------- Detail ----------
  async function openDetail(id) {
    try {
      const item = await api(`/api/media/${id}`);
      state.currentDetail = item;
      renderDetail(item);
      openModal('detailModal');
    } catch (e) {
      showToast('No se pudo abrir el elemento: ' + e.message, 'error');
    }
  }

  function renderDetail(item) {
    const container = $('detailContent');
    const metaParts = [];
    if (item.year) metaParts.push(`<span>${escapeHtml(item.year)}</span>`);
    if (item.genre) metaParts.push(`<span>${escapeHtml(item.genre)}</span>`);
    if (item.type === 'series') metaParts.push(`<span>${(item.episodes || []).length} capítulo(s)</span>`);
    const metaHTML = metaParts.join('<span class="dot"></span>');

    const poster = item.cover_url
      ? `<img src="${escapeHtml(item.cover_url)}" alt="Portada de ${escapeHtml(item.title)}" onerror="this.parentNode.innerHTML='<div class=\\'detail-poster-fallback\\'><div class=\\'fallback-title\\'>${escapeHtml(item.title).replace(/'/g, "\\'")}</div></div>'">`
      : `<div class="detail-poster-fallback">
           <div class="fallback-icon" style="color:#8a7a68">${iconForType(item.type)}</div>
           <div class="fallback-title">${escapeHtml(item.title)}</div>
         </div>`;

    const desc = item.description
      ? `<p class="detail-desc">${escapeHtml(item.description)}</p>`
      : `<p class="detail-desc muted">Sin descripción.</p>`;

    // Action buttons
    let actions = '';
    if (item.type === 'movie' && item.files && item.files[0]) {
      actions += `<button class="btn btn-primary" id="playMovieBtn" data-url="${escapeHtml(item.files[0].url)}" data-title="${escapeHtml(item.title)}">Reproducir</button>`;
      actions += `<a class="btn btn-ghost" href="${escapeHtml(item.files[0].url)}" download>Descargar</a>`;
    } else if (item.type === 'book' && item.files && item.files[0]) {
      actions += `<a class="btn btn-primary" href="${escapeHtml(item.files[0].url)}" target="_blank" rel="noopener">Abrir PDF</a>`;
      actions += `<a class="btn btn-ghost" href="${escapeHtml(item.files[0].url)}" download>Descargar</a>`;
    } else if (item.type === 'series') {
      if ((item.episodes || []).length) {
        actions += `<button class="btn btn-primary" id="playFirstEpBtn">Reproducir desde el inicio</button>`;
      }
      if (state.isAdmin) {
        actions += `<button class="btn btn-ghost" id="addMoreEpisodesBtn" data-id="${item.id}">Agregar capítulos</button>`;
      }
    }
    if (state.isAdmin) {
      actions += `<button class="btn btn-ghost" id="deleteMediaBtn" data-id="${item.id}" data-title="${escapeHtml(item.title)}" style="margin-left:auto; color:#e6a0a0; border-color:#5a3333;">Eliminar</button>`;
    }

    // Episodes / player / book sections
    let extra = '';
    if (item.type === 'series') {
      extra += `
        <div class="detail-section">
          <div class="detail-section-title">
            <span>Capítulos</span>
            <span style="color:#7e7973; font-weight:500; letter-spacing:0;">${(item.episodes || []).length} en total</span>
          </div>
          <div class="episode-list" id="episodeList">
            ${(item.episodes || []).length ? (item.episodes || []).map((ep, idx) => episodeHTML(ep, idx)).join('') : '<p style="color:#7e7973; font-size:14px; padding:10px 0;">No hay capítulos todavía.</p>'}
          </div>
          <div id="seriesPlayerWrap" class="player-wrap hidden" style="margin-top:20px;">
            <video id="seriesPlayer" controls preload="metadata"></video>
            <div class="player-label">Reproduciendo: <strong id="seriesPlayerLabel">—</strong></div>
          </div>
        </div>`;
    } else if (item.type === 'movie') {
      extra += `
        <div id="moviePlayerWrap" class="player-wrap hidden">
          <video id="moviePlayer" controls preload="metadata"></video>
          <div class="player-label">Reproduciendo: <strong id="moviePlayerLabel">${escapeHtml(item.title)}</strong></div>
        </div>`;
    } else if (item.type === 'book' && item.files && item.files[0]) {
      extra += `
        <div class="detail-section">
          <div class="detail-section-title"><span>Lectura</span></div>
          <iframe class="book-frame" src="${escapeHtml(item.files[0].url)}" title="Vista previa del libro"></iframe>
        </div>`;
    }

    container.innerHTML = `
      <div class="detail-poster">${poster}</div>
      <div class="detail-body">
        <p class="detail-type">${escapeHtml(typeLabel(item.type))}</p>
        <h2 id="detailTitle" class="detail-title">${escapeHtml(item.title)}</h2>
        ${metaHTML ? `<div class="detail-meta">${metaHTML}</div>` : ''}
        ${desc}
        ${actions ? `<div class="detail-actions">${actions}</div>` : ''}
        ${extra}
      </div>`;
  }

  function episodeHTML(ep, idx) {
    const num = ep.episode_number || (idx + 1);
    return `
      <div class="episode-item" data-ep-id="${ep.id}" data-url="${escapeHtml(ep.url)}" data-title="${escapeHtml(ep.title)}" data-num="${num}">
        <span class="ep-num">${String(num).padStart(2, '0')}</span>
        <span class="ep-title" title="${escapeHtml(ep.title)}">${escapeHtml(ep.title)}</span>
        <button class="ep-play" data-action="play-ep" data-url="${escapeHtml(ep.url)}" data-title="${escapeHtml(ep.title)}" data-num="${num}">Reproducir</button>
        ${state.isAdmin ? `<button class="icon-btn" data-action="delete-ep" data-ep-id="${ep.id}" aria-label="Eliminar capítulo" title="Eliminar capítulo">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M6 7L7 19H17L18 7M9 7V5H15V7M5 7H19" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
        </button>` : ''}
      </div>`;
  }

  // ---------- Detail interactions ----------
  function playEpisode(url, title, num) {
    const wrap = $('seriesPlayerWrap');
    const player = $('seriesPlayer');
    const label = $('seriesPlayerLabel');
    if (!wrap || !player) return;
    wrap.classList.remove('hidden');
    player.src = url;
    player.play().catch(() => { /* autoplay may be blocked; user can press play */ });
    label.textContent = `Capítulo ${num}: ${title}`;
    // highlight active
    qsa('.episode-item', $('episodeList')).forEach(el => {
      el.classList.toggle('playing', el.getAttribute('data-url') === url && el.getAttribute('data-num') === String(num));
    });
    wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function playMovie(url, title) {
    const wrap = $('moviePlayerWrap');
    const player = $('moviePlayer');
    const label = $('moviePlayerLabel');
    if (!wrap || !player) return;
    wrap.classList.remove('hidden');
    player.src = url;
    player.play().catch(() => {});
    label.textContent = title;
    wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ---------- Admin: create media ----------
  function resetAddForm() {
    $('addForm').reset();
    $('addError').textContent = '';
    $('episodesPreview').innerHTML = '';
    $('uploadProgressWrap').classList.add('hidden');
    $('uploadProgressBar').style.width = '0%';
    $('uploadProgressPct').textContent = '0%';
    $('uploadProgressText').textContent = 'Subiendo...';
    $('addSubmitBtn').disabled = false;
    syncAddTypeFields();
  }

  function syncAddTypeFields() {
    const type = $('addType').value;
    $('movieFileField').classList.toggle('hidden', type !== 'movie');
    $('seriesFileField').classList.toggle('hidden', type !== 'series');
    $('bookFileField').classList.toggle('hidden', type !== 'book');
  }

  function renderEpisodesPreview(inputEl, containerEl) {
    const files = Array.from(inputEl.files || []).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    if (!files.length) { containerEl.innerHTML = ''; return; }
    containerEl.innerHTML = files.map((f, i) =>
      `<div class="ep-preview-item"><span>${String(i + 1).padStart(2, '0')}</span>${escapeHtml(f.name)}</div>`
    ).join('');
  }

  async function handleAddSubmit(e) {
    e.preventDefault();
    const form = $('addForm');
    const errorEl = $('addError');
    errorEl.textContent = '';

    const fd = new FormData(form);
    const type = fd.get('type');
    const title = String(fd.get('title') || '').trim();
    if (!title) { errorEl.textContent = 'El título es obligatorio.'; return; }

    // Validate required file by type
    if (type === 'movie') {
      const f = $('movieFileInput').files[0];
      if (!f) { errorEl.textContent = 'Selecciona un archivo .mp4 para la película.'; return; }
    } else if (type === 'series') {
      const files = $('episodesInput').files;
      if (!files || !files.length) { errorEl.textContent = 'Selecciona al menos un capítulo (.mp4).'; return; }
    } else if (type === 'book') {
      const f = $('bookFileInput').files[0];
      if (!f) { errorEl.textContent = 'Selecciona un archivo .pdf para el libro.'; return; }
    }

    // Clean irrelevant file fields so we don't upload extra stuff
    if (type !== 'movie') fd.delete('mediaFile');
    if (type !== 'series') fd.delete('episodes');
    if (type !== 'book') fd.delete('bookFile');

    const submitBtn = $('addSubmitBtn');
    submitBtn.disabled = true;
    const progressWrap = $('uploadProgressWrap');
    const progressBar = $('uploadProgressBar');
    const progressPct = $('uploadProgressPct');
    const progressText = $('uploadProgressText');
    progressWrap.classList.remove('hidden');
    progressBar.style.width = '0%';
    progressPct.textContent = '0%';
    progressText.textContent = 'Subiendo archivos...';

    try {
      await uploadWithProgress('/api/media', fd, (pct) => {
        progressBar.style.width = pct + '%';
        progressPct.textContent = pct + '%';
        if (pct >= 100) progressText.textContent = 'Procesando en el servidor...';
      });
      progressText.textContent = 'Completado';
      showToast('Contenido agregado a la colección', 'success');
      closeModal('addModal');
      resetAddForm();
      await loadMedia();
    } catch (err) {
      errorEl.textContent = err.message || 'Error al subir el contenido.';
      progressText.textContent = 'Error en la subida';
    } finally {
      submitBtn.disabled = false;
    }
  }

  // ---------- Admin: add episodes ----------
  function openAddEpisodesModal(seriesId) {
    $('addEpisodesForm').reset();
    $('addEpisodesError').textContent = '';
    $('moreEpisodesPreview').innerHTML = '';
    $('moreUploadProgressWrap').classList.add('hidden');
    $('moreUploadProgressBar').style.width = '0%';
    $('moreUploadProgressPct').textContent = '0%';
    $('addEpisodesSubmitBtn').disabled = false;
    $('addEpisodesSeriesId').value = seriesId;
    openModal('addEpisodesModal');
  }

  async function handleAddEpisodesSubmit(e) {
    e.preventDefault();
    const seriesId = $('addEpisodesSeriesId').value;
    const files = $('moreEpisodesInput').files;
    const errorEl = $('addEpisodesError');
    errorEl.textContent = '';
    if (!files || !files.length) { errorEl.textContent = 'Selecciona al menos un capítulo.'; return; }

    const fd = new FormData();
    Array.from(files).forEach(f => fd.append('episodes', f));

    const btn = $('addEpisodesSubmitBtn');
    btn.disabled = true;
    const wrap = $('moreUploadProgressWrap');
    const bar = $('moreUploadProgressBar');
    const pct = $('moreUploadProgressPct');
    const text = $('moreUploadProgressText');
    wrap.classList.remove('hidden');
    bar.style.width = '0%';
    pct.textContent = '0%';
    text.textContent = 'Subiendo capítulos...';

    try {
      await uploadWithProgress(`/api/media/${seriesId}/episodes`, fd, (p) => {
        bar.style.width = p + '%';
        pct.textContent = p + '%';
        if (p >= 100) text.textContent = 'Procesando...';
      });
      showToast('Capítulos agregados', 'success');
      closeModal('addEpisodesModal');
      // Refresh detail view
      await openDetail(seriesId);
    } catch (err) {
      errorEl.textContent = err.message || 'Error al subir capítulos.';
      text.textContent = 'Error en la subida';
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Admin: delete ----------
  function confirmAction(message, onOk) {
    $('confirmMsg').textContent = message;
    state.confirmAction = onOk;
    openModal('confirmModal');
  }

  async function deleteMedia(id, title) {
    confirmAction(`Se eliminará "${title}" y todos sus archivos asociados. Esta acción no se puede deshacer.`, async () => {
      try {
        await api(`/api/media/${id}`, { method: 'DELETE' });
        showToast('Elemento eliminado', 'success');
        closeModal('confirmModal');
        closeModal('detailModal');
        state.currentDetail = null;
        await loadMedia();
      } catch (e) {
        showToast(e.message, 'error');
      }
    });
  }

  async function deleteEpisode(epId) {
    confirmAction('Se eliminará este capítulo y su archivo. Esta acción no se puede deshacer.', async () => {
      try {
        await api(`/api/episodes/${epId}`, { method: 'DELETE' });
        showToast('Capítulo eliminado', 'success');
        closeModal('confirmModal');
        if (state.currentDetail) await openDetail(state.currentDetail.id);
      } catch (e) {
        showToast(e.message, 'error');
      }
    });
  }

  // ---------- Events ----------
  function bindEvents() {
    // Brand home
    $('brandHome').addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      state.filter = 'all';
      state.query = '';
      $('searchInput').value = '';
      syncFilterButtons();
      loadMedia();
    });
    $('brandHome').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('brandHome').click(); }
    });

    // Search
    let searchTimer = null;
    $('searchInput').addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.query = e.target.value.trim();
        loadMedia();
      }, 250);
    });

    // Filters
    qsa('.filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-filter') || 'all';
        syncFilterButtons();
        loadMedia();
      });
    });

    // Admin button
    $('adminBtn').addEventListener('click', handleAdminButton);

    // Add button
    $('addBtn').addEventListener('click', () => {
      resetAddForm();
      openModal('addModal');
    });

    // Login
    $('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('loginError');
      err.textContent = '';
      const fd = new FormData(e.target);
      const username = String(fd.get('username') || '').trim();
      const password = String(fd.get('password') || '');
      if (!username || !password) { err.textContent = 'Completa usuario y contraseña.'; return; }
      try {
        await api('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        state.isAdmin = true;
        state.user = { username };
        syncAuthUI();
        closeModal('loginModal');
        showToast('Sesión iniciada como administrador', 'success');
        if (state.currentDetail) openDetail(state.currentDetail.id);
      } catch (e2) {
        err.textContent = e2.message || 'No se pudo iniciar sesión.';
      }
    });

    // Add form
    $('addType').addEventListener('change', syncAddTypeFields);
    $('episodesInput').addEventListener('change', (e) => renderEpisodesPreview(e.target, $('episodesPreview')));
    $('moreEpisodesInput').addEventListener('change', (e) => renderEpisodesPreview(e.target, $('moreEpisodesPreview')));
    $('addForm').addEventListener('submit', handleAddSubmit);
    $('addEpisodesForm').addEventListener('submit', handleAddEpisodesSubmit);

    // Grid click (delegation)
    $('grid').addEventListener('click', (e) => {
      const card = e.target.closest('.card[data-id]');
      if (card) openDetail(card.getAttribute('data-id'));
    });
    $('grid').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const card = e.target.closest('.card[data-id]');
        if (card) { e.preventDefault(); openDetail(card.getAttribute('data-id')); }
      }
    });

    // Detail modal actions (delegation)
    $('detailContent').addEventListener('click', (e) => {
      const playMovie = e.target.closest('#playMovieBtn');
      if (playMovie) {
        playMovie(playMovie.getAttribute('data-url'), playMovie.getAttribute('data-title'));
        return;
      }
      const playFirst = e.target.closest('#playFirstEpBtn');
      if (playFirst && state.currentDetail && state.currentDetail.episodes && state.currentDetail.episodes.length) {
        const ep = state.currentDetail.episodes[0];
        playEpisode(ep.url, ep.title, ep.episode_number || 1);
        return;
      }
      const addMore = e.target.closest('#addMoreEpisodesBtn');
      if (addMore) {
        openAddEpisodesModal(addMore.getAttribute('data-id'));
        return;
      }
      const delMedia = e.target.closest('#deleteMediaBtn');
      if (delMedia) {
        deleteMedia(delMedia.getAttribute('data-id'), delMedia.getAttribute('data-title'));
        return;
      }
      const playEp = e.target.closest('[data-action="play-ep"]');
      if (playEp) {
        playEpisode(playEp.getAttribute('data-url'), playEp.getAttribute('data-title'), playEp.getAttribute('data-num'));
        return;
      }
      const delEp = e.target.closest('[data-action="delete-ep"]');
      if (delEp) {
        deleteEpisode(delEp.getAttribute('data-ep-id'));
        return;
      }
    });

    // Modal close handlers
    document.addEventListener('click', (e) => {
      const closeTarget = e.target.closest('[data-close]');
      if (closeTarget) {
        const id = closeTarget.getAttribute('data-close');
        if (id) closeModal(id);
      }
    });

    // Confirm modal
    $('confirmOkBtn').addEventListener('click', async () => {
      if (typeof state.confirmAction === 'function') {
        const fn = state.confirmAction;
        state.confirmAction = null;
        await fn();
      }
    });

    // Escape closes topmost modal
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const open = qsa('.modal.show');
        const last = open[open.length - 1];
        if (last) closeModal(last.id);
      }
    });
  }

  function syncFilterButtons() {
    qsa('.filter-btn').forEach(btn => {
      const active = btn.getAttribute('data-filter') === state.filter;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  // ---------- Init ----------
  async function init() {
    bindEvents();
    syncFilterButtons();
    await loadMe();
    await loadMedia();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
