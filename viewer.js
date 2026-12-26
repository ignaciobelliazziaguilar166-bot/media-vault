/**
 * MediaVault - Visor propio (películas, series y libros PDF)
 * Reproductor y lector integrados en la página, con estética MediaVault.
 */
(() => {
  'use strict';

  const ICONS = {
    play: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>',
    pause: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    back: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M11 6L6 10L11 14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 10H14C17 10 19 12 19 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    fwd: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M13 6L18 10L13 14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M18 10H10C7 10 5 12 5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    vol: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none"><path d="M4 10V14H8L13 18V6L8 10H4Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M16.5 9.5C17.5 10.5 17.5 13.5 16.5 14.5M19 7C21 9 21 15 19 17" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    mute: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none"><path d="M4 10V14H8L13 18V6L8 10H4Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M16 10L20 14M20 10L16 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    full: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none"><path d="M4 9V5H8M16 5H20V9M20 15V19H16M8 19H4V15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    exitFull: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none"><path d="M9 4V8H5M15 4V8H19M19 20V16H15M5 20V16H9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M9 6L15 12L9 18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    prev: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M15 6L9 12L15 18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    zoomIn: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.5"/><path d="M16 16L20 20M8.5 11H13.5M11 8.5V13.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    zoomOut: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.5"/><path d="M16 16L20 20M8.5 11H13.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    rotate: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M19 12A7 7 0 1 1 17 7.4M19 4V9H14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    sidebar: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="3.5" y="4.5" width="17" height="15" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M9 4.5V19.5" stroke="currentColor" stroke-width="1.5"/></svg>',
    download: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 4V15M8 11L12 15L16 11M5 19H19" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    spinner: '<div class="mv-spinner"><span></span><span></span><span></span></div>'
  };

  const $ = (id) => document.getElementById(id);
  const qsa = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const s = Math.floor(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
      : `${m}:${String(r).padStart(2, '0')}`;
  }

  function pct(val, total) {
    return total ? Math.min(100, Math.max(0, (val / total) * 100)) : 0;
  }

  // Los atajos solo actúan si el visor está en el modal de más arriba
  function isTopModal(el) {
    const open = qsa('.modal.show');
    return open[open.length - 1] === el.closest('.modal');
  }

  let cleanupFn = null;

  function destroy() {
    if (typeof cleanupFn === 'function') {
      const fn = cleanupFn;
      cleanupFn = null;
      fn();
    }
  }

  // =========================================================
  // VIDEO PLAYER (películas y series)
  // =========================================================
  function mountVideo(container, opts) {
    destroy();
    const hasEpisodes = Array.isArray(opts.episodes) && opts.episodes.length > 0;

    container.innerHTML = `
      <div class="mv-player ${hasEpisodes ? 'mv-player-series' : ''}" id="mvPlayerRoot">
        <div class="mv-stage" id="mvStage">
          <video id="mvVideo" playsinline preload="metadata" crossorigin="anonymous"></video>
          <div class="mv-vignette"></div>

          <div class="mv-topbar">
            <div class="mv-topbar-text">
              <span class="mv-topbar-label">${esc(opts.kicker || 'MediaVault')}</span>
              <strong id="mvTopTitle">${esc(opts.title || '')}</strong>
            </div>
            <div class="mv-topbar-right">
              <span class="mv-live-dot"></span>
              <span>Reproducción integrada</span>
            </div>
          </div>

          <div class="mv-loader" id="mvLoader">${ICONS.spinner}<span>Cargando...</span></div>

          <button class="mv-big-play" id="mvBigPlay" aria-label="Reproducir">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>
          </button>

          <div class="mv-controls" id="mvControls">
            <div class="mv-seek-area" id="mvSeekArea">
              <div class="mv-seek-track">
                <div class="mv-seek-buffer" id="mvSeekBuffer"></div>
                <div class="mv-seek-progress" id="mvSeekProgress"></div>
                <div class="mv-seek-thumb" id="mvSeekThumb"></div>
              </div>
              <input type="range" id="mvSeek" min="0" max="1000" value="0" step="1" aria-label="Posición del video" />
              <div class="mv-seek-tooltip" id="mvSeekTooltip">0:00</div>
            </div>

            <div class="mv-controls-row">
              <button class="mv-ctrl mv-ctrl-main" id="mvPlayBtn" aria-label="Reproducir o pausar" title="Reproducir / Pausar (Espacio)">${ICONS.play}</button>
              <button class="mv-ctrl" id="mvBackBtn" aria-label="Retroceder 10 segundos" title="Retroceder 10s (←)">${ICONS.back}</button>
              <button class="mv-ctrl" id="mvFwdBtn" aria-label="Adelantar 10 segundos" title="Adelantar 10s (→)">${ICONS.fwd}</button>

              <div class="mv-time"><span id="mvCurTime">0:00</span><span class="mv-time-sep">/</span><span id="mvDurTime">0:00</span></div>

              <div class="mv-spacer"></div>

              ${hasEpisodes ? `<button class="mv-ctrl mv-next-ep" id="mvNextEpBtn" title="Siguiente capítulo">${ICONS.next}<span>Sig.</span></button>` : ''}

              <div class="mv-volume">
                <button class="mv-ctrl" id="mvMuteBtn" aria-label="Silenciar" title="Silenciar (M)">${ICONS.vol}</button>
                <input type="range" id="mvVolume" min="0" max="1" step="0.01" value="1" aria-label="Volumen" />
              </div>

              <div class="mv-speed-wrap">
                <select id="mvSpeed" class="mv-speed" aria-label="Velocidad de reproducción" title="Velocidad">
                  <option value="0.5">0.5x</option>
                  <option value="0.75">0.75x</option>
                  <option value="1" selected>1x</option>
                  <option value="1.25">1.25x</option>
                  <option value="1.5">1.5x</option>
                  <option value="2">2x</option>
                </select>
              </div>

              <button class="mv-ctrl" id="mvFullBtn" aria-label="Pantalla completa" title="Pantalla completa (F)">${ICONS.full}</button>
            </div>
          </div>
        </div>

        ${hasEpisodes ? `
        <aside class="mv-sidebar" id="mvSidebar">
          <div class="mv-sidebar-head">
            <div>
              <span class="mv-sidebar-kicker">LISTA DE EPISODIOS</span>
              <h4>${esc(opts.title || 'Serie')}</h4>
            </div>
            <span class="mv-sidebar-count">${opts.episodes.length}</span>
          </div>
          <div class="mv-episodes" id="mvEpisodes"></div>
        </aside>` : ''}
      </div>`;

    const root = $('mvPlayerRoot');
    const stage = $('mvStage');
    const video = $('mvVideo');
    const loader = $('mvLoader');
    const bigPlay = $('mvBigPlay');
    const controls = $('mvControls');
    const playBtn = $('mvPlayBtn');
    const seek = $('mvSeek');
    const seekProgress = $('mvSeekProgress');
    const seekBuffer = $('mvSeekBuffer');
    const seekThumb = $('mvSeekThumb');
    const seekArea = $('mvSeekArea');
    const seekTooltip = $('mvSeekTooltip');
    const curTime = $('mvCurTime');
    const durTime = $('mvDurTime');
    const muteBtn = $('mvMuteBtn');
    const volume = $('mvVolume');
    const speed = $('mvSpeed');
    const fullBtn = $('mvFullBtn');
    const backBtn = $('mvBackBtn');
    const fwdBtn = $('mvFwdBtn');
    const nextEpBtn = $('mvNextEpBtn');
    const epsContainer = $('mvEpisodes');
    const topTitle = $('mvTopTitle');

    let currentEpIndex = hasEpisodes ? Math.max(0, opts.startIndex || 0) : -1;
    let hideTimer = null;
    let isDestroyed = false;

    // Episodes list
    function renderEpisodes() {
      if (!hasEpisodes) return;
      epsContainer.innerHTML = opts.episodes.map((ep, idx) => `
        <div class="mv-ep-row ${idx === currentEpIndex ? 'active' : ''}">
          <button class="mv-ep" data-ep-index="${idx}">
            <span class="mv-ep-num">${String(ep.episode_number || idx + 1).padStart(2, '0')}</span>
            <span class="mv-ep-info">
              <strong>${esc(ep.title)}</strong>
              <small>Capítulo ${ep.episode_number || idx + 1}</small>
            </span>
            <span class="mv-ep-eq" aria-hidden="true"><i></i><i></i><i></i></span>
          </button>
          ${opts.canEdit ? `<button class="mv-ep-del" data-del-ep="${esc(ep.id)}" title="Eliminar capítulo" aria-label="Eliminar capítulo">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M6 7L7 19H17L18 7M9 7V5H15V7M5 7H19" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </button>` : ''}
        </div>`).join('');
    }

    function loadSource(url, title, index) {
      loader.innerHTML = `${ICONS.spinner}<span>Cargando...</span>`;
      loader.classList.remove('hidden');
      bigPlay.classList.add('hidden');
      topTitle.textContent = title;
      video.src = url;
      video.load();
      if (hasEpisodes) {
        currentEpIndex = index;
        renderEpisodes();
        // Remember watched episode locally
        try { localStorage.setItem('mv_last_ep_' + opts.mediaId, String(index)); } catch (_) {}
      }
      // Auto-play when switching episodes
      video.play().catch(() => {
        bigPlay.classList.remove('hidden');
        loader.classList.add('hidden');
      });
    }

    function updateControls() {
      const dur = video.duration || 0;
      const cur = video.currentTime || 0;
      const p = pct(cur, dur);
      seekProgress.style.width = p + '%';
      seekThumb.style.left = p + '%';
      seek.value = Math.round((dur ? cur / dur : 0) * 1000);
      curTime.textContent = fmtTime(cur);
      durTime.textContent = fmtTime(dur);

      if (video.buffered.length && dur) {
        const bufEnd = video.buffered.end(video.buffered.length - 1);
        seekBuffer.style.width = pct(bufEnd, dur) + '%';
      }
      playBtn.innerHTML = video.paused ? ICONS.play : ICONS.pause;
      muteBtn.innerHTML = video.muted || video.volume === 0 ? ICONS.mute : ICONS.vol;
      stage.classList.toggle('mv-paused', video.paused);
      stage.classList.toggle('mv-playing', !video.paused);
      if (hasEpisodes) {
        qsa('.mv-ep-row', epsContainer).forEach(row => {
          const epBtn = row.querySelector('.mv-ep');
          const active = epBtn && Number(epBtn.dataset.epIndex) === currentEpIndex;
          row.classList.toggle('active', active);
          row.classList.toggle('playing', active && !video.paused);
        });
      }
    }

    function showControls() {
      controls.classList.add('visible');
      stage.classList.remove('mv-hide-cursor');
      clearTimeout(hideTimer);
      if (!video.paused) {
        hideTimer = setTimeout(() => {
          if (!controls.matches(':hover') && !video.paused) {
            controls.classList.remove('visible');
            stage.classList.add('mv-hide-cursor');
          }
        }, 2800);
      }
    }

    function togglePlay() {
      if (video.paused) {
        video.play().catch(() => {});
      } else {
        video.pause();
      }
      showControls();
    }

    function toggleFullscreen() {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else if (stage.requestFullscreen) {
        stage.requestFullscreen().catch(() => {});
      }
    }

    // Events
    video.addEventListener('loadedmetadata', () => {
      loader.classList.add('hidden');
      bigPlay.classList.toggle('hidden', !video.paused);
      updateControls();
    });
    video.addEventListener('loadeddata', () => loader.classList.add('hidden'));
    video.addEventListener('waiting', () => loader.classList.remove('hidden'));
    video.addEventListener('playing', () => {
      loader.classList.add('hidden');
      bigPlay.classList.add('hidden');
      updateControls();
      showControls();
    });
    video.addEventListener('pause', () => {
      bigPlay.classList.remove('hidden');
      updateControls();
      showControls();
    });
    video.addEventListener('timeupdate', updateControls);
    video.addEventListener('progress', updateControls);
    video.addEventListener('volumechange', updateControls);
    video.addEventListener('error', () => {
      loader.innerHTML = '<span class="mv-error">No se pudo cargar el video.</span>';
      loader.classList.remove('hidden');
      bigPlay.classList.add('hidden');
    });
    video.addEventListener('ended', () => {
      if (hasEpisodes && currentEpIndex < opts.episodes.length - 1) {
        const next = opts.episodes[currentEpIndex + 1];
        loadSource(next.url, `Capítulo ${next.episode_number || currentEpIndex + 2}: ${next.title}`, currentEpIndex + 1);
        showToastLocal('Siguiente capítulo...');
      }
    });

    playBtn.addEventListener('click', togglePlay);
    bigPlay.addEventListener('click', togglePlay);
    stage.addEventListener('click', (e) => {
      if (e.target === video || e.target.classList.contains('mv-vignette')) togglePlay();
    });
    backBtn.addEventListener('click', () => { video.currentTime = Math.max(0, video.currentTime - 10); showControls(); });
    fwdBtn.addEventListener('click', () => { video.currentTime = Math.min(video.duration || 0, video.currentTime + 10); showControls(); });
    muteBtn.addEventListener('click', () => { video.muted = !video.muted; });
    volume.addEventListener('input', () => { video.volume = parseFloat(volume.value); video.muted = video.volume === 0; });
    speed.addEventListener('change', () => { video.playbackRate = parseFloat(speed.value); });
    fullBtn.addEventListener('click', toggleFullscreen);

    seek.addEventListener('input', () => {
      if (video.duration) video.currentTime = (Number(seek.value) / 1000) * video.duration;
      updateControls();
    });
    seekArea.addEventListener('mousemove', (e) => {
      const rect = seekArea.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      seekTooltip.textContent = fmtTime(ratio * (video.duration || 0));
      seekTooltip.style.left = (ratio * 100) + '%';
      seekTooltip.classList.add('visible');
    });
    seekArea.addEventListener('mouseleave', () => seekTooltip.classList.remove('visible'));

    stage.addEventListener('mousemove', showControls);
    stage.addEventListener('mouseleave', () => {
      if (!video.paused && !controls.matches(':hover')) controls.classList.remove('visible');
    });

    if (hasEpisodes) {
      nextEpBtn.addEventListener('click', () => {
        if (currentEpIndex < opts.episodes.length - 1) {
          const next = opts.episodes[currentEpIndex + 1];
          loadSource(next.url, `Capítulo ${next.episode_number || currentEpIndex + 2}: ${next.title}`, currentEpIndex + 1);
        }
      });
      epsContainer.addEventListener('click', (e) => {
        const del = e.target.closest('.mv-ep-del[data-del-ep]');
        if (del && typeof opts.onDeleteEpisode === 'function') {
          opts.onDeleteEpisode(del.dataset.delEp);
          return;
        }
        const btn = e.target.closest('.mv-ep[data-ep-index]');
        if (!btn) return;
        const idx = Number(btn.dataset.epIndex);
        const ep = opts.episodes[idx];
        loadSource(ep.url, `Capítulo ${ep.episode_number || idx + 1}: ${ep.title}`, idx);
      });
    }

    function onFullscreenChange() {
      fullBtn.innerHTML = document.fullscreenElement ? ICONS.exitFull : ICONS.full;
    }
    document.addEventListener('fullscreenchange', onFullscreenChange);

    function onKey(e) {
      if (isDestroyed) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      if (!isTopModal(root)) return;
      if (e.code === 'Space' && ['BUTTON', 'A'].includes(tag)) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      else if (e.code === 'ArrowLeft') { e.preventDefault(); video.currentTime = Math.max(0, video.currentTime - 10); showControls(); }
      else if (e.code === 'ArrowRight') { e.preventDefault(); video.currentTime = Math.min(video.duration || 0, video.currentTime + 10); showControls(); }
      else if (e.key === 'f' || e.key === 'F') { toggleFullscreen(); }
      else if (e.key === 'm' || e.key === 'M') { video.muted = !video.muted; }
    }
    document.addEventListener('keydown', onKey);

    // Start
    renderEpisodes();
    if (hasEpisodes) {
      const ep = opts.episodes[currentEpIndex];
      loadSource(ep.url, `Capítulo ${ep.episode_number || currentEpIndex + 1}: ${ep.title}`, currentEpIndex);
    } else {
      const url = opts.url;
      topTitle.textContent = opts.title || '';
      video.src = url;
      video.load();
      video.play().catch(() => {
        bigPlay.classList.remove('hidden');
        loader.classList.add('hidden');
      });
    }
    showControls();

    cleanupFn = () => {
      isDestroyed = true;
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      clearTimeout(hideTimer);
      video.pause();
      video.removeAttribute('src');
      video.load();
    };

    function showToastLocal(msg) {
      const t = document.getElementById('toast');
      if (!t) return;
      t.textContent = msg;
      t.className = 'toast show';
      clearTimeout(t._timer);
      t._timer = setTimeout(() => t.classList.remove('show'), 1800);
    }
  }

  // =========================================================
  // PDF READER (libros)
  // =========================================================
  let pdfjsPromise = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfjsPromise) {
      pdfjsPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
        s.onload = () => {
          if (!window.pdfjsLib) return reject(new Error('PDF.js no disponible'));
          window.pdfjsLib.GlobalWorkerOptions.workerSrc =
            'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          resolve(window.pdfjsLib);
        };
        s.onerror = () => reject(new Error('No se pudo cargar el lector PDF'));
        document.head.appendChild(s);
      });
    }
    return pdfjsPromise;
  }

  function mountPdf(container, opts) {
    destroy();
    const title = opts.title || 'Libro';
    const url = opts.url;

    container.innerHTML = `
      <div class="mv-reader" id="mvReaderRoot">
        <div class="mv-reader-bar">
          <div class="mv-reader-bar-group">
            <button class="mv-rbtn" id="mvToggleSidebar" title="Miniaturas">${ICONS.sidebar}</button>
            <div class="mv-reader-title"><span>LECTOR</span><strong>${esc(title)}</strong></div>
          </div>
          <div class="mv-reader-bar-group mv-reader-nav">
            <button class="mv-rbtn" id="mvPrevPage" title="Página anterior (←)">${ICONS.prev}</button>
            <div class="mv-page-box">
              <input type="number" id="mvPageInput" min="1" value="1" aria-label="Número de página" />
              <span>/</span>
              <span id="mvPageTotal">—</span>
            </div>
            <button class="mv-rbtn" id="mvNextPage" title="Página siguiente (→)">${ICONS.next}</button>
          </div>
          <div class="mv-reader-bar-group">
            <button class="mv-rbtn" id="mvZoomOut" title="Alejar (-)">${ICONS.zoomOut}</button>
            <span class="mv-zoom-val" id="mvZoomVal">100%</span>
            <button class="mv-rbtn" id="mvZoomIn" title="Acercar (+)">${ICONS.zoomIn}</button>
            <button class="mv-rbtn" id="mvRotate" title="Rotar">${ICONS.rotate}</button>
            <button class="mv-rbtn" id="mvReaderFull" title="Pantalla completa">${ICONS.full}</button>
            <a class="mv-rbtn" href="${esc(url + (url.includes('?') ? '&' : '?') + 'download=')}" download title="Descargar PDF">${ICONS.download}</a>
          </div>
        </div>
        <div class="mv-reader-body">
          <aside class="mv-thumbs" id="mvThumbs">
            <div class="mv-thumbs-label">PÁGINAS</div>
            <div class="mv-thumbs-list" id="mvThumbsList"></div>
          </aside>
          <div class="mv-reader-scroll" id="mvReaderScroll">
            <div class="mv-reader-state" id="mvReaderState">
              ${ICONS.spinner}<span>Abriendo libro...</span>
            </div>
            <div class="mv-page-wrap hidden" id="mvPageWrap">
              <canvas id="mvPdfCanvas"></canvas>
            </div>
          </div>
        </div>
      </div>`;

    const root = $('mvReaderRoot');
    const readerBody = root.querySelector('.mv-reader-body');
    const scroll = $('mvReaderScroll');
    const stateEl = $('mvReaderState');
    const pageWrap = $('mvPageWrap');
    const canvas = $('mvPdfCanvas');
    const pageInput = $('mvPageInput');
    const pageTotal = $('mvPageTotal');
    const zoomVal = $('mvZoomVal');
    const thumbs = $('mvThumbs');
    const thumbsList = $('mvThumbsList');

    let pdf = null;
    let currentPage = 1;
    let zoom = 1; // 1 = 100% relative to fit-width base
    let fitMode = true;
    let rotation = 0;
    let renderTask = null;
    let renderSeq = 0;
    let isDestroyed = false;
    let thumbObserver = null;

    function setState(html, isLoading = false) {
      stateEl.innerHTML = html;
      stateEl.classList.toggle('hidden', !html);
      stateEl.classList.toggle('loading', isLoading);
    }

    async function renderPage() {
      if (!pdf || isDestroyed) return;
      const seq = ++renderSeq;
      try {
        if (renderTask) { renderTask.cancel(); renderTask = null; }
        const page = await pdf.getPage(currentPage);
        if (seq !== renderSeq || isDestroyed) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const availableWidth = Math.max(280, scroll.clientWidth - 72);
        const fitScale = availableWidth / baseViewport.width;
        const scale = (fitMode ? fitScale : fitScale * zoom) * 1;
        const viewport = page.getViewport({ scale, rotation: (rotation + page.rotate) % 360 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = Math.floor(viewport.width) + 'px';
        canvas.style.height = Math.floor(viewport.height) + 'px';
        pageWrap.style.width = Math.floor(viewport.width) + 'px';

        const ctx = canvas.getContext('2d');
        const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null;
        renderTask = page.render({ canvasContext: ctx, viewport, transform });
        await renderTask.promise;
        if (seq !== renderSeq) return;
        renderTask = null;

        setState('');
        pageWrap.classList.remove('hidden');
        pageInput.value = currentPage;
        zoomVal.textContent = Math.round((fitMode ? 100 : zoom * 100)) + '%';
        try { localStorage.setItem('mv_book_page_' + opts.mediaId, String(currentPage)); } catch (_) {}
        updateThumbsActive();
        scroll.scrollTop = 0;
      } catch (err) {
        if (err && err.name === 'RenderingCancelledException') return;
        console.error(err);
        setState('<span class="mv-error">No se pudo renderizar la página.</span>');
      }
    }

    function goToPage(n) {
      if (!pdf) return;
      const target = Math.min(pdf.numPages, Math.max(1, Number(n) || 1));
      if (target === currentPage && pageWrap.style.width) return;
      currentPage = target;
      setState(ICONS.spinner + '<span>Cargando página...</span>', true);
      renderPage();
    }

    function setZoom(next) {
      if (next === 'fit') {
        fitMode = true;
        zoom = 1;
      } else {
        fitMode = false;
        zoom = Math.min(3, Math.max(0.6, next));
      }
      renderPage();
    }

    function updateThumbsActive() {
      qsa('.mv-thumb', thumbsList).forEach(el => {
        const active = Number(el.dataset.page) === currentPage;
        el.classList.toggle('active', active);
        if (active) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }

    function renderThumbnail(num) {
      const item = thumbsList.querySelector(`.mv-thumb[data-page="${num}"]`);
      if (!item || item.dataset.rendered) return;
      item.dataset.rendered = '1';
      const c = item.querySelector('canvas');
      pdf.getPage(num).then(page => {
        if (isDestroyed) return;
        const base = page.getViewport({ scale: 1 });
        const scale = 108 / base.width;
        const vp = page.getViewport({ scale, rotation: (rotation + page.rotate) % 360 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        c.width = Math.floor(vp.width * dpr);
        c.height = Math.floor(vp.height * dpr);
        c.style.width = Math.floor(vp.width) + 'px';
        c.style.height = Math.floor(vp.height) + 'px';
        page.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr,0,0,dpr,0,0] : null }).catch(() => {});
      }).catch(() => {});
    }

    function buildThumbs() {
      const total = pdf.numPages;
      const cap = Math.min(total, 400); // avoid huge DOM for very large books
      let html = '';
      for (let i = 1; i <= cap; i++) {
        html += `<button class="mv-thumb" data-page="${i}"><canvas></canvas><span>${i}</span></button>`;
      }
      thumbsList.innerHTML = html;

      if ('IntersectionObserver' in window) {
        thumbObserver = new IntersectionObserver(entries => {
          entries.forEach(entry => {
            if (entry.isIntersecting) {
              renderThumbnail(Number(entry.target.dataset.page));
              thumbObserver.unobserve(entry.target);
            }
          });
        }, { root: thumbsList, rootMargin: '200px 0px' });
        qsa('.mv-thumb', thumbsList).forEach(el => thumbObserver.observe(el));
      } else {
        for (let i = 1; i <= Math.min(cap, 20); i++) renderThumbnail(i);
      }
      updateThumbsActive();
    }

    function toggleSidebar() {
      readerBody.classList.toggle('thumbs-hidden');
      setTimeout(() => { if (!isDestroyed) renderPage(); }, 220);
    }

    function toggleFull() {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else if (root.requestFullscreen) root.requestFullscreen().catch(() => {});
    }

    $('mvToggleSidebar').addEventListener('click', toggleSidebar);
    $('mvPrevPage').addEventListener('click', () => goToPage(currentPage - 1));
    $('mvNextPage').addEventListener('click', () => goToPage(currentPage + 1));
    pageInput.addEventListener('change', () => goToPage(Number(pageInput.value)));
    $('mvZoomIn').addEventListener('click', () => setZoom(fitMode ? 1.25 : zoom + 0.2));
    $('mvZoomOut').addEventListener('click', () => setZoom(fitMode ? 0.8 : zoom - 0.2));
    $('mvRotate').addEventListener('click', () => { rotation = (rotation + 90) % 360; renderPage(); });
    $('mvReaderFull').addEventListener('click', toggleFull);

    thumbsList.addEventListener('click', (e) => {
      const btn = e.target.closest('.mv-thumb[data-page]');
      if (btn) goToPage(Number(btn.dataset.page));
    });

    function onKey(e) {
      if (isDestroyed) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      if (!isTopModal(root)) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); goToPage(currentPage - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); goToPage(currentPage + 1); }
      else if (e.key === '+' || e.key === '=') setZoom(fitMode ? 1.25 : zoom + 0.2);
      else if (e.key === '-') setZoom(fitMode ? 0.8 : zoom - 0.2);
      else if (e.key === 'f' || e.key === 'F') toggleFull();
    }
    document.addEventListener('keydown', onKey);

    let resizeTimer = null;
    function onResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { if (!isDestroyed && pdf) renderPage(); }, 180);
    }
    window.addEventListener('resize', onResize);

    setState(ICONS.spinner + '<span>Abriendo libro...</span>', true);
    loadPdfJs().then(async (lib) => {
      if (isDestroyed) return;
      const task = lib.getDocument({ url, cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/', cMapPacked: true });
      pdf = await task.promise;
      if (isDestroyed) return;
      pageTotal.textContent = pdf.numPages;
      pageInput.max = pdf.numPages;
      let saved = 1;
      try { saved = parseInt(localStorage.getItem('mv_book_page_' + opts.mediaId) || '1', 10); } catch (_) {}
      currentPage = Math.min(pdf.numPages, Math.max(1, saved || 1));
      buildThumbs();
      renderPage();
    }).catch(err => {
      console.error(err);
      setState(`<div class="mv-error">No se pudo abrir el PDF aquí. <a href="${esc(url)}" target="_blank" rel="noopener">Abrir el archivo</a></div>`);
    });

    cleanupFn = () => {
      isDestroyed = true;
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      clearTimeout(resizeTimer);
      if (thumbObserver) thumbObserver.disconnect();
      if (renderTask) { try { renderTask.cancel(); } catch (_) {} }
      if (pdf && pdf.destroy) pdf.destroy().catch(() => {});
    };
  }

  window.MediaViewer = { mountVideo, mountPdf, destroy };
})();
