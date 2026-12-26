/**
 * MediaVault - Frontend (Supabase)
 * Base de datos y almacenamiento reales en Supabase (no usa tu PC).
 */
(() => {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const SUPABASE_URL = (CFG.SUPABASE_URL || '').trim();
  const SUPABASE_ANON_KEY = (CFG.SUPABASE_ANON_KEY || '').trim();
  const ADMIN_EMAIL = (CFG.ADMIN_EMAIL || 'admin@mediavault.local').trim();

  const state = {
    items: [],
    filter: 'all',
    query: '',
    isAdmin: false,
    user: null,
    currentDetail: null,
    confirmAction: null,
    sb: null,
    configOk: false,
  };

  // ---------- Helpers ----------
  const $ = (id) => document.getElementById(id);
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
    showToast._timer = setTimeout(() => { t.classList.remove('show'); }, 3400);
  }

  function openModal(id) {
    const m = $(id);
    if (!m) return;
    m.classList.add('show');
    m.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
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
    if (!qsa('.modal.show').length) document.body.style.overflow = '';
  }

  function isConfigured() {
    return SUPABASE_URL && SUPABASE_ANON_KEY &&
      !SUPABASE_URL.includes('TU-PROYECTO') &&
      !SUPABASE_ANON_KEY.includes('TU_SUPABASE');
  }

  function requireConfig() {
    if (!state.configOk) {
      showToast('Primero configura Supabase en config.js (ver README).', 'error');
      return false;
    }
    return true;
  }

  function safeFileName(name) {
    const ext = (name.includes('.') ? '.' + name.split('.').pop() : '').toLowerCase();
    const base = name
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'file';
    const rand = Math.random().toString(36).slice(2, 8);
    return `${Date.now()}-${rand}-${base}${ext}`;
  }

  function publicUrl(bucket, path) {
    if (!path) return '';
    if (/^https?:\/\//i.test(path)) return path; // compat
    const { data } = state.sb.storage.from(bucket).getPublicUrl(path);
    return data.publicUrl;
  }

  function coverUrl(coverPath) {
    return publicUrl('covers', coverPath);
  }
  function mediaUrl(filePath) {
    return publicUrl('media-files', filePath);
  }

  function errMsg(err, fallback) {
    if (!err) return fallback;
    return err.message || err.error_description || err.error || fallback;
  }

  // ---------- Supabase ----------
  function initSupabase() {
    state.configOk = isConfigured();
    const banner = $('configBanner');
    if (!state.configOk) {
      banner.classList.remove('hidden');
      return;
    }
    banner.classList.add('hidden');
    state.sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
  }

  async function loadSession() {
    if (!state.sb) { syncAuthUI(); return; }
    try {
      const { data } = await state.sb.auth.getSession();
      state.user = data.session ? data.session.user : null;
      state.isAdmin = !!state.user;
    } catch (_) {
      state.user = null;
      state.isAdmin = false;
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
      btnText.textContent = 'Entrar';
      addBtn.classList.add('hidden');
    }
  }

  async function handleAdminButton() {
    if (state.isAdmin) {
      try {
        await state.sb.auth.signOut();
        state.isAdmin = false;
        state.user = null;
        syncAuthUI();
        showToast('Sesión cerrada', 'success');
        if (state.currentDetail) await openDetail(state.currentDetail.id);
        await loadMedia();
      } catch (e) {
        showToast(errMsg(e, 'No se pudo cerrar sesión'), 'error');
      }
    } else {
      if (!requireConfig()) return;
      $('loginError').textContent = '';
      $('loginForm').reset();
      openModal('loginModal');
    }
  }

  async function handleLogin(e) {
    e.preventDefault();
    const err = $('loginError');
    err.textContent = '';
    if (!requireConfig()) { err.textContent = 'Configura Supabase primero.'; return; }

    const fd = new FormData(e.target);
    let username = String(fd.get('username') || '').trim();
    const password = String(fd.get('password') || '');
    if (!username || !password) { err.textContent = 'Completa usuario y contraseña.'; return; }

    // Allow "admin" as the username by mapping to the configured admin email.
    const email = (username.toLowerCase() === 'admin') ? ADMIN_EMAIL : username;

    const { data, error } = await state.sb.auth.signInWithPassword({ email, password });
    if (error) {
      err.textContent = 'Usuario o contraseña incorrectos.';
      return;
    }
    state.user = data.user;
    state.isAdmin = true;
    syncAuthUI();
    closeModal('loginModal');
    showToast('Sesión iniciada como administrador', 'success');
    if (state.currentDetail) await openDetail(state.currentDetail.id);
    await loadMedia();
  }

  // ---------- Data ----------
  async function loadMedia() {
    if (!state.sb) { state.items = []; renderGrid(); return; }
    try {
      let query = state.sb
        .from('media')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });

      if (state.filter !== 'all') query = query.eq('type', state.filter);
      if (state.query) {
        const q = state.query.replace(/[%_,]/g, ' ').trim();
        if (q) {
          // search across title/description/genre
          query = query.or(`title.ilike.%${q}%,description.ilike.%${q}%,genre.ilike.%${q}%`);
        }
      }

      const { data, error } = await query;
      if (error) throw error;
      state.items = (data || []).map(row => ({
        ...row,
        cover_url: row.cover_path ? coverUrl(row.cover_path) : ''
      }));
      renderGrid();
    } catch (e) {
      console.error(e);
      showToast('No se pudo cargar la colección: ' + errMsg(e, 'error'), 'error');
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
    if (!state.sb) return;
    try {
      const { data: item, error } = await state.sb.from('media').select('*').eq('id', id).single();
      if (error) throw error;

      const [epRes, fileRes] = await Promise.all([
        state.sb.from('episodes').select('*').eq('media_id', id).order('episode_number', { ascending: true }).order('created_at', { ascending: true }),
        state.sb.from('files').select('*').eq('media_id', id).order('created_at', { ascending: true })
      ]);
      if (epRes.error) throw epRes.error;
      if (fileRes.error) throw fileRes.error;

      const detail = {
        ...item,
        cover_url: item.cover_path ? coverUrl(item.cover_path) : '',
        episodes: (epRes.data || []).map(ep => ({ ...ep, url: mediaUrl(ep.file_path) })),
        files: (fileRes.data || []).map(f => ({ ...f, url: mediaUrl(f.file_path) }))
      };
      state.currentDetail = detail;
      renderDetail(detail);
      openModal('detailModal');
    } catch (e) {
      showToast('No se pudo abrir el elemento: ' + errMsg(e, 'error'), 'error');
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

    let actions = '';
    if (item.type === 'movie' && item.files && item.files[0]) {
      actions += `<button class="btn btn-primary" id="playMovieBtn" data-url="${escapeHtml(item.files[0].url)}" data-title="${escapeHtml(item.title)}">Reproducir</button>`;
      actions += `<a class="btn btn-ghost" href="${escapeHtml(item.files[0].url)}" target="_blank" rel="noopener">Abrir / Descargar</a>`;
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
    player.play().catch(() => { /* autoplay may be blocked */ });
    label.textContent = `Capítulo ${num}: ${title}`;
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

  // ---------- Upload helpers ----------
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

  function setProgress(prefix, pct, text) {
    const bar = $(prefix + 'Bar');
    const pctEl = $(prefix + 'Pct');
    const textEl = $(prefix + 'Text');
    if (bar) bar.style.width = pct + '%';
    if (pctEl) pctEl.textContent = pct + '%';
    if (textEl && text) textEl.textContent = text;
  }

  async function uploadFile(bucket, path, file) {
    const { error } = await state.sb.storage.from(bucket).upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || undefined
    });
    if (error) throw error;
    return path;
  }

  // ---------- Admin: create media ----------
  async function handleAddSubmit(e) {
    e.preventDefault();
    const errorEl = $('addError');
    errorEl.textContent = '';
    if (!requireConfig()) { errorEl.textContent = 'Configura Supabase primero.'; return; }
    if (!state.isAdmin) { errorEl.textContent = 'Debes iniciar sesión como administrador.'; return; }

    const form = $('addForm');
    const fd = new FormData(form);
    const type = String(fd.get('type') || '').trim();
    const title = String(fd.get('title') || '').trim();
    const description = String(fd.get('description') || '').trim();
    const year = String(fd.get('year') || '').trim();
    const genre = String(fd.get('genre') || '').trim();
    const coverFile = $('coverInput').files[0] || null;
    const movieFile = $('movieFileInput').files[0] || null;
    const bookFile = $('bookFileInput').files[0] || null;
    const episodeFiles = Array.from($('episodesInput').files || [])
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

    if (!title) { errorEl.textContent = 'El título es obligatorio.'; return; }
    if (!['movie', 'series', 'book'].includes(type)) { errorEl.textContent = 'Tipo inválido.'; return; }
    if (type === 'movie' && !movieFile) { errorEl.textContent = 'Selecciona un archivo .mp4 para la película.'; return; }
    if (type === 'book' && !bookFile) { errorEl.textContent = 'Selecciona un archivo .pdf para el libro.'; return; }
    if (type === 'series' && episodeFiles.length === 0) { errorEl.textContent = 'Selecciona al menos un capítulo (.mp4).'; return; }

    const submitBtn = $('addSubmitBtn');
    submitBtn.disabled = true;
    $('uploadProgressWrap').classList.remove('hidden');
    setProgress('uploadProgress', 0, 'Preparando subida...');

    const uploadedPaths = []; // for cleanup on failure {bucket, path}
    try {
      // 1) Upload cover (optional)
      let coverPath = '';
      if (coverFile) {
        setProgress('uploadProgress', 5, 'Subiendo portada...');
        coverPath = `covers/${safeFileName(coverFile.name)}`;
        await uploadFile('covers', coverPath, coverFile);
        uploadedPaths.push({ bucket: 'covers', path: coverPath });
      }

      // 2) Insert media row
      setProgress('uploadProgress', 15, 'Guardando información...');
      const { data: mediaRow, error: mediaErr } = await state.sb
        .from('media')
        .insert({ type, title, description, year, genre, cover_path: coverPath })
        .select()
        .single();
      if (mediaErr) throw mediaErr;
      const mediaId = mediaRow.id;

      // 3) Upload main file or episodes
      if (type === 'movie') {
        setProgress('uploadProgress', 25, 'Subiendo película...');
        const path = `movies/${mediaId}/${safeFileName(movieFile.name)}`;
        await uploadFile('media-files', path, movieFile);
        uploadedPaths.push({ bucket: 'media-files', path });
        setProgress('uploadProgress', 90, 'Guardando registro...');
        const { error: fErr } = await state.sb.from('files').insert({
          media_id: mediaId, file_path: path, original_name: movieFile.name, kind: 'main'
        });
        if (fErr) throw fErr;
      } else if (type === 'book') {
        setProgress('uploadProgress', 25, 'Subiendo libro...');
        const path = `books/${mediaId}/${safeFileName(bookFile.name)}`;
        await uploadFile('media-files', path, bookFile);
        uploadedPaths.push({ bucket: 'media-files', path });
        setProgress('uploadProgress', 90, 'Guardando registro...');
        const { error: fErr } = await state.sb.from('files').insert({
          media_id: mediaId, file_path: path, original_name: bookFile.name, kind: 'main'
        });
        if (fErr) throw fErr;
      } else if (type === 'series') {
        const total = episodeFiles.length;
        for (let i = 0; i < total; i++) {
          const file = episodeFiles[i];
          const pct = 20 + Math.round(((i) / total) * 70);
          setProgress('uploadProgress', pct, `Subiendo capítulo ${i + 1} de ${total}...`);
          const path = `series/${mediaId}/${safeFileName(file.name)}`;
          await uploadFile('media-files', path, file);
          uploadedPaths.push({ bucket: 'media-files', path });
          const epTitle = file.name.replace(/\.[^.]+$/, '');
          const { error: epErr } = await state.sb.from('episodes').insert({
            media_id: mediaId,
            title: epTitle,
            file_path: path,
            episode_number: i + 1
          });
          if (epErr) throw epErr;
        }
      }

      setProgress('uploadProgress', 100, 'Completado');
      showToast('Contenido agregado a la colección', 'success');
      closeModal('addModal');
      resetAddForm();
      await loadMedia();
    } catch (err) {
      console.error(err);
      errorEl.textContent = errMsg(err, 'Error al subir el contenido.');
      setProgress('uploadProgress', 0, 'Error en la subida');
      // Note: if media row was created but a later step failed, we leave it (user can delete it).
      // Uploaded orphan files are harmless in storage; a full rollback would need service role.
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
    setProgress('moreUploadProgress', 0, 'Subiendo...');
    $('addEpisodesSubmitBtn').disabled = false;
    $('addEpisodesSeriesId').value = seriesId;
    openModal('addEpisodesModal');
  }

  async function handleAddEpisodesSubmit(e) {
    e.preventDefault();
    const errorEl = $('addEpisodesError');
    errorEl.textContent = '';
    if (!requireConfig()) { errorEl.textContent = 'Configura Supabase primero.'; return; }
    if (!state.isAdmin) { errorEl.textContent = 'Debes iniciar sesión como administrador.'; return; }

    const seriesId = $('addEpisodesSeriesId').value;
    const files = Array.from($('moreEpisodesInput').files || [])
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    if (!files.length) { errorEl.textContent = 'Selecciona al menos un capítulo.'; return; }

    const btn = $('addEpisodesSubmitBtn');
    btn.disabled = true;
    $('moreUploadProgressWrap').classList.remove('hidden');
    setProgress('moreUploadProgress', 0, 'Preparando...');

    try {
      // get current max episode number
      const { data: maxRows, error: maxErr } = await state.sb
        .from('episodes')
        .select('episode_number')
        .eq('media_id', seriesId)
        .order('episode_number', { ascending: false })
        .limit(1);
      if (maxErr) throw maxErr;
      let nextNum = (maxRows && maxRows[0] && maxRows[0].episode_number ? maxRows[0].episode_number : 0) + 1;

      const total = files.length;
      for (let i = 0; i < total; i++) {
        const file = files[i];
        const pct = Math.round((i / total) * 100);
        setProgress('moreUploadProgress', pct, `Subiendo capítulo ${i + 1} de ${total}...`);
        const path = `series/${seriesId}/${safeFileName(file.name)}`;
        await uploadFile('media-files', path, file);
        const epTitle = file.name.replace(/\.[^.]+$/, '');
        const { error: epErr } = await state.sb.from('episodes').insert({
          media_id: seriesId,
          title: epTitle,
          file_path: path,
          episode_number: nextNum++
        });
        if (epErr) throw epErr;
      }

      setProgress('moreUploadProgress', 100, 'Completado');
      showToast('Capítulos agregados', 'success');
      closeModal('addEpisodesModal');
      await openDetail(seriesId);
    } catch (err) {
      console.error(err);
      errorEl.textContent = errMsg(err, 'Error al subir capítulos.');
      setProgress('moreUploadProgress', 0, 'Error en la subida');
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
        // fetch related files/episodes to remove from storage
        const [epRes, fileRes, mediaRes] = await Promise.all([
          state.sb.from('episodes').select('file_path').eq('media_id', id),
          state.sb.from('files').select('file_path').eq('media_id', id),
          state.sb.from('media').select('cover_path').eq('id', id).single()
        ]);

        const mediaPaths = [
          ...((epRes.data || []).map(r => r.file_path)),
          ...((fileRes.data || []).map(r => r.file_path))
        ].filter(Boolean);
        const coverPath = mediaRes.data ? mediaRes.data.cover_path : '';

        // delete db rows (episodes/files first for clarity; cascade also handles it)
        await state.sb.from('episodes').delete().eq('media_id', id);
        await state.sb.from('files').delete().eq('media_id', id);
        const { error: delErr } = await state.sb.from('media').delete().eq('id', id);
        if (delErr) throw delErr;

        // delete storage objects (best effort)
        if (mediaPaths.length) {
          await state.sb.storage.from('media-files').remove(mediaPaths);
        }
        if (coverPath) {
          await state.sb.storage.from('covers').remove([coverPath]);
        }

        showToast('Elemento eliminado', 'success');
        closeModal('confirmModal');
        closeModal('detailModal');
        state.currentDetail = null;
        await loadMedia();
      } catch (e) {
        console.error(e);
        showToast(errMsg(e, 'Error al eliminar'), 'error');
      }
    });
  }

  async function deleteEpisode(epId) {
    confirmAction('Se eliminará este capítulo y su archivo. Esta acción no se puede deshacer.', async () => {
      try {
        const { data: ep, error: getErr } = await state.sb.from('episodes').select('*').eq('id', epId).single();
        if (getErr) throw getErr;
        const { error: delErr } = await state.sb.from('episodes').delete().eq('id', epId);
        if (delErr) throw delErr;
        if (ep && ep.file_path) {
          await state.sb.storage.from('media-files').remove([ep.file_path]);
        }
        showToast('Capítulo eliminado', 'success');
        closeModal('confirmModal');
        if (state.currentDetail) await openDetail(state.currentDetail.id);
      } catch (e) {
        console.error(e);
        showToast(errMsg(e, 'Error al eliminar capítulo'), 'error');
      }
    });
  }

  // ---------- Events ----------
  function bindEvents() {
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

    let searchTimer = null;
    $('searchInput').addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.query = e.target.value.trim();
        loadMedia();
      }, 250);
    });

    qsa('.filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-filter') || 'all';
        syncFilterButtons();
        loadMedia();
      });
    });

    $('adminBtn').addEventListener('click', handleAdminButton);

    $('addBtn').addEventListener('click', () => {
      if (!requireConfig() || !state.isAdmin) return;
      resetAddForm();
      openModal('addModal');
    });

    $('loginForm').addEventListener('submit', handleLogin);
    $('addType').addEventListener('change', syncAddTypeFields);
    $('episodesInput').addEventListener('change', (e) => renderEpisodesPreview(e.target, $('episodesPreview')));
    $('moreEpisodesInput').addEventListener('change', (e) => renderEpisodesPreview(e.target, $('moreEpisodesPreview')));
    $('addForm').addEventListener('submit', handleAddSubmit);
    $('addEpisodesForm').addEventListener('submit', handleAddEpisodesSubmit);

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

    $('detailContent').addEventListener('click', (e) => {
      const playMovieBtn = e.target.closest('#playMovieBtn');
      if (playMovieBtn) {
        playMovie(playMovieBtn.getAttribute('data-url'), playMovieBtn.getAttribute('data-title'));
        return;
      }
      const playFirst = e.target.closest('#playFirstEpBtn');
      if (playFirst && state.currentDetail && state.currentDetail.episodes && state.currentDetail.episodes.length) {
        const ep = state.currentDetail.episodes[0];
        playEpisode(ep.url, ep.title, ep.episode_number || 1);
        return;
      }
      const addMore = e.target.closest('#addMoreEpisodesBtn');
      if (addMore) { openAddEpisodesModal(addMore.getAttribute('data-id')); return; }
      const delMedia = e.target.closest('#deleteMediaBtn');
      if (delMedia) { deleteMedia(delMedia.getAttribute('data-id'), delMedia.getAttribute('data-title')); return; }
      const playEp = e.target.closest('[data-action="play-ep"]');
      if (playEp) { playEpisode(playEp.getAttribute('data-url'), playEp.getAttribute('data-title'), playEp.getAttribute('data-num')); return; }
      const delEp = e.target.closest('[data-action="delete-ep"]');
      if (delEp) { deleteEpisode(delEp.getAttribute('data-ep-id')); return; }
    });

    document.addEventListener('click', (e) => {
      const closeTarget = e.target.closest('[data-close]');
      if (closeTarget) {
        const id = closeTarget.getAttribute('data-close');
        if (id) closeModal(id);
      }
    });

    $('confirmOkBtn').addEventListener('click', async () => {
      if (typeof state.confirmAction === 'function') {
        const fn = state.confirmAction;
        state.confirmAction = null;
        await fn();
      }
    });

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

  async function init() {
    bindEvents();
    syncFilterButtons();
    initSupabase();
    await loadSession();
    await loadMedia();

    // keep session in sync
    if (state.sb) {
      state.sb.auth.onAuthStateChange((_event, session) => {
        state.user = session ? session.user : null;
        state.isAdmin = !!state.user;
        syncAuthUI();
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
