"use strict";

const CONFIG = window.DMM_CONFIG;
const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const norm = (value) => String(value ?? "").trim();
const key = (value) => norm(value).toLowerCase().replace(/[\s_-]+/g, " ");
const debounce = (fn, wait = 150) => { let timer; return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), wait); }; };
const SHEET_CACHE_KEY = "dmm_sheet_cache_v1";
const HOME_PAGE_SIZE = 24;

const ICONS = {
  dashboard:'<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="4" rx="1.5"/><rect x="14" y="11" width="7" height="10" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></svg>',
  sites:'<svg viewBox="0 0 24 24"><path d="M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11Z"/><circle cx="12" cy="10" r="2.3"/></svg>',
  nearby:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/></svg>',
  planner:'<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  restrictions:'<svg viewBox="0 0 24 24"><rect x="4" y="7" width="16" height="13" rx="2"/><path d="M8 7V5a4 4 0 0 1 8 0v2M9 13h6M12 10v6"/></svg>',
  admin:'<svg viewBox="0 0 24 24"><path d="M12 3 4 7v5c0 4.6 3.2 7.8 8 9 4.8-1.2 8-4.4 8-9V7l-8-4Z"/><path d="m9 12 2 2 4-4"/></svg>',
  search:'<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>',
  map:'<svg viewBox="0 0 24 24"><path d="M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11Z"/><circle cx="12" cy="10" r="2.3"/></svg>',
  close:'<svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg>',
  alert:'<svg viewBox="0 0 24 24"><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5M12 17.5v.1"/></svg>',
  locate:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  fullscreen:'<svg viewBox="0 0 24 24"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/></svg>',
  route:'<svg viewBox="0 0 24 24"><circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h2a4 4 0 0 0 4-4v-4a4 4 0 0 1 4-4"/></svg>',
  copy:'<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/></svg>',
  refresh:'<svg viewBox="0 0 24 24"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 9a7 7 0 0 1 11.7-2L20 9M4 15l2.2 2a7 7 0 0 0 11.7-2"/></svg>',
  lock:'<svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  edit:'<svg viewBox="0 0 24 24"><path d="m4 16-.8 4 4-.8L18 8.4 14.6 5 4 16Z"/><path d="m13.5 6.2 3.4 3.4"/></svg>'
};

const NAV = [
  {id:"dashboard", label:"Sites", eyebrow:"Site search & overview", icon:ICONS.sites},
  {id:"nearby", label:"Nearby", eyebrow:"Radius intelligence", icon:ICONS.nearby},
  {id:"planner", label:"PM Planner", mobile:"Planner", eyebrow:"Daily route planning", icon:ICONS.planner},
  {id:"admin", label:"Admin", eyebrow:"Sheet management", icon:ICONS.admin}
];

const state = {
  sites: [], restrictions: [], restrictionMap: new Map(), loadedAt: null,
  route: "dashboard", siteVisible: 80,
  nearbyMap: null, plannerMap: null, plannerDays: [], plannerLocation: null, adminSelectedSite: null,
  adminTab: "master", adminToken: sessionStorage.getItem("dmm_admin_token") || "", homeFilter: "",
  homeQuery: "", homeMatches: [], homeVisible: HOME_PAGE_SIZE
};

function toast(message, type = "success") {
  const node = document.createElement("div");
  node.className = `toast ${type}`;
  node.textContent = message;
  $("toastRegion").appendChild(node);
  setTimeout(() => node.remove(), 2600);
}

async function copyText(text, label = "Copied") {
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
    else {
      const area = document.createElement("textarea");
      area.value = text; area.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(area); area.select(); document.execCommand("copy"); area.remove();
    }
    toast(label);
  } catch { toast("Copy failed", "error"); }
}

function cleanOwner(value) {
  const cleaned = norm(value).replace(/[\d+()]/g," ").replace(/[_\-–—/|,#]+/g," ").replace(/\s+/g," ").trim();
  if (!cleaned) return "";
  if (cleaned.toLowerCase().startsWith("nabeel")) return "Nabeel Jaan";
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
}

function parseCSV(text) {
  const rows = []; let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i+1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function headerMap(row) {
  const map = {};
  row.forEach((cell, index) => { map[key(cell)] = index; });
  return map;
}

function indexOfAlias(map, aliases) {
  for (const alias of aliases) if (map[key(alias)] !== undefined) return map[key(alias)];
  return -1;
}

async function fetchSheet(gid) {
  const id = CONFIG.SHEET_ID;
  const urls = [
    `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&gid=${gid}`,
    `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`
  ];
  let lastError;
  for (const url of urls) {
    try {
      const response = await fetch(`${url}&_=${Date.now()}`, {cache:"no-store", redirect:"follow"});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      if (/^\s*<!doctype html/i.test(text)) throw new Error("Sheet is not publicly readable");
      if (text.trim()) return text;
    } catch (error) { lastError = error; }
  }
  throw lastError || new Error("Unable to load Google Sheet");
}

function normalizeMaster(text) {
  const rows = parseCSV(text).filter((row) => row.some((cell) => norm(cell)));
  let headerIndex = rows.findIndex((row, i) => i < 8 && indexOfAlias(headerMap(row), ["Site ID","Site#","Site"]) >= 0);
  if (headerIndex < 0) throw new Error("MASTER header was not found");
  const map = headerMap(rows[headerIndex]);
  const fields = {
    siteId:indexOfAlias(map,["Site ID","Site#","Site"]), powerOwner:indexOfAlias(map,["EM-MSP","EM MSP","Power Owner"]),
    latitude:indexOfAlias(map,["Latitude","Lat"]), longitude:indexOfAlias(map,["Longitude","Lng","Long"]),
    owner:indexOfAlias(map,["NEW FME Cluster","FME","Owner"]), connectivity:indexOfAlias(map,["Connectivity Type","Connectivity"]),
    siteType:indexOfAlias(map,["Site Type","Type"])
  };
  return rows.slice(headerIndex + 1).map((row) => {
    const get = (name) => fields[name] < 0 ? "" : norm(row[fields[name]]);
    const latitude = Number(get("latitude")), longitude = Number(get("longitude"));
    const rawOwner = cleanOwner(get("owner"));
    const isNewInstall = /^ftk$/i.test(rawOwner);
    const site = {
      siteId:get("siteId"), powerOwner:get("powerOwner"), latitude, longitude,
      owner:isNewInstall ? "" : rawOwner, rawOwner, isNewInstall,
      connectivity:get("connectivity"), siteType:get("siteType")
    };
    site.hasCoords = Number.isFinite(latitude) && Number.isFinite(longitude) && (latitude !== 0 || longitude !== 0);
    site.search = [site.siteId,site.powerOwner,site.owner,site.rawOwner,site.connectivity,site.siteType,site.isNewInstall?"new site ftk":(!site.owner?"unassigned":"")].join(" ").toLowerCase();
    return site;
  }).filter((site) => site.siteId);
}

function normalizeRestrictions(text) {
  const rows = parseCSV(text).filter((row) => row.some((cell) => norm(cell)));
  let headerIndex = rows.findIndex((row, i) => i < 8 && indexOfAlias(headerMap(row), ["Site ID","Site#","Site"]) >= 0);
  if (headerIndex < 0) throw new Error("No-photo header was not found");
  const map = headerMap(rows[headerIndex]);
  const indexes = {
    siteId:indexOfAlias(map,["Site ID","Site#","Site"]), region:indexOfAlias(map,["Region"]),
    district:indexOfAlias(map,["Distrcit","District"]), reason:indexOfAlias(map,["Access/No photography","Reason","Restriction"])
  };
  return rows.slice(headerIndex + 1).map((row) => {
    const get = (name) => indexes[name] < 0 ? "" : norm(row[indexes[name]]);
    const item = {siteId:get("siteId"), region:get("region"), district:get("district"), reason:get("reason")};
    item.search = [item.siteId,item.region,item.district,item.reason].join(" ").toLowerCase();
    return item;
  }).filter((item) => item.siteId);
}

function applySheetData(masterCsv, restrictionCsv, loadedAt = new Date()) {
  state.sites = normalizeMaster(masterCsv);
  state.restrictions = normalizeRestrictions(restrictionCsv);
  state.restrictionMap = new Map(state.restrictions.map((item) => [item.siteId.toUpperCase(), item]));
  state.sites.forEach((site) => {
    site.restriction = state.restrictionMap.get(site.siteId.toUpperCase()) || null;
    if (site.restriction) site.search += ` no photo restricted ${site.restriction.reason} ${site.restriction.district} ${site.restriction.region}`.toLowerCase();
  });
  state.loadedAt = loadedAt;
}

function restoreSheetCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(SHEET_CACHE_KEY) || "null");
    if (!cached?.masterCsv || !cached?.restrictionCsv) return false;
    applySheetData(cached.masterCsv, cached.restrictionCsv, new Date(cached.savedAt || Date.now()));
    return true;
  } catch { return false; }
}

