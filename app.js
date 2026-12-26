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
    if (id === 'quickModal' && quick.busy) { showToast('Espera a que termine la subida.'); return; }
    if (id === 'detailModal') {
      if (window.MediaViewer) window.MediaViewer.destroy();
      state.currentDetail = null;
    }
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
    document.body.classList.toggle('is-admin', state.isAdmin);
    $('quickBtn').classList.toggle('hidden', !state.isAdmin);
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
  let loadSeq = 0; // descarta respuestas viejas de búsquedas/filtros
  async function loadMedia() {
    const seq = ++loadSeq;
    if (!state.sb) { state.items = []; renderGrid(); return; }
    try {
      let query = state.sb
        .from('media')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });

      if (state.filter !== 'all') query = query.eq('type', state.filter);
      if (state.query) {
        const q = state.query.replace(/[%_,()"\\*]/g, ' ').trim();
        if (q) {
          // search across title/description/genre
          query = query.or(`title.ilike.%${q}%,description.ilike.%${q}%,genre.ilike.%${q}%`);
        }
      }

      const { data, error } = await query;
      if (seq !== loadSeq) return;
      if (error) throw error;
      state.items = (data || []).map(row => ({
        ...row,
        cover_url: row.cover_path ? coverUrl(row.cover_path) : ''
      }));
      renderGrid();
    } catch (e) {
      if (seq !== loadSeq) return;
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
          <button type="button" class="card-delete" data-delete-id="${item.id}" data-title="${escapeHtml(item.title)}" aria-label="Eliminar ${escapeHtml(item.title)}" title="Eliminar">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 7L7 19H17L18 7M9 7V5H15V7M5 7H19" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </button>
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
    if (window.MediaViewer) window.MediaViewer.destroy();
    const metaParts = [];
    if (item.year) metaParts.push(`<span>${escapeHtml(item.year)}</span>`);
    if (item.genre) metaParts.push(`<span>${escapeHtml(item.genre)}</span>`);
    if (item.type === 'series') metaParts.push(`<span>${(item.episodes || []).length} capítulo(s)</span>`);
    const metaHTML = metaParts.join('<span class="dot"></span>');

    const poster = item.cover_url
      ? `<img src="${escapeHtml(item.cover_url)}" alt="Portada de ${escapeHtml(item.title)}">`
      : `<div class="detail-poster-fallback">
           <div class="fallback-icon" style="color:#8a7a68">${iconForType(item.type)}</div>
           <div class="fallback-title">${escapeHtml(item.title)}</div>
         </div>`;

    const desc = item.description
      ? `<p class="detail-desc">${escapeHtml(item.description)}</p>`
      : `<p class="detail-desc muted">Sin descripción.</p>`;

    let actions = '';
    if (state.isAdmin) {
      if (item.type === 'series') {
        actions += `<button class="btn btn-ghost" id="addMoreEpisodesBtn" data-id="${item.id}">Agregar capítulos</button>`;
      }
      actions += `<button class="btn btn-ghost" id="editMediaBtn">Editar</button>`;
      actions += `<button class="btn btn-ghost" id="deleteMediaBtn" data-id="${item.id}" data-title="${escapeHtml(item.title)}" style="margin-left:auto; color:#e6a0a0; border-color:#5a3333;">Eliminar</button>`;
    }

    container.innerHTML = `
      <div class="detail-poster">${poster}</div>
      <div class="detail-body">
        <p class="detail-type">${escapeHtml(typeLabel(item.type))}</p>
        <h2 id="detailTitle" class="detail-title">${escapeHtml(item.title)}</h2>
        ${metaHTML ? `<div class="detail-meta">${metaHTML}</div>` : ''}
        ${desc}
        ${actions ? `<div class="detail-actions">${actions}</div>` : ''}
      </div>
      <div id="detailViewer" class="detail-viewer"></div>`;

    const posterImg = container.querySelector('.detail-poster img');
    if (posterImg) {
      posterImg.addEventListener('error', () => {
        posterImg.parentNode.innerHTML = `<div class="detail-poster-fallback"><div class="fallback-title">${escapeHtml(item.title)}</div></div>`;
      });
    }

    // Mount our own viewer inside the page (no generic controls, no external tab)
    const viewerEl = $('detailViewer');
    const first = item.type === 'series' ? (item.episodes || [])[0] : (item.files || [])[0];
    if (first && driveId(first.url)) {
      mountDrive(viewerEl, item, state.isAdmin);
    } else if (item.type === 'movie' && item.files && item.files[0]) {
      window.MediaViewer.mountVideo(viewerEl, {
        mediaId: item.id,
        title: item.title,
        kicker: 'PELÍCULA · MEDIAVAULT',
        url: item.files[0].url
      });
    } else if (item.type === 'series' && (item.episodes || []).length) {
      let startIndex = 0;
      try {
        const saved = parseInt(localStorage.getItem('mv_last_ep_' + item.id) || '0', 10);
        if (saved >= 0 && saved < item.episodes.length) startIndex = saved;
      } catch (_) {}
      window.MediaViewer.mountVideo(viewerEl, {
        mediaId: item.id,
        title: item.title,
        kicker: 'SERIE · MEDIAVAULT',
        episodes: item.episodes,
        startIndex,
        canEdit: state.isAdmin,
        onDeleteEpisode: (epId) => deleteEpisode(epId)
      });
    } else if (item.type === 'book' && item.files && item.files[0]) {
      window.MediaViewer.mountPdf(viewerEl, {
        mediaId: item.id,
        title: item.title,
        url: item.files[0].url
      });
    }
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

  // ---------- Cloudflare R2 (opcional, para archivos grandes) ----------
  const R2_URL = (CFG.R2_URL || '').trim().replace(/\/+$/, '');
  const mediaPath = (path) => (R2_URL ? `${R2_URL}/${path}` : path);
  const isR2 = (path) => !!R2_URL && path.startsWith(R2_URL + '/');

  async function r2Fetch(url, options = {}) {
    const { data } = await state.sb.auth.getSession(); // token vigente en cada parte
    const token = data.session ? data.session.access_token : '';
    const res = await fetch(url, { ...options, headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Cloudflare respondió ${res.status}`);
    return res.json();
  }

  async function uploadR2(url, file) {
    const PART = 50 * 1024 * 1024;
    const { uploadId } = await r2Fetch(`${url}?action=create&type=${encodeURIComponent(file.type)}`, { method: 'POST' });
    const id = encodeURIComponent(uploadId);
    try {
      const parts = [];
      const total = Math.max(1, Math.ceil(file.size / PART));
      for (let n = 1; n <= total; n++) {
        if (total > 1) showToast(`${file.name}: parte ${n} de ${total}`);
        const chunk = file.slice((n - 1) * PART, n * PART);
        parts.push(await r2Fetch(`${url}?uploadId=${id}&part=${n}`, { method: 'PUT', body: chunk }));
      }
      await r2Fetch(`${url}?action=complete&uploadId=${id}`, { method: 'POST', body: JSON.stringify({ parts }) });
    } catch (err) {
      await r2Fetch(`${url}?uploadId=${id}`, { method: 'DELETE' }).catch(() => {});
      throw err;
    }
  }

  // ---------- Google Drive (videos y libros en el Drive del admin) ----------
  const GOOGLE_CLIENT_ID = (CFG.GOOGLE_CLIENT_ID || '').trim();
  const driveId = (url) => (String(url).match(/^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)/) || [])[1];
  let drive = { token: '', expires: 0 };

  if (GOOGLE_CLIENT_ID) {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    document.head.appendChild(s);
  }

  // Llamar al inicio de un clic: la ventana de Google se bloquea si se abre tarde
  function driveToken() {
    if (drive.token && Date.now() < drive.expires) return Promise.resolve(drive.token);
    return new Promise((resolve, reject) => {
      if (!window.google) return reject(new Error('Google aún no carga. Intenta de nuevo.'));
      const fail = () => reject(new Error('No se autorizó Google Drive.'));
      window.google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: 'https://www.googleapis.com/auth/drive.file',
        callback: (res) => {
          if (!res.access_token) return fail();
          drive = { token: res.access_token, expires: Date.now() + (res.expires_in - 60) * 1000 };
          resolve(drive.token);
        },
        error_callback: fail
      }).requestAccessToken();
    });
  }

  async function driveApi(url, options = {}) {
    const token = await driveToken();
    const res = await fetch(url, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...options.headers }
    });
    if (!res.ok) throw new Error(`Google Drive respondió ${res.status}`);
    return res;
  }

  function putChunk(url, chunk, range, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      xhr.setRequestHeader('Content-Range', range);
      xhr.upload.onprogress = (e) => onProgress(e.loaded);
      xhr.onload = () => ([200, 201, 308].includes(xhr.status)
        ? resolve(xhr) : reject(new Error(`Google Drive respondió ${xhr.status}`)));
      xhr.onerror = () => reject(new Error('Se cortó la conexión con Google Drive.'));
      xhr.send(chunk);
    });
  }

  async function uploadDrive(file) {
    const CHUNK = 16 * 1024 * 1024;
    const type = file.type || 'application/octet-stream';
    const start = await driveApi('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
      method: 'POST',
      headers: { 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(file.size) },
      body: JSON.stringify({ name: file.name })
    });
    const session = start.headers.get('Location');
    let done;
    for (let from = 0; from < file.size; from += CHUNK) {
      const to = Math.min(from + CHUNK, file.size);
      done = await putChunk(session, file.slice(from, to), `bytes ${from}-${to - 1}/${file.size}`,
        (sent) => showToast(`Subiendo a Drive ${file.name}: ${Math.round(((from + sent) / file.size) * 100)}%`));
    }
    const { id } = JSON.parse(done.responseText);
    // Para que la página pueda reproducirlo
    await driveApi(`https://www.googleapis.com/drive/v3/files/${id}/permissions`, {
      method: 'POST', body: JSON.stringify({ role: 'reader', type: 'anyone' })
    });
    return `https://drive.google.com/file/d/${id}/preview`;
  }

  function mountDrive(container, item, canEdit) {
    const list = item.type === 'series' ? item.episodes : item.files.slice(0, 1);
    container.innerHTML = `<iframe class="drive-frame" allow="autoplay; fullscreen" allowfullscreen></iframe>
      <div class="drive-episodes"></div>`;
    const frame = container.querySelector('iframe');
    frame.src = list[0].url;
    if (item.type !== 'series') return;
    const box = container.querySelector('.drive-episodes');
    list.forEach((ep, i) => {
      const play = document.createElement('button');
      play.className = 'btn btn-ghost';
      play.textContent = `${ep.episode_number || i + 1}. ${ep.title}`;
      play.onclick = () => { frame.src = ep.url; };
      box.appendChild(play);
      if (canEdit) {
        const del = document.createElement('button');
        del.className = 'btn btn-ghost';
        del.textContent = 'Eliminar capítulo';
        del.onclick = () => deleteEpisode(ep.id);
        box.appendChild(del);
      }
    });
  }

  async function removeFiles(bucket, paths) {
    for (const id of paths.map(driveId).filter(Boolean)) {
      // a la papelera de Drive, así se puede recuperar
      await driveApi(`https://www.googleapis.com/drive/v3/files/${id}`, {
        method: 'PATCH', body: JSON.stringify({ trashed: true })
      }).catch(err => console.error(err));
    }
    const own = paths.filter(p => !/^https?:/i.test(p));
    for (const url of paths.filter(isR2)) {
      await r2Fetch(url, { method: 'DELETE' }).catch(err => console.error(err));
    }
    if (own.length) await state.sb.storage.from(bucket).remove(own);
  }

  async function uploadFile(bucket, path, file) {
    if (GOOGLE_CLIENT_ID && bucket === 'media-files') return uploadDrive(file);
    if (isR2(path)) { await uploadR2(path, file); return path; }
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
    if (GOOGLE_CLIENT_ID && state.isAdmin) {
      try { await driveToken(); } catch (err) { $('addError').textContent = err.message; return; }
    }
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
    let createdId = null;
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
      createdId = mediaId;

      // 3) Upload main file or episodes
      if (type === 'movie') {
        setProgress('uploadProgress', 25, 'Subiendo película...');
        let path = mediaPath(`movies/${mediaId}/${safeFileName(movieFile.name)}`);
        path = await uploadFile('media-files', path, movieFile);
        uploadedPaths.push({ bucket: 'media-files', path });
        setProgress('uploadProgress', 90, 'Guardando registro...');
        const { error: fErr } = await state.sb.from('files').insert({
          media_id: mediaId, file_path: path, original_name: movieFile.name, kind: 'main'
        });
        if (fErr) throw fErr;
      } else if (type === 'book') {
        setProgress('uploadProgress', 25, 'Subiendo libro...');
        let path = mediaPath(`books/${mediaId}/${safeFileName(bookFile.name)}`);
        path = await uploadFile('media-files', path, bookFile);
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
          let path = mediaPath(`series/${mediaId}/${safeFileName(file.name)}`);
          path = await uploadFile('media-files', path, file);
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
      // Deshacer lo que alcanzó a crearse (episodes/files caen en cascada)
      try {
        if (createdId) await state.sb.from('media').delete().eq('id', createdId);
        for (const u of uploadedPaths) await removeFiles(u.bucket, [u.path]);
        await loadMedia();
      } catch (cleanupErr) {
        console.error(cleanupErr);
      }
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
    if (GOOGLE_CLIENT_ID && state.isAdmin) {
      try { await driveToken(); } catch (err) { $('addEpisodesError').textContent = err.message; return; }
    }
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
        let path = mediaPath(`series/${seriesId}/${safeFileName(file.name)}`);
        path = await uploadFile('media-files', path, file);
        const epTitle = file.name.replace(/\.[^.]+$/, '');
        const { error: epErr } = await state.sb.from('episodes').insert({
          media_id: seriesId,
          title: epTitle,
          file_path: path,
          episode_number: nextNum++
        });
        if (epErr) {
          await removeFiles('media-files', [path]);
          throw epErr;
        }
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
        if (GOOGLE_CLIENT_ID) await driveToken();
        // fetch related files/episodes to remove from storage
        const [epRes, fileRes, mediaRes] = await Promise.all([
          state.sb.from('episodes').select('file_path').eq('media_id', id),
          state.sb.from('files').select('file_path').eq('media_id', id),
          state.sb.from('media').select('cover_path').eq('id', id).single()
        ]);

        const readErr = epRes.error || fileRes.error || mediaRes.error;
        if (readErr) throw readErr;

        const mediaPaths = [
          ...((epRes.data || []).map(r => r.file_path)),
          ...((fileRes.data || []).map(r => r.file_path))
        ].filter(Boolean);
        const coverPath = mediaRes.data ? mediaRes.data.cover_path : '';

        // una sola operación: episodes y files se borran en cascada
        const { data: deleted, error: delErr } = await state.sb.from('media').delete().eq('id', id).select('id');
        if (delErr) throw delErr;
        if (!deleted || !deleted.length) throw new Error('No se eliminó. Vuelve a iniciar sesión.');

        // delete storage objects (best effort)
        if (mediaPaths.length) {
          await removeFiles('media-files', mediaPaths);
        }
        if (coverPath) {
          await removeFiles('covers', [coverPath]);
        }

        showToast('Elemento eliminado', 'success');
        closeModal('confirmModal');
        closeModal('detailModal');
        state.currentDetail = null;
        await loadMedia();
      } catch (e) {
        console.error(e);
        closeModal('confirmModal');
        showToast(errMsg(e, 'Error al eliminar'), 'error');
      }
    });
  }

  async function deleteEpisode(epId) {
    confirmAction('Se eliminará este capítulo y su archivo. Esta acción no se puede deshacer.', async () => {
      try {
        if (GOOGLE_CLIENT_ID) await driveToken();
        const { data: ep, error: getErr } = await state.sb.from('episodes').select('*').eq('id', epId).single();
        if (getErr) throw getErr;
        const { error: delErr } = await state.sb.from('episodes').delete().eq('id', epId);
        if (delErr) throw delErr;
        if (ep && ep.file_path) {
          await removeFiles('media-files', [ep.file_path]);
        }
        showToast('Capítulo eliminado', 'success');
        closeModal('confirmModal');
        if (state.currentDetail) await openDetail(state.currentDetail.id);
      } catch (e) {
        console.error(e);
        closeModal('confirmModal');
        showToast(errMsg(e, 'Error al eliminar capítulo'), 'error');
      }
    });
  }

  // ---------- Admin: edit ----------
  function openEditModal() {
    const item = state.currentDetail;
    if (!item) return;
    const form = $('editForm');
    form.reset();
    ['title', 'year', 'genre', 'description'].forEach(k => { form.elements[k].value = item[k] || ''; });
    $('editError').textContent = '';
    $('editSubmitBtn').disabled = false;
    openModal('editModal');
  }

  async function handleEditSubmit(e) {
    e.preventDefault();
    const item = state.currentDetail;
    if (!item || !state.isAdmin) return;
    const form = e.target;
    const changes = {};
    ['title', 'year', 'genre', 'description'].forEach(k => { changes[k] = form.elements[k].value.trim(); });
    if (!changes.title) { $('editError').textContent = 'El título es obligatorio.'; return; }

    const btn = $('editSubmitBtn');
    btn.disabled = true;
    let newCover = '';
    try {
      const cover = form.elements.cover.files[0];
      if (cover) {
        newCover = `covers/${safeFileName(cover.name)}`;
        await uploadFile('covers', newCover, cover);
        changes.cover_path = newCover;
      }
      const { data, error } = await state.sb.from('media').update(changes).eq('id', item.id).select('id');
      if (error) throw error;
      if (!data || !data.length) throw new Error('No se guardó. Vuelve a iniciar sesión.');
      if (newCover && item.cover_path) await removeFiles('covers', [item.cover_path]);
      closeModal('editModal');
      showToast('Cambios guardados', 'success');
      await openDetail(item.id);
      await loadMedia();
    } catch (err) {
      console.error(err);
      if (newCover) await removeFiles('covers', [newCover]);
      $('editError').textContent = errMsg(err, 'No se pudo guardar.');
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Admin: quick upload ----------
  const quick = { entries: [], covers: new Map(), busy: false };
  const baseName = (name) => name.replace(/\.[^.]+$/, '').toLowerCase();

  function parseName(name) {
    let text = name.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ').trim();
    let year = '';
    // año entre paréntesis/corchetes, o al final: "Matrix (1999)" / "Matrix.1999"
    const m = text.match(/[([]((?:19|20)\d{2})[)\]]/) || text.match(/\s((?:19|20)\d{2})$/);
    if (m) {
      year = m[1];
      text = text.slice(0, m.index).trim() || text;
    }
    return { title: text.replace(/[\s-]+$/, ''), year };
  }

  function openQuickModal() {
    if (!requireConfig() || !state.isAdmin) return;
    if (!quick.busy) {
      quick.entries = [];
      quick.covers.clear();
      renderQuickList();
      $('quickStatus').textContent = '';
    }
    openModal('quickModal');
  }

  function addQuickFiles(fileList) {
    if (quick.busy) return;
    let ignored = 0;
    Array.from(fileList || []).forEach(file => {
      const ext = file.name.split('.').pop().toLowerCase();
      if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) {
        quick.covers.set(baseName(file.name), file);
      } else if (ext === 'mp4' || ext === 'pdf') {
        if (quick.entries.some(x => x.file.name === file.name && x.file.size === file.size)) return;
        quick.entries.push({ file, type: ext === 'mp4' ? 'movie' : 'book', ...parseName(file.name), status: '' });
      } else {
        ignored++;
      }
    });
    $('quickStatus').textContent = ignored ? `Se ignoraron ${ignored} archivo(s): solo .mp4, .pdf e imágenes.` : '';
    renderQuickList();
  }

  function renderQuickList() {
    $('quickList').innerHTML = quick.entries.map((x, i) => {
      const mb = x.file.size / 1048576;
      const notes = [typeLabel(x.type), `${mb.toFixed(1)} MB`];
      if (quick.covers.has(baseName(x.file.name))) notes.push('con portada');
      if (mb > 50 && !R2_URL && !GOOGLE_CLIENT_ID) notes.push('⚠ supera 50 MB, el plan gratis de Supabase la rechaza');
      if (x.status) notes.push(x.status);
      return `
        <div class="quick-row">
          <input class="input" data-i="${i}" data-field="title" value="${escapeHtml(x.title)}" aria-label="Título" />
          <input class="input quick-year" data-i="${i}" data-field="year" value="${escapeHtml(x.year)}" placeholder="Año" maxlength="10" aria-label="Año" />
          <button type="button" class="btn btn-ghost" data-remove="${i}" aria-label="Quitar">✕</button>
          <small>${escapeHtml(notes.join(' · '))}</small>
        </div>`;
    }).join('');
    $('quickSubmitBtn').disabled = quick.busy || !quick.entries.length;
  }

  // Portada automática: un fotograma del propio video
  function videoFrame(file) {
    return new Promise(resolve => {
      const video = document.createElement('video');
      const src = URL.createObjectURL(file);
      const done = (result) => {
        clearTimeout(timer);
        URL.revokeObjectURL(src);
        resolve(result);
      };
      const timer = setTimeout(() => done(null), 8000);
      video.muted = true;
      video.preload = 'auto';
      video.onloadedmetadata = () => { video.currentTime = Math.min(video.duration * 0.1, 60) || 0; };
      video.onseeked = () => {
        const w = video.videoWidth, h = video.videoHeight;
        if (!w || !h) return done(null);
        const cw = Math.min(w, h * 2 / 3); // recorte vertical 2:3
        const canvas = document.createElement('canvas');
        canvas.width = 400;
        canvas.height = 600;
        canvas.getContext('2d').drawImage(video, (w - cw) / 2, 0, cw, h, 0, 0, 400, 600);
        canvas.toBlob(blob => done(blob ? new File([blob], 'portada.jpg', { type: 'image/jpeg' }) : null), 'image/jpeg', 0.85);
      };
      video.onerror = () => done(null);
      video.src = src;
    });
  }

  async function createQuickItem(entry) {
    const { file, type } = entry;
    const uploaded = [];
    let mediaId = null;
    try {
      let cover = quick.covers.get(baseName(file.name));
      if (!cover && type === 'movie') cover = await videoFrame(file);
      let coverPath = '';
      if (cover) {
        coverPath = `covers/${safeFileName(cover.name)}`;
        await uploadFile('covers', coverPath, cover);
        uploaded.push(['covers', coverPath]);
      }
      const { data: row, error } = await state.sb.from('media')
        .insert({ type, title: entry.title.trim() || file.name, description: '', year: entry.year.trim(), genre: '', cover_path: coverPath })
        .select().single();
      if (error) throw error;
      mediaId = row.id;
      let path = mediaPath(`${type === 'movie' ? 'movies' : 'books'}/${mediaId}/${safeFileName(file.name)}`);
      path = await uploadFile('media-files', path, file);
      uploaded.push(['media-files', path]);
      const { error: fErr } = await state.sb.from('files').insert({ media_id: mediaId, file_path: path, original_name: file.name, kind: 'main' });
      if (fErr) throw fErr;
    } catch (err) {
      if (mediaId) await state.sb.from('media').delete().eq('id', mediaId);
      for (const [bucket, path] of uploaded) await removeFiles(bucket, [path]);
      throw err;
    }
  }

  async function handleQuickSubmit() {
    if (quick.busy || !state.isAdmin || !quick.entries.length) return;
    if (GOOGLE_CLIENT_ID) {
      try { await driveToken(); } catch (err) { $('quickStatus').textContent = err.message; return; }
    }
    quick.busy = true;
    const pending = quick.entries.slice();
    const total = pending.length;
    let ok = 0;
    for (let i = 0; i < total; i++) {
      const entry = pending[i];
      entry.status = 'Subiendo...';
      renderQuickList();
      $('quickStatus').textContent = `Subiendo ${i + 1} de ${total}. No cierres la página.`;
      try {
        await createQuickItem(entry);
        quick.entries.splice(quick.entries.indexOf(entry), 1);
        ok++;
      } catch (err) {
        console.error(err);
        entry.status = 'Error: ' + errMsg(err, 'no se pudo subir');
      }
    }
    quick.busy = false;
    renderQuickList();
    $('quickStatus').textContent = ok === total ? '' : `${total - ok} no se pudieron subir. Puedes reintentar.`;
    if (ok) showToast(`${ok} de ${total} agregados`, 'success');
    if (ok === total) closeModal('quickModal');
    await loadMedia();
  }

  function bindAdminExtras() {
    $('editForm').addEventListener('submit', handleEditSubmit);
    $('quickBtn').addEventListener('click', openQuickModal);
    $('quickSubmitBtn').addEventListener('click', handleQuickSubmit);
    $('quickInput').addEventListener('change', (e) => { addQuickFiles(e.target.files); e.target.value = ''; });
    $('quickList').addEventListener('input', (e) => {
      const { i, field } = e.target.dataset;
      if (field) quick.entries[i][field] = e.target.value;
    });
    $('quickList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove]');
      if (btn && !quick.busy) { quick.entries.splice(Number(btn.dataset.remove), 1); renderQuickList(); }
    });

    // Arrastrar y soltar en cualquier parte de la página
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
    document.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
    document.addEventListener('drop', (e) => {
      if (!hasFiles(e) || e.target.closest('input[type="file"]')) return;
      e.preventDefault();
      if (!state.isAdmin) return;
      const open = qsa('.modal.show');
      if (open.length && open[open.length - 1].id !== 'quickModal') return;
      if (!open.length) openQuickModal();
      addQuickFiles(e.dataTransfer.files);
    });
    window.addEventListener('beforeunload', (e) => {
      if (quick.busy) { e.preventDefault(); e.returnValue = ''; }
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
      const del = e.target.closest('.card-delete');
      if (del) {
        if (state.isAdmin) deleteMedia(del.dataset.deleteId, del.dataset.title);
        return;
      }
      const card = e.target.closest('.card[data-id]');
      if (card) openDetail(card.getAttribute('data-id'));
    });
    $('grid').addEventListener('keydown', (e) => {
      if (e.target.closest('.card-delete')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        const card = e.target.closest('.card[data-id]');
        if (card) { e.preventDefault(); openDetail(card.getAttribute('data-id')); }
      }
    });

    $('detailContent').addEventListener('click', (e) => {
      const addMore = e.target.closest('#addMoreEpisodesBtn');
      if (addMore) { openAddEpisodesModal(addMore.getAttribute('data-id')); return; }
      if (e.target.closest('#editMediaBtn')) { openEditModal(); return; }
      const delMedia = e.target.closest('#deleteMediaBtn');
      if (delMedia) { deleteMedia(delMedia.getAttribute('data-id'), delMedia.getAttribute('data-title')); return; }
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
    bindAdminExtras();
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
