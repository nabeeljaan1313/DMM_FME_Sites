import {changeValidity, monthLabel, pmrSiteId} from "./pmr-data.js";

const entryDelayMinutes = 5;
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone:"Asia/Riyadh", day:"2-digit", month:"short", year:"numeric"
});
const timeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone:"Asia/Riyadh", hour:"2-digit", minute:"2-digit", hour12:true
});

export function getTcnEntry(now = Date.now()) {
  const timestamp = now + entryDelayMinutes * 60000;
  const date = dateFormat.formatToParts(timestamp)
    .filter((part) => part.type !== "literal").map((part) => part.value).join("-");
  return {timestamp, date, time:timeFormat.format(timestamp).replace(/\s+/g, " ").toUpperCase()};
}

export function formatTcnMessage(profile, siteId, changeId, entry) {
  return [
    `Site ID : ${siteId}`,
    `Team Name : ${profile.team}`,
    `WhatsApp Contact : ${profile.whatsapp}`,
    `Mobile Number : ${profile.mobile}`,
    `Company : ${profile.company}`,
    `Operator : ${profile.operator}`,
    `TCN Number : ${changeId}`,
    "Activity : PMR",
    "Activity Details :TE_PMR",
    `Access Date : ${entry.date}`,
    `Access Time  :${entry.time}`
  ].join("\n");
}

async function fetchTcnProfile(endpoint, month, fme, signal) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams({action:"tcnProfile", month, fme}).toString();
  const response = await fetch(url, {cache:"no-store", signal});
  if (!response.ok) throw new Error("Could not load the FME’s message profile.");
  const result = await response.json();
  if (!result.ok) throw new Error(result.error || "Could not load the FME’s message profile.");
  if (!Object.hasOwn(result.data || {}, "profile")) throw new Error("Update the Apps Script gateway to load Admin-managed FME profiles.");
  return result.data.profile;
}