function saveSheetCache(masterCsv, restrictionCsv) {
  try { localStorage.setItem(SHEET_CACHE_KEY, JSON.stringify({masterCsv, restrictionCsv, savedAt:Date.now()})); }
  catch (error) { console.warn("Sheet cache unavailable", error); }
}

async function loadData({silent = false, background = false} = {}) {
  const progress = $("loadingProgress"), message = $("loadingMessage");
  if (!silent) { progress.style.width = "18%"; message.textContent = "Connecting to the MASTER sheet…"; }
  $("refreshBtn")?.classList.add("loading");
  try {
    const [masterCsv, restrictionCsv] = await Promise.all([fetchSheet(CONFIG.MASTER_GID), fetchSheet(CONFIG.RESTRICTIONS_GID)]);
    if (!silent) { progress.style.width = "68%"; message.textContent = "Building site intelligence…"; }
    applySheetData(masterCsv, restrictionCsv);
    saveSheetCache(masterCsv, restrictionCsv);
    updateSyncState();
    renderCurrentView();
    if (!silent) {
      progress.style.width = "100%"; message.textContent = `${state.sites.length.toLocaleString()} sites ready`;
      setTimeout(() => $("loadingScreen").classList.add("hidden"), 260);
    } else if (!background) toast("Live data refreshed");
  } catch (error) {
    console.error(error);
    if (!silent) {
      message.textContent = error.message || "Unable to load site data";
      progress.style.background = "var(--danger)";
    } else if (!background) toast(error.message || "Refresh failed", "error");
  } finally { $("refreshBtn")?.classList.remove("loading"); }
}

function updateSyncState() {
  $("sideSync").textContent = state.loadedAt ? "Live sheet data" : "Connecting to Sheets";
}

function navMarkup(item, mobile = false) {
  return `<button class="nav-link ${state.route === item.id ? "active" : ""}" data-route="${item.id}">${item.icon}<span>${esc(mobile && item.mobile ? item.mobile : item.label)}</span></button>`;
}

function renderNavigation() {
  $("sideNav").innerHTML = NAV.map((item) => navMarkup(item)).join("");
  $("mobileNav").innerHTML = NAV.map((item) => navMarkup(item, true)).join("");
  document.querySelectorAll("[data-route]").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.route)));
}

function navigate(route) {
  if (!NAV.some((item) => item.id === route)) route = "dashboard";
  if (location.hash.slice(1) !== route) location.hash = route;
  else setRoute(route);
}

function setRoute(route) {
  state.route = NAV.some((item) => item.id === route) ? route : "dashboard";
  document.querySelectorAll(".view").forEach((view) => { view.hidden = view.dataset.view !== state.route; });
  const meta = NAV.find((item) => item.id === state.route);
  $("pageTitle").textContent = meta.label;
  $("pageEyebrow").textContent = meta.eyebrow;
  renderNavigation();
  renderCurrentView();
  window.scrollTo({top:0,behavior:"instant"});
}

function renderCurrentView() {
  if (!state.sites.length) return;
  const renderers = {dashboard:renderDashboard,nearby:renderNearby,planner:renderPlanner,admin:renderAdmin};
  renderers[state.route]?.();
}

function mapsUrl(site) { return `https://www.google.com/maps/search/?api=1&query=${site.latitude},${site.longitude}`; }

function displayFme(site) { return site.isNewInstall ? "New site · FTK (unassigned)" : (site.owner || "Unassigned"); }

function siteRowMarkup(site) {
  return `<article class="site-result-card" data-site-card="${esc(site.siteId)}" tabindex="0" role="button" aria-label="View details for ${esc(site.siteId)}">
    <header class="site-card-head"><div class="site-card-identity"><strong class="site-id">${esc(site.siteId)}</strong><div class="site-card-fme"><span>FME</span><strong>${esc(displayFme(site))}</strong></div></div><div class="site-card-flags">${site.connectivity?`<span class="site-chip connectivity">${esc(site.connectivity)}</span>`:""}${site.siteType?`<span class="site-chip type">${esc(site.siteType)}</span>`:""}${site.restriction ? `<button class="badge restricted no-photo-button" data-reason-site="${esc(site.siteId)}" title="View no-photo reason"><span class="dot"></span>No photo</button>` : ""}</div></header>
    <footer class="site-card-bottom"><div class="site-card-meta"><span>Power owner <strong>${esc(site.powerOwner || "Not specified")}</strong></span></div><div class="site-card-actions">${site.hasCoords ? `<a class="button primary map-action" href="${mapsUrl(site)}" target="_blank" rel="noopener" aria-label="Open ${esc(site.siteId)} in Google Maps">${ICONS.map}<span>Map</span></a>` : '<span class="badge">No coordinates</span>'}</div></footer>
  </article>`;
}

function siteById(siteId) { return state.sites.find((site) => site.siteId.toUpperCase() === String(siteId).toUpperCase()); }

