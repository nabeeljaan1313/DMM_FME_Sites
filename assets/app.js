import {mountTcnAdmin} from "./tcn-admin.js";
import {mountSiteAdmin} from "./site-admin.js";
import {createPlanner} from "./planner.js";
import {mountPmrImports} from "./pmr-import.js";
import {parseCSV} from "./csv.js";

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
  exitFullscreen:'<svg viewBox="0 0 24 24"><path d="M3 8h5V3M21 8h-5V3M3 16h5v5M21 16h-5v5"/></svg>',
  route:'<svg viewBox="0 0 24 24"><circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h2a4 4 0 0 0 4-4v-4a4 4 0 0 1 4-4"/></svg>',
  copy:'<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/></svg>',
  refresh:'<svg viewBox="0 0 24 24"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 9a7 7 0 0 1 11.7-2L20 9M4 15l2.2 2a7 7 0 0 0 11.7-2"/></svg>',
  lock:'<svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  edit:'<svg viewBox="0 0 24 24"><path d="m4 16-.8 4 4-.8L18 8.4 14.6 5 4 16Z"/><path d="m13.5 6.2 3.4 3.4"/></svg>'
};

const NAV = [
  {id:"dashboard", label:"Sites", eyebrow:"Site search & overview", icon:ICONS.sites},
  {id:"nearby", label:"Nearby", eyebrow:"Site search", icon:ICONS.nearby},
  {id:"planner", label:"PMR Planner", mobile:"Planner", eyebrow:"Maintenance", icon:ICONS.planner},
  {id:"admin", label:"Admin", eyebrow:"Site management", icon:ICONS.admin}
];

