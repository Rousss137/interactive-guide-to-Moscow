/* ==========================================================================
   МОСКВА КАК СИСТЕМА — ИНТЕРАКТИВНАЯ ЛОГИКА (app.js)
   Чистый Vanilla JS (ES6+), работает по file:// без сборщиков и fetch().
   Функционал:
   - Обзор региона (табы, встроенная SVG-инфографика, переходы от инженеров)
   - Карта Leaflet.js (OSM → резервный Esri → офлайн SVG-схема)
   - Фильтрация по системным слоям и синхронный инспектор узлов
   - Горизонтальный хронологический таймлайн (1877–2023)
   - Генерация реестра источников и чек-листа папки images/
   - Полноэкранный «Режим защиты» с управлением клавиатурой (← / → / Esc)
   ========================================================================== */

(function () {
  "use strict";

  const DATA = window.GUIDE_DATA;

  if (!DATA || !Array.isArray(DATA.nodes) || DATA.nodes.length === 0) {
    const panel = document.getElementById("overview-panel");
    if (panel) {
      panel.innerHTML =
        '<div class="panel-loading">Ошибка инициализации: файл data.js не подключён или повреждён.</div>';
    }
    return;
  }

  /* ========================================================================
     СОСТОЯНИЕ ПРИЛОЖЕНИЯ
     ======================================================================== */
  const state = {
    activeTab: "geo",
    activeLayer: "all",
    activeNodeId: DATA.nodes[0].id,
    viewMode: "map", // "map" | "scheme"
    leafletAvailable: typeof window.L !== "undefined",
    mapInstance: null,
    mapMarkers: new Map(),
    routePolyline: null,
    activeSegmentLine: null,
    activeMapBadge: "КАРТА OSM // ОНЛАЙН",
    tileLoadedCount: 0,
    tileErrorCount: 0,
    autoFallbackTriggered: false,
    defenseOpen: false,
    lastFocusedBeforeDefense: null
  };

  /* ========================================================================
     КЭШ DOM-ЭЛЕМЕНТОВ
     ======================================================================== */
  const dom = {
    // Навигация и режим защиты
    navLinks: Array.from(document.querySelectorAll("#main-nav .nav-link")),
    btnDefenseMode: document.getElementById("btn-defense-mode"),
    heroDefenseBtn: document.getElementById("hero-defense-btn"),

    // Обзор региона
    overviewTabs: document.getElementById("overview-tabs"),
    overviewPanel: document.getElementById("overview-panel"),

    // Маршрут и фильтры
    routeSection: document.getElementById("route"),
    layerFilters: document.getElementById("layer-filters"),
    viewModeSwitch: document.getElementById("view-mode-switch"),
    mapStatusBadge: document.getElementById("map-status-badge"),
    routeQuickBar: document.getElementById("route-quick-bar"),
    leafletMap: document.getElementById("leaflet-map"),
    svgSchemeWrap: document.getElementById("svg-scheme-wrap"),
    visualVisibleCount: document.getElementById("visual-visible-count"),
    btnResetView: document.getElementById("btn-reset-view"),

    // Инспектор узла
    inspIndex: document.getElementById("insp-index"),
    inspLayer: document.getElementById("insp-layer"),
    inspTitle: document.getElementById("insp-title"),
    inspYear: document.getElementById("insp-year"),
    inspCoords: document.getElementById("insp-coords"),
    inspAddress: document.getElementById("insp-address"),
    inspPhoto: document.getElementById("insp-photo"),
    inspPhotoFallback: document.getElementById("insp-photo-fallback"),
    inspFallbackFile: document.getElementById("insp-fallback-file"),
    inspFallbackCaption: document.getElementById("insp-fallback-caption"),
    inspPhotoCaption: document.getElementById("insp-photo-caption"),
    inspSpecs: document.getElementById("insp-specs"),
    inspDescription: document.getElementById("insp-description"),
    inspHistory: document.getElementById("insp-history"),
    inspStrategy: document.getElementById("insp-strategy"),
    inspFact: document.getElementById("insp-fact"),
    inspTransitionLabel: document.getElementById("insp-transition-label"),
    inspTransitionText: document.getElementById("insp-transition-text"),
    btnPrevNode: document.getElementById("btn-prev-node"),
    btnNextNode: document.getElementById("btn-next-node"),
    inspNavCounter: document.getElementById("insp-nav-counter"),

    // Таймлайн
    timelineTrack: document.getElementById("timeline-track"),
    btnTimelineLeft: document.getElementById("btn-timeline-left"),
    btnTimelineRight: document.getElementById("btn-timeline-right"),

    // Источники и чек-лист медиа
    sourcesList: document.getElementById("sources-list"),
    mediaChecklistCount: document.getElementById("media-checklist-count"),
    mediaChecklistBody: document.getElementById("media-checklist-body"),

    // Полноэкранный режим защиты
    defenseOverlay: document.getElementById("defense-overlay"),
    defenseCounter: document.getElementById("defense-counter"),
    defenseLayer: document.getElementById("defense-layer"),
    defenseSteps: document.getElementById("defense-steps"),
    btnDefenseClose: document.getElementById("btn-defense-close"),
    defensePhoto: document.getElementById("defense-photo"),
    defensePhotoFallback: document.getElementById("defense-photo-fallback"),
    defenseFallbackFile: document.getElementById("defense-fallback-file"),
    defenseFallbackCaption: document.getElementById("defense-fallback-caption"),
    defenseCoords: document.getElementById("defense-coords"),
    defenseMinimap: document.getElementById("defense-minimap"),
    defenseMeta: document.getElementById("defense-meta"),
    defenseTitle: document.getElementById("defense-title"),
    defenseSpecs: document.getElementById("defense-specs"),
    defenseDescription: document.getElementById("defense-description"),
    defenseHistory: document.getElementById("defense-history"),
    defenseStrategy: document.getElementById("defense-strategy"),
    defenseFact: document.getElementById("defense-fact"),
    defenseTransitionLabel: document.getElementById("defense-transition-label"),
    defenseTransitionText: document.getElementById("defense-transition-text"),
    btnDefensePrev: document.getElementById("btn-defense-prev"),
    btnDefenseNext: document.getElementById("btn-defense-next")
  };

  /* ========================================================================
     ВСПОМОГАТЕЛЬНЫЕ УТИЛИТЫ
     ======================================================================== */
  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getNodeById(nodeId) {
    const idNum = Number(nodeId);
    return DATA.nodes.find((item) => item.id === idNum) || DATA.nodes[0];
  }

  function getVisibleNodes() {
    if (state.activeLayer === "all") {
      return DATA.nodes;
    }
    return DATA.nodes.filter((node) => node.layer === state.activeLayer);
  }

  function formatCoords(coords) {
    if (!Array.isArray(coords) || coords.length < 2) return "—";
    return `${coords[0].toFixed(4)}° N, ${coords[1].toFixed(4)}° E`;
  }

  function padIndex(num) {
    return String(num).padStart(2, "0");
  }

  function getTransitionHeading(node) {
    const idx = DATA.nodes.findIndex((n) => n.id === node.id);
    if (idx === DATA.nodes.length - 1) {
      return "ЗАМЫКАНИЕ СИСТЕМЫ // ЦИКЛ → УЗЕЛ 01";
    }
    const nextNode = DATA.nodes[idx + 1];
    return `ЛОГИКА ПЕРЕХОДА К УЗЛУ ${nextNode.code} (${nextNode.shortTitle.toUpperCase()}) →`;
  }

  function updatePhotoFrame(imgEl, fallbackEl, fileEl, hintEl, node) {
    if (!imgEl || !fallbackEl) return;

    if (fileEl) fileEl.textContent = node.image;
    if (hintEl) hintEl.textContent = node.photoGuide;

    fallbackEl.hidden = true;
    imgEl.hidden = false;
    imgEl.alt = node.title;

    imgEl.onload = function () {
      imgEl.hidden = false;
      fallbackEl.hidden = true;
    };

    imgEl.onerror = function () {
      imgEl.hidden = true;
      fallbackEl.hidden = false;
    };

    imgEl.removeAttribute("src");
    imgEl.src = node.image;
  }

  function scrollToRoute() {
    if (dom.routeSection) {
      dom.routeSection.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  /* ========================================================================
     БЛОК 3: ОБЗОР РЕГИОНА (ТАБЫ + SVG-ИНФОГРАФИКА + ИНЖЕНЕРЫ)
     ======================================================================== */
  function renderOverviewTab(tabKey) {
    if (!dom.overviewPanel) return;
    const tab = DATA.overviewTabs[tabKey];
    if (!tab) return;

    state.activeTab = tabKey;

    if (dom.overviewTabs) {
      const buttons = dom.overviewTabs.querySelectorAll(".tab-btn");
      buttons.forEach((btn) => {
        const isCurrent = btn.dataset.tab === tabKey;
        btn.classList.toggle("is-active", isCurrent);
        btn.setAttribute("aria-selected", String(isCurrent));
      });
    }

    if (tabKey === "engineers") {
      const cardsHtml = tab.items
        .map((eng) => {
          const linksHtml = eng.linkedNodes
            .map(
              (link) => `
              <button type="button" class="engineer-jump-btn" data-jump-node="${link.id}">
                <span>${escapeHtml(link.label)}</span>
                <span aria-hidden="true">→</span>
              </button>`
            )
            .join("");

          return `
            <article class="engineer-card">
              <div>
                <div class="engineer-years">${escapeHtml(eng.years)}</div>
                <h3 class="engineer-name">${escapeHtml(eng.name)}</h3>
                <p class="engineer-role">${escapeHtml(eng.role)}</p>
                <p class="engineer-contrib">${escapeHtml(eng.contribution)}</p>
              </div>
              <div class="engineer-links">${linksHtml}</div>
            </article>
          `;
        })
        .join("");

      dom.overviewPanel.innerHTML = `
        <p class="overview-kicker">${escapeHtml(tab.kicker)}</p>
        <h3 class="overview-heading">${escapeHtml(tab.title)}</h3>
        <p class="engineers-intro">${escapeHtml(tab.summary)}</p>
        <div class="engineers-grid">${cardsHtml}</div>
      `;
      return;
    }

    const factsHtml = tab.facts
      .map(
        (fact, index) => `
        <li class="overview-fact-item">
          <span class="overview-fact-num">${padIndex(index + 1)}</span>
          <div class="overview-fact-body">
            <strong>${escapeHtml(fact.title)}</strong>
            <span>${escapeHtml(fact.text)}</span>
          </div>
        </li>`
      )
      .join("");

    const metricsHtml = tab.metrics
      .map(
        (metric) => `
        <div class="overview-metric-box">
          <span class="overview-metric-val">${escapeHtml(metric.value)}</span>
          <span class="overview-metric-lbl">${escapeHtml(metric.label)}</span>
        </div>`
      )
      .join("");

    dom.overviewPanel.innerHTML = `
      <div class="overview-content-grid">
        <div>
          <p class="overview-kicker">${escapeHtml(tab.kicker)}</p>
          <h3 class="overview-heading">${escapeHtml(tab.title)}</h3>
          <p class="overview-summary">${escapeHtml(tab.summary)}</p>
          <ul class="overview-facts">${factsHtml}</ul>
          <div class="overview-metrics-row">${metricsHtml}</div>
        </div>
        <aside class="infographic-card">
          <div class="infographic-header">
            <span>${escapeHtml(tab.infographicTitle)}</span>
            <span>SVG // ВЕКТОР</span>
          </div>
          <div class="infographic-body">${tab.svg}</div>
          <div class="infographic-caption">${escapeHtml(tab.infographicCaption)}</div>
        </aside>
      </div>
    `;
  }

  function initOverviewTabs() {
    if (dom.overviewTabs) {
      dom.overviewTabs.addEventListener("click", (event) => {
        const btn = event.target.closest(".tab-btn");
        if (!btn || !btn.dataset.tab) return;
        renderOverviewTab(btn.dataset.tab);
      });
    }

    if (dom.overviewPanel) {
      dom.overviewPanel.addEventListener("click", (event) => {
        const jumpBtn = event.target.closest("[data-jump-node]");
        if (!jumpBtn) return;
        const targetId = Number(jumpBtn.dataset.jumpNode);
        jumpToNodeFromExternal(targetId);
      });
    }

    renderOverviewTab(state.activeTab);
  }

  /* ========================================================================
     БЛОК 4: ФИЛЬТРЫ, БЫСТРАЯ ПОЛОСА, КАРТА LEAFLET И ВЕКТОРНАЯ SVG-СХЕМА
     ======================================================================== */
  function updateFilterCounts() {
    if (!dom.layerFilters) return;
    const counters = dom.layerFilters.querySelectorAll("[data-count-for]");
    counters.forEach((el) => {
      const layerKey = el.dataset.countFor;
      const count =
        layerKey === "all"
          ? DATA.nodes.length
          : DATA.nodes.filter((node) => node.layer === layerKey).length;
      el.textContent = String(count);
    });
  }

  function renderQuickBar() {
    if (!dom.routeQuickBar) return;
    dom.routeQuickBar.innerHTML = DATA.nodes
      .map(
        (node) => `
        <button type="button" class="quick-node-btn" data-node-id="${node.id}" title="${escapeHtml(node.code + " · " + node.title)}">
          <span class="quick-node-num">${escapeHtml(node.code)}</span>
          <span class="quick-node-short">${escapeHtml(node.shortTitle)}</span>
        </button>`
      )
      .join("");

    dom.routeQuickBar.addEventListener("click", (event) => {
      const btn = event.target.closest(".quick-node-btn");
      if (!btn) return;
      const nodeId = Number(btn.dataset.nodeId);
      const node = getNodeById(nodeId);
      if (state.activeLayer !== "all" && node.layer !== state.activeLayer) {
        setLayerFilter("all", { keepSelection: true });
      }
      selectNode(nodeId, { flyTo: true });
    });
  }

  function syncQuickBarState() {
    if (!dom.routeQuickBar) return;
    const buttons = dom.routeQuickBar.querySelectorAll(".quick-node-btn");
    buttons.forEach((btn) => {
      const id = Number(btn.dataset.nodeId);
      const node = getNodeById(id);
      const isActive = id === state.activeNodeId;
      const isDimmed = state.activeLayer !== "all" && node.layer !== state.activeLayer;
      btn.classList.toggle("is-active", isActive);
      btn.classList.toggle("is-dimmed", isDimmed);
      btn.setAttribute("aria-current", isActive ? "true" : "false");
    });
  }

  function updateStatusBadge(text, isOffline) {
    if (!dom.mapStatusBadge) return;
    dom.mapStatusBadge.textContent = text;
    dom.mapStatusBadge.classList.toggle("is-offline", Boolean(isOffline));
  }

  function setViewMode(mode, options) {
    const opts = options || {};
    let nextMode = mode;

    if (nextMode === "map" && !state.leafletAvailable) {
      nextMode = "scheme";
    }

    state.viewMode = nextMode;

    if (dom.viewModeSwitch) {
      const buttons = dom.viewModeSwitch.querySelectorAll(".switch-btn");
      buttons.forEach((btn) => {
        const isCurrent = btn.dataset.view === nextMode;
        btn.classList.toggle("is-active", isCurrent);
        btn.setAttribute("aria-pressed", String(isCurrent));
        if (btn.dataset.view === "map" && !state.leafletAvailable) {
          btn.disabled = true;
          btn.title = "Leaflet недоступен без интернета — используется встроенная SVG-схема";
        }
      });
    }

    if (nextMode === "map") {
      if (dom.leafletMap) dom.leafletMap.hidden = false;
      if (dom.svgSchemeWrap) dom.svgSchemeWrap.hidden = true;
      updateStatusBadge(state.activeMapBadge, false);

      if (state.mapInstance) {
        window.requestAnimationFrame(() => {
          state.mapInstance.invalidateSize();
          if (opts.recenter) {
            const node = getNodeById(state.activeNodeId);
            state.mapInstance.setView(node.coords, Math.max(state.mapInstance.getZoom(), 12));
          }
        });
      }
    } else {
      if (dom.leafletMap) dom.leafletMap.hidden = true;
      if (dom.svgSchemeWrap) dom.svgSchemeWrap.hidden = false;

      if (!state.leafletAvailable) {
        updateStatusBadge("SVG-СХЕМА // АВТОНОМНЫЙ ОФЛАЙН", true);
      } else if (opts.reason === "tiles") {
        updateStatusBadge("SVG-СХЕМА // АВТО-ФОЛЛБЭК (НЕТ СЕТИ)", true);
      } else {
        updateStatusBadge("СХЕМА СИСТЕМЫ // ВЕКТОР SVG", false);
      }
    }
  }

  /* ========================================================================
     ИНИЦИАЛИЗАЦИЯ КАРТЫ LEAFLET.JS (OSM → ESRI → SVG-ФОЛЛБЭК)
     ======================================================================== */
  function createMarkerIcon(node, isActive) {
    return window.L.divIcon({
      className: "map-marker-icon",
      html: `<div class="map-marker layer-${node.layer}${isActive ? " is-active" : ""}">${node.code}</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });
  }

  function initLeafletMap() {
    if (!state.leafletAvailable || !dom.leafletMap) {
      setViewMode("scheme");
      return;
    }

    try {
      const map = window.L.map(dom.leafletMap, {
        center: [55.765, 37.59],
        zoom: 11,
        zoomControl: true,
        scrollWheelZoom: true
      });

      const tileProviders = [
        {
          id: "osm",
          url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          options: {
            attribution: "&copy; OpenStreetMap contributors",
            maxZoom: 19
          },
          badge: "КАРТА OSM // ОНЛАЙН"
        },
        {
          id: "esri",
          url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
          options: {
            attribution: "Tiles &copy; Esri &mdash; Source: Esri, OpenStreetMap contributors",
            maxZoom: 18
          },
          badge: "КАРТА ESRI // РЕЗЕРВНЫЙ СЛОЙ"
        }
      ];

      let currentTileLayer = null;
      let consecutiveErrors = 0;
      let switchingProvider = false;

      function mountTileProvider(providerIndex) {
        if (currentTileLayer) {
          currentTileLayer.off();
          map.removeLayer(currentTileLayer);
          currentTileLayer = null;
        }

        // Если и OSM, и Esri недоступны — автоматический фоллбэк на встроенную SVG-схему
        if (providerIndex >= tileProviders.length) {
          state.autoFallbackTriggered = true;
          setViewMode("scheme", { reason: "tiles" });
          return;
        }

        const provider = tileProviders[providerIndex];
        consecutiveErrors = 0;
        switchingProvider = false;

        const layer = window.L.tileLayer(provider.url, provider.options);

        layer.on("tileload", () => {
          if (layer !== currentTileLayer) return;
          state.tileLoadedCount += 1;
          consecutiveErrors = 0;
          state.activeMapBadge = provider.badge;
          if (state.viewMode === "map") {
            updateStatusBadge(provider.badge, false);
          }
        });

        layer.on("tileerror", () => {
          if (switchingProvider || layer !== currentTileLayer) return;
          state.tileErrorCount += 1;
          consecutiveErrors += 1;

          // 3+ ошибки подряд на текущем источнике -> переход на резервный слой или SVG-схему
          if (consecutiveErrors >= 3) {
            switchingProvider = true;
            mountTileProvider(providerIndex + 1);
          }
        });

        currentTileLayer = layer;
        layer.addTo(map);
      }

      mountTileProvider(0);
      state.mapInstance = map;

      // Создаём маркеры для всех 12 узлов
      DATA.nodes.forEach((node) => {
        const isActive = node.id === state.activeNodeId;
        const marker = window.L.marker(node.coords, {
          icon: createMarkerIcon(node, isActive),
          zIndexOffset: isActive ? 1000 : 100,
          title: `${node.code} · ${node.title}`
        });

        marker.bindTooltip(`${node.code} · ${node.shortTitle}`, {
          direction: "top",
          offset: [0, -14],
          className: "map-node-tooltip"
        });

        marker.on("click", () => {
          selectNode(node.id, { flyTo: true });
        });

        marker.addTo(map);
        state.mapMarkers.set(node.id, marker);
      });

      syncLeafletVisuals({ fitAll: false });
      setViewMode("map");
    } catch (_err) {
      state.leafletAvailable = false;
      setViewMode("scheme");
    }
  }

  function syncLeafletVisuals(options) {
    const opts = options || {};
    if (!state.mapInstance) return;

    const visibleNodes = getVisibleNodes();
    const visibleIds = new Set(visibleNodes.map((n) => n.id));

    DATA.nodes.forEach((node) => {
      const marker = state.mapMarkers.get(node.id);
      if (!marker) return;

      const shouldShow = visibleIds.has(node.id);
      const onMap = state.mapInstance.hasLayer(marker);

      if (shouldShow && !onMap) {
        marker.addTo(state.mapInstance);
      } else if (!shouldShow && onMap) {
        state.mapInstance.removeLayer(marker);
      }

      if (shouldShow) {
        const isActive = node.id === state.activeNodeId;
        marker.setIcon(createMarkerIcon(node, isActive));
        marker.setZIndexOffset(isActive ? 1000 : 100);
      }
    });

    if (state.routePolyline) {
      state.mapInstance.removeLayer(state.routePolyline);
      state.routePolyline = null;
    }
    if (state.activeSegmentLine) {
      state.mapInstance.removeLayer(state.activeSegmentLine);
      state.activeSegmentLine = null;
    }

    if (visibleNodes.length >= 2) {
      const latLngs = visibleNodes.map((n) => n.coords);
      state.routePolyline = window.L.polyline(latLngs, {
        color: "#1A1B1D",
        weight: 2,
        opacity: 0.55,
        dashArray: "6 5"
      }).addTo(state.mapInstance);
    }

    const currentIndex = DATA.nodes.findIndex((n) => n.id === state.activeNodeId);
    if (currentIndex >= 0 && currentIndex < DATA.nodes.length - 1) {
      const currNode = DATA.nodes[currentIndex];
      const nextNode = DATA.nodes[currentIndex + 1];
      if (visibleIds.has(currNode.id) && visibleIds.has(nextNode.id)) {
        state.activeSegmentLine = window.L.polyline([currNode.coords, nextNode.coords], {
          color: "#C63D2B",
          weight: 3,
          opacity: 0.9
        }).addTo(state.mapInstance);
      }
    }

    if (opts.fitAll && visibleNodes.length > 0) {
      if (visibleNodes.length === 1) {
        state.mapInstance.flyTo(visibleNodes[0].coords, 14, { duration: 0.7 });
      } else {
        const bounds = window.L.latLngBounds(visibleNodes.map((n) => n.coords));
        state.mapInstance.fitBounds(bounds, { padding: [46, 46], maxZoom: 13 });
      }
    } else if (opts.flyTo) {
      const activeNode = getNodeById(state.activeNodeId);
      const targetZoom = activeNode.id === 12 ? 12 : 13;
      state.mapInstance.flyTo(activeNode.coords, targetZoom, { duration: 0.75 });
    }
  }

  /* ========================================================================
     ВЕКТОРНАЯ ИНТЕРАКТИВНАЯ SVG-СХЕМА МОСКВЫ (РЕЖИМ 2 + ОФЛАЙН-ФОЛЛБЭК)
     ======================================================================== */
  function buildMoscowSchemeSVG(options) {
    const opts = options || {};
    const compact = Boolean(opts.compact);
    const activeLayer = opts.ignoreFilter ? "all" : state.activeLayer;
    const visibleNodes =
      activeLayer === "all"
        ? DATA.nodes
        : DATA.nodes.filter((node) => node.layer === activeLayer);
    const visibleIds = new Set(visibleNodes.map((n) => n.id));

    const routePoints = visibleNodes
      .map((node) => `${node.schemePos.x},${node.schemePos.y}`)
      .join(" ");

    let activeSegmentSvg = "";
    const activeIdx = DATA.nodes.findIndex((n) => n.id === state.activeNodeId);
    if (activeIdx >= 0 && activeIdx < DATA.nodes.length - 1) {
      const a = DATA.nodes[activeIdx];
      const b = DATA.nodes[activeIdx + 1];
      if (visibleIds.has(a.id) && visibleIds.has(b.id)) {
        activeSegmentSvg = `<line x1="${a.schemePos.x}" y1="${a.schemePos.y}" x2="${b.schemePos.x}" y2="${b.schemePos.y}" class="scheme-route-line is-highlight" />`;
      }
    }

    const gridLines = [];
    for (let x = 40; x < 640; x += 40) {
      gridLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="520" />`);
    }
    for (let y = 40; y < 520; y += 40) {
      gridLines.push(`<line x1="0" y1="${y}" x2="640" y2="${y}" />`);
    }

    const nodesSvg = DATA.nodes
      .map((node) => {
        const { x, y, labelPos } = node.schemePos;
        const isActive = node.id === state.activeNodeId;
        const isDimmed = !visibleIds.has(node.id);
        const layerColor = (DATA.layers[node.layer] && DATA.layers[node.layer].color) || "#1A1B1D";
        const boxSize = compact ? 22 : 24;
        const half = boxSize / 2;

        let labelX = x + half + 6;
        let labelY = y + 3;
        let anchor = "start";

        if (labelPos === "left") {
          labelX = x - half - 6;
          labelY = y + 3;
          anchor = "end";
        } else if (labelPos === "bottom") {
          labelX = x;
          labelY = y + half + 13;
          anchor = "middle";
        } else if (labelPos === "top") {
          labelX = x;
          labelY = y - half - 7;
          anchor = "middle";
        }

        const activeFrame = isActive
          ? `<rect x="${x - half - 4}" y="${y - half - 4}" width="${boxSize + 8}" height="${boxSize + 8}" fill="none" stroke="#C63D2B" stroke-width="1.5" stroke-dasharray="3 2" />`
          : "";

        const labelHtml =
          compact && !isActive
            ? ""
            : `<text x="${labelX}" y="${labelY}" text-anchor="${anchor}" class="scheme-node-label">${escapeHtml(node.shortTitle)}</text>`;

        return `
          <g class="scheme-node${isActive ? " is-active" : ""}${isDimmed ? " is-dimmed" : ""}"
             data-node-id="${node.id}"
             role="button"
             tabindex="${isDimmed ? "-1" : "0"}"
             aria-label="Узел ${node.code}: ${escapeHtml(node.title)}">
            ${activeFrame}
            <rect x="${x - half}" y="${y - half}" width="${boxSize}" height="${boxSize}" class="scheme-node-box" />
            <rect x="${x - half}" y="${y - half}" width="${boxSize}" height="3.5" fill="${isActive ? "#1A1B1D" : layerColor}" />
            <text x="${x}" y="${y + 4}" text-anchor="middle" class="scheme-node-num">${node.code}</text>
            ${labelHtml}
          </g>
        `;
      })
      .join("");

    return `
      <svg viewBox="0 0 640 520" class="moscow-scheme-svg" role="img" aria-label="Схема инженерных узлов и контуров Москвы">
        <g stroke="#E6E3DC" stroke-width="0.75">${gridLines.join("")}</g>

        <line x1="446" y1="18" x2="446" y2="504" stroke="#CFCAC0" stroke-width="1" stroke-dasharray="2 4" />
        <line x1="18" y1="312" x2="622" y2="312" stroke="#CFCAC0" stroke-width="1" stroke-dasharray="2 4" />

        <ellipse cx="430" cy="306" rx="188" ry="188" fill="none" stroke="#1A1B1D" stroke-width="1.4" stroke-dasharray="7 5" opacity="0.55" />
        <text x="582" y="168" fill="#54575C" font-family="IBM Plex Mono, monospace" font-size="9">МКАД</text>

        <ellipse cx="442" cy="314" rx="116" ry="110" fill="none" stroke="#265952" stroke-width="1.3" opacity="0.65" />
        <text x="536" y="230" fill="#265952" font-family="IBM Plex Mono, monospace" font-size="8.5">ТТК</text>

        <ellipse cx="448" cy="312" rx="64" ry="56" fill="none" stroke="#1A1B1D" stroke-width="1.25" opacity="0.75" />
        <text x="484" y="262" fill="#54575C" font-family="IBM Plex Mono, monospace" font-size="8">САДОВОЕ</text>

        <path
          d="M 284 18 L 292 146 C 288 195, 256 238, 254 294 C 252 346, 294 378, 316 394 C 344 414, 376 374, 414 352 C 446 336, 474 344, 504 356 C 542 372, 566 436, 616 502"
          fill="none"
          stroke="#265952"
          stroke-width="7"
          stroke-linecap="square"
          opacity="0.16"
        />
        <path
          d="M 284 18 L 292 146 C 288 195, 256 238, 254 294 C 252 346, 294 378, 316 394 C 344 414, 376 374, 414 352 C 446 336, 474 344, 504 356 C 542 372, 566 436, 616 502"
          fill="none"
          stroke="#265952"
          stroke-width="1.5"
          opacity="0.7"
        />
        <text x="206" y="328" fill="#265952" font-family="IBM Plex Mono, monospace" font-size="8.5">Р. МОСКВА</text>
        <text x="304" y="52" fill="#265952" font-family="IBM Plex Mono, monospace" font-size="8.5">КАНАЛ ИМ. МОСКВЫ</text>

        <line x1="194" y1="108" x2="274" y2="174" stroke="#C63D2B" stroke-width="1.25" stroke-dasharray="4 3" />
        <rect x="20" y="18" width="174" height="114" fill="#F1EFEA" stroke="#1A1B1D" stroke-width="1.5" />
        <rect x="20" y="18" width="174" height="22" fill="#1A1B1D" />
        <text x="28" y="33" fill="#FAF9F6" font-family="IBM Plex Mono, monospace" font-size="8.5" font-weight="600">ЗелАО // ВЫНОСКА (+22 КМ СЗ)</text>

        ${visibleNodes.length >= 2 ? `<polyline points="${routePoints}" class="scheme-route-line" />` : ""}
        ${activeSegmentSvg}

        ${nodesSvg}

        <text x="18" y="506" fill="#54575C" font-family="IBM Plex Mono, monospace" font-size="8.5">СХЕМА ИНФРАСТРУКТУРНОГО КАРКАСА МОСКВЫ // УСЛОВНЫЙ МАСШТАБ</text>
        <text x="622" y="506" text-anchor="end" fill="#54575C" font-family="IBM Plex Mono, monospace" font-size="8.5">С ↑</text>
      </svg>
    `;
  }

  function renderSvgScheme() {
    if (!dom.svgSchemeWrap) return;
    dom.svgSchemeWrap.innerHTML = buildMoscowSchemeSVG({ compact: false });
  }

  function attachSvgSchemeEvents(container, opts) {
    if (!container) return;
    const options = opts || {};

    container.addEventListener("click", (event) => {
      const nodeEl = event.target.closest(".scheme-node");
      if (!nodeEl || nodeEl.classList.contains("is-dimmed")) return;
      const nodeId = Number(nodeEl.dataset.nodeId);
      selectNode(nodeId, { flyTo: !options.inDefense });
    });

    container.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const nodeEl = event.target.closest(".scheme-node");
      if (!nodeEl || nodeEl.classList.contains("is-dimmed")) return;
      event.preventDefault();
      const nodeId = Number(nodeEl.dataset.nodeId);
      selectNode(nodeId, { flyTo: !options.inDefense });
    });
  }

  /* ========================================================================
     ФИЛЬТРАЦИЯ ПО СИСТЕМНЫМ СЛОЯМ
     ======================================================================== */
  function setLayerFilter(layerKey, options) {
    const opts = options || {};
    state.activeLayer = layerKey;

    if (dom.layerFilters) {
      const buttons = dom.layerFilters.querySelectorAll(".filter-btn");
      buttons.forEach((btn) => {
        const isCurrent = btn.dataset.layer === layerKey;
        btn.classList.toggle("is-active", isCurrent);
        btn.setAttribute("aria-pressed", String(isCurrent));
      });
    }

    const visibleNodes = getVisibleNodes();
    if (dom.visualVisibleCount) {
      dom.visualVisibleCount.textContent = `Показано: ${visibleNodes.length} / ${DATA.nodes.length}`;
    }

    const activeStillVisible = visibleNodes.some((n) => n.id === state.activeNodeId);
    if (!activeStillVisible && !opts.keepSelection && visibleNodes.length > 0) {
      state.activeNodeId = visibleNodes[0].id;
      renderInspector(getNodeById(state.activeNodeId));
      syncTimelineState();
    }

    syncQuickBarState();
    renderSvgScheme();
    syncLeafletVisuals({ fitAll: !opts.noFit });
  }

  /* ========================================================================
     ПАНЕЛЬ-ИНСПЕКТОР ВЫБРАННОГО УЗЛА
     ======================================================================== */
  function renderInspector(node) {
    if (!node) return;
    const total = padIndex(DATA.nodes.length);

    if (dom.inspIndex) dom.inspIndex.textContent = `УЗЕЛ ${node.code} / ${total}`;
    if (dom.inspLayer) {
      dom.inspLayer.textContent = `СЛОЙ // ${node.layerLabel.toUpperCase()}`;
    }
    if (dom.inspTitle) dom.inspTitle.textContent = node.title;
    if (dom.inspYear) dom.inspYear.textContent = node.year;
    if (dom.inspCoords) dom.inspCoords.textContent = formatCoords(node.coords);
    if (dom.inspAddress) dom.inspAddress.textContent = node.address;

    updatePhotoFrame(
      dom.inspPhoto,
      dom.inspPhotoFallback,
      dom.inspFallbackFile,
      dom.inspFallbackCaption,
      node
    );

    if (dom.inspPhotoCaption) {
      dom.inspPhotoCaption.textContent = `${node.photoCaption} [${node.image}]`;
    }

    if (dom.inspSpecs) {
      dom.inspSpecs.innerHTML = node.specs
        .map(
          (spec) => `
          <div class="spec-cell">
            <span class="spec-label">${escapeHtml(spec.label)}</span>
            <span class="spec-val">${escapeHtml(spec.value)}</span>
          </div>`
        )
        .join("");
    }

    if (dom.inspDescription) {
      dom.inspDescription.innerHTML = node.description
        .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
        .join("");
    }

    if (dom.inspHistory) dom.inspHistory.textContent = node.history;
    if (dom.inspStrategy) dom.inspStrategy.textContent = node.strategy;
    if (dom.inspFact) dom.inspFact.textContent = node.fact;

    if (dom.inspTransitionLabel) {
      dom.inspTransitionLabel.textContent = getTransitionHeading(node);
    }
    if (dom.inspTransitionText) dom.inspTransitionText.textContent = node.nextLogic;
    if (dom.inspNavCounter) dom.inspNavCounter.textContent = `${node.code} / ${total}`;
  }

  /* ========================================================================
     ВЫБОР И ПОШАГОВАЯ НАВИГАЦИЯ ПО УЗЛАМ
     ======================================================================== */
  function selectNode(nodeId, options) {
    const opts = options || {};
    const node = getNodeById(nodeId);
    state.activeNodeId = node.id;

    renderInspector(node);
    syncQuickBarState();
    syncTimelineState();
    renderSvgScheme();
    syncLeafletVisuals({ flyTo: Boolean(opts.flyTo) });

    if (state.defenseOpen) {
      renderDefenseSlide(node);
    }
  }

  function stepNode(delta) {
    const currentIdx = DATA.nodes.findIndex((n) => n.id === state.activeNodeId);
    const nextIdx = (currentIdx + delta + DATA.nodes.length) % DATA.nodes.length;
    const nextNode = DATA.nodes[nextIdx];

    if (!state.defenseOpen && state.activeLayer !== "all" && nextNode.layer !== state.activeLayer) {
      setLayerFilter("all", { keepSelection: true, noFit: true });
    }

    selectNode(nextNode.id, { flyTo: !state.defenseOpen });
  }

  function jumpToNodeFromExternal(nodeId) {
    const node = getNodeById(nodeId);
    if (state.activeLayer !== "all" && node.layer !== state.activeLayer) {
      setLayerFilter("all", { keepSelection: true, noFit: true });
    }
    selectNode(node.id, { flyTo: true });
    scrollToRoute();
  }

  /* ========================================================================
     БЛОК 5: ИНТЕРАКТИВНАЯ ХРОНОЛОГИЧЕСКАЯ ШКАЛА (1877–2023)
     ======================================================================== */
  function initTimeline() {
    if (!dom.timelineTrack) return;

    const sortedNodes = [...DATA.nodes].sort((a, b) => {
      if (a.sortYear !== b.sortYear) return a.sortYear - b.sortYear;
      return a.id - b.id;
    });

    dom.timelineTrack.innerHTML = sortedNodes
      .map(
        (node) => `
        <button type="button" class="timeline-card" role="listitem" data-node-id="${node.id}">
          <div>
            <div class="timeline-card-top">
              <span class="timeline-year">${escapeHtml(node.year)}</span>
              <span class="timeline-route-num">УЗЕЛ ${escapeHtml(node.code)}</span>
            </div>
            <h3 class="timeline-name">${escapeHtml(node.title)}</h3>
          </div>
          <span class="timeline-layer-tag">${escapeHtml(node.layerLabel)}</span>
        </button>`
      )
      .join("");

    dom.timelineTrack.addEventListener("click", (event) => {
      const card = event.target.closest(".timeline-card");
      if (!card) return;
      const nodeId = Number(card.dataset.nodeId);
      jumpToNodeFromExternal(nodeId);
    });

    if (dom.btnTimelineLeft) {
      dom.btnTimelineLeft.addEventListener("click", () => {
        dom.timelineTrack.scrollBy({ left: -320, behavior: "smooth" });
      });
    }

    if (dom.btnTimelineRight) {
      dom.btnTimelineRight.addEventListener("click", () => {
        dom.timelineTrack.scrollBy({ left: 320, behavior: "smooth" });
      });
    }

    syncTimelineState();
  }

  function syncTimelineState() {
    if (!dom.timelineTrack) return;
    const cards = dom.timelineTrack.querySelectorAll(".timeline-card");
    cards.forEach((card) => {
      const isActive = Number(card.dataset.nodeId) === state.activeNodeId;
      card.classList.toggle("is-active", isActive);
    });
  }

  /* ========================================================================
     БЛОК 6: ИСТОЧНИКИ И ЧЕК-ЛИСТ ПАПКИ images/
     ======================================================================== */
  function renderSourcesAndChecklist() {
    if (dom.sourcesList && Array.isArray(DATA.sources)) {
      dom.sourcesList.innerHTML = DATA.sources
        .map(
          (src) => `
          <article class="source-item">
            <span class="source-num">${escapeHtml(src.id)}</span>
            <div>
              <strong class="source-title">${escapeHtml(src.title)}</strong>
              <p class="source-desc">${escapeHtml(src.description)}</p>
              <a class="source-url" href="${escapeHtml(src.url)}" target="_blank" rel="noopener noreferrer">
                ${escapeHtml(src.domain)} ↗
              </a>
            </div>
          </article>`
        )
        .join("");
    }

    if (dom.mediaChecklistCount) {
      dom.mediaChecklistCount.textContent = `${DATA.nodes.length} файлов`;
    }

    if (dom.mediaChecklistBody) {
      const rowsHtml = DATA.nodes
        .map(
          (node) => `
          <tr>
            <td><strong>${escapeHtml(node.code)}</strong></td>
            <td class="checklist-file">${escapeHtml(node.image)}</td>
            <td>${escapeHtml(node.title)}</td>
            <td>${escapeHtml(node.photoGuide)}</td>
          </tr>`
        )
        .join("");

      dom.mediaChecklistBody.innerHTML = `
        <table class="checklist-table">
          <thead>
            <tr>
              <th>Узел</th>
              <th>Путь файла</th>
              <th>Объект</th>
              <th>Рекомендуемый ракурс съёмки</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
    }
  }

  /* ========================================================================
     ПОЛНОЭКРАННЫЙ «РЕЖИМ ЗАЩИТЫ» (ДЛЯ ПРЕЗЕНТАЦИИ НА ПАРЕ)
     ======================================================================== */
  function initDefenseSteps() {
    if (!dom.defenseSteps) return;
    dom.defenseSteps.innerHTML = DATA.nodes
      .map(
        (node) => `
        <button type="button" class="defense-step-btn" data-node-id="${node.id}" title="${escapeHtml(node.code + " · " + node.title)}">
          ${escapeHtml(node.code)}
        </button>`
      )
      .join("");

    dom.defenseSteps.addEventListener("click", (event) => {
      const btn = event.target.closest(".defense-step-btn");
      if (!btn) return;
      selectNode(Number(btn.dataset.nodeId), { flyTo: false });
    });
  }

  function renderDefenseSlide(node) {
    if (!node || !dom.defenseOverlay) return;
    const total = padIndex(DATA.nodes.length);

    if (dom.defenseCounter) dom.defenseCounter.textContent = `УЗЕЛ ${node.code} / ${total}`;
    if (dom.defenseLayer) dom.defenseLayer.textContent = node.layerLabel.toUpperCase();
    if (dom.defenseCoords) dom.defenseCoords.textContent = formatCoords(node.coords);
    if (dom.defenseMeta) {
      dom.defenseMeta.textContent = `${node.year} // ${node.subsystem.toUpperCase()} // ${node.address}`;
    }
    if (dom.defenseTitle) dom.defenseTitle.textContent = node.title;

    updatePhotoFrame(
      dom.defensePhoto,
      dom.defensePhotoFallback,
      dom.defenseFallbackFile,
      dom.defenseFallbackCaption,
      node
    );

    if (dom.defenseMinimap) {
      dom.defenseMinimap.innerHTML = buildMoscowSchemeSVG({
        compact: true,
        ignoreFilter: true
      });
    }

    if (dom.defenseSpecs) {
      dom.defenseSpecs.innerHTML = node.specs
        .map(
          (spec) => `
          <div class="spec-cell">
            <span class="spec-label">${escapeHtml(spec.label)}</span>
            <span class="spec-val">${escapeHtml(spec.value)}</span>
          </div>`
        )
        .join("");
    }

    if (dom.defenseDescription) {
      dom.defenseDescription.innerHTML = node.description
        .map((p) => `<p>${escapeHtml(p)}</p>`)
        .join("");
    }

    if (dom.defenseHistory) dom.defenseHistory.textContent = node.history;
    if (dom.defenseStrategy) dom.defenseStrategy.textContent = node.strategy;
    if (dom.defenseFact) dom.defenseFact.textContent = node.fact;

    if (dom.defenseTransitionLabel) {
      dom.defenseTransitionLabel.textContent = getTransitionHeading(node);
    }
    if (dom.defenseTransitionText) dom.defenseTransitionText.textContent = node.nextLogic;

    if (dom.defenseSteps) {
      const stepBtns = dom.defenseSteps.querySelectorAll(".defense-step-btn");
      stepBtns.forEach((btn) => {
        btn.classList.toggle("is-active", Number(btn.dataset.nodeId) === node.id);
      });
    }
  }

  function openDefenseMode() {
    if (!dom.defenseOverlay || state.defenseOpen) return;
    state.lastFocusedBeforeDefense = document.activeElement;
    state.defenseOpen = true;
    dom.defenseOverlay.hidden = false;
    document.body.classList.add("no-scroll");
    renderDefenseSlide(getNodeById(state.activeNodeId));
    if (dom.btnDefenseClose) {
      dom.btnDefenseClose.focus();
    }
  }

  function closeDefenseMode() {
    if (!dom.defenseOverlay || !state.defenseOpen) return;
    state.defenseOpen = false;
    dom.defenseOverlay.hidden = true;
    document.body.classList.remove("no-scroll");
    syncLeafletVisuals({ flyTo: false });
    if (state.lastFocusedBeforeDefense && typeof state.lastFocusedBeforeDefense.focus === "function") {
      state.lastFocusedBeforeDefense.focus();
    }
  }

  /* ========================================================================
     ПОДСВЕТКА АКТИВНОГО РАЗДЕЛА В ШАПКЕ ПРИ ПРОКРУТКЕ
     ======================================================================== */
  function initScrollSpy() {
    if (!("IntersectionObserver" in window) || dom.navLinks.length === 0) return;

    const sectionIds = ["overview", "route", "timeline", "sources"];
    const sections = sectionIds
      .map((id) => document.getElementById(id))
      .filter(Boolean);

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const activeHref = `#${entry.target.id}`;
          dom.navLinks.forEach((link) => {
            link.classList.toggle("is-active", link.getAttribute("href") === activeHref);
          });
        });
      },
      { rootMargin: "-25% 0px -60% 0px", threshold: 0.05 }
    );

    sections.forEach((section) => observer.observe(section));
  }

  /* ========================================================================
     ПРИВЯЗКА СОБЫТИЙ И ГОРЯЧИХ КЛАВИШ
     ======================================================================== */
  function bindEvents() {
    if (dom.layerFilters) {
      dom.layerFilters.addEventListener("click", (event) => {
        const btn = event.target.closest(".filter-btn");
        if (!btn || !btn.dataset.layer) return;
        setLayerFilter(btn.dataset.layer);
      });
    }

    if (dom.viewModeSwitch) {
      dom.viewModeSwitch.addEventListener("click", (event) => {
        const btn = event.target.closest(".switch-btn");
        if (!btn || btn.disabled || !btn.dataset.view) return;
        setViewMode(btn.dataset.view, { recenter: true });
      });
    }

    if (dom.btnResetView) {
      dom.btnResetView.addEventListener("click", () => {
        if (state.viewMode === "map" && state.mapInstance) {
          syncLeafletVisuals({ fitAll: true });
        } else {
          setLayerFilter("all", { keepSelection: true, noFit: true });
        }
      });
    }

    attachSvgSchemeEvents(dom.svgSchemeWrap, { inDefense: false });
    attachSvgSchemeEvents(dom.defenseMinimap, { inDefense: true });

    if (dom.btnPrevNode) {
      dom.btnPrevNode.addEventListener("click", () => stepNode(-1));
    }
    if (dom.btnNextNode) {
      dom.btnNextNode.addEventListener("click", () => stepNode(1));
    }

    if (dom.btnDefenseMode) {
      dom.btnDefenseMode.addEventListener("click", openDefenseMode);
    }
    if (dom.heroDefenseBtn) {
      dom.heroDefenseBtn.addEventListener("click", openDefenseMode);
    }
    if (dom.btnDefenseClose) {
      dom.btnDefenseClose.addEventListener("click", closeDefenseMode);
    }
    if (dom.btnDefensePrev) {
      dom.btnDefensePrev.addEventListener("click", () => stepNode(-1));
    }
    if (dom.btnDefenseNext) {
      dom.btnDefenseNext.addEventListener("click", () => stepNode(1));
    }

    document.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;

      const activeTag = document.activeElement ? document.activeElement.tagName : "";
      if (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") {
        return;
      }

      if (state.defenseOpen) {
        if (event.key === "Escape") {
          event.preventDefault();
          closeDefenseMode();
        } else if (event.key === "ArrowRight" || event.key === "PageDown") {
          event.preventDefault();
          stepNode(1);
        } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
          event.preventDefault();
          stepNode(-1);
        }
        return;
      }

      const inOverviewTabs =
        document.activeElement && document.activeElement.closest("#overview-tabs");
      if (inOverviewTabs) return;

      if (event.key === "ArrowRight") {
        stepNode(1);
      } else if (event.key === "ArrowLeft") {
        stepNode(-1);
      }
    });
  }

  /* ========================================================================
     ЗАПУСК ПРИЛОЖЕНИЯ
     ======================================================================== */
  function init() {
    updateFilterCounts();
    initOverviewTabs();
    renderQuickBar();
    initDefenseSteps();
    initTimeline();
    renderSourcesAndChecklist();

    const initialNode = getNodeById(state.activeNodeId);
    renderInspector(initialNode);
    syncQuickBarState();
    renderSvgScheme();

    initLeafletMap();

    bindEvents();
    initScrollSpy();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();