function openSiteDetail(siteOrId) {
  const site = typeof siteOrId === "string" ? siteById(siteOrId) : siteOrId;
  if (!site) return;
  const restriction = site.restriction;
  $("detailDrawer").innerHTML = `<header class="drawer-head"><div><strong class="site-id">${esc(site.siteId)}</strong><p>${esc(displayFme(site))} · ${esc(site.siteType || "Site")}</p></div><button class="drawer-close" id="drawerClose">${ICONS.close}</button></header>
    <div class="drawer-content">
      ${restriction ? `<div class="restriction-alert">${ICONS.alert}<div><strong>Photography is not permitted</strong><p>${esc(restriction.reason || "Restricted access location")}${restriction.district ? ` · ${esc(restriction.district)}` : ""}</p></div></div>` : ""}
      <div class="detail-grid">
        ${detailCell("FME",displayFme(site))}${detailCell("Power owner",site.powerOwner || "—")}
        ${detailCell("Connectivity",site.connectivity || "—")}${detailCell("Site type",site.siteType || "—")}
        ${detailCell("Latitude",site.hasCoords ? site.latitude : "Missing")}${detailCell("Longitude",site.hasCoords ? site.longitude : "Missing")}
      </div>
      <div class="drawer-actions">
        ${site.hasCoords ? `<a class="button primary wide" href="${mapsUrl(site)}" target="_blank" rel="noopener">${ICONS.map} Open in Google Maps</a><button class="button" id="copyCoords">${ICONS.copy} Copy coordinates</button>` : ""}
        <button class="button" id="copySiteId">${ICONS.copy} Copy Site ID</button>
      </div>
    </div>`;
  $("drawerBackdrop").hidden = false;
  $("detailDrawer").classList.add("open");
  $("detailDrawer").setAttribute("aria-hidden","false");
  $("drawerClose").addEventListener("click", closeDrawer);
  $("copySiteId").addEventListener("click", () => copyText(site.siteId,"Site ID copied"));
  $("copyCoords")?.addEventListener("click", () => copyText(`${site.latitude}, ${site.longitude}`,"Coordinates copied"));
}

function detailCell(label, value) { return `<div class="detail-cell"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`; }
function closeDrawer() { $("detailDrawer").classList.remove("open"); $("detailDrawer").setAttribute("aria-hidden","true"); setTimeout(() => { $("drawerBackdrop").hidden = true; }, 220); }

function fmeCounts() {
  const counts = new Map();
  state.sites.filter((site) => site.owner && !site.isNewInstall).forEach((site) => counts.set(site.owner, (counts.get(site.owner) || 0) + 1));
  return [...counts.entries()].sort((a,b) => b[1] - a[1]);
}

function renderDashboard() {
  const view = $("view-dashboard");
  const fmes = fmeCounts();
  const ftkSites = state.sites.filter((site) => site.isNewInstall).length;
  const unassigned = state.sites.filter((site) => !site.owner && !site.isNewInstall).length;
  view.innerHTML = `<section class="home-search-hero"><div class="home-search-title"><span>STC · HUAWEI FIELD OPERATIONS</span><h2>Find any DMM site</h2><p>${state.sites.length.toLocaleString()} sites ready</p></div><div class="hero-search"><div class="search-field">${ICONS.search}<input id="dashboardSearch" type="search" placeholder="Search Site ID, FME or site type" inputmode="search" autocomplete="off" value="${esc(state.homeQuery)}"></div></div></section>
    <section class="home-search-results" id="homeSearchResults" hidden><div class="result-meta"><span id="homeSearchMeta"></span><button class="clear-search" id="clearHomeSearch">Clear results</button></div><div class="site-list home-site-grid" id="homeSiteList"></div><div class="load-more" id="homeLoadMore"></div></section>
    <div id="dashboardOverview" class="home-filter-grid">
      <button class="summary-total-card" data-home-filter="__all__"><span>Total sites</span><strong>${state.sites.length.toLocaleString()}</strong><small>View live directory</small></button>
      ${summaryGroupCard("FME team 01",fmes.slice(0,3))}
      ${summaryGroupCard("FME team 02",fmes.slice(3,6))}
      ${summaryGroupCard("Other sites",[["FTK",ftkSites],["Unassigned",unassigned]])}
    </div>`;
  $("dashboardSearch").addEventListener("input", debounce(() => { state.homeFilter=""; state.homeQuery=$("dashboardSearch").value; state.homeVisible=HOME_PAGE_SIZE; updateHomeSearch(true); },45));
  $("clearHomeSearch").addEventListener("click",clearHomeSearch);
  view.querySelectorAll("[data-home-filter]").forEach((button) => button.addEventListener("click",() => {
    state.homeFilter = button.dataset.homeFilter;
    state.homeQuery = state.homeFilter==="__all__" ? "All sites" : state.homeFilter;
    $("dashboardSearch").value = state.homeQuery;
    state.homeVisible=HOME_PAGE_SIZE; updateHomeSearch(true);
    $("dashboardSearch").focus();
  }));
  if (state.homeQuery || state.homeFilter) updateHomeSearch(true);
}

function summaryGroupCard(title,items) {
  return `<section class="summary-group-card"><header>${esc(title)}</header><div>${items.map(([name,count]) => `<button data-home-filter="${esc(name)}"><span>${esc(name)}</span><strong>${Number(count).toLocaleString()}</strong></button>`).join("")}</div></section>`;
}

function clearHomeSearch() { state.homeFilter=""; state.homeQuery=""; state.homeMatches=[]; state.homeVisible=HOME_PAGE_SIZE; $("dashboardSearch").value=""; updateHomeSearch(true); $("dashboardSearch").focus(); }

function bindHomeCards() {
  $("homeSiteList").querySelectorAll("[data-reason-site]").forEach((button) => button.addEventListener("click",() => openSiteDetail(button.dataset.reasonSite)));
  $("homeSiteList").querySelectorAll("[data-site-card]").forEach((card) => {
    card.addEventListener("click",(event) => { if (!event.target.closest("a,button")) openSiteDetail(card.dataset.siteCard); });
    card.addEventListener("keydown",(event) => { if (event.target===card && (event.key==="Enter" || event.key===" ")) { event.preventDefault(); openSiteDetail(card.dataset.siteCard); } });
  });
}

function sitesForHomeFilter(filter) {
  if (filter === "__all__") return [...state.sites];
  const filterKey = key(filter);
  if (filterKey === "ftk") return state.sites.filter((site) => site.isNewInstall);
  if (filterKey === "unassigned") return state.sites.filter((site) => !site.owner && !site.isNewInstall);
  return state.sites.filter((site) => key(site.owner) === filterKey && !site.isNewInstall);
}

