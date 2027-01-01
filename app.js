(function () {
  "use strict";

  const DATA = window.TOUR_DATA;
  const STOPS = DATA.stops;
  const SPEEDS = [0.85, 1, 1.25, 1.5];
  const STORAGE_DONE = "roma_audioguide_done_v1";
  const STORAGE_THEME = "roma_audioguide_theme_v1";
  const STORAGE_AUTOPLAY = "roma_audioguide_autoplay_v1";
  const CACHE_NAME = "audioguia-roma-v15";

  // State
  const state = {
    view: "home", // "home" | "detail"
    filter: "coliseo", // "coliseo" | "recorrido" | "ciudad" | "tiber" | "vaticano" | "all"
    mapMode: "plan", // "plan" | "gps"
    searchQuery: "",
    userCoords: null, // { lat, lng } once located via GPS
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

  // Leaflet runtime handles (lazily initialized on first Mapa GPS open)
  let leafletMap = null;
  let leafletTileLayer = null;
  let leafletMarkersLayer = null;
  let leafletUserMarker = null;
  let leafletRouteLine = null;
  let lastGpsFilterKey = null;

  // DOM References
  const $ = (id) => document.getElementById(id);
  const audioEl = $("audioEl");
  const homeView = $("homeView");
  const detailView = $("detailView");
  const searchInput = $("searchInput");
  const searchClearBtn = $("searchClearBtn");
  const routeTabsEl = $("routeTabs");
  const interactiveMapCard = $("interactiveMapCard");
  const mapSvgHost = $("mapSvgHost");
  const realMapHost = $("realMapHost");
  const modePlanBtn = $("modePlanBtn");
  const modeGpsBtn = $("modeGpsBtn");
  const locateMeBtn = $("locateMeBtn");
  const locateMeLabel = $("locateMeLabel");
  const mapLegendRight = $("mapLegendRight");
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
  function normalizeText(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  }

  // Precomputed offline search index across titles, places, artists, tags & stories
  const SEARCH_INDEX = new Map(
    STOPS.map((s) => {
      const parts = [
        String(s.number),
        s.title,
        s.shortTitle,
        s.subtitle,
        s.sectionLabel,
        s.themeBadge,
        s.whereToStand,
        ...(s.tags || []),
        ...(s.highlights || []).flatMap((h) => [h.label, h.text]),
        s.funFact ? s.funFact.title : "",
        s.funFact ? s.funFact.text : "",
      ];
      return [s.id, normalizeText(parts.join(" "))];
    })
  );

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
    if (state.filter === "tiber") return STOPS.filter((s) => s.section === "tiber");
    if (state.filter === "vaticano") return STOPS.filter((s) => s.section === "vaticano");
    return STOPS;
  }

  function getSearchMatches(query) {
    const tokens = normalizeText(query).trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];
    return STOPS.filter((s) => {
      const hay = SEARCH_INDEX.get(s.id) || "";
      return tokens.every((tok) => hay.includes(tok));
    });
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
    updateLeafletTheme(theme);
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
  // INTERACTIVE ARCHITECTURAL WALKING MAPS (5 REAL WALKABLE ZONES · 46 STOPS)
  // =========================================================================

  function renderPins(stops, coords, hitRadius = 24) {
    return stops
      .map((s) => {
        const p = coords[s.id];
        if (!p) return "";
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
            <circle class="map-pin-hit" cx="${p.x}" cy="${p.y}" r="${hitRadius}" />
          </g>
        `;
      })
      .join("");
  }

  function buildColosseumSvg() {
    const colStops = STOPS.filter((s) => s.section === "coliseo");
    const coords = {
      "parada-01": { x: 258, y: 50, label: "1. Plaza Norte", lx: 258, ly: 20, lw: 94 },
      "parada-02": { x: 382, y: 94, label: "2. Puertas y Cómodo", lx: 474, ly: 78, lw: 128 },
      "parada-03": { x: 348, y: 158, label: "3. Bóvedas", lx: 394, ly: 132, lw: 76 },
      "parada-04": { x: 258, y: 186, label: "4. Hipogeo", lx: 258, ly: 156, lw: 74 },
      "parada-05": { x: 304, y: 108, label: "5. Mirador y Gadir", lx: 304, ly: 80, lw: 116 },
      "parada-06": { x: 166, y: 132, label: "6. Gradas y Velarium", lx: 106, ly: 98, lw: 122 },
      "parada-07": { x: 208, y: 228, label: "7. Naumaquias", lx: 204, ly: 256, lw: 96 },
      "parada-08": { x: 270, y: 296, label: "8. Pared sur y Stern", lx: 274, ly: 332, lw: 122 },
      "parada-09": { x: 492, y: 196, label: "9. Ludus Magnus", lx: 492, ly: 240, lw: 108 },
      "parada-10": { x: 104, y: 292, label: "10. Coliseo hoy", lx: 104, ly: 332, lw: 100 },
      "parada-11": { x: 60, y: 198, label: "11. Coloso y Arco", lx: 72, ly: 158, lw: 112 },
    };

    const pinsMarkup = renderPins(colStops, coords, 24);

    return `
      <svg class="colosseum-svg" viewBox="0 0 560 364" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plano interactivo de las 11 paradas del Coliseo de Roma, incluyendo el mirador interior y los asientos de Gadir">
        <defs>
          <marker id="arrowTerracotta" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--accent)" />
          </marker>
        </defs>

        <!-- Subtle archaeological axis lines -->
        <line x1="20" y1="184" x2="540" y2="184" stroke="var(--border)" stroke-width="0.6" stroke-dasharray="3 5" />
        <line x1="258" y1="16" x2="258" y2="346" stroke="var(--border)" stroke-width="0.6" stroke-dasharray="3 5" />

        <!-- Compass Rose -->
        <g transform="translate(532, 32)" opacity="0.72">
          <circle cx="0" cy="0" r="13" fill="none" stroke="var(--border-strong)" stroke-width="1" />
          <path d="M 0 -9 L 2.8 -2 L 0 -3.5 L -2.8 -2 Z" fill="var(--accent)" />
          <path d="M 0 9 L 2.2 2 L 0 3.5 L -2.2 2 Z" fill="var(--ink-soft)" />
          <text x="0" y="-16" text-anchor="middle" font-family="var(--font-mono)" font-size="9" font-weight="700" fill="var(--ink-muted)">N</text>
        </g>

        <!-- Arco de Constantino & Base del Coloso (5 árboles) near Stop 11 -->
        <g transform="translate(50, 236)">
          <rect x="-15" y="-9" width="30" height="18" rx="3" fill="var(--bg-subtle)" stroke="var(--border-strong)" stroke-width="1.3" />
          <line x1="-5" y1="-9" x2="-5" y2="9" stroke="var(--border-strong)" stroke-width="1" />
          <line x1="5" y1="-9" x2="5" y2="9" stroke="var(--border-strong)" stroke-width="1" />
        </g>
        <g transform="translate(96, 198)" opacity="0.82">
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
        <path d="M 376 192 L 446 196" stroke="var(--gold)" stroke-width="4" stroke-dasharray="3 4" opacity="0.65" />
        <text class="map-landmark-text" x="418" y="180" text-anchor="middle" style="font-size:8px">Túnel</text>

        <!-- Ludus Magnus Excavated Mini-Arena (East / Via Labicana) -->
        <g transform="translate(492, 196)">
          <rect x="-44" y="-30" width="88" height="60" rx="10" fill="var(--bg-subtle)" fill-opacity="0.7" stroke="var(--border-strong)" stroke-width="1.3" stroke-dasharray="3 2" />
          <ellipse cx="0" cy="0" rx="26" ry="15" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.3" />
          <text class="map-landmark-text" x="0" y="-38" text-anchor="middle">Via Labicana</text>
        </g>

        <!-- Landmark Callouts -->
        <text class="map-landmark-text" x="140" y="60" text-anchor="middle">Fachada Norte (4 pisos)</text>
        <text class="map-landmark-text" x="466" y="310" text-anchor="middle">Via Celio Vibenna</text>

        <!-- Directional Walking Path (1 -> 2 -> 3 -> 4 -> 5 -> 6 -> 7 -> 8 -> 9 -> 10 -> 11) -->
        <path class="route-flow-line" d="M 274 52 C 322 56, 354 68, 370 82" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 376 110 C 370 124, 362 134, 356 144" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 332 164 C 310 172, 292 178, 276 182" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 268 170 C 280 148, 290 134, 298 122" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 288 110 C 248 114, 214 120, 184 128" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 174 148 C 184 176, 194 196, 202 212" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 220 242 C 236 260, 248 274, 258 283" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 288 294 C 374 288, 442 260, 478 212" marker-end="url(#arrowTerracotta)" />
        <path class="route-flow-line" d="M 476 212 C 424 316, 214 322, 122 296" marker-end="url(#arrowTerracotta)" opacity="0.46" />
        <path class="route-flow-line" d="M 92 278 C 78 258, 68 238, 63 216" marker-end="url(#arrowTerracotta)" />

        <!-- Interactive Numbered Pins -->
        ${pinsMarkup}
      </svg>
    `;
  }

  function buildImperialRouteSvg() {
    const recStops = STOPS.filter((s) => s.section === "recorrido");
    const coords = {
      "parada-12": { x: 496, y: 214, label: "12. San Clemente", lx: 486, ly: 248, lw: 106 },
      "parada-13": { x: 496, y: 306, label: "13. Caracalla y Letrán", lx: 472, ly: 342, lw: 134 },
      "parada-14": { x: 492, y: 124, label: "14. Domus Aurea", lx: 476, ly: 158, lw: 108 },
      "parada-15": { x: 422, y: 58, label: "15. Moisés (Vincoli)", lx: 432, ly: 24, lw: 122 },
      "parada-16": { x: 324, y: 252, label: "16. Vía Sacra y Tito", lx: 316, ly: 288, lw: 118 },
      "parada-17": { x: 284, y: 172, label: "17. Majencio y Vestales", lx: 282, ly: 138, lw: 134 },
      "parada-18": { x: 204, y: 218, label: "18. Corazón del Foro", lx: 198, ly: 254, lw: 122 },
      "parada-19": { x: 184, y: 74, label: "19. Trajano y Vittoriano", lx: 188, ly: 38, lw: 140 },
      "parada-20": { x: 82, y: 166, label: "20. Capitolio y Loba", lx: 92, ly: 202, lw: 120 },
      "parada-21": { x: 112, y: 320, label: "21. EUR Coliseo Cuadrado", lx: 124, ly: 356, lw: 152 },
    };

    const pinsMarkup = renderPins(recStops, coords, 24);

    return `
      <svg class="colosseum-svg" viewBox="0 0 560 388" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plano interactivo de Foros y Roma Antigua: entorno del Coliseo, Caracalla, Letrán, Foro Romano, Fori Imperiali, Capitolio y EUR (paradas 12 a 21)">
        <defs>
          <marker id="arrowImperial" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--accent)" />
          </marker>
        </defs>

        <!-- Zone 1: Colosseum Surroundings, Caracalla & Lateran (12-15) -->
        <rect x="372" y="10" width="174" height="354" rx="20" fill="var(--gold)" fill-opacity="0.06" stroke="var(--border)" stroke-width="1" stroke-dasharray="3 4" />
        <text class="map-landmark-text" x="459" y="378" text-anchor="middle">Celio, Oppio, Caracalla y Letrán</text>

        <!-- Zone 2: Roman Forum, Imperial Forums & Capitol (16-20) -->
        <rect x="18" y="14" width="342" height="276" rx="20" fill="var(--bg-subtle)" fill-opacity="0.46" stroke="var(--border)" stroke-width="1" stroke-dasharray="4 4" />
        <text class="map-landmark-text" x="190" y="280" text-anchor="middle">Foro Romano · Fori Imperiali · Capitolio</text>

        <!-- Zone 3: EUR Inset Card (Metro B direct from Colosseo) -->
        <rect x="18" y="298" width="214" height="80" rx="16" fill="var(--gold)" fill-opacity="0.08" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="3 3" />
        <text class="map-landmark-text" x="174" y="318" text-anchor="middle" style="font-size:8px">Metro B · 15 min</text>
        <text class="map-landmark-text" x="174" y="329" text-anchor="middle" style="font-size:8px">desde Colosseo</text>

        <!-- Compass Rose -->
        <g transform="translate(534, 30)" opacity="0.72">
          <circle cx="0" cy="0" r="12" fill="none" stroke="var(--border-strong)" stroke-width="1" />
          <path d="M 0 -8 L 2.5 -2 L 0 -3 L -2.5 -2 Z" fill="var(--accent)" />
          <path d="M 0 8 L 2 2 L 0 3 L -2 2 Z" fill="var(--ink-soft)" />
          <text x="0" y="-15" text-anchor="middle" font-family="var(--font-mono)" font-size="8.5" font-weight="700" fill="var(--ink-muted)">N</text>
        </g>

        <!-- Colosseum reference silhouette (Anchor) -->
        <g transform="translate(414, 198)" opacity="0.86">
          <ellipse cx="0" cy="0" rx="26" ry="18" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="2" />
          <ellipse cx="0" cy="0" rx="14" ry="8" fill="var(--bg-elevated)" stroke="var(--border-strong)" stroke-width="1" />
          <text class="map-landmark-text" x="0" y="30" text-anchor="middle">Coliseo</text>
        </g>

        <!-- Directional walking path: Coliseo -> 12 -> 13 -> 14 -> 15 -> 16 -> 17 -> 18 -> 19 -> 20 -->
        <path class="route-flow-line" d="M 442 204 L 478 210" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 496 232 L 496 288" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 510 296 C 534 252, 532 178, 506 138" marker-end="url(#arrowImperial)" opacity="0.58" />
        <path class="route-flow-line" d="M 480 112 C 464 92, 450 78, 437 68" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 406 68 C 368 106, 344 174, 330 234" marker-end="url(#arrowImperial)" opacity="0.68" />
        <path class="route-flow-line" d="M 314 236 C 304 216, 296 202, 291 189" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 268 182 C 248 194, 234 202, 220 210" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 200 200 C 194 156, 190 122, 187 92" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 168 86 C 138 110, 114 132, 96 152" marker-end="url(#arrowImperial)" />
        <path class="route-flow-line" d="M 88 184 C 94 230, 102 268, 108 302" marker-end="url(#arrowImperial)" opacity="0.45" />

        <!-- Interactive Numbered Pins -->
        ${pinsMarkup}
      </svg>
    `;
  }

  function buildCentroBarrocoSvg() {
    const cityStops = STOPS.filter((s) => s.section === "ciudad");
    const coords = {
      "parada-22": { x: 478, y: 66, label: "22. Borghese: Bernini", lx: 460, ly: 30, lw: 126 },
      "parada-23": { x: 334, y: 66, label: "23. Caravaggio", lx: 332, ly: 30, lw: 98 },
      "parada-24": { x: 194, y: 66, label: "24. Mirador Pincio", lx: 194, ly: 30, lw: 116 },
      "parada-25": { x: 122, y: 178, label: "25. Popolo y Tridente", lx: 122, ly: 144, lw: 122 },
      "parada-26": { x: 276, y: 178, label: "26. Plaza de España", lx: 276, ly: 144, lw: 122 },
      "parada-27": { x: 456, y: 178, label: "27. Sta. Teresa y San Carlino", lx: 452, ly: 144, lw: 158 },
      "parada-28": { x: 480, y: 274, label: "28. Fontana di Trevi", lx: 474, ly: 310, lw: 122 },
      "parada-29": { x: 366, y: 282, label: "29. San Ignacio y Gesù", lx: 366, ly: 248, lw: 134 },
      "parada-30": { x: 282, y: 338, label: "30. César (Argentina)", lx: 282, ly: 374, lw: 126 },
      "parada-31": { x: 188, y: 274, label: "31. El Panteón", lx: 188, ly: 240, lw: 96 },
      "parada-32": { x: 82, y: 318, label: "32. Navona y Caravaggio", lx: 98, ly: 356, lw: 144 },
    };

    const pinsMarkup = renderPins(cityStops, coords, 23);

    return `
      <svg class="colosseum-svg" viewBox="0 0 560 402" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plano interactivo del Centro Histórico y Galería Borghese: de Villa Borghese y el Quirinal hasta Trevi, San Ignacio, Torre Argentina, Panteón y Piazza Navona (paradas 22 a 32)">
        <defs>
          <marker id="arrowCentro" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--accent)" />
          </marker>
        </defs>

        <!-- Upper Zone: Villa Borghese & Terrazza del Pincio (22 -> 24) -->
        <rect x="130" y="10" width="400" height="104" rx="20" fill="var(--olive)" fill-opacity="0.08" stroke="var(--border)" stroke-width="1" stroke-dasharray="4 4" />
        <text class="map-landmark-text" x="336" y="102" text-anchor="middle">Villa Borghese · Galería y Mirador del Pincio</text>

        <!-- Skyline sightlines shooting West from Pincio Viewpoint (Stop 24) -->
        <g stroke="var(--gold)" stroke-width="1.1" stroke-dasharray="2 3" opacity="0.7">
          <line x1="176" y1="66" x2="112" y2="48" />
          <line x1="176" y1="66" x2="108" y2="66" />
          <line x1="176" y1="66" x2="112" y2="84" />
        </g>
        <text class="map-landmark-text" x="58" y="56" text-anchor="middle" style="font-size:8px">← Horizonte:</text>
        <text class="map-landmark-text" x="58" y="67" text-anchor="middle" style="font-size:8px">San Pedro y</text>
        <text class="map-landmark-text" x="58" y="78" text-anchor="middle" style="font-size:8px">Sant'Angelo</text>

        <!-- Middle Zone: Tridente, Plaza de España & Quirinal Barroco (25 -> 27) -->
        <rect x="20" y="124" width="520" height="86" rx="18" fill="var(--gold)" fill-opacity="0.06" stroke="var(--border)" stroke-width="1" stroke-dasharray="3 4" />
        <text class="map-landmark-text" x="200" y="202" text-anchor="middle" style="font-size:8px">Tridente · Via del Babuino</text>
        <text class="map-landmark-text" x="394" y="202" text-anchor="middle" style="font-size:8px">Colina del Quirinal</text>

        <!-- Lower Zone: Centro Barroco (Trevi -> San Ignacio/Gesù -> César -> Panteón -> Navona) -->
        <rect x="20" y="220" width="520" height="172" rx="20" fill="var(--bg-subtle)" fill-opacity="0.46" stroke="var(--border)" stroke-width="1" stroke-dasharray="4 4" />

        <!-- Pantheon architectural circular plan cue (Stop 31) -->
        <g transform="translate(188, 274)" opacity="0.72">
          <circle cx="0" cy="0" r="24" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.6" />
          <circle cx="0" cy="0" r="17" fill="none" stroke="var(--border-strong)" stroke-width="0.9" stroke-dasharray="2 2" />
        </g>

        <!-- Piazza Navona stadium oval cue (Stop 32) -->
        <ellipse cx="82" cy="318" rx="18" ry="28" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.4" opacity="0.72" />

        <!-- Compass Rose -->
        <g transform="translate(542, 30)" opacity="0.72">
          <circle cx="0" cy="0" r="11" fill="none" stroke="var(--border-strong)" stroke-width="1" />
          <path d="M 0 -7 L 2.2 -2 L 0 -3 L -2.2 -2 Z" fill="var(--accent)" />
          <path d="M 0 7 L 1.8 2 L 0 3 L -1.8 2 Z" fill="var(--ink-soft)" />
          <text x="0" y="-13" text-anchor="middle" font-family="var(--font-mono)" font-size="8" font-weight="700" fill="var(--ink-muted)">N</text>
        </g>

        <!-- Directional walking path: 22 -> 23 -> 24 -> 25 -> 26 -> 27 -> 28 -> 29 -> 30 -> 31 -> 32 -->
        <path class="route-flow-line" d="M 464 66 L 356 66" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 320 66 L 212 66" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 184 82 C 162 114, 144 138, 132 162" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 140 178 L 258 178" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 294 178 L 438 178" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 462 196 C 470 222, 474 238, 477 256" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 462 276 L 384 281" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 352 294 C 330 308, 314 318, 298 328" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 268 326 C 244 310, 224 296, 204 284" marker-end="url(#arrowCentro)" />
        <path class="route-flow-line" d="M 172 282 C 144 292, 122 302, 100 311" marker-end="url(#arrowCentro)" />

        <!-- Interactive Numbered Pins -->
        ${pinsMarkup}
      </svg>
    `;
  }

  function buildTiberTrastevereSvg() {
    const tiberStops = STOPS.filter((s) => s.section === "tiber");
    const coords = {
      "parada-33": { x: 446, y: 248, label: "33. Marcelo y Boca Verdad", lx: 438, ly: 288, lw: 156 },
      "parada-34": { x: 268, y: 282, label: "34. Santa Cecilia", lx: 256, ly: 320, lw: 112 },
      "parada-35": { x: 118, y: 204, label: "35. Sta. Maria y Bramante", lx: 126, ly: 244, lw: 152 },
      "parada-36": { x: 222, y: 86, label: "36. Ara Pacis y Sant'Angelo", lx: 246, ly: 46, lw: 160 },
    };

    const pinsMarkup = renderPins(tiberStops, coords, 26);

    return `
      <svg class="colosseum-svg" viewBox="0 0 560 352" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plano interactivo del río Tíber y Trastevere: Teatro de Marcelo y Boca de la Verdad, Santa Cecilia, Santa Maria in Trastevere y Tempietto de Bramante, hasta Ara Pacis, Ponte Umberto I y Castel Sant'Angelo (paradas 33 a 36)">
        <defs>
          <marker id="arrowTiber" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--accent)" />
          </marker>
        </defs>

        <!-- Trastevere & Janiculum West Bank Zone -->
        <rect x="24" y="148" width="296" height="190" rx="22" fill="var(--gold)" fill-opacity="0.06" stroke="var(--border)" stroke-width="1" stroke-dasharray="3 4" />
        <text class="map-landmark-text" x="112" y="170" text-anchor="middle">Colina del Janículo · Trastevere</text>

        <!-- East Bank: Foro Boario -->
        <rect x="360" y="182" width="176" height="130" rx="20" fill="var(--bg-subtle)" fill-opacity="0.46" stroke="var(--border)" stroke-width="1" stroke-dasharray="4 4" />
        <text class="map-landmark-text" x="448" y="204" text-anchor="middle">Foro Boario (orilla este)</text>

        <!-- River Tiber iconic S-bend -->
        <path d="M 382 14 C 350 68, 306 106, 264 116 C 228 124, 212 152, 262 192 C 318 236, 366 276, 388 342" fill="none" stroke="var(--gold)" stroke-width="18" stroke-linecap="round" opacity="0.22" />
        <path d="M 382 14 C 350 68, 306 106, 264 116 C 228 124, 212 152, 262 192 C 318 236, 366 276, 388 342" fill="none" stroke="var(--border-strong)" stroke-width="1.3" stroke-dasharray="4 4" opacity="0.7" />
        <text class="map-landmark-text" x="348" y="132" text-anchor="middle" style="font-size:8.5px">Río Tíber</text>

        <!-- Isola Tiberina (Tiber Island) between Stop 33 and Stop 34 -->
        <g transform="translate(332, 246) rotate(32)">
          <ellipse cx="0" cy="0" rx="22" ry="9" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.6" />
        </g>
        <text class="map-landmark-text" x="336" y="220" text-anchor="middle" style="font-size:8px">Isla Tiberina</text>

        <!-- Castel Sant'Angelo cylindrical fortress cue & Ponte Umberto / Ara Pacis -->
        <g transform="translate(222, 86)" opacity="0.82">
          <circle cx="0" cy="0" r="24" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="1.8" />
          <circle cx="0" cy="0" r="16" fill="none" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="2 2" />
        </g>
        <g transform="translate(414, 72)" opacity="0.8">
          <rect x="-20" y="-11" width="40" height="22" rx="4" fill="var(--bg-elevated)" stroke="var(--border-strong)" stroke-width="1.2" />
          <text class="map-landmark-text" x="0" y="24" text-anchor="middle" style="font-size:8px">Ara Pacis · Ponte Umberto</text>
        </g>
        <line x1="250" y1="86" x2="392" y2="74" stroke="var(--border-strong)" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.7" />

        <!-- Arrow pointing directly to Vatican (Stop 37) -->
        <g opacity="0.8">
          <line x1="194" y1="86" x2="112" y2="86" stroke="var(--gold)" stroke-width="2" stroke-dasharray="3 3" />
          <text class="map-landmark-text" x="66" y="82" text-anchor="middle" style="font-size:8.5px">← San Pedro</text>
          <text class="map-landmark-text" x="66" y="94" text-anchor="middle" style="font-size:8px">(Parada 37)</text>
        </g>

        <!-- Compass Rose -->
        <g transform="translate(534, 32)" opacity="0.72">
          <circle cx="0" cy="0" r="12" fill="none" stroke="var(--border-strong)" stroke-width="1" />
          <path d="M 0 -8 L 2.5 -2 L 0 -3 L -2.5 -2 Z" fill="var(--accent)" />
          <path d="M 0 8 L 2 2 L 0 3 L -2 2 Z" fill="var(--ink-soft)" />
          <text x="0" y="-15" text-anchor="middle" font-family="var(--font-mono)" font-size="8.5" font-weight="700" fill="var(--ink-muted)">N</text>
        </g>

        <!-- Directional walking path: 33 -> cross Isla Tiberina -> 34 -> 35 -> 36 -->
        <path class="route-flow-line" d="M 428 252 C 378 264, 332 272, 286 280" marker-end="url(#arrowTiber)" />
        <path class="route-flow-line" d="M 252 274 C 204 252, 168 232, 134 214" marker-end="url(#arrowTiber)" />
        <path class="route-flow-line" d="M 126 186 C 148 144, 178 116, 206 98" marker-end="url(#arrowTiber)" />

        <!-- Interactive Numbered Pins -->
        ${pinsMarkup}
      </svg>
    `;
  }

  function buildVaticanSvg() {
    const vatStops = STOPS.filter((s) => s.section === "vaticano");
    const coords = {
      "parada-37": { x: 454, y: 324, label: "37. Plaza San Pedro", lx: 454, ly: 366, lw: 126 },
      "parada-38": { x: 318, y: 324, label: "38. Piedad y Baldaquino", lx: 318, ly: 366, lw: 134 },
      "parada-39": { x: 190, y: 324, label: "39. Cúpula y Cátedra", lx: 178, ly: 366, lw: 126 },
      "parada-40": { x: 98, y: 76, label: "40. Pinacoteca", lx: 98, ly: 38, lw: 98 },
      "parada-41": { x: 226, y: 76, label: "41. Egipto y Etruria", lx: 226, ly: 38, lw: 118 },
      "parada-42": { x: 362, y: 76, label: "42. Laocoonte", lx: 362, ly: 38, lw: 94 },
      "parada-43": { x: 476, y: 76, label: "43. Augusto", lx: 476, ly: 38, lw: 86 },
      "parada-44": { x: 436, y: 174, label: "44. Tapices y Mapas", lx: 436, ly: 212, lw: 122 },
      "parada-45": { x: 284, y: 174, label: "45. Estancias Rafael", lx: 284, ly: 212, lw: 120 },
      "parada-46": { x: 136, y: 174, label: "46. Sixtina y Momo", lx: 136, ly: 212, lw: 120 },
    };

    const pinsMarkup = renderPins(vatStops, coords, 24);

    return `
      <svg class="colosseum-svg" viewBox="0 0 560 396" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plano interactivo del Vaticano: Basílica de San Pedro (37-39) y Museos Vaticanos con Capilla Sixtina (40-46)">
        <defs>
          <marker id="arrowVat" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--accent)" />
          </marker>
        </defs>

        <!-- Upper Zone: Museos Vaticanos & Capilla Sixtina (40 -> 46) -->
        <rect x="52" y="14" width="474" height="222" rx="20" fill="var(--bg-subtle)" fill-opacity="0.44" stroke="var(--border)" stroke-width="1" stroke-dasharray="4 4" />
        <text class="map-landmark-text" x="288" y="128" text-anchor="middle">Museos Vaticanos · Salas, Galerías y Capilla Sixtina</text>

        <!-- Architectural museum gallery silhouettes -->
        <rect x="74" y="60" width="424" height="32" rx="6" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.2" opacity="0.82" />
        <rect x="200" y="158" width="268" height="32" rx="6" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.2" opacity="0.82" />
        <!-- Sistine Chapel highlighted box -->
        <rect x="96" y="152" width="80" height="44" rx="6" fill="var(--gold)" fill-opacity="0.16" stroke="var(--gold)" stroke-width="1.6" />

        <!-- Lower Zone: St. Peter's Basilica & Bernini Colonnade (37 -> 39) -->
        <rect x="52" y="252" width="474" height="132" rx="20" fill="var(--gold)" fill-opacity="0.06" stroke="var(--border)" stroke-width="1" stroke-dasharray="3 4" />

        <!-- Basilica architectural cross plan (Stops 38 & 39) -->
        <g opacity="0.88">
          <rect x="150" y="300" width="222" height="48" rx="6" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="1.6" />
          <rect x="168" y="278" width="46" height="92" rx="14" fill="var(--bg-subtle)" stroke="var(--gold)" stroke-width="1.5" />
          <circle cx="190" cy="324" r="23" fill="var(--bg-elevated)" stroke="var(--gold)" stroke-width="1.8" stroke-dasharray="3 2" />
          <line x1="372" y1="294" x2="372" y2="354" stroke="var(--ink-muted)" stroke-width="2.4" />
        </g>

        <!-- Bernini Elliptical Colonnade (Stop 37) -->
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

        <!-- Directional walking path: 37 -> 38 -> 39 -> (walls) -> 40 -> 41 -> 42 -> 43 -> 44 -> 45 -> 46 -->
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

  // =========================================================================
  // REAL OPENSTREETMAP / LEAFLET GPS MAP (LAZILY INITIALIZED)
  // =========================================================================

  function updateLeafletTheme() {
    // OpenStreetMap tiles adapt seamlessly to Warm Travertine / Obsidian Night via CSS .leaflet-tile-pane filters
  }

  function ensureLeafletMap() {
    if (leafletMap || !window.L) return;
    leafletMap = window.L.map(realMapHost, {
      center: [41.896, 12.482],
      zoom: 14,
      zoomControl: true,
      attributionControl: true,
    });
    leafletTileLayer = window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }).addTo(leafletMap);
    leafletMarkersLayer = window.L.layerGroup().addTo(leafletMap);
  }

  function renderRealGpsMap(fitView = false) {
    if (!window.L) {
      showToast("Mapa GPS no disponible ahora mismo");
      return;
    }
    ensureLeafletMap();
    const stops = getFilteredStops().filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng));
    leafletMarkersLayer.clearLayers();
    if (leafletRouteLine) {
      leafletMap.removeLayer(leafletRouteLine);
      leafletRouteLine = null;
    }

    // Subtle dashed walking cue connecting sequential stops inside a single zone
    if (state.filter !== "all" && stops.length > 1) {
      const latlngs = stops.map((s) => [s.lat, s.lng]);
      leafletRouteLine = window.L.polyline(latlngs, {
        color: "#9E3A26",
        weight: 2,
        opacity: 0.42,
        dashArray: "5, 7",
      }).addTo(leafletMap);
    }

    stops.forEach((s) => {
      const isSelected = state.selectedStopId === s.id;
      const isCurrent = state.currentStopId === s.id;
      const isDone = state.doneIds.has(s.id);
      const cls = [
        "gps-pin",
        isSelected ? "is-selected" : "",
        isCurrent ? "is-active" : "",
        isDone ? "is-done" : "",
      ]
        .filter(Boolean)
        .join(" ");

      const icon = window.L.divIcon({
        className: "gps-pin-wrap",
        html: `<div class="${cls}" title="${escapeHtml(s.number + ". " + s.shortTitle)}">${s.number}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      const marker = window.L.marker([s.lat, s.lng], {
        icon,
        zIndexOffset: isSelected ? 600 : isCurrent ? 400 : 100,
      }).addTo(leafletMarkersLayer);

      marker.on("click", () => {
        if (state.selectedStopId === s.id) {
          togglePlayForStop(s.id);
        } else {
          state.selectedStopId = s.id;
          renderRealGpsMap(false);
          renderMapDock();
        }
      });
    });

    // Draw user's live blue GPS dot if active
    if (state.userCoords) {
      const userIcon = window.L.divIcon({
        className: "gps-pin-wrap",
        html: '<div class="gps-user-dot" title="Tu ubicación actual"></div>',
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      if (leafletUserMarker) {
        leafletUserMarker.setLatLng([state.userCoords.lat, state.userCoords.lng]);
      } else {
        leafletUserMarker = window.L.marker([state.userCoords.lat, state.userCoords.lng], {
          icon: userIcon,
          zIndexOffset: 900,
        }).addTo(leafletMap);
      }
    }

    setTimeout(() => {
      if (!leafletMap) return;
      leafletMap.invalidateSize();
      const filterKey = `${state.filter}:${stops.length}`;
      if (fitView || lastGpsFilterKey !== filterKey) {
        lastGpsFilterKey = filterKey;
        if (stops.length > 0) {
          const bounds = window.L.latLngBounds(stops.map((s) => [s.lat, s.lng]));
          leafletMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 17 });
        }
      }
    }, 60);
  }

  function isInsideRomeArea(lat, lng) {
    // Generous bounding box covering Greater Rome + EUR + Vatican
    return lat >= 41.78 && lat <= 42.02 && lng >= 12.35 && lng <= 12.62;
  }

  function setMapMode(mode) {
    state.mapMode = mode;
    const isGps = mode === "gps";
    modePlanBtn.classList.toggle("active", !isGps);
    modePlanBtn.setAttribute("aria-selected", String(!isGps));
    modeGpsBtn.classList.toggle("active", isGps);
    modeGpsBtn.setAttribute("aria-selected", String(isGps));
    mapSvgHost.classList.toggle("hidden", isGps);
    realMapHost.classList.toggle("hidden", !isGps);
    mapLegendRight.textContent = isGps ? "Calles reales · OpenStreetMap" : "Sentido de la visita →";
    renderInteractiveMap(isGps);
  }

  function locateUserOnMap() {
    if (!("geolocation" in navigator)) {
      showToast("Tu navegador no tiene acceso a ubicación GPS");
      return;
    }
    if (state.mapMode !== "gps") {
      setMapMode("gps");
    }
    locateMeBtn.classList.add("is-loading");
    locateMeLabel.textContent = "Localizando…";

    const handleSuccess = (pos) => {
      locateMeBtn.classList.remove("is-loading");
      locateMeBtn.classList.add("is-active");
      locateMeLabel.textContent = "Ubicado";
      const { latitude, longitude } = pos.coords;
      state.userCoords = { lat: latitude, lng: longitude };

      if (isInsideRomeArea(latitude, longitude)) {
        if (state.filter !== "all") {
          state.filter = "all";
          document.querySelectorAll(".route-tab").forEach((t) => {
            const active = t.getAttribute("data-filter") === "all";
            t.classList.toggle("active", active);
            t.setAttribute("aria-selected", String(active));
          });
          renderStopsList();
        }
        renderRealGpsMap(false);
        if (leafletMap) {
          leafletMap.setView([latitude, longitude], 16, { animate: true });
        }
        showToast("Ubicación activa · Toca cualquier parada cercana");
      } else {
        renderRealGpsMap(true);
        showToast("GPS activo (fuera de Roma) · Mostrando el mapa de Roma");
      }
    };

    const handleFinalError = (err) => {
      locateMeBtn.classList.remove("is-loading");
      locateMeLabel.textContent = "Mi ubicación";
      if (err && err.code === 1) {
        showToast("Permite el acceso a ubicación en los ajustes del navegador");
      } else {
        showToast("No se pudo obtener tu posición GPS ahora mismo");
      }
    };

    // First try high-accuracy GPS; if indoors/slow, automatically fall back to fast Wi-Fi/cell location
    navigator.geolocation.getCurrentPosition(
      handleSuccess,
      (err) => {
        if (err && err.code === 1) {
          handleFinalError(err);
          return;
        }
        navigator.geolocation.getCurrentPosition(handleSuccess, handleFinalError, {
          enableHighAccuracy: false,
          timeout: 12000,
          maximumAge: 120000,
        });
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 30000 }
    );
  }

  function renderInteractiveMap(fitGpsBounds = false) {
    const selectedStop = getStop(state.selectedStopId);
    const mode = state.filter === "all" ? selectedStop.section : state.filter;

    if (state.mapMode === "gps") {
      if (state.filter === "all") {
        mapTitle.textContent = "Mapa real de Roma · 46 paradas";
        mapHint.textContent = "Toca un número sobre las calles reales o pulsa «Mi ubicación»";
      } else if (mode === "recorrido") {
        mapTitle.textContent = "Mapa GPS · Foros y Roma Antigua";
        mapHint.textContent = "Paradas 12–21 sobre calles reales · Toca un número";
      } else if (mode === "ciudad") {
        mapTitle.textContent = "Mapa GPS · Centro y Borghese";
        mapHint.textContent = "Paradas 22–32 sobre calles reales · Toca un número";
      } else if (mode === "tiber") {
        mapTitle.textContent = "Mapa GPS · Tíber y Trastevere";
        mapHint.textContent = "Paradas 33–36 sobre calles reales · Toca un número";
      } else if (mode === "vaticano") {
        mapTitle.textContent = "Mapa GPS · Ciudad del Vaticano";
        mapHint.textContent = "Paradas 37–46 · Para el interior, usa el modo «Plano»";
      } else {
        mapTitle.textContent = "Mapa GPS · El Coliseo";
        mapHint.textContent = "Paradas 1–11 · Para el interior, usa el modo «Plano»";
      }
      renderRealGpsMap(fitGpsBounds);
      renderMapDock();
      return;
    }

    if (mode === "recorrido") {
      mapTitle.textContent = "Plano del eje · Foros y Roma Antigua";
      mapHint.textContent = "Entorno y Caracalla (12–15) → Foro, Trajano y Capitolio (16–20) → EUR (21)";
      mapSvgHost.innerHTML = buildImperialRouteSvg();
    } else if (mode === "ciudad") {
      mapTitle.textContent = "Plano de paseo · Centro y Borghese";
      mapHint.textContent = "Borghese y Pincio (22–24) → España y Quirinal (25–27) → Trevi, Panteón y Navona (28–32)";
      mapSvgHost.innerHTML = buildCentroBarrocoSvg();
    } else if (mode === "tiber") {
      mapTitle.textContent = "Plano fluvial · Tíber y Trastevere";
      mapHint.textContent = "Foro Boario (33) → Trastevere y Bramante (34–35) → Ara Pacis y Sant'Angelo (36)";
      mapSvgHost.innerHTML = buildTiberTrastevereSvg();
    } else if (mode === "vaticano") {
      mapTitle.textContent = "Plano de visita · Ciudad del Vaticano";
      mapHint.textContent = "San Pedro (37–39) → Museos y Sixtina (40–46) · Toca un número";
      mapSvgHost.innerHTML = buildVaticanSvg();
    } else {
      mapTitle.textContent = "Plano de visita · El Coliseo";
      mapHint.textContent = "Sigue el sentido de la visita (1 → 11) · Parada 5: Mirador interior y Gadir";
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
    const routeLinkHtml =
      state.mapMode === "gps" && Number.isFinite(stop.lat) && Number.isFinite(stop.lng)
        ? ` <a class="map-route-link" href="https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}&travelmode=walking" target="_blank" rel="noopener">Cómo llegar ↗</a>`
        : "";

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
      <p class="map-dock-where"><strong>Dónde pararte</strong>${escapeHtml(stop.whereToStand)}${routeLinkHtml}</p>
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
  // STOPS LIST RENDERING (+ INSTANT OFFLINE SEARCH)
  // =========================================================================

  function renderStopsList() {
    const query = state.searchQuery.trim();
    const isSearching = query.length > 0;
    searchClearBtn.classList.toggle("hidden", !isSearching);
    routeTabsEl.classList.toggle("hidden", isSearching);
    interactiveMapCard.classList.toggle("hidden", isSearching);

    const items = isSearching ? getSearchMatches(query) : getFilteredStops();

    if (isSearching) {
      listHeading.textContent = `Resultados para «${query}»`;
      listMeta.textContent = `${items.length} ${items.length === 1 ? "parada encontrada" : "paradas encontradas"}`;
    } else if (state.filter === "coliseo") {
      listHeading.textContent = "Las 11 paradas del Coliseo";
      listMeta.textContent = "Interior, Mirador + Gadir, juegos y entorno";
    } else if (state.filter === "recorrido") {
      listHeading.textContent = "Foros y Roma Antigua";
      listMeta.textContent = "Celio, Caracalla, Foro, Trajano, Capitolio y EUR · 10 paradas";
    } else if (state.filter === "ciudad") {
      listHeading.textContent = "Centro y Galería Borghese";
      listMeta.textContent = "Borghese, Quirinal Barroco, Trevi, Panteón y Navona · 11 paradas";
    } else if (state.filter === "tiber") {
      listHeading.textContent = "Tíber y Trastevere";
      listMeta.textContent = "Foro Boario, Trastevere, Bramante y Castel Sant'Angelo · 4 paradas";
    } else if (state.filter === "vaticano") {
      listHeading.textContent = "Ciudad del Vaticano";
      listMeta.textContent = "San Pedro y Museos Vaticanos · 10 paradas";
    } else {
      listHeading.textContent = "Recorrido completo de Roma";
      listMeta.textContent = `${STOPS.length} paradas narradas`;
    }

    if (isSearching && items.length === 0) {
      stopsList.innerHTML = `
        <div class="search-empty">
          <p>No hemos encontrado ninguna parada con «<strong>${escapeHtml(query)}</strong>».</p>
          <button id="resetSearchBtn" class="btn-secondary" type="button">Ver todas las paradas</button>
        </div>
      `;
      $("resetSearchBtn").addEventListener("click", () => {
        state.searchQuery = "";
        searchInput.value = "";
        renderStopsList();
        renderInteractiveMap();
      });
      return;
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
        "./styles.css?v=12",
        "./vendor/leaflet/leaflet.css?v=12",
        "./vendor/leaflet/leaflet.js?v=12",
        "./app.js?v=12",
        "./qr.js?v=12",
        "./data/tour-data.js?v=12",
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

    // Minimalist instant offline search
    searchInput.addEventListener("input", () => {
      state.searchQuery = searchInput.value;
      renderStopsList();
      if (!state.searchQuery.trim()) {
        renderInteractiveMap();
      }
    });

    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.searchQuery) {
        state.searchQuery = "";
        searchInput.value = "";
        renderStopsList();
        renderInteractiveMap();
      }
    });

    searchClearBtn.addEventListener("click", () => {
      state.searchQuery = "";
      searchInput.value = "";
      renderStopsList();
      renderInteractiveMap();
      searchInput.focus();
    });

    // Map mode switch (Plano SVG vs Mapa GPS real) & Mi ubicación
    modePlanBtn.addEventListener("click", () => setMapMode("plan"));
    modeGpsBtn.addEventListener("click", () => setMapMode("gps"));
    locateMeBtn.addEventListener("click", locateUserOnMap);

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
        renderInteractiveMap(state.mapMode === "gps");
        renderStopsList();
      });
    });

    // Map quick stepper arrows
    $("mapPrevBtn").addEventListener("click", () => {
      const filtered = getFilteredStops();
      const idx = filtered.findIndex((s) => s.id === state.selectedStopId);
      const nextIdx = (idx - 1 + filtered.length) % filtered.length;
      state.selectedStopId = filtered[nextIdx].id;
      renderInteractiveMap(false);
      if (state.mapMode === "gps" && leafletMap) {
        const s = getStop(state.selectedStopId);
        if (Number.isFinite(s.lat) && Number.isFinite(s.lng)) {
          leafletMap.panTo([s.lat, s.lng], { animate: true });
        }
      }
    });

    $("mapNextBtn").addEventListener("click", () => {
      const filtered = getFilteredStops();
      const idx = filtered.findIndex((s) => s.id === state.selectedStopId);
      const nextIdx = (idx + 1) % filtered.length;
      state.selectedStopId = filtered[nextIdx].id;
      renderInteractiveMap(false);
      if (state.mapMode === "gps" && leafletMap) {
        const s = getStop(state.selectedStopId);
        if (Number.isFinite(s.lat) && Number.isFinite(s.lng)) {
          leafletMap.panTo([s.lat, s.lng], { animate: true });
        }
      }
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

    // iOS Standalone PWA safety net: keep bottom mini-player above any viewport overhang
    const syncStandaloneViewport = () => {
      const isStandalone =
        window.navigator.standalone === true ||
        (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
      if (!isStandalone) {
        document.documentElement.style.setProperty("--pwa-bottom-fix", "0px");
        return;
      }
      const vv = window.visualViewport;
      const layoutH = document.documentElement.clientHeight || window.innerHeight;
      let overhang = 0;
      if (vv) {
        overhang = Math.max(0, Math.round(layoutH - (vv.height + vv.offsetTop)));
      }
      document.documentElement.style.setProperty("--pwa-bottom-fix", `${overhang}px`);
    };
    syncStandaloneViewport();
    window.addEventListener("resize", syncStandaloneViewport);
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", syncStandaloneViewport);
      window.visualViewport.addEventListener("scroll", syncStandaloneViewport);
    }

    // Register service worker & auto-refresh once when an older cached version updates
    if ("serviceWorker" in navigator) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let swReloaded = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (hadController && !swReloaded) {
          swReloaded = true;
          window.location.reload();
        }
      });
      navigator.serviceWorker
        .register("./sw.js", { updateViaCache: "none" })
        .then((reg) => {
          reg.update().catch(() => {});
        })
        .catch(() => {});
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
