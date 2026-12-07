import {createMonthlyPlanner} from "./monthly-planner.js";
import {PMR_CATEGORIES} from "./pmr-data.js";

function parsePlannerInput(raw, siteById, norm, key) {
  const text = norm(raw); if (!text) return [];
  const lines = text.split(/\r?\n/).map(norm).filter(Boolean);
  const delimiter = lines.some((line) => line.includes("\t")) ? "\t" : lines.some((line) => line.includes(",")) ? "," : null;
  const rows = lines.map((line) => delimiter ? line.split(delimiter).map(norm) : line.split(/\s+/).map(norm));
  const aliases = ["site #","site id","site","siteid","site code"];
  const first = rows[0].map(key);
  const headerSite = first.findIndex((cell) => aliases.includes(cell));
  const seen = new Set(), output = [];
  const add = (siteId,fme="",woType="") => {
    const cleaned = norm(siteId).replace(/^["']|["']$/g,"");
    if (!cleaned || aliases.includes(key(cleaned)) || seen.has(cleaned.toUpperCase())) return;
    seen.add(cleaned.toUpperCase()); output.push({siteId:cleaned,fme:norm(fme),woType:norm(woType)});
  };
  if (headerSite >= 0) {
    const fmeIndex = first.findIndex((cell) => ["fme","engineer","fme name","assigned fme"].includes(cell));
    const typeIndex = first.findIndex((cell) => ["pm ows wo type","wo type","work order type","type","category"].includes(cell));
    rows.slice(1).forEach((row) => add(row[headerSite],fmeIndex>=0?row[fmeIndex]:"",typeIndex>=0?row[typeIndex]:""));
  } else {
    lines.forEach((line) => {
      const tokens = line.split(/[\s,;|\t]+/).map(norm).filter(Boolean);
      const known = tokens.filter((token) => siteById(token));
      if (known.length) known.forEach((token) => add(token));
      else {
        const candidate = tokens.find((token) => /^[a-z]{2,}[a-z0-9-]*\d[a-z0-9-]*$/i.test(token));
        if (candidate) add(candidate);
      }
    });
  }
  return output;
}

function optimizeRoute(points, haversine) {
  if (points.length < 2) return [...points];
  const remaining = [...points];
  let start = 0;
  for (let i=1;i<remaining.length;i++) if (remaining[i].longitude < remaining[start].longitude) start = i;
  const route = [remaining.splice(start,1)[0]];
  while (remaining.length) {
    const current = route.at(-1); let nearest = 0, distance = Infinity;
    remaining.forEach((point,index) => { const next = haversine(current,point); if (next < distance) { distance=next; nearest=index; } });
    route.push(remaining.splice(nearest,1)[0]);
  }
  return route;
}

const PASTE_KEY = "dmm_planner_input";
const MAP_MARKS = Object.freeze({mdu:"M", wireless:"W", sceco:"SCECO", wifi:"Wi", other:"·"});
const NO_PHOTO_MARK = '<i class="pmr-photo-mark" aria-hidden="true"></i>';
const CATEGORY_LEGEND = Object.entries(PMR_CATEGORIES).map(([category, label]) =>
  `<span><i class="pmr-dot" data-marker="${category}">${MAP_MARKS[category] || ""}</i> ${label}</span>`
).join("");

function placeMapLabels(map, markers, canvas) {
  const area = canvas.getBoundingClientRect();
  if (!area.width || !area.height) return;
  canvas.classList.toggle("pmr-compact-labels", map.getZoom() <= 12);
  const entries = markers.getLayers().flatMap((marker) => {
    const label = marker.getTooltip()?.getElement();
    if (!label) return [];
    label.style.translate = "";
    const point = map.latLngToContainerPoint(marker.getLatLng());
    if (point.x < 0 || point.y < 0 || point.x > area.width || point.y > area.height) return [];
    return [{label, point}];
  });

  const placed = [...canvas.closest(".pmr-map-panel").querySelectorAll(".pmr-map-actions, .pmr-legend")]
    .map((control) => control.getBoundingClientRect())
    .filter((box) => box.bottom > area.top && box.top < area.bottom);
  const measured = entries.map(({label, point}) => ({label, point, box:label.getBoundingClientRect()}));
  for (const {label, point, box} of measured) {
    const {width, height} = box;
    const clampX = (x) => Math.max(area.left + 3, Math.min(x, area.right - width - 3));
    const clampY = (y) => Math.max(area.top + 3, Math.min(y, area.bottom - height - 3));
    const leftSide = area.left + point.x - width - 15;
    const columnStep = width + 4;
    const columnPositions = [box.left, leftSide, box.left + columnStep, leftSide - columnStep].map(clampX);
    const rowStep = height + 3;
    const candidates = [0, -1, 1, -2, 2, -3, 3, -4, 4].flatMap((row) => columnPositions.map((left) => ({
      left, top:clampY(box.top + row * rowStep)
    })));
    const selected = candidates.find(({left, top}) => !placed.some((other) =>
      left < other.right + 2 && left + width + 2 > other.left && top < other.bottom + 2 && top + height + 2 > other.top)) || candidates[0];
    placed.push({...selected, right:selected.left + width, bottom:selected.top + height});
    label.style.translate = `${selected.left - box.left}px ${selected.top - box.top}px`;
  }
}
const MANUAL_DAYS = ["#ffe250", "#58edff", "#ff9cda", "#c9ff70", "#d5caff"];

export function createPlanner({view, icons, endpoint, esc, norm, key, siteById, restrictionFor, baseMap, haversine, formatDistance, mapsUrl, copyText, toast}) {
  const element = (id) => view.querySelector(`#${id}`);
  let mode = "monthly";
  let map;
  let markers;
  let labelFrame;
  let location;
  let days = [];
  let sourceRows = [];
  let sitesPerDay = 3;
  const monthly = createMonthlyPlanner({endpoint, esc, icons, siteById, restrictionFor, renderPlan, copyText, toast});

  function stop() {
    monthly.stop();
    cancelAnimationFrame(labelFrame);
    map?.remove();
    map = undefined;
    markers = undefined;
    sourceRows = [];
    days = [];
  }

  function render() {
    stop();
    view.innerHTML = `
      <div class="pmr-heading">
        <div class="pmr-modes" aria-label="Planner mode">
          <button type="button" data-planner-mode="monthly" aria-pressed="${mode === "monthly"}">Monthly plan</button>
          <button type="button" data-planner-mode="manual" aria-pressed="${mode === "manual"}">Manual route</button>
          <button type="button" data-planner-mode="tcn" aria-pressed="${mode === "tcn"}">TCN</button>
        </div>
      </div>
      ${mode === "tcn" ? `<div class="tcn-layout">
        <section class="panel pmr-panel" id="plannerControls" aria-label="TCN filters"></section>
        <section class="panel pmr-panel" id="pmrSiteLists" aria-label="TCN site lookup" hidden></section>
      </div>` : `<div class="pmr-layout" data-mode="${mode}">
        <section class="panel pmr-panel" id="plannerControls" aria-label="Planner controls"></section>
        <section class="panel map-panel pmr-map-panel" id="plannerMapShell" aria-label="Assigned sites map">
          <div class="map-toolbar">
            <div><strong>Site map</strong><span id="plannerMapMeta">No sites mapped</span></div>
          </div>
          <div class="pmr-legend" aria-label="Map legend">
            ${mode === "monthly" ? CATEGORY_LEGEND : '<span><i class="pmr-dot" data-marker="manual"></i> Color by route day</span>'}
            <span>${NO_PHOTO_MARK} No photography</span>
          </div>
          <div class="pmr-map-frame">
            <div class="map-canvas pmr-map" id="plannerMap"></div>
            <div class="pmr-map-actions">
              <button type="button" class="pmr-map-control fullscreen-button" data-fullscreen-map="plannerMapShell" data-map-kind="planner" aria-label="Open map fullscreen" aria-pressed="false" title="Open map fullscreen">${icons.fullscreen}${icons.exitFullscreen}</button>
              <button type="button" class="pmr-map-control pmr-location-control" id="plannerLocation" aria-label="My location" title="My location">${icons.locate}</button>
            </div>
          </div>
        </section>
        <section class="panel pmr-panel pmr-site-lists" id="pmrSiteLists" aria-label="Assigned PMR sites" hidden></section>
      </div>
      <section class="panel pmr-routes" id="plannerRoutes" hidden>
        <div class="pmr-list-heading"><h3>Daily routes</h3><button type="button" class="button" id="copyFullPlan">${icons.copy} Copy plan</button></div>
        <div id="plannerDays"></div>
      </section>`}`;

    view.querySelectorAll("[data-planner-mode]").forEach((button) => {
      button.addEventListener("click", () => {
        if (mode === button.dataset.plannerMode) return;
        mode = button.dataset.plannerMode;
        render();
        view.querySelector(`[data-planner-mode="${mode}"]`).focus();
      });
    });
    if (mode === "tcn") {
      monthly.mount(element("plannerControls"), element("pmrSiteLists"), {showTcn:true});
      return;
    }
    element("plannerLocation").addEventListener("click", locate);
    element("copyFullPlan").addEventListener("click", () => copyText(days.map(dayText).join("\n\n"), "Full plan copied"));
    updateLocationButton();
    if (mode === "monthly") monthly.mount(element("plannerControls"), element("pmrSiteLists"));
    else renderManual();
  }

  function renderManual() {
    const controls = element("plannerControls");
    controls.innerHTML = `<form id="manualPlanner" class="control-stack">
      <label class="field-group">Site IDs
        <textarea class="textarea-field paste-box" id="plannerInput" required placeholder="PKU006&#10;PKU012&#10;ZND058"></textarea>
      </label>
      <label class="field-group">Sites per day
        <select class="select-field" id="sitesPerDay">${[2,3,4,5].map((value) => `<option${value === sitesPerDay ? " selected" : ""}>${value}</option>`).join("")}</select>
      </label>
      <button type="submit" class="button primary">${icons.route} Build route</button>
      <button type="button" class="button" id="clearPlan">Clear saved list</button>
      <div id="plannerNotice" aria-live="polite"></div>
    </form>`;

    const input = element("plannerInput");
    try { input.value = localStorage.getItem(PASTE_KEY) || ""; }
    catch { /* Manual planning still works without browser storage. */ }
    const build = () => {
      const rows = parsePlannerInput(input.value, siteById, norm, key);
      if (!rows.length) {
        toast("Enter at least one Site ID.", "error");
        return;
      }
      try { localStorage.setItem(PASTE_KEY, input.value); }
      catch { toast("This browser could not save the pasted list.", "error"); }
      renderPlan(rows, Number(element("sitesPerDay").value), "manual");
    };
    element("manualPlanner").addEventListener("submit", (event) => {
      event.preventDefault();
      build();
    });
    element("clearPlan").addEventListener("click", () => {
      try { localStorage.removeItem(PASTE_KEY); }
      catch { /* Clear the in-memory plan anyway. */ }
      input.value = "";
      renderPlan([], Number(element("sitesPerDay").value), "manual");
      input.focus();
    });
    if (input.value) build();
    else renderPlan([], sitesPerDay, "manual");
  }

  function updateLocationButton() {
    const button = element("plannerLocation");
    if (!button) return;
    button.classList.toggle("active", Boolean(location));
    button.setAttribute("aria-busy", "false");
    button.title = location ? "Refresh my location" : "My location";
    button.disabled = false;
  }

  function locate() {
    if (!navigator.geolocation) return toast("Location is not available on this device.", "error");
    const button = element("plannerLocation");
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    navigator.geolocation.getCurrentPosition(({coords}) => {
      location = {latitude:coords.latitude, longitude:coords.longitude};
      if (!view.hidden) {
        updateLocationButton();
        drawMap();
      }
    }, () => {
      updateLocationButton();
      toast("Location permission was not granted.", "error");
    }, {enableHighAccuracy:true, timeout:12000, maximumAge:15000});
  }

  function scheduleMapLabels() {
    cancelAnimationFrame(labelFrame);
    labelFrame = requestAnimationFrame(() => {
      if (map && markers) placeMapLabels(map, markers, element("plannerMap"));
    });
  }

  function renderPlan(rows, perDay, planMode, {keepMapView = false} = {}) {
    sourceRows = rows;
    sitesPerDay = perDay;
    const missing = [];
    const mapped = [];
    for (const row of rows) {
      const site = siteById(row.siteId);
      if (site?.hasCoords) mapped.push({...site, category:row.category, woType:row.woType, restriction:restrictionFor(row.siteId)});
      else missing.push(row.siteId);
    }

    const route = optimizeRoute(mapped, haversine);
    days = [];
    for (let offset = 0; offset < route.length; offset += perDay) {
      days.push(route.slice(offset, offset + perDay));
    }
    element("plannerMapMeta").textContent = mapped.length || missing.length
      ? `${mapped.length} mapped · ${missing.length} without coordinates`
      : "No sites mapped";
    if (planMode === "manual") {
      element("plannerNotice").textContent = missing.length ? `No coordinates for ${missing.join(", ")}` : "";
    }

    element("plannerRoutes").hidden = !days.length;
    element("plannerDays").innerHTML = days.map(dayMarkup).join("");
    element("plannerDays").querySelectorAll("[data-copy-day]").forEach((button) => {
      button.addEventListener("click", () => {
        const index = Number(button.dataset.copyDay);
        copyText(dayText(days[index], index), "Day plan copied");
      });
    });
    drawMap({keepMapView});
  }

  function popupContent(site, day, stop) {
    const content = document.createElement("div");
    content.className = "pmr-map-popup";
    content.innerHTML = `
      <strong class="pmr-popup-site">${esc(site.siteId)}</strong>
      ${site.woType ? `<p class="pmr-popup-type">${esc(site.woType)}</p>` : ""}
      <p class="pmr-popup-stop">Day ${day} · Stop ${stop}</p>
      ${site.restriction ? `<p class="pmr-popup-warning"><strong>No photography</strong><br>${esc(site.restriction.reason)}</p>` : ""}
      <div class="pmr-popup-actions">
        ${mode === "monthly" ? `<button type="button" class="button primary" data-map-complete>Complete PMR</button>` : ""}
        <a href="${mapsUrl(site)}" target="_blank" rel="noopener">Open in Google Maps</a>
      </div>`;
    content.querySelector("[data-map-complete]")?.addEventListener("click", () => {
      if (monthly.completeFromMap(site.siteId)) {
        const plannerMap = element("plannerMap");
        if (map) plannerMap.focus({preventScroll:true});
        else element("plannerControls").querySelector('[name="fme"]')?.focus({preventScroll:true});
      }
    });
    return content;
  }

  function drawMap({keepMapView = false} = {}) {
    const canvas = element("plannerMap");
    if (!canvas || typeof L === "undefined") {
      if (canvas) canvas.textContent = "Map service is unavailable.";
      return;
    }
    if (!map && !days.length && !location) {
      canvas.innerHTML = '<div class="map-placeholder"><div><strong>No sites to map</strong><span>Sites with coordinates will appear here.</span></div></div>';
      return;
    }
    const hadMap = Boolean(map);
    if (!map) {
      canvas.replaceChildren();
      map = baseMap("plannerMap");
      markers = L.layerGroup().addTo(map);
      map.on("moveend zoomend resize", scheduleMapLabels);
    }
    markers.clearLayers();
    const bounds = [];
    days.forEach((day, index) => day.forEach((site, stopIndex) => {
      const position = [site.latitude, site.longitude];
      const category = site.category || "manual";
      const style = category === "manual" ? ` style="--pmr-dot-color:${MANUAL_DAYS[index % MANUAL_DAYS.length]}"` : "";
      const icon = L.divIcon({
        className:"pmr-marker-icon",
        html:`<span class="pmr-dot" data-marker="${esc(category)}"${style}>${MAP_MARKS[category] || ""}</span>${site.restriction ? NO_PHOTO_MARK : ""}`,
        iconSize:[24,24],
        iconAnchor:[12,12]
      });
      const title = [site.siteId, site.woType, site.restriction && "No photography"].filter(Boolean).join(" · ");
      L.marker(position, {icon, title, alt:title}).addTo(markers)
        .bindTooltip(esc(site.siteId), {
          permanent:true, direction:"right", offset:[category === "sceco" ? 22 : 11,0],
          className:site.restriction ? "pmr-map-id pmr-map-id-restricted" : "pmr-map-id"
        })
        .bindPopup(() => popupContent(site, index + 1, stopIndex + 1), {maxWidth:260, maxHeight:236, autoPanPadding:[14,14]});
      bounds.push(position);
    }));

    if (location) {
      const position = [location.latitude, location.longitude];
      const nearest = days.flat().reduce((best, site) => {
        const distance = haversine(location, site);
        return !best || distance < best.distance ? {site, distance} : best;
      }, null);
      const icon = L.divIcon({className:"planner-user-icon", html:"<span></span>", iconSize:[26,26], iconAnchor:[13,13]});
      L.marker(position, {icon, title:"Your location", zIndexOffset:1000}).addTo(markers)
        .bindPopup(`<strong>You are here</strong>${nearest ? `<br>Nearest PMR site: ${esc(nearest.site.siteId)} · ${formatDistance(nearest.distance)}` : ""}`);
      bounds.push(position);
    }
    if (bounds.length) {
      if (!keepMapView || !hadMap) map.fitBounds(bounds, {padding:[32,32], maxZoom:16});
      scheduleMapLabels();
    } else {
      map.remove();
      map = undefined;
      markers = undefined;
      drawMap();
    }
  }

  function dayMarkup(day, index) {
    const meters = day.slice(1).reduce((total, site, stop) => total + haversine(day[stop], site), 0);
    return `<details class="pmr-day"${index === 0 ? " open" : ""}>
      <summary><strong>Day ${index + 1}</strong><span>${day.length} sites · ${(meters / 1000).toFixed(1)} km between stops</span></summary>
      <ol class="pmr-stops">${day.map((site) => `<li><strong>${esc(site.siteId)}</strong>
        <span>${esc(site.woType || site.owner || "Site visit")}${site.restriction ? " · No photography" : ""}</span>
        <a class="button" href="${mapsUrl(site)}" target="_blank" rel="noopener" aria-label="Open ${esc(site.siteId)} in Maps">${icons.map}</a>
      </li>`).join("")}</ol>
      <div class="pmr-day-actions">
        <button type="button" class="button" data-copy-day="${index}">Copy</button>
        <a class="button primary" href="${routeUrl(day)}" target="_blank" rel="noopener">Open route</a>
      </div>
    </details>`;
  }

  function routeUrl(day) {
    if (day.length === 1) return mapsUrl(day[0]);
    const coords = (site) => `${site.latitude},${site.longitude}`;
    const params = new URLSearchParams({
      api:"1", origin:coords(day[0]), destination:coords(day.at(-1)), travelmode:"driving"
    });
    const waypoints = day.slice(1, -1);
    if (waypoints.length) params.set("waypoints", waypoints.map(coords).join("|"));
    return `https://www.google.com/maps/dir/?${params}`;
  }

  function dayText(day, index) {
    return [`PMR Visit Plan — Day ${index + 1}`, "", ...day.map((site, stop) =>
      `${stop + 1}. ${site.siteId}${site.woType ? ` — ${site.woType}` : ""}${site.restriction ? " — NO PHOTOGRAPHY" : ""}`
    )].join("\n");
  }

  return {render, stop, map:() => map, updateSites:() => {
    if (mode === "monthly" || mode === "tcn") monthly.refreshSites();
    else renderPlan(sourceRows, sitesPerDay, mode);
  }};
}