function updateHomeSearch(recalculate = false) {
  const raw = $("dashboardSearch")?.value || "";
  const terms = key(raw).split(" ").filter(Boolean);
  const resultSection = $("homeSearchResults"), overview = $("dashboardOverview");
  if (!terms.length) { resultSection.hidden = true; overview.hidden = false; return; }
  if (recalculate || !state.homeMatches.length) {
    const query = key(raw);
    const results = state.homeFilter ? sitesForHomeFilter(state.homeFilter) : state.sites.filter((site) => terms.every((term) => site.search.includes(term)));
    if (!state.homeFilter) results.sort((a,b) => {
      const aId=key(a.siteId), bId=key(b.siteId);
      return Number(bId===query)-Number(aId===query) || Number(bId.startsWith(query))-Number(aId.startsWith(query));
    });
    state.homeMatches=results;
  }
  const results=state.homeMatches;
  const visibleResults=results.slice(0,state.homeVisible);
  overview.hidden = true; resultSection.hidden = false;
  $("homeSearchMeta").innerHTML = `<strong>${results.length.toLocaleString()}</strong> matching site${results.length===1?"":"s"}${results.length>visibleResults.length?` · showing ${visibleResults.length}`:""}`;
  $("homeSiteList").innerHTML = results.length ? visibleResults.map(siteRowMarkup).join("") : emptyMarkup("No site found","Check the Site ID, FME or site type and try again.");
  bindHomeCards();
  $("homeLoadMore").innerHTML = results.length>visibleResults.length ? `<button class="button" id="loadMoreSites">Show ${Math.min(HOME_PAGE_SIZE,results.length-visibleResults.length)} more sites</button>` : "";
  $("loadMoreSites")?.addEventListener("click",()=>{state.homeVisible+=HOME_PAGE_SIZE;updateHomeSearch(false);});
}

function emptyMarkup(title,text) { return `<div class="empty-state">${ICONS.search}<h3>${esc(title)}</h3><p>${esc(text)}</p></div>`; }

function openGlobalSearch(initial = "") {
  $("searchBackdrop").hidden = false;
  $("globalSearchInput").value = initial;
  updateGlobalResults(initial);
  requestAnimationFrame(() => $("globalSearchInput").focus());
}
function closeGlobalSearch() { $("searchBackdrop").hidden = true; }
function updateGlobalResults(raw) {
  const terms = key(raw).split(" ").filter(Boolean);
  const results = terms.length ? state.sites.filter((site) => terms.every((term) => site.search.includes(term))).slice(0,12) : state.sites.slice(0,8);
  $("globalSearchResults").innerHTML = results.length ? results.map((site) => `<button class="command-item" data-command-site="${esc(site.siteId)}"><span><strong>${esc(site.siteId)}</strong><span>${esc(displayFme(site))} · ${esc(site.powerOwner || "No power owner")}</span></span>${site.restriction ? '<span class="badge restricted">No photo</span>' : `<span class="badge">${esc(site.siteType || "Site")}</span>`}</button>`).join("") : emptyMarkup("No matching site","Check the Site ID or engineer name.");
  $("globalSearchResults").querySelectorAll("[data-command-site]").forEach((button) => button.addEventListener("click", () => { closeGlobalSearch(); openSiteDetail(button.dataset.commandSite); }));
}

function parseCoordinates(raw) {
  const value = norm(raw); if (!value) return null;
  const patterns = [/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,/[?&]q=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,/(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)/];
  for (const pattern of patterns) {
    const match = value.match(pattern);
    if (!match) continue;
    const latitude = Number(match[1]), longitude = Number(match[2]);
    if (Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) return {latitude,longitude};
  }
  return null;
}

function haversine(a,b) {
  const R = 6371000, rad = (n) => n * Math.PI / 180;
  const dLat = rad(b.latitude-a.latitude), dLng = rad(b.longitude-a.longitude);
  const h = Math.sin(dLat/2)**2 + Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.sqrt(h));
}
function formatDistance(meters) { return meters < 1000 ? `${Math.round(meters)} m` : `${(meters/1000).toFixed(2)} km`; }