export function createTcnView({endpoint, esc, siteById, copyText, toast}) {
  let root;
  let context;
  let grouped;
  let missingOwners;
  let profile = null;
  let profileMessage = "";
  let request;
  let search = "";
  let tab = "approved";

  function stop() {
    request?.abort();
    root = undefined;
  }

  function mount(container, next) {
    stop();
    if (next.month !== context?.month || next.fme !== context?.fme) {
      tab = "approved";
      search = "";
    }
    context = next;
    root = container;
    profile = null;
    profileMessage = "";
    if (!next.approvedSites) {
      root.innerHTML = '<p class="tcn-empty">TCN approval data is unavailable for this month.</p>';
      return;
    }

    const sites = [...new Set(next.rows.map((row) => row.siteId))].sort((a,b) => a.localeCompare(b));
    grouped = {approved:[], missing:[], tawalMissing:[]};
    missingOwners = new Map();
    for (const siteId of sites) {
      if (next.approvedSites.has(pmrSiteId(siteId))) {
        grouped.approved.push(siteId);
        continue;
      }
      // MASTER uses TAWAL on its own and variants such as TAWAL-NHP.
      const owner = siteById(siteId)?.powerOwner?.trim() || "";
      const tawal = /^tawal(?:$|[\s_\/–—-])/i.test(owner);
      missingOwners.set(siteId, {owner, tawal});
      (tawal ? grouped.tawalMissing : grouped.missing).push(siteId);
    }
    grouped.missing = [...grouped.tawalMissing, ...grouped.missing];
    const tabs = [["approved", "Approved"], ["missing", "Not approved"]];
    root.innerHTML = `
      <div class="tcn-toolbar">
        <label class="field-group">Search Site ID
          <input type="search" class="text-field" data-tcn-search autocomplete="off" autocapitalize="characters" value="${esc(search)}">
        </label>
      </div>
      <div class="pmr-queue-tabs tcn-tabs" role="tablist" aria-label="TCN approval">
        ${tabs.map(([name, label]) => `<button type="button" role="tab" id="tcn-tab-${name}" data-tcn-tab="${name}"
          aria-controls="tcn-results" aria-selected="${name === tab}" tabindex="${name === tab ? 0 : -1}">
          <span>${label}</span><strong>${grouped[name].length}</strong></button>`).join("")}
      </div>
      <section id="tcn-results" role="tabpanel" aria-labelledby="tcn-tab-${tab}"></section>`;

    root.querySelector("[data-tcn-search]").addEventListener("input", (event) => {
      search = event.target.value;
      paintResults();
    });
    root.querySelectorAll("[data-tcn-tab]").forEach((button) => {
      button.addEventListener("click", () => selectTab(button.dataset.tcnTab));
      button.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const nextTab = event.key === "Home" ? "approved" : event.key === "End" ? "missing" :
          tab === "approved" ? "missing" : "approved";
        selectTab(nextTab);
        root.querySelector(`[data-tcn-tab="${nextTab}"]`).focus();
      });
    });
    root.querySelector("#tcn-results").addEventListener("click", handleResultAction);
    if (next.activeMonth && grouped.approved.length) loadProfile();
    else paintResults();
  }

  async function loadProfile() {
    request = new AbortController();
    const {signal} = request;
    profileMessage = "Loading FME message details…";
    paintResults();
    try {
      const loaded = await fetchTcnProfile(endpoint, context.month, context.fme, signal);
      if (signal.aborted) return;
      profile = loaded;
      profileMessage = profile ? "" : "Ask Admin to set up this FME’s message details.";
    } catch (error) {
      if (signal.aborted) return;
      profileMessage = error.message;
    }
    if (tab === "approved") paintResults();
  }

  function selectTab(next) {
    tab = next;
    root.querySelectorAll("[data-tcn-tab]").forEach((button) => {
      const selected = button.dataset.tcnTab === tab;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    root.querySelector("#tcn-results").setAttribute("aria-labelledby", `tcn-tab-${tab}`);
    paintResults();
  }

  function paintResults() {
    const results = root.querySelector("#tcn-results");
    const term = pmrSiteId(search);
    const matches = grouped[tab].filter((siteId) => pmrSiteId(siteId).includes(term));
    const rowLabel = matches.length === 1 ? "site" : "sites";
    const count = search ? `${matches.length} matching ${rowLabel}` : `${matches.length} ${rowLabel}`;
    const tawalCount = grouped.tawalMissing.length;
    const copyLabel = tawalCount === 1 ? "Copy TAWAL site" : `Copy ${tawalCount} TAWAL sites`;
    const copyList = tab === "missing" && tawalCount
      ? `<button type="button" class="button" data-tcn-copy-list>${copyLabel}</button>` : "";
    results.innerHTML = `
      <div class="tcn-list-heading">
        <p class="tcn-match-count" role="status">${count}</p>
        ${copyList}
      </div>
      ${tab === "approved" && profileMessage ? `<p class="tcn-note" role="status">${esc(profileMessage)}</p>` : ""}
      ${matches.length ? `<ul class="tcn-sites${tab === "missing" ? " tcn-sites-missing" : ""}">${matches.map(siteRow).join("")}</ul>`
        : '<p class="tcn-empty">No sites in this view.</p>'}`;
    refreshTime();
  }

  function siteRow(siteId) {
    if (tab === "missing") {
      const {owner, tawal} = missingOwners.get(siteId);
      return `<li class="tcn-site${tawal ? " tcn-site-tawal" : ""}">
        <strong class="pmr-site-id">${esc(siteId)}</strong>
        <span class="tcn-power-owner">Power owner: ${esc(owner || "Not recorded")}</span>
      </li>`;
    }
    const changes = context.changesBySite.get(pmrSiteId(siteId)) || [];
    return `<li class="tcn-site"><strong class="pmr-site-id">${esc(siteId)}</strong>
      ${changes.map((change) => changeRow(siteId, change)).join("")}
    </li>`;
  }

  function changeRow(siteId, change) {
    const {status, range} = changeValidity(change);
    return `<div class="tcn-record">
      <div class="tcn-record-title"><strong>${esc(change.changeId)}</strong><span data-tcn-validity data-validity="${status}">${status}</span></div>
      <p class="tcn-validity-window">${esc(range)}</p>
      <div class="tcn-record-actions">
        <button type="button" class="button primary tcn-copy-message" data-tcn-copy="${esc(change.changeId)}" data-tcn-site="${esc(siteId)}"
          data-start="${Number(change.start)}" data-end="${Number(change.end)}" disabled>Copy message</button>
      </div>
    </div>`;
  }

  function refreshTime(now = Date.now()) {
    if (!root) return;
    const entry = getTcnEntry(now);
    root.querySelectorAll("[data-tcn-copy]").forEach((button) => {
      const start = Number(button.dataset.start);
      const end = Number(button.dataset.end);
      const record = button.closest(".tcn-record");
      const badge = record.querySelector("[data-tcn-validity]");
      const validity = now < start ? "Upcoming" : now > end ? "Expired" : "Valid now";
      badge.textContent = validity;
      badge.dataset.validity = validity;
      const entryValid = entry.timestamp >= start && entry.timestamp <= end;
      button.disabled = !profile || !entryValid;
      button.title = !entryValid ? "The entry time falls outside this TCN’s validity" :
        !profile ? "FME message details are required" : "";
    });
  }

  function handleResultAction(event) {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    if (button.hasAttribute("data-tcn-copy-list")) {
      const sites = grouped.tawalMissing;
      if (!sites.length) return;
      const message = [
        `TAWAL sites without approved TCN | ${monthLabel(context.month)} | ${context.fme}`,
        "", "Please arrange TCN approval for the following sites:", ...sites
      ].join("\n");
      return copyText(message, sites.length === 1 ? "TAWAL site copied" : `${sites.length} TAWAL sites copied`);
    }
    if (!button.dataset.tcnCopy) return;
    const now = Date.now();
    refreshTime(now);
    if (button.disabled) return toast("Check the access time and FME message details.", "error");
    const entry = getTcnEntry(now);
    copyText(formatTcnMessage(profile, button.dataset.tcnSite, button.dataset.tcnCopy, entry), "TCN message copied");
  }

  return {mount, stop, refreshTime};
}
