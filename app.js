(function () {
  "use strict";

  const DATA = window.TOUR_DATA;
  const STOPS = DATA.stops;
  const SPEEDS = [0.85, 1, 1.25, 1.5];
  const STORAGE_DONE = "roma_audioguide_done_v1";
  const STORAGE_THEME = "roma_audioguide_theme_v1";
  const STORAGE_AUTOPLAY = "roma_audioguide_autoplay_v1";
  const CACHE_NAME = "audioguia-roma-v9";

  // State
  const state = {
    view: "home", // "home" | "detail"
    filter: "coliseo", // "coliseo" | "recorrido" | "ciudad" | "vaticano" | "all"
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
  const funFactBox = $("funFactBox");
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
    if (state.filter === "ciudad") return STOPS.filter((s) => s.section === "ciudad");
    if (state.filter === "vaticano") return STOPS.filter((s) => s.section === "vaticano");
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
  // INTERACTIVE ARCHITECTURAL WALKING MAPS (COLISEO 1-10, FORO 11-17, CENTRO 18-19, VATICANO 20-29)
  // =========================================================================

  function buildColosseumSvg() {
    const colStops = STOPS.filter((s) => s.section === "coliseo");
    const coords = {
      "parada-01": { x: 258, y: 52, label: "1. Plaza Norte", lx: 258, ly: 22, lw: 94 },
      "parada-02": { x: 380, y: 100, label: "2. Puertas y Cómodo", lx: 468, ly: 82, lw: 126 },
      "parada-03": { x: 348, y: 168, label: "3. Bóvedas", lx: 348, ly: 140, lw: 76 },
      "parada-04": { x: 258, y: 174, label: "4. Hipogeo", lx: 258, ly: 146, lw: 74 },
      "parada-05": { x: 168, y: 134, label: "5. Gradas y Velarium", lx: 110, ly: 96, lw: 122 },
      "parada-06": { x: 216, y: 224, label: "6. Naumaquias", lx: 216, ly: 250, lw: 96 },
      "parada-07": { x: 258, y: 294, label: "7. Pared sur y Stern", lx: 258, ly: 328, lw: 120 },
      "parada-08": { x: 492, y: 194, label: "8. Ludus Magnus", lx: 492, ly: 236, lw: 108 },
      "parada-09": { x: 108, y: 286, label: "9. Coliseo hoy", lx: 108, ly: 324, lw: 96 },
      "parada-10": { x: 62, y: 196, label: "10. Coloso y Arco", lx: 72, ly: 158, lw: 112 },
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
            <circle class="map-pin-pulse" cx="${p.x}" cy="${p.y}" r="14" />
            <circle class="map-pin-shadow" cx="${p.x}" cy="${p.y + 3}" r="14.5" />
            <circle class="map-pin-circle" cx="${p.x}" cy="${p.y}" r="14" />
            <text class="map-pin-text" x="${p.x}" y="${p.y}">${s.number}</text>
            <rect class="map-pin-label-bg" x="${p.lx - p.lw / 2}" y="${p.ly - 9.5}" width="${p.lw}" height="19" rx="9.5" />
            <text class="map-pin-label" x="${p.lx}" y="${p.ly}">${p.label}</text>
            <circle class="map-pin-hit" cx="${p.x}" cy="${p.y}" r="25" />
          </g>
        `;
      })
      .join("");

    return `
      <svg class="colosseum-svg" viewBox="0 0 560 356" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plano interactivo de las 10 paradas del Coliseo de Roma">
        <defs>
          <marker id="arrowTerracotta" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--accent)" />
          </marker>
        </defs>

        <!-- Subtle archaeological axis lines -->
        <line x1="20" y1="184" x2="540" y2="184" stroke="var(--border)" stroke-width="0.6" stroke-dasharray="3 5" />
        <line x1="258" y1="16" x2="258" y2="342" stroke="var(--border)" stroke-width="0.6" stroke-dasharray="3 5" />

        <!-- Compass Rose -->
        <g transform="translate(532, 32)" opacity="0.72">
          <circle cx="0" cy="0" r="13" fill="none" stroke="var(--border-strong)" stroke-width="1" />
          <path d="M 0 -9 L 2.8 -2 L 0 -3.5 L -2.8 -2 Z" fill="var(--accent)" />
          <path d="M 0 9 L 2.2 2 L 0 3.5 L -2.2 2 Z" fill="var(--ink-soft)" />
          <text x="0" y="-16" text-anchor="middle" font-family="var(--font-mono)" font-size="9" font-weight="700" fill="var(--ink-muted)">N</text>
        </g>

        <!-- Arco de Constantino & Base del Coloso (5 árboles) near Stop 10 -->
        <g transform="translate(50, 234)">
          <rect x="-15" y="-9" width="30" height="18" rx="3" fill="var(--bg-subtle)" stroke="var(--border-strong)" stroke-width="1.3" />
          <line x1="-5" y1="-9" x2="-5" y2="9" stroke="var(--border-strong)" stroke-width="1" />
          <line x1="5" y1="-9" x2="5" y2="9" stroke="var(--border-strong)" stroke-width="1" />
        </g>
        <!-- Five trees marking the Colossus of Nero pedestal -->
        <g transform="translate(96, 196)" opacity="0.82">
          <rect x="-11" y="-11" width="22" height="22" rx="3" fill="var(--bg-subtle)" stroke="var(--olive)" stroke-width="1" stroke-dasharray="2 2" />
          <circle cx="-6" cy="-6" r="2.2" fill="var(--olive)" />
          <circle cx="6" cy="-6" r="2.2" fill="var(--olive)" />
          <circle cx="-6" cy="6" r="2.2" fill="var(--olive)" />
          <circle cx="6" cy="6" r="2.2" fill="var(--olive)" />
          <circle cx="0" cy="0" r="2.2" fill="var(--olive)" />
        </g>

        <!-- Ghost footprint of missing south outer ring -->
        <ellipse cx="258" cy="184" rx="144" ry="100" fill="none" stroke="var(--border-strong)" stroke-width="1.4" stroke-dasharray="4 4" />

        <!-- Intact North Outer Wall (thick travertine arc) -->
        <path d="M 119 210 A 144 100 0 1 1 397 210" fill="none" stroke="var(--gold)" stroke-width="11" stroke-linecap="butt" opacity="0.28" />
        <path d="M 119 210 A 144 100 0 1 1 397 210" fill="none" stroke="var(--ink-muted)" stroke-width="2.2" />

        <!-- Stern (East) & Valadier (West) iconic brick restoration buttresses -->
        <polygon points="392,198 404,218 386,220" fill="var(--accent)" opacity="0.65" />
        <polygon points="124,198 112,218 130,220" fill="var(--accent)" opacity="0.65" />

        <!-- Inner Structural Ambulatory Ring & Cavea -->
        <ellipse cx="258" cy="184" rx="118" ry="80" fill="var(--bg-subtle)" fill-opacity="0.65" stroke="var(--border-strong)" stroke-width="1.5" />
        <ellipse cx="258" cy="184" rx="92" ry="60" fill="none" stroke="var(--border)" stroke-width="1" stroke-dasharray="2 3" />

        <!-- Radial Vomitoria Lines -->
        <g stroke="var(--border)" stroke-width="0.9" opacity="0.8">
          <line x1="258" y1="104" x2="258" y2="144" />
          <line x1="258" y1="224" x2="258" y2="264" />
          <line x1="140" y1="184" x2="194" y2="184" />
          <line x1="322" y1="184" x2="376" y2="184" />
          <line x1="176" y1="128" x2="210" y2="152" />
          <line x1="340" y1="128" x2="306" y2="152" />
          <line x1="176" y1="240" x2="210" y2="216" />
          <line x1="340" y1="240" x2="306" y2="216" />
        </g>

        <!-- Arena & Exposed Underground Hypogeum Labyrinth -->
        <ellipse cx="258" cy="184" rx="64" ry="39" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.8" />
        <path d="M 288 149 A 64 39 0 0 1 288 219 Z" fill="var(--gold)" fill-opacity="0.22" />
        <g stroke="var(--accent)" stroke-width="1.2" opacity="0.45">
          <line x1="206" y1="171" x2="282" y2="171" />
          <line x1="200" y1="180" x2="286" y2="180" />
          <line x1="200" y1="189" x2="286" y2="189" />
          <line x1="206" y1="198" x2="282" y2="198" />
        </g>

        <!-- Underground Tunnel to Ludus Magnus -->
        <path d="M 376 190 L 446 194" stroke="var(--gold)" stroke-width="4" stroke-dasharray="3 4" opacity="0.65" />
        <text class="map-landmark-text" x="418" y="178" text-anchor="middle" style="font-size:8px">Túnel</text>

        <!-- Ludus Magnus Excavated Mini-Arena (East / Via Labicana) -->
        <g transform="translate(492, 194)">
          <rect x="-44" y="-30" width="88" height="60" rx="10" fill="var(--bg-subtle)" fill-opacity="0.7" stroke="var(--border-strong)" stroke-width="1.3" stroke-dasharray="3 2" />
          <ellipse cx="0" cy="0" rx="26" ry="15" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.3" />
          <text class="map-landmark-text" x="0" y="-38" text-anchor="middle">Via Labicana</text>
        </g>

        <!-- Landmark Callouts -->
        <text class="map-landmark-text" x="150" y="62" text-anchor="middle">Fachada Norte (4 pisos)</text>
        <text class="map-landmark-text" x="466" y="306" text-anchor="middle">Via Celio Vibenna</text>

        <!-- Directional Walking Path (Sentido de la visita 1 -> 2 -> 3 -> 4 -> 5 -> 6 -> 7 -> 8 -> 9 -> 10) -->
        <path class="route-flow-line" d="M 274 54 C 322 58, 352 72, 368 86" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 374 116 C 368 130, 361 142, 356 152" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 332 170 C 310 172, 292 173, 276 174" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 242 168 C 218 158, 200 148, 184 140" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 176 149 C 186 178, 196 196, 206 210" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 228 238 C 238 258, 245 270, 250 278" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 276 292 C 368 286, 438 260, 478 210" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 476 210 C 424 316, 212 318, 126 292" marker-end="url(#arrowTerracotta)" opacity="0.46" />
        <path class="route-flow-line" d="M 96 274 C 80 256, 70 236, 65 214" marker-end="url(#arrowTerracotta)" />

        <!-- Interactive Numbered Pins -->
        ${pinsMarkup}
      </svg>
    `;
  }

  function buildImperialRouteSvg() {
    const recStops = STOPS.filter((s) => s.section === "recorrido");
    const coords = {
      "parada-11": { x: 502, y: 276, label: "11. San Clemente", lx: 482, ly: 312, lw: 108 },
      "parada-12": { x: 496, y: 150, label: "12. Domus Aurea", lx: 478, ly: 184, lw: 108 },
      "parada-13": { x: 424, y: 72, label: "13. Moisés (Vincoli)", lx: 434, ly: 38, lw: 122 },
      "parada-14": { x: 324, y: 272, label: "14. Vía Sacra y Tito", lx: 308, ly: 308, lw: 114 },
      "parada-15": { x: 278, y: 184, label: "15. Majencio y Vestales", lx: 278, ly: 148, lw: 130 },
      "parada-16": { x: 204, y: 232, label: "16. Corazón del Foro", lx: 206, ly: 266, lw: 118 },
      "parada-17": { x: 102, y: 262, label: "17. Loba Capitolina", lx: 92, ly: 300, lw: 118 },
      "parada-18": { x: 60, y: 168, label: "18. César (Argentina)", lx: 140, ly: 174, lw: 122 },
      "parada-19": { x: 78, y: 68, label: "19. El Panteón", lx: 168, ly: 68, lw: 96 },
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
            <circle class="map-pin-pulse" cx="${p.x}" cy="${p.y}" r="14" />
            <circle class="map-pin-shadow" cx="${p.x}" cy="${p.y + 3}" r="14.5" />
            <circle class="map-pin-circle" cx="${p.x}" cy="${p.y}" r="14" />
            <text class="map-pin-text" x="${p.x}" y="${p.y}">${s.number}</text>
            <rect class="map-pin-label-bg" x="${p.lx - p.lw / 2}" y="${p.ly - 9.5}" width="${p.lw}" height="19" rx="9.5" />
            <text class="map-pin-label" x="${p.lx}" y="${p.ly}">${p.label}</text>
            <circle class="map-pin-hit" cx="${p.x}" cy="${p.y}" r="24" />
          </g>
        `;
      })
      .join("");

    return `
      <svg class="colosseum-svg" viewBox="0 0 560 368" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plano interactivo del entorno del Coliseo, el Foro Romano, el Capitolio, Largo di Torre Argentina y el Panteón (paradas 11 a 19)">
        <defs>
          <marker id="arrowImperial" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--accent)" />
          </marker>
        </defs>

        <!-- Zone 1: Colosseum Surroundings (Celio, Oppio, Esquilino) -->
        <rect x="374" y="16" width="168" height="328" rx="20" fill="var(--gold)" fill-opacity="0.06" stroke="var(--border)" stroke-width="1" stroke-dasharray="3 4" />
        <text class="map-landmark-text" x="458" y="358" text-anchor="middle">Entorno · Celio y Oppio</text>

        <!-- Zone 2: Roman Forum & Palatine -->
        <rect x="164" y="124" width="198" height="220" rx="20" fill="var(--bg-subtle)" fill-opacity="0.48" stroke="var(--border)" stroke-width="1" stroke-dasharray="4 4" />
        <text class="map-landmark-text" x="263" y="358" text-anchor="middle">Foro Romano y Palatino</text>

        <!-- Zone 3: Capitolio & Campo de Marte (Loba, Torre Argentina, Panteón) -->
        <path d="M 18 16 L 250 16 L 236 108 L 18 108 Z" fill="var(--gold)" fill-opacity="0.08" stroke="var(--border)" stroke-width="1" stroke-dasharray="3 4" />
        <text class="map-landmark-text" x="168" y="38" text-anchor="middle">Campo de Marte</text>
        <text class="map-landmark-text" x="88" y="358" text-anchor="middle">Capitolio · Argentina</text>

        <!-- Compass Rose -->
        <g transform="translate(534, 34)" opacity="0.72">
          <circle cx="0" cy="0" r="12" fill="none" stroke="var(--border-strong)" stroke-width="1" />
          <path d="M 0 -8 L 2.5 -2 L 0 -3 L -2.5 -2 Z" fill="var(--accent)" />
          <path d="M 0 8 L 2 2 L 0 3 L -2 2 Z" fill="var(--ink-soft)" />
          <text x="0" y="-15" text-anchor="middle" font-family="var(--font-mono)" font-size="8.5" font-weight="700" fill="var(--ink-muted)">N</text>
        </g>

        <!-- Colosseum reference silhouette (Starting anchor) -->
        <g transform="translate(422, 240)" opacity="0.84">
          <ellipse cx="0" cy="0" rx="28" ry="19" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="2" />
          <ellipse cx="0" cy="0" rx="15" ry="9" fill="var(--bg-elevated)" stroke="var(--border-strong)" stroke-width="1" />
          <text class="map-landmark-text" x="0" y="32" text-anchor="middle">Coliseo</text>
        </g>

        <!-- Pantheon architectural circular plan (Top-Left) -->
        <g transform="translate(78, 68)" opacity="0.84">
          <circle cx="0" cy="0" r="27" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="2" />
          <circle cx="0" cy="0" r="19" fill="none" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="2 2" />
          <rect x="-12" y="-35" width="24" height="9" rx="2" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="1.3" />
        </g>

        <!-- Directional walking path: Coliseo -> 11 -> 12 -> 13 -> 14 -> 15 -> 16 -> 17 -> 18 -> 19 -->
        <path class="route-flow-line" d="M 450 248 C 468 256, 478 262, 486 268" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 502 258 C 500 222, 498 196, 497 168" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 486 136 C 470 112, 454 96, 439 83" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 408 82 C 370 116, 344 188, 330 254" marker-end="url(#arrowImperial)" opacity="0.7" />
        <path class="route-flow-line" d="M 314 256 C 302 232, 294 216, 287 201" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 262 194 C 244 206, 232 214, 219 223" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 188 237 C 160 246, 138 254, 120 259" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 94 246 C 82 222, 72 204, 66 186" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 63 150 C 66 126, 70 108, 74 88" marker-end="url(#arrowImperial)" />

        <!-- Interactive Numbered Pins -->
        ${pinsMarkup}
      </svg>
    `;
  }

  function buildCentroBarrocoSvg() {
    const cityStops = STOPS.filter((s) => s.section === "ciudad");
    const coords = {
      "parada-20": { x: 474, y: 74, label: "20. Borghese: Bernini", lx: 460, ly: 38, lw: 124 },
      "parada-21": { x: 342, y: 74, label: "21. Caravaggio", lx: 328, ly: 38, lw: 102 },
      "parada-22": { x: 198, y: 74, label: "22. Mirador Pincio", lx: 196, ly: 38, lw: 118 },
      "parada-23": { x: 204, y: 194, label: "23. Popolo y Tridente", lx: 214, ly: 158, lw: 126 },
      "parada-24": { x: 348, y: 212, label: "24. Plaza de España", lx: 356, ly: 174, lw: 124 },
      "parada-25": { x: 462, y: 264, label: "25. Fontana di Trevi", lx: 458, ly: 228, lw: 124 },
      "parada-26": { x: 122, y: 330, label: "26. Santa Cecilia (Trastevere)", lx: 140, ly: 366, lw: 164 },
    };

    const pinsMarkup = cityStops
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
            <circle class="map-pin-pulse" cx="${p.x}" cy="${p.y}" r="14" />
            <circle class="map-pin-shadow" cx="${p.x}" cy="${p.y + 3}" r="14.5" />
            <circle class="map-pin-circle" cx="${p.x}" cy="${p.y}" r="14" />
            <text class="map-pin-text" x="${p.x}" y="${p.y}">${s.number}</text>
            <rect class="map-pin-label-bg" x="${p.lx - p.lw / 2}" y="${p.ly - 9.5}" width="${p.lw}" height="19" rx="9.5" />
            <text class="map-pin-label" x="${p.lx}" y="${p.ly}">${p.label}</text>
            <circle class="map-pin-hit" cx="${p.x}" cy="${p.y}" r="25" />
          </g>
        `;
      })
      .join("");

    return `
      <svg class="colosseum-svg" viewBox="0 0 560 396" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plano interactivo desde Galería Borghese y Mirador del Pincio bajando por Piazza del Popolo, Plaza de España y Fontana di Trevi hasta Santa Cecilia in Trastevere">
        <defs>
          <marker id="arrowCentro" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--accent)" />
          </marker>
        </defs>

        <!-- Upper Zone: Villa Borghese & Terrazza del Pincio (20 -> 22) -->
        <rect x="132" y="16" width="396" height="110" rx="20" fill="var(--olive)" fill-opacity="0.08" stroke="var(--border)" stroke-width="1" stroke-dasharray="4 4" />
        <text class="map-landmark-text" x="338" y="114" text-anchor="middle">Villa Borghese · Galería y Mirador del Pincio</text>

        <!-- Skyline sightlines shooting West from Pincio Viewpoint (Stop 22) -->
        <g stroke="var(--gold)" stroke-width="1.1" stroke-dasharray="2 3" opacity="0.7">
          <line x1="180" y1="74" x2="118" y2="54" />
          <line x1="180" y1="74" x2="114" y2="74" />
          <line x1="180" y1="74" x2="118" y2="94" />
        </g>
        <text class="map-landmark-text" x="62" y="64" text-anchor="middle" style="font-size:8px">← Horizonte:</text>
        <text class="map-landmark-text" x="62" y="75" text-anchor="middle" style="font-size:8px">San Pedro y</text>
        <text class="map-landmark-text" x="62" y="86" text-anchor="middle" style="font-size:8px">Sant'Angelo</text>

        <!-- River Tiber curving between Centro and Trastevere -->
        <path d="M 96 116 C 80 186, 102 254, 152 298 C 186 328, 224 352, 248 386" fill="none" stroke="var(--gold)" stroke-width="10" stroke-linecap="round" opacity="0.18" />
        <path d="M 96 116 C 80 186, 102 254, 152 298 C 186 328, 224 352, 248 386" fill="none" stroke="var(--border-strong)" stroke-width="1.1" stroke-dasharray="4 4" opacity="0.65" />
        <text class="map-landmark-text" x="66" y="218" text-anchor="middle" transform="rotate(-78 66 218)" style="font-size:8px">Río Tíber</text>

        <!-- Middle Zone: Piazza del Popolo, Tridente, Plaza de España, Trevi (23 -> 25) -->
        <rect x="144" y="138" width="384" height="154" rx="20" fill="var(--bg-subtle)" fill-opacity="0.44" stroke="var(--border)" stroke-width="1" stroke-dasharray="4 4" />

        <!-- Piazza del Popolo oval cue (Stop 23) -->
        <ellipse cx="204" cy="194" rx="24" ry="17" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.4" opacity="0.86" />
        <text class="map-landmark-text" x="280" y="246" text-anchor="middle" style="font-size:8px">Via del Babuino · Via Margutta</text>

        <!-- Spanish Steps cue (Stop 24) -->
        <g transform="translate(348, 212)" opacity="0.85">
          <ellipse cx="0" cy="0" rx="20" ry="11" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.2" />
          <line x1="24" y1="-12" x2="44" y2="-12" stroke="var(--border-strong)" stroke-width="1.2" />
          <line x1="26" y1="-5" x2="46" y2="-5" stroke="var(--border-strong)" stroke-width="1.2" />
          <line x1="26" y1="2" x2="46" y2="2" stroke="var(--border-strong)" stroke-width="1.2" />
        </g>

        <!-- Trevi basin architectural cue (Stop 25) -->
        <g transform="translate(462, 264)" opacity="0.84">
          <rect x="-26" y="-22" width="52" height="12" rx="3" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="1.3" />
          <path d="M -22 -8 Q 0 18 22 -8" fill="var(--gold)" fill-opacity="0.16" stroke="var(--border-strong)" stroke-width="1" />
        </g>

        <!-- Lower-Left Zone: Trastevere (Stop 26) -->
        <rect x="26" y="298" width="218" height="84" rx="18" fill="var(--gold)" fill-opacity="0.07" stroke="var(--border)" stroke-width="1" stroke-dasharray="3 4" />
        <text class="map-landmark-text" x="66" y="316" text-anchor="middle">Trastevere</text>

        <!-- Compass Rose -->
        <g transform="translate(540, 34)" opacity="0.72">
          <circle cx="0" cy="0" r="12" fill="none" stroke="var(--border-strong)" stroke-width="1" />
          <path d="M 0 -8 L 2.5 -2 L 0 -3 L -2.5 -2 Z" fill="var(--accent)" />
          <path d="M 0 8 L 2 2 L 0 3 L -2 2 Z" fill="var(--ink-soft)" />
          <text x="0" y="-15" text-anchor="middle" font-family="var(--font-mono)" font-size="8.5" font-weight="700" fill="var(--ink-muted)">N</text>
        </g>

        <!-- Directional downhill path: 20 -> 21 -> 22 -> 23 -> 24 -> 25 -> 26 -->
        <path class="route-flow-line" d="M 456 74 L 360 74" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 324 74 L 216 74" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 198 92 C 198 124, 200 148, 203 176" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 222 198 C 266 204, 298 208, 330 211" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 364 220 C 396 234, 422 246, 446 257" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 446 274 C 366 322, 236 336, 141 330" marker-end="url(#arrowCentro)" opacity="0.54" />

        <!-- Interactive Numbered Pins -->
        ${pinsMarkup}
      </svg>
    `;
  }

  function buildVaticanSvg() {
    const vatStops = STOPS.filter((s) => s.section === "vaticano");
    const coords = {
      "parada-27": { x: 454, y: 324, label: "27. Plaza San Pedro", lx: 454, ly: 366, lw: 126 },
      "parada-28": { x: 318, y: 324, label: "28. Piedad y Baldaquino", lx: 318, ly: 366, lw: 134 },
      "parada-29": { x: 190, y: 324, label: "29. Cúpula y Cátedra", lx: 178, ly: 366, lw: 126 },
      "parada-30": { x: 98, y: 76, label: "30. Pinacoteca", lx: 98, ly: 38, lw: 98 },
      "parada-31": { x: 226, y: 76, label: "31. Egipto y Etruria", lx: 226, ly: 38, lw: 118 },
      "parada-32": { x: 362, y: 76, label: "32. Laocoonte", lx: 362, ly: 38, lw: 94 },
      "parada-33": { x: 476, y: 76, label: "33. Augusto", lx: 476, ly: 38, lw: 86 },
      "parada-34": { x: 436, y: 174, label: "34. Tapices y Mapas", lx: 436, ly: 212, lw: 122 },
      "parada-35": { x: 284, y: 174, label: "35. Estancias Rafael", lx: 284, ly: 212, lw: 120 },
      "parada-36": { x: 136, y: 174, label: "36. Sixtina y Momo", lx: 136, ly: 212, lw: 120 },
    };

    const pinsMarkup = vatStops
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
            <circle class="map-pin-pulse" cx="${p.x}" cy="${p.y}" r="14" />
            <circle class="map-pin-shadow" cx="${p.x}" cy="${p.y + 3}" r="14.5" />
            <circle class="map-pin-circle" cx="${p.x}" cy="${p.y}" r="14" />
            <text class="map-pin-text" x="${p.x}" y="${p.y}">${s.number}</text>
            <rect class="map-pin-label-bg" x="${p.lx - p.lw / 2}" y="${p.ly - 9.5}" width="${p.lw}" height="19" rx="9.5" />
            <text class="map-pin-label" x="${p.lx}" y="${p.ly}">${p.label}</text>
            <circle class="map-pin-hit" cx="${p.x}" cy="${p.y}" r="24" />
          </g>
        `;
      })
      .join("");

    return `
      <svg class="colosseum-svg" viewBox="0 0 560 396" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plano interactivo del Vaticano: Basílica de San Pedro (27-29) y Museos Vaticanos con Capilla Sixtina (30-36)">
        <defs>
          <marker id="arrowVat" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--accent)" />
          </marker>
        </defs>

        <!-- Upper Zone: Museos Vaticanos & Capilla Sixtina (30 -> 36) -->
        <rect x="52" y="14" width="474" height="222" rx="20" fill="var(--bg-subtle)" fill-opacity="0.44" stroke="var(--border)" stroke-width="1" stroke-dasharray="4 4" />
        <text class="map-landmark-text" x="288" y="128" text-anchor="middle">Museos Vaticanos · Salas, Galerías y Capilla Sixtina</text>

        <!-- Architectural museum gallery silhouettes -->
        <rect x="74" y="60" width="424" height="32" rx="6" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.2" opacity="0.82" />
        <rect x="200" y="158" width="268" height="32" rx="6" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.2" opacity="0.82" />
        <!-- Sistine Chapel highlighted box -->
        <rect x="96" y="152" width="80" height="44" rx="6" fill="var(--gold)" fill-opacity="0.16" stroke="var(--gold)" stroke-width="1.6" />

        <!-- Lower Zone: St. Peter's Basilica & Bernini Colonnade (27 -> 29) -->
        <rect x="52" y="252" width="474" height="132" rx="20" fill="var(--gold)" fill-opacity="0.06" stroke="var(--border)" stroke-width="1" stroke-dasharray="3 4" />

        <!-- Basilica architectural cross plan (Stops 28 & 29) -->
        <g opacity="0.88">
          <rect x="150" y="300" width="222" height="48" rx="6" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="1.6" />
          <rect x="168" y="278" width="46" height="92" rx="14" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="1.5" />
          <circle cx="190" cy="324" r="23" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.8" stroke-dasharray="3 2" />
          <line x1="372" y1="294" x2="372" y2="354" stroke="var(--ink-muted)" stroke-width="2.4" />
        </g>

        <!-- Bernini Elliptical Colonnade (Stop 27) -->
        <g transform="translate(454, 324)" opacity="0.88">
          <ellipse cx="0" cy="0" rx="46" ry="34" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="2.2" />
          <ellipse cx="0" cy="0" rx="35" ry="23" fill="var(--bg-elevated)" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="2 2" />
        </g>
        <text class="map-landmark-text" x="316" y="272" text-anchor="middle">Basílica y Plaza de San Pedro</text>

        <!-- Compass Rose -->
        <g transform="translate(540, 32)" opacity="0.72">
          <circle cx="0" cy="0" r="12" fill="none" stroke="var(--border-strong)" stroke-width="1" />
          <path d="M 0 -8 L 2.5 -2 L 0 -3 L -2.5 -2 Z" fill="var(--accent)" />
          <path d="M 0 8 L 2 2 L 0 3 L -2 2 Z" fill="var(--ink-soft)" />
          <text x="0" y="-15" text-anchor="middle" font-family="var(--font-mono)" font-size="8.5" font-weight="700" fill="var(--ink-muted)">N</text>
        </g>

        <!-- Perimeter walk label from Basilica to Vatican Museums entrance -->
        <text class="map-landmark-text" x="22" y="200" text-anchor="middle" transform="rotate(-90 22 200)" style="font-size:8px">Murallas · Acceso Museos</text>

        <!-- Directional walking path: 27 -> 28 -> 29 -> (walls) -> 30 -> 31 -> 32 -> 33 -> 34 -> 35 -> 36 -->
        <path class="route-flow-line" d="M 436 324 L 336 324" marker-end="url(#arrowVat)" />
        <path class="route-flow-line" d="M 300 324 L 209 324" marker-end="url(#arrowVat)" />
        <path class="route-flow-line" d="M 172 324 C 66 324, 38 274, 38 198 C 38 122, 54 78, 79 76" marker-end="url(#arrowVat)" opacity="0.58" />
        <path class="route-flow-line" d="M 116 76 L 207 76" marker-end="url(#arrowVat)" />
        <path class="route-flow-line" d="M 244 76 L 343 76" marker-end="url(#arrowVat)" />
        <path class="route-flow-line" d="M 380 76 L 457 76" marker-end="url(#arrowVat)" />
        <path class="route-flow-line" d="M 476 94 C 476 136, 466 158, 452 166" marker-end="url(#arrowVat)" />
        <path class="route-flow-line" d="M 418 174 L 303 174" marker-end="url(#arrowVat)" />
        <path class="route-flow-line" d="M 266 174 L 155 174" marker-end="url(#arrowVat)" />

        <!-- Interactive Numbered Pins -->
        ${pinsMarkup}
      </svg>
    `;
  }

  function renderInteractiveMap() {
    const selectedStop = getStop(state.selectedStopId);
    const mode = state.filter === "all" ? selectedStop.section : state.filter;

    if (mode === "recorrido") {
      mapTitle.textContent = "Plano del eje · Foro, Capitolio y Panteón";
      mapHint.textContent = "Entorno (11–13) → Foro (14–16) → Loba, César y Panteón (17–19)";
      mapSvgHost.innerHTML = buildImperialRouteSvg();
    } else if (mode === "ciudad") {
      mapTitle.textContent = "Plano de paseo · Borghese, Centro y Trastevere";
      mapHint.textContent = "Galería Borghese y Mirador (20–22) → Bajada a Trevi (23–25) → Trastevere (26)";
      mapSvgHost.innerHTML = buildCentroBarrocoSvg();
    } else if (mode === "vaticano") {
      mapTitle.textContent = "Plano de visita · Ciudad del Vaticano";
      mapHint.textContent = "San Pedro (27–29) → Museos y Sixtina (30–36) · Toca un número";
      mapSvgHost.innerHTML = buildVaticanSvg();
    } else {
      mapTitle.textContent = "Plano de visita · El Coliseo";
      mapHint.textContent = "Sigue el sentido de la visita (1 → 10) o toca cualquier número";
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
            <span>Parada ${stop.number} · ${escapeHtml(stop.themeBadge || stop.sectionLabel)}</span>
            <span style="white-space:nowrap">· ${formatTime(stop.duration)}</span>
            ${isDone ? '<span style="color:var(--olive);white-space:nowrap">· ✓</span>' : ""}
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
        <button id="dockOpenBtn" class="btn-secondary">Ver historias</button>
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
      listHeading.textContent = "Las 10 paradas del Coliseo";
      listMeta.textContent = "Historia, juegos, arqueología y entorno";
    } else if (state.filter === "recorrido") {
      listHeading.textContent = "Foro, Capitolio, César y Panteón";
      listMeta.textContent = "Entorno, Foro, Loba Capitolina, Torre Argentina y Panteón · 9 paradas";
    } else if (state.filter === "ciudad") {
      listHeading.textContent = "Borghese, Centro y Trastevere";
      listMeta.textContent = "Galería, Mirador, bajada a Trevi y Santa Cecilia · 7 paradas";
    } else if (state.filter === "vaticano") {
      listHeading.textContent = "Ciudad del Vaticano";
      listMeta.textContent = "San Pedro y Museos · 10 paradas";
    } else {
      listHeading.textContent = "Recorrido completo de Roma";
      listMeta.textContent = `${STOPS.length} paradas narradas`;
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
                <span>${escapeHtml(stop.themeBadge || stop.sectionLabel)}</span>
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
    detailKicker.textContent = `Parada ${String(stop.number).padStart(2, "0")} de ${STOPS.length} · ${stop.themeBadge || stop.sectionLabel}`;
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

    if (stop.funFact) {
      funFactBox.innerHTML = `
        <span class="funfact-badge">${escapeHtml(stop.funFact.badge)}</span>
        <h4>${escapeHtml(stop.funFact.title)}</h4>
        <p>${escapeHtml(stop.funFact.text)}</p>
      `;
      funFactBox.classList.remove("hidden");
    } else {
      funFactBox.classList.add("hidden");
    }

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
      artist: "Audioguía Roma · Hecha por Musaraña",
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
    offlineBannerText.textContent = `Descargando las ${STOPS.length} pistas de audio para escuchar sin cobertura…`;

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