function renderNearby() {
  const view = $("view-nearby");
  if (state.nearbyMap) { state.nearbyMap.remove(); state.nearbyMap = null; }
  view.innerHTML = `<div class="section-intro"><div><h2>Find nearby sites</h2><p>Search around a Site ID, coordinates, Google Maps link or your current location.</p></div></div>
    <div class="split-layout"><section class="panel"><div class="panel-body control-stack">
      <div class="field-group"><label>Site ID or coordinates <span class="field-hint">Reference point</span></label><div class="coordinate-input"><input class="text-field" id="nearbyCoordinate" placeholder="PKU006 or 26.4207, 50.0888"><button class="icon-button" id="useLocation" title="Use my current location" aria-label="Use my current location">${ICONS.locate}</button></div></div>
      <div class="field-group"><label>Search radius</label><div class="radius-grid" id="radiusOptions">${[500,1000,2000,3000,5000,10000].map((radius) => `<button class="radius-option ${radius===3000?"active":""}" data-radius="${radius}">${radius<1000?`${radius} m`:`${radius/1000} km`}</button>`).join("")}</div></div>
      <button class="button primary" id="nearbySearch">${ICONS.search} Find nearby sites</button>
      <div id="nearbySummary">${emptyMarkup("Choose a reference point","Enter a Site ID, paste coordinates, or use your phone location.")}</div>
    </div></section>
    <section class="panel map-panel" id="nearbyMapShell"><div class="map-toolbar"><div><strong>Radius map</strong><span id="nearbyMapMeta">Waiting for a location</span></div><div class="map-toolbar-actions"><button class="button ghost fullscreen-button" data-fullscreen-map="nearbyMapShell" data-map-kind="nearby" title="Open map fullscreen" aria-label="Open nearby map fullscreen">${ICONS.fullscreen}</button><button class="button ghost" id="copyNearby" disabled>${ICONS.copy} Copy list</button></div></div><div class="map-canvas" id="nearbyMap"><div class="map-placeholder"><div>${ICONS.locate}<strong>Set a search center</strong><span>Your radius and nearby sites will appear here.</span></div></div></div></section></div>
    <div class="map-results" id="nearbyResults"></div>`;
  view.querySelectorAll("[data-radius]").forEach((button) => button.addEventListener("click", () => { view.querySelectorAll("[data-radius]").forEach((b) => b.classList.remove("active")); button.classList.add("active"); }));
  $("nearbySearch").addEventListener("click", runNearbySearch);
  $("nearbyCoordinate").addEventListener("keydown", (e) => { if (e.key === "Enter") runNearbySearch(); });
  $("useLocation").addEventListener("click", () => {
    if (!navigator.geolocation) return toast("Location is not available on this device","error");
    $("useLocation").disabled = true;
    navigator.geolocation.getCurrentPosition((pos) => { $("nearbyCoordinate").value = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`; $("useLocation").disabled = false; runNearbySearch(); }, () => { $("useLocation").disabled = false; toast("Location permission was not granted","error"); }, {enableHighAccuracy:true,timeout:12000});
  });
}

function runNearbySearch() {
  const raw = norm($("nearbyCoordinate").value);
  const referenceSite = siteById(raw);
  const center = referenceSite?.hasCoords ? {latitude:referenceSite.latitude,longitude:referenceSite.longitude} : parseCoordinates(raw);
  if (!center) return toast("Enter a valid Site ID, coordinates or Google Maps link","error");
  const centerLabel = referenceSite ? `Site ${referenceSite.siteId}` : "Search center";
  const radius = Number(document.querySelector(".radius-option.active")?.dataset.radius || 3000);
  const results = state.sites.filter((site) => site.hasCoords && site.siteId !== referenceSite?.siteId).map((site) => ({...site,distance:haversine(center,site)})).filter((site) => site.distance <= radius).sort((a,b) => a.distance-b.distance);
  $("nearbySummary").innerHTML = `<div class="planner-stats"><div class="compact-stat"><strong>${results.length}</strong><span>Sites found</span></div><div class="compact-stat"><strong>${results.length?formatDistance(results[0].distance):"—"}</strong><span>Nearest</span></div></div>${results.length ? `${fmeLegendMarkup(results)}<div class="attention-list">${results.slice(0,4).map((site) => `<button class="attention-item" data-open-nearby="${esc(site.siteId)}" style="width:100%;text-align:left;cursor:pointer"><span class="fme-dot" style="background:${fmeColor(site)}"></span><span><strong>${esc(site.siteId)} · ${formatDistance(site.distance)}</strong><span>${esc(displayFme(site))}</span></span></button>`).join("")}</div>` : '<div class="warning-box">No sites were found in this radius. Try 5 km or 10 km.</div>'}`;
  $("nearbySummary").querySelectorAll("[data-open-nearby]").forEach((button) => button.addEventListener("click", () => openSiteDetail(button.dataset.openNearby)));
  $("nearbyResults").innerHTML = results.map((site) => `<article class="nearby-row" style="border-left:5px solid ${fmeColor(site)}"><div class="distance">${formatDistance(site.distance)}</div><div><strong class="site-id">${esc(site.siteId)}</strong><small>${esc(displayFme(site))} · ${esc(site.powerOwner || "No power owner")}${site.restriction?" · NO PHOTO":""}</small></div><a class="mini-button" href="${mapsUrl(site)}" target="_blank" rel="noopener">${ICONS.map}</a></article>`).join("");
  $("nearbyMapMeta").textContent = `${results.length} sites near ${centerLabel} · ${formatDistance(radius)}`;
  $("copyNearby").disabled = !results.length;
  $("copyNearby").onclick = () => copyText(results.map((site,i) => `${i+1}. ${site.siteId} — ${formatDistance(site.distance)} — ${displayFme(site)}`).join("\n"),"Nearby list copied");
  drawNearbyMap(center,radius,results,centerLabel);
}

function baseMap(elementId) {
  const map = L.map(elementId,{zoomControl:true,attributionControl:true});
  L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",{maxZoom:19,attribution:"Imagery © Esri, Maxar"}).addTo(map);
  L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",{maxZoom:19}).addTo(map);
  return map;
}

const FME_COLORS = ["#4f008c","#d20a2e","#008c95","#e8790c","#2563eb","#c0268d","#16a34a","#7c3aed"];
function fmeColor(site) {
  if (site.isNewInstall) return "#64748b";
  if (!site.owner) return "#94a3b8";
  const names = fmeCounts().map(([name]) => name);
  const index = Math.max(0,names.indexOf(site.owner));
  return FME_COLORS[index % FME_COLORS.length];
}
function fmeLegendMarkup(results) {
  const groups = new Map();
  results.forEach((site) => groups.set(displayFme(site),fmeColor(site)));
  return `<div class="fme-legend"><strong>FME colors</strong><div>${[...groups].map(([name,color]) => `<span><i style="background:${color}"></i>${esc(name)}</span>`).join("")}</div></div>`;
}

function drawNearbyMap(center,radius,results,centerLabel="Search center") {
  if (state.nearbyMap) state.nearbyMap.remove();
  $("nearbyMap").innerHTML = "";
  state.nearbyMap = baseMap("nearbyMap");
  L.circle([center.latitude,center.longitude],{radius,color:"#4f008c",weight:2,dashArray:"7 7",fillColor:"#4f008c",fillOpacity:.07}).addTo(state.nearbyMap);
  L.circleMarker([center.latitude,center.longitude],{radius:9,color:"#fff",weight:3,fillColor:"#4f008c",fillOpacity:1}).addTo(state.nearbyMap).bindPopup(`<b>${esc(centerLabel)}</b><br>Reference point`).bindTooltip(esc(centerLabel),{permanent:true,direction:"bottom",offset:[0,10],className:"origin-map-label"});
  const bounds = [[center.latitude,center.longitude]];
  results.forEach((site) => {
    const color = fmeColor(site);
    L.circleMarker([site.latitude,site.longitude],{radius:8,color:site.restriction?"#d20a2e":"#fff",weight:3,fillColor:color,fillOpacity:1}).addTo(state.nearbyMap).bindPopup(`<b>${esc(site.siteId)}</b><br>${esc(displayFme(site))}<br>${formatDistance(site.distance)}${site.restriction?"<br><b>No photography</b>":""}`).bindTooltip(esc(site.siteId),{permanent:true,direction:"top",offset:[0,-8],className:"site-map-label"});
    bounds.push([site.latitude,site.longitude]);
  });
  state.nearbyMap.fitBounds(bounds,{padding:[28,28],maxZoom:16});
}

function parsePlannerInput(raw) {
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

function optimizeRoute(points) {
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

function renderPlanner() {
  const view = $("view-planner");
  if (state.plannerMap) { state.plannerMap.remove(); state.plannerMap = null; }
  view.innerHTML = `<div class="section-intro"><div><h2>PM route planner</h2><p>Paste your monthly list and turn it into clear, map-first daily routes.</p></div></div>
    <div class="planner-layout"><section class="panel"><div class="panel-body control-stack"><div class="field-group"><label>PM site list <span class="field-hint">IDs only or Excel column</span></label><textarea class="textarea-field paste-box" id="plannerInput" placeholder="Option 1 — IDs only:\nPKU006\nPKU012\nZND058\n\nOption 2 — paste a Site ID column with its header"></textarea></div><div class="input-help"><strong>Both formats work</strong><span>Paste only Site IDs, or include a Site ID / Site # column heading.</span></div><div class="field-group"><label>Sites per day</label><select class="select-field" id="sitesPerDay"><option>2</option><option selected>3</option><option>4</option><option>5</option></select></div><button class="button primary" id="buildPlan">${ICONS.route} Build optimized plan</button><button class="button ghost" id="clearPlan">Clear saved plan</button><div id="plannerNotice"></div></div></section>
    <section class="panel map-panel" id="plannerMapShell"><div class="map-toolbar"><div><strong>Route visibility map</strong><span id="plannerMapMeta">Paste sites to create the route</span></div><div class="planner-map-actions"><button class="button location-button" id="plannerLocation">${ICONS.locate} My location</button><button class="button ghost fullscreen-button" data-fullscreen-map="plannerMapShell" data-map-kind="planner" title="Open map fullscreen" aria-label="Open planner map fullscreen">${ICONS.fullscreen}</button><button class="button ghost" id="copyFullPlan" disabled>${ICONS.copy} Copy plan</button></div></div><div class="map-canvas planner-map" id="plannerMap"><div class="map-placeholder"><div>${ICONS.route}<strong>Your field route will appear here</strong><span>Build a plan, then use My location to see the nearest PM site.</span></div></div></div></section></div>
    <div id="plannerStats" style="margin-top:14px"></div><div class="day-list" id="plannerDays"></div>`;
  const saved = localStorage.getItem("dmm_planner_input"); if (saved) $("plannerInput").value = saved;
  $("buildPlan").addEventListener("click", buildPlan);
  $("plannerLocation").addEventListener("click", () => locatePlannerUser());
  $("clearPlan").addEventListener("click", () => { localStorage.removeItem("dmm_planner_input"); state.plannerDays=[]; if(state.plannerMap){state.plannerMap.remove();state.plannerMap=null;} renderPlanner(); toast("Planner cleared"); });
  if (saved) buildPlan();
  if (state.plannerLocation) updatePlannerLocationButton();
  else navigator.permissions?.query({name:"geolocation"}).then((permission) => { if (permission.state==="granted") locatePlannerUser({silent:true}); }).catch(()=>{});
}

function updatePlannerLocationButton() {
  const button=$("plannerLocation"); if(!button)return;
  button.classList.toggle("active",!!state.plannerLocation);
  button.innerHTML=state.plannerLocation?`${ICONS.locate} Location active`:`${ICONS.locate} My location`;
  button.disabled=false;
}

function locatePlannerUser({silent=false}={}) {
  if (!navigator.geolocation) return !silent && toast("Location is not available on this device","error");
  const button=$("plannerLocation"); if(button){button.disabled=true;button.innerHTML=`${ICONS.locate} Locating…`;}
  navigator.geolocation.getCurrentPosition((position)=>{
    state.plannerLocation={latitude:position.coords.latitude,longitude:position.coords.longitude,accuracy:position.coords.accuracy};
    updatePlannerLocationButton();
    if(state.plannerDays.length)drawPlannerMap(state.plannerDays);
    if(!silent)toast("Current location added to the PM map");
  },()=>{updatePlannerLocationButton();if(!silent)toast("Location permission was not granted","error");},{enableHighAccuracy:true,timeout:12000,maximumAge:15000});
}

const DAY_COLORS = ["#4f008c","#d20a2e","#008c95","#e8790c","#2563eb","#c0268d","#16a34a","#7c3aed"];
function buildPlan() {
  const rows = parsePlannerInput($("plannerInput").value);
  if (!rows.length) return toast("Paste at least one Site ID","error");
  localStorage.setItem("dmm_planner_input",$("plannerInput").value);
  const matched=[],unmatched=[];
  rows.forEach((row) => { const site=siteById(row.siteId); if(site?.hasCoords) matched.push({...site,planFme:row.fme,woType:row.woType}); else unmatched.push(row); });
  const route = optimizeRoute(matched), perDay = Number($("sitesPerDay").value), days=[];
  for(let i=0;i<route.length;i+=perDay) days.push(route.slice(i,i+perDay));
  state.plannerDays=days;
  const totalMeters = days.reduce((sum,day) => sum + day.slice(1).reduce((s,site,i) => s+haversine(day[i],site),0),0);
  $("plannerNotice").innerHTML = unmatched.length ? `<div class="warning-box">${unmatched.length} site${unmatched.length===1?"":"s"} could not be mapped: ${esc(unmatched.map((x)=>x.siteId).join(", "))}</div>` : "";
  $("plannerStats").innerHTML = `<div class="planner-stats"><div class="compact-stat"><strong>${rows.length}</strong><span>Requested sites</span></div><div class="compact-stat"><strong>${days.length}</strong><span>Planned days</span></div><div class="compact-stat"><strong>${(totalMeters/1000).toFixed(1)}</strong><span>KM between sites</span></div><div class="compact-stat"><strong>${unmatched.length}</strong><span>Unmatched</span></div></div>`;
  $("plannerDays").innerHTML = days.map((day,index)=>dayMarkup(day,index)).join("");
  $("plannerDays").querySelectorAll("[data-day-toggle]").forEach((button)=>button.addEventListener("click",()=>button.closest(".day-card").classList.toggle("open")));
  $("plannerDays").querySelectorAll("[data-day-route]").forEach((button)=>button.addEventListener("click",()=>window.open(dayRouteUrl(days[Number(button.dataset.dayRoute)]),"_blank","noopener")));
  $("plannerDays").querySelectorAll("[data-day-copy]").forEach((button)=>button.addEventListener("click",()=>copyText(dayText(days[Number(button.dataset.dayCopy)],Number(button.dataset.dayCopy)+1),"Day plan copied")));
  $("plannerMapMeta").textContent = `${matched.length} mapped sites · ${days.length} daily routes`;
  $("copyFullPlan").disabled = !days.length; $("copyFullPlan").onclick=()=>copyText(days.map((day,i)=>dayText(day,i+1)).join("\n\n"),"Full plan copied");
  drawPlannerMap(days);
}

function dayMarkup(day,index) {
  let meters=0; for(let i=1;i<day.length;i++) meters+=haversine(day[i-1],day[i]);
  return `<section class="day-card ${index===0?"open":""}"><header class="day-head" data-day-toggle><span class="day-number" style="background:${DAY_COLORS[index%DAY_COLORS.length]}">${index+1}</span><span class="day-title"><strong>Day ${index+1}</strong><small>${day.length} sites · ${(meters/1000).toFixed(1)} km between stops</small></span><span class="badge">${index===0?"Open":"View"}</span></header><div class="day-body">${day.map((site,stop)=>`<div class="stop-row"><span class="stop-index">${stop+1}</span><span><strong>${esc(site.siteId)}</strong><small>${esc(site.woType||site.owner||"Site visit")}${site.restriction?" · NO PHOTO":""}</small></span><a class="mini-button" href="${mapsUrl(site)}" target="_blank" rel="noopener">${ICONS.map}</a></div>`).join("")}<div class="section-actions" style="margin-top:10px"><button class="button" data-day-copy="${index}">${ICONS.copy} Copy</button><button class="button primary" data-day-route="${index}">${ICONS.route} Open route</button></div></div></section>`;
}
function dayRouteUrl(day) { if(day.length===1)return mapsUrl(day[0]); const origin=`${day[0].latitude},${day[0].longitude}`,destination=`${day.at(-1).latitude},${day.at(-1).longitude}`,waypoints=day.slice(1,-1).map((s)=>`${s.latitude},${s.longitude}`).join("|"); return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=driving${waypoints?`&waypoints=${encodeURIComponent(waypoints)}`:""}`; }
function dayText(day,number) { return [`PM Visit Plan — Day ${number}`,"",...day.map((site,i)=>`${i+1}. ${site.siteId}${site.woType?` — ${site.woType}`:""}${site.restriction?" — NO PHOTO":""}`)].join("\n"); }
function drawPlannerMap(days) {
  if(state.plannerMap)state.plannerMap.remove(); $("plannerMap").innerHTML=""; state.plannerMap=baseMap("plannerMap"); const bounds=[];
  days.forEach((day,dayIndex)=>{day.forEach((site,stopIndex)=>{const color=site.restriction?"#d20a2e":DAY_COLORS[dayIndex%DAY_COLORS.length];L.circleMarker([site.latitude,site.longitude],{radius:9,color:"#fff",weight:3,fillColor:color,fillOpacity:1}).addTo(state.plannerMap).bindPopup(`<b>${esc(site.siteId)}</b><br>Day ${dayIndex+1} · Stop ${stopIndex+1}${site.restriction?"<br><b>No photography</b>":""}`).bindTooltip(esc(site.siteId),{permanent:true,direction:"top",offset:[0,-10],className:"site-map-label"});bounds.push([site.latitude,site.longitude]);});});
  if(state.plannerLocation){
    const planned=days.flat();
    const nearest=planned.reduce((best,site)=>{const distance=haversine(state.plannerLocation,site);return !best||distance<best.distance?{site,distance}:best;},null);
    const icon=L.divIcon({className:"planner-user-icon",html:"<span></span>",iconSize:[26,26],iconAnchor:[13,13]});
    L.marker([state.plannerLocation.latitude,state.plannerLocation.longitude],{icon,zIndexOffset:1000}).addTo(state.plannerMap).bindPopup(`<b>You are here</b>${nearest?`<br>Nearest PM site: <b>${esc(nearest.site.siteId)}</b><br>${formatDistance(nearest.distance)} away`:""}`).bindTooltip("You are here",{permanent:true,direction:"bottom",offset:[0,12],className:"user-map-label"});
    bounds.push([state.plannerLocation.latitude,state.plannerLocation.longitude]);
  }
  if(bounds.length)state.plannerMap.fitBounds(bounds,{padding:[38,38],maxZoom:16});
}

async function apiPost(action,payload={}) {
  if(!CONFIG.ADMIN_API_URL)throw new Error("Admin API URL is not configured");
  const response=await fetch(CONFIG.ADMIN_API_URL,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({action,...payload})});
  const json=await response.json(); if(!json.ok)throw new Error(json.error||"Request failed"); return json.data;
}

function renderAdmin() {
  const view=$("view-admin");
  if(!CONFIG.ADMIN_API_URL){
    view.innerHTML=`<div class="section-intro"><div><h2>Sheet management</h2><p>Edit coordinates, FME assignments and site access rules without opening the raw spreadsheet.</p></div></div><section class="panel admin-gate"><span class="gate-mark">${ICONS.admin}</span><h2>Connect the secure write gateway</h2><p>The premium dashboard is ready, but browser code must never contain Google credentials. Deploy the included <code>apps-script/Code.gs</code>, set its Script Properties, then paste the Web App URL into <code>assets/config.js</code>.</p><div class="config-notice">Read-only tools are already live. Only Admin editing waits for this one-time configuration.</div></section>`;
    return;
  }
  if(!state.adminToken){renderAdminGate();return;}
  renderAdminWorkspace();
}

function renderAdminGate() {
  $("view-admin").innerHTML=`<section class="panel admin-gate"><span class="gate-mark">${ICONS.lock}</span><h2>Administrator access</h2><p>Use the password stored securely in Google Apps Script Properties. It is never included in the Cloudflare site.</p><form class="form-stack" id="adminLogin"><div class="field-group"><label>Admin password</label><input class="text-field" id="adminPassword" type="password" autocomplete="current-password" required></div><button class="button primary" type="submit">${ICONS.lock} Unlock dashboard</button></form></section>`;
  $("adminLogin").addEventListener("submit",async(event)=>{event.preventDefault();const button=event.submitter;button.disabled=true;try{const data=await apiPost("auth",{password:$("adminPassword").value});state.adminToken=data.token;sessionStorage.setItem("dmm_admin_token",state.adminToken);toast("Admin dashboard unlocked");renderAdminWorkspace();}catch(error){toast(error.message,"error");}finally{button.disabled=false;}});
}

function renderAdminWorkspace() {
  const view=$("view-admin");
  view.innerHTML=`<div class="section-intro"><div><h2>Spreadsheet editor</h2><p>Changes are validated here and saved to the corresponding Google Sheet row.</p></div><div class="section-actions"><button class="button ghost" id="adminRefresh">${ICONS.refresh} Refresh</button><button class="button danger" id="adminLogout">Lock</button></div></div>
    <div class="admin-layout"><section class="panel"><div class="panel-body"><div class="search-field">${ICONS.search}<input id="adminSiteSearch" placeholder="Search Site ID or FME…"></div></div><div class="admin-search-results" id="adminSearchResults"></div></section><section class="panel" id="adminEditor">${emptyMarkup("Select a site to edit","Search the MASTER directory and choose a site.")}</section></div>`;
  $("adminLogout").addEventListener("click",()=>{state.adminToken="";sessionStorage.removeItem("dmm_admin_token");renderAdminGate();});
  $("adminRefresh").addEventListener("click",()=>loadData({silent:true}));
  $("adminSiteSearch").addEventListener("input",debounce(updateAdminSearch)); updateAdminSearch();
}
function updateAdminSearch() {
  const terms=key($("adminSiteSearch")?.value).split(" ").filter(Boolean);
  const results=state.sites.filter((site)=>terms.every((term)=>site.search.includes(term))).slice(0,80);
  $("adminSearchResults").innerHTML=results.map((site)=>`<button class="admin-result ${state.adminSelectedSite?.siteId===site.siteId?"active":""}" data-admin-site="${esc(site.siteId)}"><strong>${esc(site.siteId)}</strong><span>${esc(displayFme(site))} · ${esc(site.powerOwner||"No power owner")}</span></button>`).join("");
  $("adminSearchResults").querySelectorAll("[data-admin-site]").forEach((button)=>button.addEventListener("click",()=>{state.adminSelectedSite=siteById(button.dataset.adminSite);state.adminTab="master";updateAdminSearch();renderAdminEditor();}));
}
function renderAdminEditor() {
  const site=state.adminSelectedSite;if(!site)return;
  const restriction=site.restriction||{region:"East",district:"Dammam",reason:""};
  $("adminEditor").innerHTML=`<header class="panel-header"><div><h3>${esc(site.siteId)}</h3><p>Editing a live Google Sheet record</p></div><span class="badge ${site.restriction?"restricted":"success"}">${site.restriction?"No photo":"Standard access"}</span></header><div class="panel-body"><div class="admin-tabs"><button class="admin-tab ${state.adminTab==="master"?"active":""}" data-admin-tab="master">MASTER details</button><button class="admin-tab ${state.adminTab==="restriction"?"active":""}" data-admin-tab="restriction">Photo restriction</button></div><div id="adminFormArea" style="margin-top:16px"></div></div>`;
  $("adminEditor").querySelectorAll("[data-admin-tab]").forEach((button)=>button.addEventListener("click",()=>{state.adminTab=button.dataset.adminTab;renderAdminEditor();}));
  if(state.adminTab==="master")renderMasterForm(site);else renderRestrictionForm(site,restriction);
}
function renderMasterForm(site) {
  const owners=[...new Set(state.sites.map((item)=>item.owner).filter(Boolean))].sort();
  $("adminFormArea").innerHTML=`<form class="form-stack" id="masterForm"><div class="form-grid"><div class="field-group"><label>Site ID</label><input class="text-field" value="${esc(site.siteId)}" disabled></div><div class="field-group"><label>FME name <span class="required">*</span></label><input class="text-field" id="editOwner" value="${esc(site.owner)}" list="fmeNames" required><datalist id="fmeNames">${owners.map((owner)=>`<option value="${esc(owner)}">`).join("")}</datalist></div><div class="field-group"><label>Latitude <span class="required">*</span></label><input class="number-field" id="editLat" type="number" step="any" value="${site.hasCoords?site.latitude:""}" required></div><div class="field-group"><label>Longitude <span class="required">*</span></label><input class="number-field" id="editLng" type="number" step="any" value="${site.hasCoords?site.longitude:""}" required></div><div class="field-group"><label>Power owner</label><input class="text-field" id="editPower" value="${esc(site.powerOwner)}"></div><div class="field-group"><label>Connectivity type</label><input class="text-field" id="editConnectivity" value="${esc(site.connectivity)}"></div><div class="field-group wide"><label>Site type</label><input class="text-field" id="editSiteType" value="${esc(site.siteType)}"></div></div><div class="coordinate-preview">${ICONS.map}<div><strong id="coordinatePreview">${site.hasCoords?`${site.latitude}, ${site.longitude}`:"Coordinates missing"}</strong><span>Validated before saving</span></div></div><button class="button primary" type="submit">${ICONS.edit} Save MASTER changes</button></form>`;
  const preview=()=>{$("coordinatePreview").textContent=`${$("editLat").value||"—"}, ${$("editLng").value||"—"}`;};$("editLat").addEventListener("input",preview);$("editLng").addEventListener("input",preview);
  $("masterForm").addEventListener("submit",async(event)=>{event.preventDefault();const latitude=Number($("editLat").value),longitude=Number($("editLng").value);if(!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180)return toast("Coordinates are outside the valid range","error");const button=event.submitter;button.disabled=true;try{await apiPost("updateMasterSite",{token:state.adminToken,siteId:site.siteId,owner:$("editOwner").value,latitude,longitude,powerOwner:$("editPower").value,connectivity:$("editConnectivity").value,siteType:$("editSiteType").value});toast(`${site.siteId} updated`);await loadData({silent:true});state.adminSelectedSite=siteById(site.siteId);renderAdminWorkspace();state.adminSelectedSite=siteById(site.siteId);updateAdminSearch();renderAdminEditor();}catch(error){handleAdminError(error);}finally{button.disabled=false;}});
}
function renderRestrictionForm(site,restriction) {
  $("adminFormArea").innerHTML=`<form class="form-stack" id="restrictionForm"><div class="form-grid"><div class="field-group"><label>Region</label><input class="text-field" id="editRegion" value="${esc(restriction.region)}"></div><div class="field-group"><label>District</label><input class="text-field" id="editDistrict" value="${esc(restriction.district)}"></div><div class="field-group wide"><label>Why photography is not allowed <span class="required">*</span></label><textarea class="textarea-field" id="editReason" placeholder="Example: Girls school — photography prohibited by site policy" required>${esc(restriction.reason)}</textarea></div></div><button class="button primary" type="submit">${ICONS.lock} ${site.restriction?"Update":"Add"} restriction</button></form>`;
  $("restrictionForm").addEventListener("submit",async(event)=>{event.preventDefault();const button=event.submitter;button.disabled=true;try{await apiPost("upsertRestriction",{token:state.adminToken,siteId:site.siteId,region:$("editRegion").value,district:$("editDistrict").value,reason:$("editReason").value});toast(`Restriction saved for ${site.siteId}`);await loadData({silent:true});state.adminSelectedSite=siteById(site.siteId);renderAdminWorkspace();state.adminSelectedSite=siteById(site.siteId);updateAdminSearch();state.adminTab="restriction";renderAdminEditor();}catch(error){handleAdminError(error);}finally{button.disabled=false;}});
}
function handleAdminError(error) { if(/token|session|unauthorized/i.test(error.message)){state.adminToken="";sessionStorage.removeItem("dmm_admin_token");renderAdminGate();}toast(error.message,"error"); }

function refreshVisibleMaps(mapKind = "") {
  const maps = mapKind === "nearby" ? [state.nearbyMap] : mapKind === "planner" ? [state.plannerMap] : [state.nearbyMap,state.plannerMap];
  setTimeout(() => maps.forEach((map) => map?.invalidateSize()),160);
}

async function toggleMapFullscreen(button) {
  const shell = $(button.dataset.fullscreenMap);
  if (!shell) return;
  try {
    if (document.fullscreenElement === shell) await document.exitFullscreen();
    else if (shell.requestFullscreen) await shell.requestFullscreen();
    else shell.classList.toggle("map-expanded");
  } catch {
    shell.classList.toggle("map-expanded");
  }
  syncMapFullscreenControls();
}

function syncMapFullscreenControls() {
  document.querySelectorAll("[data-fullscreen-map]").forEach((button) => {
    const shell=$(button.dataset.fullscreenMap);
    const expanded=document.fullscreenElement===shell || shell?.classList.contains("map-expanded");
    button.classList.toggle("active",expanded);
    button.title=expanded?"Exit fullscreen":"Open map fullscreen";
    button.setAttribute("aria-label",expanded?"Exit map fullscreen":"Open map fullscreen");
  });
  refreshVisibleMaps();
}

function initGlobalEvents() {
  $("globalSearchBtn")?.addEventListener("click",()=>openGlobalSearch());
  $("closeSearchBtn").addEventListener("click",closeGlobalSearch);
  $("searchBackdrop").addEventListener("click",(event)=>{if(event.target===$("searchBackdrop"))closeGlobalSearch();});
  $("globalSearchInput").addEventListener("input",debounce((event)=>updateGlobalResults(event.target.value),80));
  $("drawerBackdrop").addEventListener("click",closeDrawer);
  $("refreshBtn")?.addEventListener("click",()=>loadData({silent:true}));
  document.addEventListener("click",(event)=>{const button=event.target.closest("[data-fullscreen-map]");if(button)toggleMapFullscreen(button);});
  document.addEventListener("fullscreenchange",syncMapFullscreenControls);
  document.addEventListener("keydown",(event)=>{if(event.key==="Escape"){if(!$("searchBackdrop").hidden)closeGlobalSearch();else closeDrawer();}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="k"){event.preventDefault();openGlobalSearch();}});
  window.addEventListener("hashchange",()=>setRoute(location.hash.slice(1)));
}

async function init() {
  renderNavigation(); initGlobalEvents(); setRoute(location.hash.slice(1)||"dashboard");
  if (restoreSheetCache()) {
    updateSyncState(); renderCurrentView(); $("loadingScreen").classList.add("hidden");
    loadData({silent:true,background:true});
  } else await loadData();
}
init();
