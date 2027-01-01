(function () {
  "use strict";

  const DATA = window.TOUR_DATA;
  const STOPS = DATA.stops;
  const SPEEDS = [0.85, 1, 1.25, 1.5];
  const STORAGE_DONE = "roma_audioguide_done_v1";
  const STORAGE_THEME = "roma_audioguide_theme_v1";
  const STORAGE_AUTOPLAY = "roma_audioguide_autoplay_v1";
  const CACHE_NAME = "audioguia-roma-v1";

  // State
  const state = {
    view: "home", // "home" | "detail"
    filter: "coliseo", // "coliseo" | "recorrido" | "all"
    selectedStopId: STOPS[0].id, // highlighted on the map & dock
    currentStopId: null, // loaded in audio element
    detailStopId: STOPS[0].id,
    detailTab: "highlights", // "highlights" | "transcript"
    isPlaying: false,
    speedIndex: 1,
    autoplayNext: localStorage.getItem(STORAGE_AUTOPLAY) === "true",
    doneIds: new Set(JSON.parse(localStorage.getItem(STORAGE_DONE) || "[]")),
    activeCueIndex: -1,
    isScrubbing: false,
    offlineReady: false,
  };

  // DOM References
  const $ = (id) => document.getElementById(id);
  const audioEl = $("audioEl");
  const homeView = $("homeView");
  const detailView = $("detailView");
  const mapSvgHost = $("mapSvgHost");
  const mapDock = $("mapDock");
  const mapTitle = $("mapTitle");
  const mapHint = $("mapHint");
  const stopsList = $("stopsList");
  const listHeading = $("listHeading");
  const listMeta = $("listMeta");
  const heroDuration = $("heroDuration");
  const heroProgress = $("heroProgress");
  const heroStartBtn = $("heroStartBtn");
  const heroStartLabel = $("heroStartLabel");

  // Detail elements
  const detailImg = $("detailImg");
  const detailKicker = $("detailKicker");
  const detailTitle = $("detailTitle");
  const detailSubtitle = $("detailSubtitle");
  const detailWhere = $("detailWhere");
  const detailDoneBtn = $("detailDoneBtn");
  const detailDoneLabel = $("detailDoneLabel");
  const scrubber = $("scrubber");
  const currentTimeLabel = $("currentTimeLabel");
  const durationTimeLabel = $("durationTimeLabel");
  const playPauseBtn = $("playPauseBtn");
  const playPauseIcon = $("playPauseIcon");
  const prevTrackBtn = $("prevTrackBtn");
  const nextTrackBtn = $("nextTrackBtn");
  const speedBtn = $("speedBtn");
  const autoplayToggle = $("autoplayToggle");
  const autoplayLabel = $("autoplayLabel");
  const highlightsPanel = $("highlightsPanel");
  const highlightsList = $("highlightsList");
  const tagsList = $("tagsList");
  const transcriptPanel = $("transcriptPanel");
  const transcriptCues = $("transcriptCues");
  const nextStopCard = $("nextStopCard");
  const nextStopTitle = $("nextStopTitle");

  // Mini player
  const miniPlayer = $("miniPlayer");
  const miniProgressFill = $("miniProgressFill");
  const miniThumb = $("miniThumb");
  const miniKicker = $("miniKicker");
  const miniTitle = $("miniTitle");
  const miniPlayIcon = $("miniPlayIcon");

  // Share & Offline & Theme
  const shareModal = $("shareModal");
  const qrHost = $("qrHost");
  const shareUrlBox = $("shareUrlBox");
  const offlineBtn = $("offlineBtn");
  const offlineBtnLabel = $("offlineBtnLabel");
  const offlineBanner = $("offlineBanner");
  const offlineBannerText = $("offlineBannerText");
  const offlineProgressFill = $("offlineProgressFill");
  const themeBtn = $("themeBtn");
  const themeIcon = $("themeIcon");
  const toastEl = $("toast");

  const ICON_PLAY = '<polygon points="7 4 20 12 7 20 7 4"/>';
  const ICON_PAUSE = '<rect x="6" y="4" width="4.2" height="16" rx="1"/><rect x="13.8" y="4" width="4.2" height="16" rx="1"/>';
  const ICON_MOON = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
  const ICON_SUN = '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>';

  // Helpers
  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const s = Math.floor(seconds);
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${rem < 10 ? "0" : ""}${rem}`;
  }

  function getStop(id) {
    return STOPS.find((s) => s.id === id) || STOPS[0];
  }

  function getStopIndex(id) {
    return STOPS.findIndex((s) => s.id === id);
  }

  function getFilteredStops() {
    if (state.filter === "coliseo") return STOPS.filter((s) => s.section === "coliseo");
    if (state.filter === "recorrido") return STOPS.filter((s) => s.section === "recorrido");
    return STOPS;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("visible"), 2600);
  }

  function saveDone() {
    localStorage.setItem(STORAGE_DONE, JSON.stringify([...state.doneIds]));
  }

  function markDone(stopId, isDone = true) {
    if (isDone) state.doneIds.add(stopId);
    else state.doneIds.delete(stopId);
    saveDone();
    renderHeaderProgress();
    renderInteractiveMap();
    renderStopsList();
    if (state.view === "detail" && state.detailStopId === stopId) {
      updateDetailDoneBtn();
    }
  }

  // Theme
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    themeIcon.innerHTML = theme === "dark" ? ICON_SUN : ICON_MOON;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", theme === "dark" ? "#15120F" : "#9E3A26");
    localStorage.setItem(STORAGE_THEME, theme);
  }

  // Header stats
  function renderHeaderProgress() {
    const totalSec = STOPS.reduce((acc, s) => acc + s.duration, 0);
    const totalMin = Math.round(totalSec / 60);
    heroDuration.textContent = `${STOPS.length} paradas · ~${totalMin} min`;
    heroProgress.textContent = `${state.doneIds.size}/${STOPS.length} escuchadas`;

    // Find first unlistened stop for smart CTA
    const nextUnlistened = STOPS.find((s) => !state.doneIds.has(s.id)) || STOPS[0];
    if (state.doneIds.size === 0) {
      heroStartLabel.textContent = "Empezar Parada 1";
    } else if (state.doneIds.size === STOPS.length) {
      heroStartLabel.textContent = "Repetir desde Parada 1";
    } else {
      heroStartLabel.textContent = `Continuar · Parada ${nextUnlistened.number}`;
    }
  }

  // =========================================================================
  // INTERACTIVE ARCHITECTURAL WALKING MAPS (COLISEO 1-5 & FORO-PANTEÓN 6-9)
  // =========================================================================

  function buildColosseumSvg() {
    const colStops = STOPS.filter((s) => s.section === "coliseo");
    const coords = {
      "parada-01": { x: 205, y: 54, label: "1. Plaza Norte", lx: 205, ly: 22, lw: 92 },
      "parada-02": { x: 318, y: 108, label: "2. Bóvedas", lx: 368, ly: 82, lw: 76 },
      "parada-03": { x: 215, y: 164, label: "3. Hipogeo", lx: 215, ly: 197, lw: 76 },
      "parada-04": { x: 215, y: 264, label: "4. Pared sur", lx: 215, ly: 296, lw: 84 },
      "parada-05": { x: 472, y: 168, label: "5. Ludus Magnus", lx: 468, ly: 205, lw: 104 },
    };

    const pinsMarkup = colStops
      .map((s) => {
        const p = coords[s.id];
        const isSelected = state.selectedStopId === s.id;
        const isCurrent = state.currentStopId === s.id;
        const isPlaying = isCurrent && state.isPlaying;
        const isDone = state.doneIds.has(s.id);
        const cls = [
          "map-pin-group",
          isSelected ? "is-selected" : "",
          isCurrent ? "is-active" : "",
          isPlaying ? "is-playing" : "",
          isDone ? "is-done" : "",
        ]
          .filter(Boolean)
          .join(" ");

        return `
          <g class="${cls}" data-pin-id="${s.id}" role="button" tabindex="0" aria-label="Parada ${s.number}: ${escapeHtml(s.shortTitle)}">
            <circle class="map-pin-pulse" cx="${p.x}" cy="${p.y}" r="15" />
            <circle class="map-pin-shadow" cx="${p.x}" cy="${p.y + 3}" r="15.5" />
            <circle class="map-pin-circle" cx="${p.x}" cy="${p.y}" r="15" />
            <text class="map-pin-text" x="${p.x}" y="${p.y}">${s.number}</text>
            <rect class="map-pin-label-bg" x="${p.lx - p.lw / 2}" y="${p.ly - 9.5}" width="${p.lw}" height="19" rx="9.5" />
            <text class="map-pin-label" x="${p.lx}" y="${p.ly}">${p.label}</text>
            <circle class="map-pin-hit" cx="${p.x}" cy="${p.y}" r="28" />
          </g>
        `;
      })
      .join("");

    return `
      <svg class="colosseum-svg" viewBox="0 0 560 324" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plano interactivo de las 5 paradas del Coliseo de Roma">
        <defs>
          <marker id="arrowTerracotta" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--accent)" />
          </marker>
        </defs>

        <!-- Subtle archaeological architectural ground lines -->
        <line x1="20" y1="30" x2="540" y2="30" stroke="var(--border)" stroke-width="0.6" stroke-dasharray="3 5" />
        <line x1="20" y1="164" x2="540" y2="164" stroke="var(--border)" stroke-width="0.6" stroke-dasharray="3 5" />
        <line x1="215" y1="14" x2="215" y2="310" stroke="var(--border)" stroke-width="0.6" stroke-dasharray="3 5" />

        <!-- Compass Rose -->
        <g transform="translate(520, 40)" opacity="0.72">
          <circle cx="0" cy="0" r="15" fill="none" stroke="var(--border-strong)" stroke-width="1" />
          <path d="M 0 -11 L 3.2 -2 L 0 -4 L -3.2 -2 Z" fill="var(--accent)" />
          <path d="M 0 11 L 2.5 2 L 0 4 L -2.5 2 Z" fill="var(--ink-soft)" />
          <text x="0" y="-18" text-anchor="middle" font-family="var(--font-mono)" font-size="9.5" font-weight="700" fill="var(--ink-muted)">N</text>
        </g>

        <!-- Arco de Constantino (West / Top-Left landmark) -->
        <g transform="translate(46, 80)">
          <rect x="-18" y="-12" width="36" height="24" rx="3" fill="var(--bg-subtle)" stroke="var(--border-strong)" stroke-width="1.3" />
          <line x1="-8" y1="-12" x2="-8" y2="12" stroke="var(--border-strong)" stroke-width="1" />
          <line x1="8" y1="-12" x2="8" y2="12" stroke="var(--border-strong)" stroke-width="1" />
          <text class="map-landmark-text" x="0" y="25" text-anchor="middle">Arco de</text>
          <text class="map-landmark-text" x="0" y="36" text-anchor="middle">Constantino</text>
        </g>

        <!-- Colosseum Outer Shell (Intact North 4-story ring vs Broken South wall) -->
        <!-- Ghost footprint of missing south outer ring -->
        <ellipse cx="215" cy="164" rx="146" ry="104" fill="none" stroke="var(--border-strong)" stroke-width="1.4" stroke-dasharray="4 4" />

        <!-- Intact North Outer Wall (thick travertine arc) -->
        <path d="M 74 190 A 146 104 0 1 1 356 190" fill="none" stroke="var(--gold)" stroke-width="11" stroke-linecap="butt" opacity="0.28" />
        <path d="M 74 190 A 146 104 0 1 1 356 190" fill="none" stroke="var(--ink-muted)" stroke-width="2.2" />

        <!-- Inner Structural Ambulatory Ring & Cavea -->
        <ellipse cx="215" cy="164" rx="122" ry="84" fill="var(--bg-subtle)" fill-opacity="0.65" stroke="var(--border-strong)" stroke-width="1.5" />
        <ellipse cx="215" cy="164" rx="96" ry="64" fill="none" stroke="var(--border)" stroke-width="1" stroke-dasharray="2 3" />

        <!-- Radial Vomitoria Lines -->
        <g stroke="var(--border)" stroke-width="0.9" opacity="0.8">
          <line x1="215" y1="80" x2="215" y2="118" />
          <line x1="215" y1="210" x2="215" y2="248" />
          <line x1="93" y1="164" x2="145" y2="164" />
          <line x1="285" y1="164" x2="337" y2="164" />
          <line x1="129" y1="105" x2="166" y2="132" />
          <line x1="301" y1="105" x2="264" y2="132" />
          <line x1="129" y1="223" x2="166" y2="196" />
          <line x1="301" y1="223" x2="264" y2="196" />
        </g>

        <!-- Arena & Exposed Underground Hypogeum Labyrinth -->
        <ellipse cx="215" cy="164" rx="70" ry="44" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.8" />
        <!-- Reconstructed wooden arena sector (east side) -->
        <path d="M 248 125 A 70 44 0 0 1 248 203 Z" fill="var(--gold)" fill-opacity="0.22" />
        <!-- Hypogeum brick labyrinth ribs -->
        <g stroke="var(--accent)" stroke-width="1.2" opacity="0.45">
          <line x1="160" y1="150" x2="242" y2="150" />
          <line x1="154" y1="159" x2="246" y2="159" />
          <line x1="154" y1="169" x2="246" y2="169" />
          <line x1="160" y1="178" x2="242" y2="178" />
        </g>

        <!-- Underground Tunnel to Ludus Magnus -->
        <path d="M 337 164 L 424 166" stroke="var(--gold)" stroke-width="4" stroke-dasharray="3 4" opacity="0.65" />
        <text class="map-landmark-text" x="382" y="154" text-anchor="middle" style="font-size:8px">Túnel</text>

        <!-- Ludus Magnus Excavated Mini-Arena (East / Via Labicana) -->
        <g transform="translate(472, 168)">
          <rect x="-48" y="-34" width="96" height="68" rx="10" fill="var(--bg-subtle)" fill-opacity="0.7" stroke="var(--border-strong)" stroke-width="1.3" stroke-dasharray="3 2" />
          <ellipse cx="0" cy="0" rx="30" ry="18" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.3" />
          <text class="map-landmark-text" x="0" y="-42" text-anchor="middle">Via Labicana</text>
        </g>

        <!-- Landmark Callouts -->
        <text class="map-landmark-text" x="112" y="54" text-anchor="middle">Fachada Norte</text>
        <text class="map-landmark-text" x="112" y="65" text-anchor="middle">(4 pisos)</text>
        <text class="map-landmark-text" x="98" y="274" text-anchor="middle">Via Celio Vibenna</text>
        <text class="map-landmark-text" x="334" y="272" text-anchor="middle">Anillo exterior caído</text>

        <!-- Directional Walking Path (Sentido de la visita 1 -> 2 -> 3 -> 4 -> 5) -->
        <path class="route-flow-line" d="M 222 57 C 276 62, 304 78, 312 92" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 304 119 C 280 138, 256 150, 234 159" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 215 182 C 215 208, 215 224, 215 245" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 233 262 C 330 256, 408 232, 456 186" marker-end="url(#arrowTerracotta)" />

        <!-- Interactive Numbered Pins -->
        ${pinsMarkup}
      </svg>
    `;
  }

  function buildImperialRouteSvg() {
    const recStops = STOPS.filter((s) => s.section === "recorrido");
    const coords = {
      "parada-06": { x: 392, y: 206, label: "6. Vía Sacra y Tito", lx: 392, ly: 239, lw: 112 },
      "parada-07": { x: 294, y: 156, label: "7. Majencio y Vestales", lx: 334, ly: 122, lw: 128 },
      "parada-08": { x: 196, y: 184, label: "8. Corazón del Foro", lx: 192, ly: 218, lw: 114 },
      "parada-09": { x: 96, y: 74, label: "9. El Panteón", lx: 96, ly: 114, lw: 92 },
    };

    const pinsMarkup = recStops
      .map((s) => {
        const p = coords[s.id];
        const isSelected = state.selectedStopId === s.id;
        const isCurrent = state.currentStopId === s.id;
        const isPlaying = isCurrent && state.isPlaying;
        const isDone = state.doneIds.has(s.id);
        const cls = [
          "map-pin-group",
          isSelected ? "is-selected" : "",
          isCurrent ? "is-active" : "",
          isPlaying ? "is-playing" : "",
          isDone ? "is-done" : "",
        ]
          .filter(Boolean)
          .join(" ");

        return `
          <g class="${cls}" data-pin-id="${s.id}" role="button" tabindex="0" aria-label="Parada ${s.number}: ${escapeHtml(s.shortTitle)}">
            <circle class="map-pin-pulse" cx="${p.x}" cy="${p.y}" r="15" />
            <circle class="map-pin-shadow" cx="${p.x}" cy="${p.y + 3}" r="15.5" />
            <circle class="map-pin-circle" cx="${p.x}" cy="${p.y}" r="15" />
            <text class="map-pin-text" x="${p.x}" y="${p.y}">${s.number}</text>
            <rect class="map-pin-label-bg" x="${p.lx - p.lw / 2}" y="${p.ly - 9.5}" width="${p.lw}" height="19" rx="9.5" />
            <text class="map-pin-label" x="${p.lx}" y="${p.ly}">${p.label}</text>
            <circle class="map-pin-hit" cx="${p.x}" cy="${p.y}" r="28" />
          </g>
        `;
      })
      .join("");

    return `
      <svg class="colosseum-svg" viewBox="0 0 560 296" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plano interactivo del recorrido desde el Coliseo al Foro Romano y el Panteón">
        <defs>
          <marker id="arrowImperial" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--accent)" />
          </marker>
        </defs>

        <!-- Zone backdrops -->
        <rect x="148" y="98" width="298" height="162" rx="22" fill="var(--bg-subtle)" fill-opacity="0.48" stroke="var(--border)" stroke-width="1" stroke-dasharray="4 4" />
        <text class="map-landmark-text" x="296" y="278" text-anchor="middle">Área del Foro Romano y Palatino</text>

        <path d="M 24 20 L 252 20 L 218 130 L 24 130 Z" fill="var(--gold)" fill-opacity="0.08" stroke="var(--border)" stroke-width="1" stroke-dasharray="3 4" />
        <text class="map-landmark-text" x="186" y="42" text-anchor="middle">Campo de Marte</text>

        <!-- Compass Rose -->
        <g transform="translate(520, 40)" opacity="0.72">
          <circle cx="0" cy="0" r="15" fill="none" stroke="var(--border-strong)" stroke-width="1" />
          <path d="M 0 -11 L 3.2 -2 L 0 -4 L -3.2 -2 Z" fill="var(--accent)" />
          <path d="M 0 11 L 2.5 2 L 0 4 L -2.5 2 Z" fill="var(--ink-soft)" />
          <text x="0" y="-18" text-anchor="middle" font-family="var(--font-mono)" font-size="9.5" font-weight="700" fill="var(--ink-muted)">N</text>
        </g>

        <!-- Colosseum starting silhouette (Bottom-Right) -->
        <g transform="translate(496, 214)" opacity="0.82">
          <ellipse cx="0" cy="0" rx="34" ry="24" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="2" />
          <ellipse cx="0" cy="0" rx="18" ry="11" fill="var(--bg-elevated)" stroke="var(--border-strong)" stroke-width="1" />
          <text class="map-landmark-text" x="0" y="38" text-anchor="middle">Inicio: Coliseo</text>
        </g>

        <!-- Pantheon architectural circular plan (Top-Left) -->
        <g transform="translate(96, 74)" opacity="0.82">
          <circle cx="0" cy="0" r="30" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="2" />
          <circle cx="0" cy="0" r="22" fill="none" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="2 2" />
          <rect x="-14" y="-39" width="28" height="11" rx="2" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="1.3" />
        </g>

        <!-- Capitolio hill cue -->
        <text class="map-landmark-text" x="108" y="186" text-anchor="middle">Capitolio</text>

        <!-- Directional walking path Coliseo -> 6 -> 7 -> 8 -> 9 -->
        <path class="route-flow-line" d="M 460 212 C 440 210, 426 209, 412 208" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 378 197 C 350 181, 330 171, 312 164" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 276 162 C 252 170, 234 176, 215 181" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 183 170 C 148 140, 128 115, 110 92" marker-end="url(#arrowImperial)" />

        <!-- Interactive Numbered Pins -->
        ${pinsMarkup}
      </svg>
    `;
  }

  function renderInteractiveMap() {
    const selectedStop = getStop(state.selectedStopId);
    const showImperial =
      state.filter === "recorrido" ||
      (state.filter === "all" && selectedStop.section === "recorrido");

    if (showImperial) {
      mapTitle.textContent = "Plano del eje · Foro Romano y Panteón";
      mapHint.textContent = "Del Coliseo al Panteón (6 → 9) · Toca un número y dale al play";
      mapSvgHost.innerHTML = buildImperialRouteSvg();
    } else {
      mapTitle.textContent = "Plano de visita · El Coliseo";
      mapHint.textContent = "Sigue el sentido de la visita (1 → 5) o toca cualquier número";
      mapSvgHost.innerHTML = buildColosseumSvg();
    }

    // Bind pin clicks & keyboard activation
    mapSvgHost.querySelectorAll("[data-pin-id]").forEach((el) => {
      const handleSelect = () => {
        const id = el.getAttribute("data-pin-id");
        if (state.selectedStopId === id) {
          // Tapping the already selected pin toggles play immediately!
          togglePlayForStop(id);
        } else {
          state.selectedStopId = id;
          renderInteractiveMap();
          renderMapDock();
        }
      };
      el.addEventListener("click", handleSelect);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleSelect();
        }
      });
    });

    renderMapDock();
  }

  function renderMapDock() {
    const stop = getStop(state.selectedStopId);
    const isThisPlaying = state.currentStopId === stop.id && state.isPlaying;
    const isDone = state.doneIds.has(stop.id);
    const playLabel = isThisPlaying ? `Pausar Parada ${stop.number}` : `Escuchar Parada ${stop.number}`;
    const playIcon = isThisPlaying ? ICON_PAUSE : ICON_PLAY;

    mapDock.innerHTML = `
      <div class="map-dock-top">
        <img class="map-dock-thumb" src="${stop.image}" alt="${escapeHtml(stop.shortTitle)}" />
        <div class="map-dock-info">
          <div class="map-dock-kicker">
            <span>Parada ${stop.number} · ${escapeHtml(stop.sectionLabel)}</span>
            <span>· ${formatTime(stop.duration)}</span>
            ${isDone ? '<span style="color:var(--olive)">· ✓ Escuchada</span>' : ""}
          </div>
          <h3 class="map-dock-title">${escapeHtml(stop.title)}</h3>
        </div>
      </div>
      <p class="map-dock-where"><strong>Dónde pararte</strong>${escapeHtml(stop.whereToStand)}</p>
      <div class="map-dock-actions">
        <button id="dockPlayBtn" class="btn-primary">
          <svg viewBox="0 0 24 24" fill="currentColor">${playIcon}</svg>
          <span>${playLabel}</span>
        </button>
        <button id="dockOpenBtn" class="btn-secondary">Ver guía y texto</button>
      </div>
    `;

    $("dockPlayBtn").addEventListener("click", () => togglePlayForStop(stop.id));
    $("dockOpenBtn").addEventListener("click", () => openStopDetail(stop.id, false));
  }

  // =========================================================================
  // STOPS LIST RENDERING
  // =========================================================================

  function renderStopsList() {
    const items = getFilteredStops();
    if (state.filter === "coliseo") {
      listHeading.textContent = "Las 5 paradas del Coliseo";
      listMeta.textContent = "Orden exacto de visita";
    } else if (state.filter === "recorrido") {
      listHeading.textContent = "Foro Romano y Panteón";
      listMeta.textContent = "Continuación · 4 paradas";
    } else {
      listHeading.textContent = "Recorrido completo de Roma";
      listMeta.textContent = "9 paradas narradas";
    }

    stopsList.innerHTML = items
      .map((stop) => {
        const isCurrent = state.currentStopId === stop.id;
        const isPlaying = isCurrent && state.isPlaying;
        const isDone = state.doneIds.has(stop.id);
        return `
          <article class="stop-card ${isCurrent ? "is-current" : ""}" data-open-stop="${stop.id}">
            <div class="stop-thumb">
              <img src="${stop.image}" alt="${escapeHtml(stop.shortTitle)}" loading="lazy" />
              <span class="stop-num-badge">${String(stop.number).padStart(2, "0")}</span>
            </div>
            <div class="stop-info">
              <div class="stop-meta-line">
                <span>${escapeHtml(stop.sectionLabel)}</span>
                <span class="dur">${formatTime(stop.duration)}</span>
                ${isDone ? '<span class="stop-done-pill">✓ Escuchada</span>' : ""}
              </div>
              <h3 class="stop-card-title">${escapeHtml(stop.title)}</h3>
              <p class="stop-card-sub">${escapeHtml(stop.subtitle)}</p>
            </div>
            <button class="stop-play-btn" data-quick-play="${stop.id}" aria-label="${isPlaying ? "Pausar" : "Reproducir"} parada ${stop.number}">
              <svg viewBox="0 0 24 24" fill="currentColor">${isPlaying ? ICON_PAUSE : ICON_PLAY}</svg>
            </button>
          </article>
        `;
      })
      .join("");

    stopsList.querySelectorAll("[data-open-stop]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-quick-play]")) return;
        const id = card.getAttribute("data-open-stop");
        openStopDetail(id, false);
      });
    });

    stopsList.querySelectorAll("[data-quick-play]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = btn.getAttribute("data-quick-play");
        state.selectedStopId = id;
        togglePlayForStop(id);
      });
    });
  }

  // =========================================================================
  // STOP DETAIL VIEW & SYNCED TRANSCRIPT
  // =========================================================================

  function updateDetailDoneBtn() {
    const isDone = state.doneIds.has(state.detailStopId);
    detailDoneBtn.classList.toggle("is-done", isDone);
    detailDoneLabel.textContent = isDone ? "Escuchada" : "Marcar escuchada";
  }

  function renderDetailView(stopId) {
    const stop = getStop(stopId);
    const idx = getStopIndex(stopId);
    state.detailStopId = stop.id;
    state.selectedStopId = stop.id;

    detailImg.src = stop.image;
    detailImg.alt = stop.shortTitle;
    detailKicker.textContent = `Parada ${String(stop.number).padStart(2, "0")} de ${STOPS.length} · ${stop.sectionLabel}`;
    detailTitle.textContent = stop.title;
    detailSubtitle.textContent = stop.subtitle;
    detailWhere.textContent = stop.whereToStand;
    updateDetailDoneBtn();

    highlightsList.innerHTML = stop.highlights
      .map(
        (h) => `
        <div class="highlight-card">
          <h3>${escapeHtml(h.label)}</h3>
          <p>${escapeHtml(h.text)}</p>
        </div>
      `
      )
      .join("");

    tagsList.innerHTML = stop.tags.map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`).join("");

    transcriptCues.innerHTML = stop.cues
      .map(
        (c, i) => `
        <button class="cue-line" data-cue-idx="${i}" data-cue-start="${c.start}">
          <span class="cue-time">${formatTime(c.start)}</span>${escapeHtml(c.text)}
        </button>
      `
      )
      .join("");

    transcriptCues.querySelectorAll(".cue-line").forEach((btn) => {
      btn.addEventListener("click", () => {
        const start = parseFloat(btn.getAttribute("data-cue-start"));
        seekAndPlayStop(stop.id, start);
      });
    });

    prevTrackBtn.disabled = idx <= 0;
    nextTrackBtn.disabled = idx >= STOPS.length - 1;

    if (idx < STOPS.length - 1) {
      const next = STOPS[idx + 1];
      nextStopTitle.textContent = `${next.number}. ${next.title}`;
      nextStopCard.classList.remove("hidden");
      nextStopCard.onclick = () => openStopDetail(next.id, state.isPlaying);
    } else {
      nextStopCard.classList.add("hidden");
    }

    syncPlayerUI();
  }

  function openStopDetail(stopId, autoPlay = false) {
    state.view = "detail";
    renderDetailView(stopId);
    homeView.classList.add("hidden");
    detailView.classList.remove("hidden");
    miniPlayer.classList.remove("visible");
    window.scrollTo({ top: 0, behavior: "smooth" });
    history.replaceState(null, "", `#${stopId}`);
    if (autoPlay) {
      loadAndPlayStop(stopId);
    } else if (state.currentStopId !== stopId && !state.isPlaying) {
      loadStopAudio(stopId);
    }
  }

  function openHomeView() {
    state.view = "home";
    detailView.classList.add("hidden");
    homeView.classList.remove("hidden");
    history.replaceState(null, "", window.location.pathname);
    renderInteractiveMap();
    renderStopsList();
    updateMiniPlayerVisibility();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // =========================================================================
  // AUDIO ENGINE + MEDIA SESSION + SYNCED CUES
  // =========================================================================

  function loadStopAudio(stopId) {
    const stop = getStop(stopId);
    if (state.currentStopId !== stop.id) {
      state.currentStopId = stop.id;
      state.activeCueIndex = -1;
      audioEl.src = stop.audio;
      audioEl.playbackRate = SPEEDS[state.speedIndex];
      audioEl.load();
      updateMediaSession(stop);
    }
    syncPlayerUI();
  }

  function loadAndPlayStop(stopId) {
    loadStopAudio(stopId);
    const p = audioEl.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        showToast("Pulsa de nuevo para iniciar el audio");
      });
    }
  }

  function togglePlayForStop(stopId) {
    if (state.currentStopId === stopId && state.isPlaying) {
      audioEl.pause();
    } else {
      state.selectedStopId = stopId;
      loadAndPlayStop(stopId);
    }
  }

  function seekAndPlayStop(stopId, timeSec) {
    const needsLoad = state.currentStopId !== stopId;
    loadStopAudio(stopId);
    const applySeek = () => {
      audioEl.currentTime = Math.max(0, timeSec);
      audioEl.play().catch(() => {});
    };
    if (needsLoad && audioEl.readyState < 1) {
      audioEl.addEventListener("loadedmetadata", applySeek, { once: true });
    } else {
      applySeek();
    }
  }

  function updateMediaSession(stop) {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: `Parada ${stop.number}: ${stop.shortTitle}`,
      artist: "Audioguía Roma · Coliseo",
      album: stop.sectionLabel,
      artwork: [
        { src: new URL(stop.image, window.location.href).href, sizes: "1280x720", type: "image/jpeg" },
      ],
    });

    const handlers = [
      ["play", () => audioEl.play()],
      ["pause", () => audioEl.pause()],
      ["seekbackward", () => { audioEl.currentTime = Math.max(0, audioEl.currentTime - 15); }],
      ["seekforward", () => { audioEl.currentTime = Math.min(audioEl.duration || 0, audioEl.currentTime + 15); }],
      ["previoustrack", () => stepTrack(-1)],
      ["nexttrack", () => stepTrack(1)],
    ];
    for (const [action, fn] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, fn);
      } catch (_) {}
    }
  }

  function stepTrack(delta) {
    const refId = state.view === "detail" ? state.detailStopId : (state.currentStopId || state.selectedStopId);
    const idx = getStopIndex(refId);
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= STOPS.length) return;
    const nextStop = STOPS[nextIdx];
    const shouldPlay = state.isPlaying;
    if (state.view === "detail") {
      openStopDetail(nextStop.id, shouldPlay);
    } else {
      state.selectedStopId = nextStop.id;
      if (shouldPlay) loadAndPlayStop(nextStop.id);
      renderInteractiveMap();
    }
  }

  function updateMiniPlayerVisibility() {
    if (state.view === "home" && state.currentStopId) {
      const stop = getStop(state.currentStopId);
      miniThumb.src = stop.image;
      miniKicker.textContent = `Parada ${stop.number} · ${stop.sectionLabel}`;
      miniTitle.textContent = stop.title;
      miniPlayIcon.innerHTML = state.isPlaying ? ICON_PAUSE : ICON_PLAY;
      miniPlayer.classList.add("visible");
    } else {
      miniPlayer.classList.remove("visible");
    }
  }

  function syncPlayerUI() {
    const isDetailCurrent = state.currentStopId === state.detailStopId;
    const detailStop = getStop(state.detailStopId);
    const dur = isDetailCurrent && Number.isFinite(audioEl.duration) ? audioEl.duration : detailStop.duration;
    const cur = isDetailCurrent ? audioEl.currentTime : 0;

    playPauseIcon.innerHTML = isDetailCurrent && state.isPlaying ? ICON_PAUSE : ICON_PLAY;
    durationTimeLabel.textContent = formatTime(dur);
    if (!state.isScrubbing) {
      currentTimeLabel.textContent = formatTime(cur);
      scrubber.max = dur || 100;
      scrubber.value = cur;
      const pct = dur > 0 ? (cur / dur) * 100 : 0;
      scrubber.style.background = `linear-gradient(to right, var(--accent) ${pct}%, var(--bg-subtle) ${pct}%)`;
    }

    if (state.currentStopId) {
      const activeDur = Number.isFinite(audioEl.duration) ? audioEl.duration : getStop(state.currentStopId).duration;
      const pct = activeDur > 0 ? (audioEl.currentTime / activeDur) * 100 : 0;
      miniProgressFill.style.width = `${Math.min(100, pct)}%`;
    }

    updateMiniPlayerVisibility();
    if (state.view === "home") {
      renderInteractiveMap();
      renderStopsList();
    }
  }

  function updateActiveCue(timeSec) {
    if (state.view !== "detail" || state.currentStopId !== state.detailStopId) return;
    const stop = getStop(state.detailStopId);
    const cues = stop.cues || [];
    let found = -1;
    for (let i = 0; i < cues.length; i++) {
      if (timeSec >= cues[i].start - 0.15 && timeSec <= cues[i].end + 0.35) {
        found = i;
        break;
      }
    }
    if (found !== state.activeCueIndex) {
      state.activeCueIndex = found;
      transcriptCues.querySelectorAll(".cue-line").forEach((el, idx) => {
        const active = idx === found;
        el.classList.toggle("is-active", active);
        if (active && state.detailTab === "transcript") {
          el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      });
    }
  }

  // Audio Events
  audioEl.addEventListener("play", () => {
    state.isPlaying = true;
    syncPlayerUI();
  });

  audioEl.addEventListener("pause", () => {
    state.isPlaying = false;
    syncPlayerUI();
  });

  audioEl.addEventListener("loadedmetadata", () => {
    syncPlayerUI();
  });

  audioEl.addEventListener("timeupdate", () => {
    const dur = audioEl.duration;
    const cur = audioEl.currentTime;
    if (state.currentStopId && Number.isFinite(dur) && dur > 0) {
      if (cur / dur >= 0.85 && !state.doneIds.has(state.currentStopId)) {
        markDone(state.currentStopId, true);
      }
    }
    if (state.view === "detail" && state.currentStopId === state.detailStopId && !state.isScrubbing) {
      currentTimeLabel.textContent = formatTime(cur);
      scrubber.value = cur;
      const pct = dur > 0 ? (cur / dur) * 100 : 0;
      scrubber.style.background = `linear-gradient(to right, var(--accent) ${pct}%, var(--bg-subtle) ${pct}%)`;
      updateActiveCue(cur);
    }
    if (Number.isFinite(dur) && dur > 0) {
      miniProgressFill.style.width = `${Math.min(100, (cur / dur) * 100)}%`;
    }
  });

  audioEl.addEventListener("ended", () => {
    state.isPlaying = false;
    if (state.currentStopId) markDone(state.currentStopId, true);
    const idx = getStopIndex(state.currentStopId);
    if (state.autoplayNext && idx >= 0 && idx < STOPS.length - 1) {
      const next = STOPS[idx + 1];
      if (state.view === "detail") openStopDetail(next.id, true);
      else {
        state.selectedStopId = next.id;
        loadAndPlayStop(next.id);
      }
      showToast(`Siguiente: Parada ${next.number}`);
    } else {
      syncPlayerUI();
      if (idx < STOPS.length - 1) {
        showToast("Parada completada · Camina hacia la siguiente");
      } else {
        showToast("¡Recorrido completado!");
      }
    }
  });

  // =========================================================================
  // OFFLINE CACHING FOR THICK COLOSSEUM WALLS
  // =========================================================================

  async function checkOfflineStatus() {
    if (!("caches" in window)) return;
    try {
      const cache = await caches.open(CACHE_NAME);
      const checks = await Promise.all(STOPS.map((s) => cache.match(s.audio)));
      if (checks.every(Boolean)) {
        state.offlineReady = true;
        offlineBtn.classList.add("is-ready");
        offlineBtnLabel.textContent = "Lista offline";
      }
    } catch (_) {}
  }

  async function downloadAllOffline() {
    if (!("caches" in window)) {
      showToast("Tu navegador no permite guardado sin conexión");
      return;
    }
    offlineBanner.classList.add("visible");
    offlineProgressFill.style.width = "4%";
    offlineBannerText.textContent = "Descargando las 9 pistas de audio para escuchar sin cobertura…";

    try {
      const cache = await caches.open(CACHE_NAME);
      const urls = [
        "./",
        "./index.html",
        "./styles.css",
        "./app.js",
        "./qr.js",
        "./data/tour-data.js",
        ...new Set(STOPS.map((s) => s.image)),
        ...STOPS.map((s) => s.audio),
      ];
      let done = 0;
      for (const u of urls) {
        const res = await fetch(u);
        if (res.ok) await cache.put(u, res.clone());
        done++;
        const pct = Math.round((done / urls.length) * 100);
        offlineProgressFill.style.width = `${pct}%`;
        offlineBannerText.textContent = `Guardando audioguía sin conexión… ${pct}%`;
      }
      state.offlineReady = true;
      offlineBtn.classList.add("is-ready");
      offlineBtnLabel.textContent = "Lista offline";
      offlineBannerText.textContent = "¡Listo! Toda la audioguía funciona sin internet dentro del Coliseo.";
      showToast("Audioguía guardada para usar sin cobertura");
      setTimeout(() => offlineBanner.classList.remove("visible"), 3600);
    } catch (_) {
      offlineBannerText.textContent = "No se pudo completar la descarga. Comprueba tu conexión.";
      setTimeout(() => offlineBanner.classList.remove("visible"), 3500);
    }
  }

  // =========================================================================
  // SHARE & QR CODE MODAL
  // =========================================================================

  function getShareUrl() {
    const base = `${window.location.origin}${window.location.pathname}`;
    if (state.view === "detail" && state.detailStopId) {
      return `${base}#${state.detailStopId}`;
    }
    return base;
  }

  function openShareModal() {
    const url = getShareUrl();
    shareUrlBox.textContent = url;
    qrHost.innerHTML = window.generateQrSvg(url);
    shareModal.classList.add("open");
  }

  function closeShareModal() {
    shareModal.classList.remove("open");
  }

  // =========================================================================
  // EVENT BINDINGS & INIT
  // =========================================================================

  function bindEvents() {
    $("brandHomeBtn").addEventListener("click", openHomeView);
    $("backToListBtn").addEventListener("click", openHomeView);

    heroStartBtn.addEventListener("click", () => {
      const next = STOPS.find((s) => !state.doneIds.has(s.id)) || STOPS[0];
      openStopDetail(next.id, true);
    });

    // Route filter tabs
    document.querySelectorAll(".route-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const filter = tab.getAttribute("data-filter");
        state.filter = filter;
        document.querySelectorAll(".route-tab").forEach((t) => {
          const active = t === tab;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", String(active));
        });
        const filtered = getFilteredStops();
        if (!filtered.some((s) => s.id === state.selectedStopId)) {
          state.selectedStopId = filtered[0].id;
        }
        renderInteractiveMap();
        renderStopsList();
      });
    });

    // Map quick stepper arrows
    $("mapPrevBtn").addEventListener("click", () => {
      const filtered = getFilteredStops();
      const idx = filtered.findIndex((s) => s.id === state.selectedStopId);
      const nextIdx = (idx - 1 + filtered.length) % filtered.length;
      state.selectedStopId = filtered[nextIdx].id;
      renderInteractiveMap();
    });

    $("mapNextBtn").addEventListener("click", () => {
      const filtered = getFilteredStops();
      const idx = filtered.findIndex((s) => s.id === state.selectedStopId);
      const nextIdx = (idx + 1) % filtered.length;
      state.selectedStopId = filtered[nextIdx].id;
      renderInteractiveMap();
    });

    // Detail controls
    playPauseBtn.addEventListener("click", () => togglePlayForStop(state.detailStopId));
    prevTrackBtn.addEventListener("click", () => stepTrack(-1));
    nextTrackBtn.addEventListener("click", () => stepTrack(1));

    $("back15Btn").addEventListener("click", () => {
      if (state.currentStopId !== state.detailStopId) loadStopAudio(state.detailStopId);
      audioEl.currentTime = Math.max(0, audioEl.currentTime - 15);
    });

    $("fwd15Btn").addEventListener("click", () => {
      if (state.currentStopId !== state.detailStopId) loadStopAudio(state.detailStopId);
      const maxT = Number.isFinite(audioEl.duration) ? audioEl.duration : getStop(state.detailStopId).duration;
      audioEl.currentTime = Math.min(maxT, audioEl.currentTime + 15);
    });

    scrubber.addEventListener("input", () => {
      state.isScrubbing = true;
      currentTimeLabel.textContent = formatTime(parseFloat(scrubber.value));
      const pct = scrubber.max > 0 ? (scrubber.value / scrubber.max) * 100 : 0;
      scrubber.style.background = `linear-gradient(to right, var(--accent) ${pct}%, var(--bg-subtle) ${pct}%)`;
    });

    scrubber.addEventListener("change", () => {
      state.isScrubbing = false;
      const target = parseFloat(scrubber.value);
      if (state.currentStopId !== state.detailStopId) {
        seekAndPlayStop(state.detailStopId, target);
      } else {
        audioEl.currentTime = target;
      }
    });

    speedBtn.addEventListener("click", () => {
      state.speedIndex = (state.speedIndex + 1) % SPEEDS.length;
      const rate = SPEEDS[state.speedIndex];
      audioEl.playbackRate = rate;
      speedBtn.textContent = `${rate}×`;
      showToast(`Velocidad ${rate}×`);
    });

    autoplayToggle.addEventListener("click", () => {
      state.autoplayNext = !state.autoplayNext;
      localStorage.setItem(STORAGE_AUTOPLAY, String(state.autoplayNext));
      autoplayToggle.setAttribute("aria-pressed", String(state.autoplayNext));
      autoplayLabel.textContent = state.autoplayNext ? "Pasar a la siguiente" : "Pausar para caminar";
    });

    detailDoneBtn.addEventListener("click", () => {
      const nextVal = !state.doneIds.has(state.detailStopId);
      markDone(state.detailStopId, nextVal);
      showToast(nextVal ? "Parada marcada como escuchada" : "Parada desmarcada");
    });

    // Detail content tabs (Highlights vs Transcript)
    document.querySelectorAll(".detail-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-detail-tab");
        state.detailTab = mode;
        document.querySelectorAll(".detail-tab").forEach((t) => {
          const active = t === btn;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", String(active));
        });
        highlightsPanel.classList.toggle("hidden", mode !== "highlights");
        transcriptPanel.classList.toggle("hidden", mode !== "transcript");
      });
    });

    // Mini player actions
    $("miniOpenDetailBtn").addEventListener("click", () => {
      if (state.currentStopId) openStopDetail(state.currentStopId, false);
    });
    $("miniPlayBtn").addEventListener("click", () => {
      if (state.currentStopId) togglePlayForStop(state.currentStopId);
    });
    $("miniNextBtn").addEventListener("click", () => stepTrack(1));

    // Share modal
    $("shareBtn").addEventListener("click", openShareModal);
    $("detailShareBtn").addEventListener("click", openShareModal);
    $("closeShareModal").addEventListener("click", closeShareModal);
    shareModal.addEventListener("click", (e) => {
      if (e.target === shareModal) closeShareModal();
    });

    $("copyUrlBtn").addEventListener("click", async () => {
      const url = getShareUrl();
      try {
        await navigator.clipboard.writeText(url);
        showToast("Enlace copiado al portapapeles");
      } catch (_) {
        showToast("Copia el enlace de la caja superior");
      }
    });

    $("nativeShareBtn").addEventListener("click", async () => {
      const url = getShareUrl();
      if (navigator.share) {
        try {
          await navigator.share({
            title: "Audioguía Coliseo de Roma",
            text: "Abre la audioguía del Coliseo, Foro Romano y Panteón para escucharla durante la visita:",
            url,
          });
          closeShareModal();
        } catch (_) {}
      } else {
        try {
          await navigator.clipboard.writeText(url);
          showToast("Enlace copiado para pegar en WhatsApp");
        } catch (_) {}
      }
    });

    // Offline download
    offlineBtn.addEventListener("click", downloadAllOffline);

    // Theme toggle
    themeBtn.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") || "light";
      applyTheme(current === "light" ? "dark" : "light");
    });
  }

  function init() {
    // Theme init
    const savedTheme = localStorage.getItem(STORAGE_THEME) || "light";
    applyTheme(savedTheme);

    // Autoplay init
    autoplayToggle.setAttribute("aria-pressed", String(state.autoplayNext));
    autoplayLabel.textContent = state.autoplayNext ? "Pasar a la siguiente" : "Pausar para caminar";
    speedBtn.textContent = `${SPEEDS[state.speedIndex]}×`;

    bindEvents();
    renderHeaderProgress();
    renderInteractiveMap();
    renderStopsList();

    // Register service worker
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
      checkOfflineStatus();
    }

    // Support direct stop links (#parada-03)
    const hashId = window.location.hash.replace("#", "");
    if (hashId && STOPS.some((s) => s.id === hashId)) {
      openStopDetail(hashId, false);
    }
  }

  init();
})();