const state = {
  sites: [], directorySites: [], siteMap: new Map(), restrictions: [], restrictionMap: new Map(), loadedAt: null,
  route: "dashboard",
  nearbyMap: null, adminDirectory: null,
  adminToken: sessionStorage.getItem("dmm_admin_token") || "", homeFilter: "",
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
    siteType:indexOfAlias(map,["Site Type","Type"]), status:indexOfAlias(map,["Directory Status"])
  };
  return rows.slice(headerIndex + 1).map((row) => {
    const get = (name) => fields[name] < 0 ? "" : norm(row[fields[name]]);
    const rawLatitude = get("latitude"), rawLongitude = get("longitude");
    const latitude = Number(rawLatitude), longitude = Number(rawLongitude);
    const rawOwner = cleanOwner(get("owner"));
    const isNewInstall = /^ftk$/i.test(rawOwner);
    const site = {
      siteId:get("siteId"), powerOwner:get("powerOwner"), latitude, longitude,
      latitudeInput:rawLatitude, longitudeInput:rawLongitude, sheetOwner:get("owner"),
      archived:get("status").toLowerCase() === "archived",
      owner:isNewInstall ? "" : rawOwner, rawOwner, isNewInstall,
      connectivity:get("connectivity"), siteType:get("siteType")
    };
    site.hasCoords = Boolean(rawLatitude && rawLongitude) && Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180 && (latitude !== 0 || longitude !== 0);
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
  state.directorySites = normalizeMaster(masterCsv);
  state.sites = state.directorySites.filter((site) => !site.archived);
  state.siteMap = new Map();
  state.sites.forEach((site) => {
    const id = site.siteId.toUpperCase();
    if (!state.siteMap.has(id)) state.siteMap.set(id, site);
  });
  const restrictions = normalizeRestrictions(restrictionCsv);
  const allRestrictions = new Map(restrictions.map((item) => [item.siteId.toUpperCase(), item]));
  const archivedIds = new Set(state.directorySites.filter((site) => site.archived).map((site) => site.siteId.toUpperCase()));
  state.restrictions = restrictions.filter((item) => {
    const id = item.siteId.toUpperCase();
    return state.siteMap.has(id) || !archivedIds.has(id);
  });
  state.restrictionMap = new Map(state.restrictions.map((item) => [item.siteId.toUpperCase(), item]));
  state.directorySites.forEach((site) => {
    site.restriction = allRestrictions.get(site.siteId.toUpperCase()) || null;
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
    if (state.route === "planner") planner.updateSites();
    else if (state.route !== "admin" || !silent) renderCurrentView();
    if (!silent) {
      progress.style.width = "100%"; message.textContent = `${state.sites.length.toLocaleString()} sites ready`;
      setTimeout(() => $("loadingScreen").classList.add("hidden"), 260);
    } else if (!background) toast("Live data refreshed");
    state.adminDirectory?.refresh();
    return true;
  } catch (error) {
    console.error(error);
    if (!silent) {
      message.textContent = error.message || "Unable to load site data";
      progress.style.background = "var(--danger)";
      $("loadingScreen").classList.add("hidden");
      toast(message.textContent, "error");
    } else if (!background) toast(error.message || "Refresh failed", "error");
    return false;
  } finally { $("refreshBtn")?.classList.remove("loading"); }
}

function updateSyncState() {
  $("sideSync").textContent = state.loadedAt ? "Live sheet data" : "Connecting to Sheets";
}

function navMarkup(item, mobile = false) {
  return `<button class="nav-link ${state.route === item.id ? "active" : ""}" data-route="${item.id}"${state.route === item.id ? ' aria-current="page"' : ""}>${item.icon}<span>${esc(mobile && item.mobile ? item.mobile : item.label)}</span></button>`;
}

function renderNavigation() {
  for (const [nav, mobile] of [[$("sideNav"), false], [$("mobileNav"), true]]) {
    if (!nav.firstElementChild) {
      nav.innerHTML = NAV.map((item) => navMarkup(item, mobile)).join("");
      nav.addEventListener("click", (event) => {
        const button = event.target.closest("[data-route]");
        if (button) navigate(button.dataset.route);
      });
    }
    nav.querySelectorAll("[data-route]").forEach((button) => {
      const active = button.dataset.route === state.route;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
  }
}

function navigate(route) {
  if (!NAV.some((item) => item.id === route)) route = "dashboard";
  if (location.hash.slice(1) !== route) location.hash = route;
  else setRoute(route);
}

function setRoute(route) {
  if (state.route === "planner" && route !== "planner") planner.stop();
  if (route !== "dashboard") closeMobileDirectorySearch();
  state.route = NAV.some((item) => item.id === route) ? route : "dashboard";
  document.querySelectorAll(".view").forEach((view) => { view.hidden = view.dataset.view !== state.route; });
  const meta = NAV.find((item) => item.id === state.route);
  $("viewHeading").hidden = state.route === "dashboard";
  $("pageTitle").textContent = meta.label;
  $("pageEyebrow").textContent = meta.eyebrow;
  renderNavigation();
  renderCurrentView();
  window.scrollTo({top:0,behavior:"instant"});
}

function renderCurrentView() {
  const renderers = {dashboard:renderDashboard, nearby:renderNearby, planner:planner.render, admin:renderAdmin};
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

function siteById(siteId) {
  return state.siteMap.get(String(siteId).toUpperCase());
}

function restrictionFor(siteId) {
  return state.restrictionMap.get(String(siteId).toUpperCase());
}

function openSiteDetail(siteOrId) {
  const site = typeof siteOrId === "string" ? siteById(siteOrId) : siteOrId;
  if (!site) return;
  if ($("view-dashboard").classList.contains("mobile-directory-search")) $("dashboardSearch").blur();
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

const mobileDirectoryLayout = window.matchMedia("(max-width: 760px)");

function syncMobileDirectoryViewport() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const view = $("view-dashboard");
  view.style.setProperty("--search-viewport-top", `${viewport.offsetTop}px`);
  view.style.setProperty("--search-viewport-height", `${viewport.height}px`);
}

function openMobileDirectorySearch() {
  const view = $("view-dashboard");
  if (!mobileDirectoryLayout.matches || view.hidden || view.classList.contains("mobile-directory-search")) return;
  view.classList.add("mobile-directory-search");
  syncMobileDirectoryViewport();
  window.visualViewport?.addEventListener("resize", syncMobileDirectoryViewport);
  window.visualViewport?.addEventListener("scroll", syncMobileDirectoryViewport);
}

function closeMobileDirectorySearch() {
  const view = $("view-dashboard");
  if (!view.classList.contains("mobile-directory-search")) return;
  $("dashboardSearch").blur();
  view.classList.remove("mobile-directory-search");
  window.visualViewport?.removeEventListener("resize", syncMobileDirectoryViewport);
  window.visualViewport?.removeEventListener("scroll", syncMobileDirectoryViewport);
}

function renderDashboard() {
  const view = $("view-dashboard");
  const previousSearch = $("dashboardSearch");
  const hadSearchFocus = Boolean(previousSearch && previousSearch === document.activeElement);
  if (hadSearchFocus && previousSearch.value !== state.homeQuery) {
    state.homeQuery = previousSearch.value;
    state.homeFilter = "";
    state.homeVisible = HOME_PAGE_SIZE;
  }
  if (view.classList.contains("mobile-directory-search")) {
    updateHomeSearch(true);
    return;
  }
  const fmes = fmeCounts();
  const ftkSites = state.sites.filter((site) => site.isNewInstall).length;
  const unassigned = state.sites.filter((site) => !site.owner && !site.isNewInstall).length;
  view.innerHTML = `
    <section class="home-search-hero">
      <div class="home-search-content">
        <h1>Site directory</h1>
        <p>Find sites by ID, FME or site type.</p>
        <form class="home-search-form" id="homeSearchForm" role="search" aria-label="Site directory">
          <button type="button" class="button home-search-back" id="homeSearchBack" aria-label="Back to site directory">Back</button>
          <div class="search-field">${ICONS.search}<input id="dashboardSearch" type="search" aria-label="Search by Site ID, FME or site type"
            placeholder="Search sites" inputmode="search" enterkeyhint="search" autocomplete="off" value="${esc(state.homeQuery)}"></div>
          <button type="submit" class="button primary">Search</button>
        </form>
      </div>
      <picture class="home-hero-media" aria-hidden="true">
        <img src="assets/field-infrastructure-660.webp" srcset="assets/field-infrastructure-660.webp 660w, assets/field-infrastructure-1000.webp 1000w"
          sizes="(max-width: 700px) 100vw, 46vw" width="660" height="370" alt="" decoding="async" fetchpriority="high">
      </picture>
    </section>
    <section class="home-search-results" id="homeSearchResults" hidden>
      <div class="result-meta"><span id="homeSearchMeta" role="status"></span><button type="button" class="clear-search" id="clearHomeSearch">Clear results</button></div>
      <div class="site-list home-site-grid" id="homeSiteList"></div>
      <div class="load-more" id="homeLoadMore"></div>
    </section>
    <section id="dashboardOverview" class="home-overview">
      <h2>Browse sites</h2>
      <div class="home-filter-grid">
        <button type="button" class="summary-total-card" data-home-filter="__all__"><span>All sites</span><strong>${state.sites.length.toLocaleString()}</strong><small>View directory <span aria-hidden="true">→</span></small></button>
        ${summaryGroupCard("FME assignments",fmes,"fme-directory-card")}
        ${summaryGroupCard("Other sites",[["FTK",ftkSites],["Unassigned",unassigned]])}
      </div>
    </section>`;
  const search = $("dashboardSearch");
  const searchDirectory = () => {
    if (!search.isConnected) return;
    state.homeFilter = "";
    state.homeQuery = search.value;
    state.homeVisible = HOME_PAGE_SIZE;
    updateHomeSearch(true);
  };
  search.addEventListener("input", debounce(searchDirectory, 45));
  search.addEventListener("focus", openMobileDirectorySearch);
  search.addEventListener("click", openMobileDirectorySearch);
  $("homeSearchBack").addEventListener("click", closeMobileDirectorySearch);
  $("homeSearchForm").addEventListener("submit", (event) => {
    event.preventDefault();
    searchDirectory();
  });
  $("clearHomeSearch").addEventListener("click",clearHomeSearch);
  view.querySelectorAll("[data-home-filter]").forEach((button) => button.addEventListener("click",() => {
    state.homeFilter = button.dataset.homeFilter;
    state.homeQuery = state.homeFilter==="__all__" ? "All sites" : state.homeFilter;
    $("dashboardSearch").value = state.homeQuery;
    state.homeVisible=HOME_PAGE_SIZE; updateHomeSearch(true);
    $("dashboardSearch").focus();
  }));
  if (state.homeQuery || state.homeFilter) updateHomeSearch(true);
  if (hadSearchFocus) search.focus({preventScroll:true});
}

function summaryGroupCard(title, items, className = "") {
  return `<section class="summary-group-card ${className}"><h3>${esc(title)}</h3><div>${items.map(([name,count]) =>
    `<button type="button" data-home-filter="${esc(name)}"><span>${esc(name)}</span><strong>${Number(count).toLocaleString()}</strong></button>`).join("")}</div></section>`;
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
  if (recalculate) resultSection.scrollTop = 0;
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

let globalSearchTrigger;
function openGlobalSearch(initial = "") {
  if (!$("searchBackdrop").hidden) return;
  globalSearchTrigger = document.activeElement;
  $("searchBackdrop").hidden = false;
  $("globalSearchBtn").setAttribute("aria-expanded", "true");
  $("globalSearchInput").value = initial;
  updateGlobalResults(initial);
  $("globalSearchInput").focus();
}

function closeGlobalSearch() {
  $("searchBackdrop").hidden = true;
  $("globalSearchBtn").setAttribute("aria-expanded", "false");
  if (globalSearchTrigger?.isConnected) globalSearchTrigger.focus({preventScroll:true});
  globalSearchTrigger = undefined;
}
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

let nearbyLocationRequest;

function getNearbyLocation() {
  if (!navigator.geolocation) return Promise.reject(new Error("Location is not available on this device."));
  if (!nearbyLocationRequest) {
    nearbyLocationRequest = new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        ({coords}) => resolve({latitude:coords.latitude, longitude:coords.longitude}),
        (error) => reject(new Error(error.code === 1 ? "Allow location access in your browser to see your position." :
          "Could not get your current location.")),
        {enableHighAccuracy:true, timeout:12000, maximumAge:15000}
      );
    }).finally(() => { nearbyLocationRequest = undefined; });
  }
  return nearbyLocationRequest;
}

function renderNearby() {
  const view = $("view-nearby");
  if (state.nearbyMap) { state.nearbyMap.remove(); state.nearbyMap = null; }
  view.innerHTML = `<div class="section-intro"><div><h2>Find nearby sites</h2><p>Search around a Site ID, coordinates, Google Maps link or your current location.</p></div></div>
    <div class="split-layout"><section class="panel"><div class="panel-body control-stack">
      <div class="field-group"><label for="nearbyCoordinate">Site ID or coordinates <span class="field-hint">Reference point</span></label><div class="coordinate-input"><input class="text-field" id="nearbyCoordinate" placeholder="PKU006 or 26.4207, 50.0888"><button class="icon-button" id="useLocation" title="Use my current location" aria-label="Use my current location">${ICONS.locate}</button></div></div>
      <div class="field-group"><label>Search radius</label><div class="radius-grid" id="radiusOptions">${[500,1000,2000,3000,5000,10000].map((radius) => `<button class="radius-option ${radius===3000?"active":""}" data-radius="${radius}">${radius<1000?`${radius} m`:`${radius/1000} km`}</button>`).join("")}</div></div>
      <button class="button primary" id="nearbySearch">${ICONS.search} Find nearby sites</button>
      <p class="nearby-location-status" id="nearbyLocationStatus" role="status" hidden></p>
      <div id="nearbySummary">${emptyMarkup("Choose a reference point","Enter a Site ID, paste coordinates, or use your phone location.")}</div>
    </div></section>
    <section class="panel map-panel" id="nearbyMapShell"><div class="map-toolbar"><div><strong>Radius map</strong><span id="nearbyMapMeta">Waiting for a location</span></div><div class="map-toolbar-actions"><button class="button ghost fullscreen-button" data-fullscreen-map="nearbyMapShell" data-map-kind="nearby" title="Open map fullscreen" aria-label="Open nearby map fullscreen">${ICONS.fullscreen}</button><button class="button ghost" id="copyNearby" disabled>${ICONS.copy} Copy list</button></div></div><div class="map-canvas" id="nearbyMap"><div class="map-placeholder"><div>${ICONS.locate}<strong>Set a search center</strong><span>Your radius and nearby sites will appear here.</span></div></div></div></section></div>
    <div class="map-results" id="nearbyResults"></div>`;
  view.querySelectorAll("[data-radius]").forEach((button) => button.addEventListener("click", () => { view.querySelectorAll("[data-radius]").forEach((b) => b.classList.remove("active")); button.classList.add("active"); }));
  $("nearbySearch").addEventListener("click", () => runNearbySearch());
  $("nearbyCoordinate").addEventListener("keydown", (event) => {
    if (event.key === "Enter") runNearbySearch();
  });
  $("useLocation").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const input = $("nearbyCoordinate");
    const previousInput = input.value;
    const activeMap = state.nearbyMap;
    const searchStillCurrent = () => button.isConnected && state.route === "nearby" &&
      state.nearbyMap === activeMap && input.value === previousInput;
    button.disabled = true;
    try {
      const position = await getNearbyLocation();
      if (!searchStillCurrent()) return;
      input.value = `${position.latitude.toFixed(6)}, ${position.longitude.toFixed(6)}`;
      runNearbySearch(position);
    } catch (error) {
      if (searchStillCurrent()) toast(error.message, "error");
    } finally {
      button.disabled = false;
    }
  });
}

function runNearbySearch(currentLocation = null) {
  const raw = norm($("nearbyCoordinate").value);
  const referenceSite = currentLocation ? null : siteById(raw);
  const center = currentLocation || (referenceSite?.hasCoords
    ? {latitude:referenceSite.latitude, longitude:referenceSite.longitude}
    : parseCoordinates(raw));
  if (!center) return toast("Enter a valid Site ID, coordinates or Google Maps link","error");
  const centerLabel = currentLocation ? "Your location" : referenceSite ? `Site ${referenceSite.siteId}` : "Search center";
  const radius = Number(document.querySelector(".radius-option.active")?.dataset.radius || 3000);
  const results = state.sites.filter((site) => site.hasCoords && site.siteId !== referenceSite?.siteId).map((site) => ({...site,distance:haversine(center,site)})).filter((site) => site.distance <= radius).sort((a,b) => a.distance-b.distance);
  $("nearbySummary").innerHTML = `<div class="planner-stats"><div class="compact-stat"><strong>${results.length}</strong><span>Sites found</span></div><div class="compact-stat"><strong>${results.length?formatDistance(results[0].distance):"—"}</strong><span>Nearest</span></div></div>${results.length ? `${fmeLegendMarkup(results)}<div class="attention-list">${results.slice(0,4).map((site) => `<button class="attention-item" data-open-nearby="${esc(site.siteId)}" style="width:100%;text-align:left;cursor:pointer"><span class="fme-dot" style="background:${fmeColor(site)}"></span><span><strong>${esc(site.siteId)} · ${formatDistance(site.distance)}</strong><span>${esc(displayFme(site))}</span></span></button>`).join("")}</div>` : '<div class="warning-box">No sites were found in this radius. Try 5 km or 10 km.</div>'}`;
  $("nearbySummary").querySelectorAll("[data-open-nearby]").forEach((button) => button.addEventListener("click", () => openSiteDetail(button.dataset.openNearby)));
  $("nearbyResults").innerHTML = results.map((site) => `<article class="nearby-row" style="border-left:5px solid ${fmeColor(site)}"><div class="distance">${formatDistance(site.distance)}</div><div><strong class="site-id">${esc(site.siteId)}</strong><small>${esc(displayFme(site))} · ${esc(site.powerOwner || "No power owner")}${site.restriction?" · NO PHOTO":""}</small></div><a class="mini-button" href="${mapsUrl(site)}" target="_blank" rel="noopener">${ICONS.map}</a></article>`).join("");
  $("nearbyMapMeta").textContent = `${results.length} ${results.length === 1 ? "site" : "sites"} near ${centerLabel} · ${formatDistance(radius)}`;
  $("copyNearby").disabled = !results.length;
  $("copyNearby").onclick = () => copyText(results.map((site,i) => `${i+1}. ${site.siteId} — ${formatDistance(site.distance)} — ${displayFme(site)}`).join("\n"),"Nearby list copied");
  const locationStatus = $("nearbyLocationStatus");
  locationStatus.hidden = true;
  const {map, bounds} = drawNearbyMap(center, radius, results, centerLabel, currentLocation);
  if (referenceSite?.hasCoords) showNearbyLocation(map, bounds, center, centerLabel, locationStatus);
}

async function showNearbyLocation(map, bounds, center, centerLabel, locationStatus) {
  let position;
  try {
    position = await getNearbyLocation();
  } catch (error) {
    if (state.route === "nearby" && state.nearbyMap === map) {
      locationStatus.textContent = error.message;
      locationStatus.hidden = false;
    }
    return;
  }
  if (state.route !== "nearby" || state.nearbyMap !== map) return;
  addNearbyLocationMarker(map, position, center, centerLabel);
  map.fitBounds([...bounds, [position.latitude, position.longitude]], {padding:[52,36], maxZoom:16});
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

function drawNearbyMap(center, radius, results, centerLabel, currentLocation) {
  if (state.nearbyMap) state.nearbyMap.remove();
  $("nearbyMap").innerHTML = "";
  state.nearbyMap = baseMap("nearbyMap");
  L.circle([center.latitude,center.longitude],{radius,color:"#4f008c",weight:2,dashArray:"7 7",fillColor:"#4f008c",fillOpacity:.07}).addTo(state.nearbyMap);
  if (currentLocation) {
    addNearbyLocationMarker(state.nearbyMap, currentLocation);
  } else {
    L.circleMarker([center.latitude,center.longitude],{radius:9,color:"#fff",weight:3,fillColor:"#4f008c",fillOpacity:1}).addTo(state.nearbyMap).bindPopup(`<b>${esc(centerLabel)}</b><br>Reference point`).bindTooltip(esc(centerLabel),{permanent:true,direction:"bottom",offset:[0,10],className:"origin-map-label"});
  }
  const bounds = [[center.latitude,center.longitude]];
  results.forEach((site) => {
    const color = fmeColor(site);
    L.circleMarker([site.latitude,site.longitude],{radius:8,color:site.restriction?"#d20a2e":"#fff",weight:3,fillColor:color,fillOpacity:1}).addTo(state.nearbyMap).bindPopup(`<b>${esc(site.siteId)}</b><br>${esc(displayFme(site))}<br>${formatDistance(site.distance)}${site.restriction?"<br><b>No photography</b>":""}`).bindTooltip(esc(site.siteId),{permanent:true,direction:"top",offset:[0,-8],className:"site-map-label"});
    bounds.push([site.latitude,site.longitude]);
  });
  state.nearbyMap.fitBounds(bounds,{padding:[28,28],maxZoom:16});
  return {map:state.nearbyMap, bounds};
}

function addNearbyLocationMarker(map, position, center, centerLabel) {
  const icon = L.divIcon({
    className:"planner-user-icon nearby-user-icon", html:"<span></span>",
    iconSize:[22,22], iconAnchor:[11,11]
  });
  const distance = center ? `<br>${formatDistance(haversine(position, center))} from ${esc(centerLabel)}` : "";
  L.marker([position.latitude, position.longitude], {icon, title:"Your location", zIndexOffset:1000})
    .bindPopup(`<strong>Your location</strong>${distance}`)
    .bindTooltip("Your location", {permanent:true, direction:"top", offset:[0,-12], className:"user-map-label nearby-user-label"})
    .addTo(map);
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
  state.adminDirectory = null;
  $("view-admin").innerHTML=`<section class="panel admin-gate"><span class="gate-mark">${ICONS.lock}</span><h2>Administrator access</h2><p>Use the password stored securely in Google Apps Script Properties. It is never included in the Cloudflare site.</p><form class="form-stack" id="adminLogin"><div class="field-group"><label>Admin password</label><input class="text-field" id="adminPassword" type="password" autocomplete="current-password" required></div><button class="button primary" type="submit">${ICONS.lock} Unlock dashboard</button></form></section>`;
  $("adminLogin").addEventListener("submit",async(event)=>{event.preventDefault();const button=event.submitter;button.disabled=true;try{const data=await apiPost("auth",{password:$("adminPassword").value});state.adminToken=data.token;sessionStorage.setItem("dmm_admin_token",state.adminToken);toast("Admin dashboard unlocked");renderAdminWorkspace();}catch(error){toast(error.message,"error");}finally{button.disabled=false;}});
}

function renderAdminWorkspace() {
  const view = $("view-admin");
  view.innerHTML = `<div class="section-intro"><div><h2>Manage sites</h2><p>Update the field directory, coordinates and photography rules.</p></div><div class="section-actions"><button class="button" id="adminRefresh">${ICONS.refresh} Refresh</button><button class="button danger" id="adminLogout">Lock</button></div></div>
    <details class="panel pmr-admin"><summary>Monthly PMR uploads</summary><div class="panel-body" id="pmrImports"></div></details>
    <details class="panel pmr-admin" id="tcnProfiles"><summary>TCN message profiles</summary><div class="panel-body"></div></details>
    <div id="directoryAdmin"></div>`;
  const getToken = () => state.adminToken;
  const adminRequest = (action, payload) => apiPost(action, {...payload, token:getToken()});
  mountPmrImports($("pmrImports"), {endpoint:CONFIG.ADMIN_API_URL, esc, apiPost, getToken, onAuthError:handleAdminError});
  mountTcnAdmin($("tcnProfiles"), {request:adminRequest, esc, onError:handleAdminError});
  state.adminDirectory = mountSiteAdmin($("directoryAdmin"), {
    esc, icons:ICONS, key, toast, onError:handleAdminError,
    getSites:() => state.directorySites,
    reloadSites:() => loadData({silent:true, background:true}),
    request:adminRequest
  });
  $("adminLogout").addEventListener("click", () => {
    state.adminToken = "";
    sessionStorage.removeItem("dmm_admin_token");
    renderAdminGate();
  });
  $("adminRefresh").addEventListener("click", () => loadData({silent:true}));
}
function handleAdminError(error) { if(/token|session|unauthorized/i.test(error.message)){state.adminToken="";sessionStorage.removeItem("dmm_admin_token");renderAdminGate();}toast(error.message,"error"); }

function refreshVisibleMaps(mapKind = "") {
  const maps = mapKind === "nearby" ? [state.nearbyMap] : mapKind === "planner" ? [planner.map()] : [state.nearbyMap,planner.map()];
  setTimeout(() => maps.forEach((map) => map?.invalidateSize()),160);
}

async function toggleMapFullscreen(button) {
  const shell = $(button.dataset.fullscreenMap);
  if (!shell) return;
  try {
    if (document.fullscreenElement === shell) await document.exitFullscreen();
    else if (shell.classList.contains("map-expanded")) shell.classList.remove("map-expanded");
    else if (shell.requestFullscreen) await shell.requestFullscreen();
    else shell.classList.add("map-expanded");
  } catch {
    if (document.fullscreenElement !== shell) shell.classList.add("map-expanded");
  }
  syncMapFullscreenControls();
}

function syncMapFullscreenControls() {
  document.querySelectorAll("[data-fullscreen-map]").forEach((button) => {
    const shell=$(button.dataset.fullscreenMap);
    const expanded=document.fullscreenElement===shell || shell?.classList.contains("map-expanded");
    button.classList.toggle("active",expanded);
    button.setAttribute("aria-pressed", String(expanded));
    button.title=expanded?"Exit fullscreen":"Open map fullscreen";
    button.setAttribute("aria-label",expanded?"Exit map fullscreen":"Open map fullscreen");
  });
  refreshVisibleMaps();
}

function initGlobalEvents() {
  mobileDirectoryLayout.addEventListener("change", ({matches}) => {
    if (!matches) closeMobileDirectorySearch();
  });
  $("globalSearchBtn")?.addEventListener("click",()=>openGlobalSearch());
  $("closeSearchBtn").addEventListener("click",closeGlobalSearch);
  $("searchBackdrop").addEventListener("click",(event)=>{if(event.target===$("searchBackdrop"))closeGlobalSearch();});
  $("searchBackdrop").addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const controls = [...$("searchBackdrop").querySelectorAll("input, button")];
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  });
  $("globalSearchInput").addEventListener("input",debounce((event)=>updateGlobalResults(event.target.value),80));
  $("drawerBackdrop").addEventListener("click",closeDrawer);
  $("refreshBtn")?.addEventListener("click",()=>loadData({silent:true}));
  document.addEventListener("click",(event)=>{const button=event.target.closest("[data-fullscreen-map]");if(button)toggleMapFullscreen(button);});
  document.addEventListener("fullscreenchange",syncMapFullscreenControls);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!$("searchBackdrop").hidden) closeGlobalSearch();
      else if ($("detailDrawer").classList.contains("open")) closeDrawer();
      else {
        const expandedMap = document.querySelector(".map-expanded [data-fullscreen-map]");
        if (expandedMap) toggleMapFullscreen(expandedMap);
        else closeMobileDirectorySearch();
      }
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      openGlobalSearch();
    }
  });
  window.addEventListener("hashchange",()=>setRoute(location.hash.slice(1)));
}

async function init() {
  initGlobalEvents(); setRoute(location.hash.slice(1)||"dashboard");
  if (restoreSheetCache()) {
    updateSyncState();
    if (state.route === "planner") planner.updateSites();
    else renderCurrentView(); $("loadingScreen").classList.add("hidden");
    loadData({silent:true,background:true});
  } else await loadData();
}
const planner = createPlanner({
  view: $("view-planner"), icons: ICONS, endpoint: CONFIG.ADMIN_API_URL,
  esc, norm, key, siteById, restrictionFor, baseMap, haversine, formatDistance, mapsUrl, copyText, toast
});

init();
