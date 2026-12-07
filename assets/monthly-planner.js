import {changeValidity, currentPmrMonth, monthLabel, PMR_CATEGORIES, pmrCategoriesFor, pmrSiteId, pmrTypeLabel} from "./pmr-data.js";
import {fetchPmr} from "./pmr-import.js";

const PROGRESS_KEY = "dmm_pmr_progress_v1";
const fmeKey = (name) => name.toLowerCase();
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;

function localProgress(month, fme) {
  const key = `${PROGRESS_KEY}:${month}:${fme}`;
  try {
    const {added, completion} = JSON.parse(localStorage.getItem(key) || "{}");
    return {key, added:added || [], completion:completion || {}};
  } catch {
    return {key, added:[], completion:{}};
  }
}

function assignmentsFor(data, fme, progress) {
  const rows = new Map(data.assignments.filter((row) => fmeKey(row.fme) === fme).map((row) => [row.siteId, row]));
  for (const row of progress.added) {
    if (!rows.has(row.siteId)) rows.set(row.siteId, row);
  }
  return [...rows.values()].map((row) => ({...row, complete:progress.completion[row.siteId] ?? row.complete}));
}

function optionList(options, selected) {
  return options.map(([value, label]) => `<option value="${value}"${value === selected ? " selected" : ""}>${label}</option>`).join("");
}

export function createMonthlyPlanner({endpoint, esc, icons, siteById, restrictionFor, renderPlan, copyText, toast}) {
  let root;
  let list;
  let data;
  let request;
  let ticker;
  let currentMonth = currentPmrMonth();
  let month = currentMonth;
  let fme = "";
  let category = "";
  let perDay = 3;

  function stop() {
    request?.abort();
    clearInterval(ticker);
    root = undefined;
    list = undefined;
  }

  function mount(container, siteList) {
    stop();
    root = container;
    list = siteList;
    const active = currentPmrMonth();
    if (month === currentMonth) month = active;
    currentMonth = active;
    root.innerHTML = `
      <div class="pmr-control-grid">
        <label class="field-group">Month <select class="select-field" name="month"></select></label>
        <label class="field-group">FME <select class="select-field" name="fme" disabled></select></label>
        <button type="button" class="button" data-pmr-refresh>${icons.refresh} Refresh</button>
      </div>
      <p class="pmr-status" role="status"></p>
      <div class="pmr-assignment-tools" hidden>
        <div class="pmr-control-grid">
          <label class="field-group">Category <select class="select-field" name="category">
            <option value="">All categories</option>${optionList(Object.entries(PMR_CATEGORIES), category)}
          </select></label>
          <label class="field-group">Sites per day <select class="select-field" name="perDay">${optionList([2,3,4,5].map((n) => [n,n]), perDay)}</select></label>
        </div>
        <form class="pmr-add-form">
          <label class="field-group">Site ID <input class="text-field" name="site" placeholder="e.g. PKU006" required maxlength="40" autocomplete="off" autocapitalize="characters"></label>
          <label class="field-group">Site category <select class="select-field" name="addCategory">${optionList(Object.entries(PMR_CATEGORIES), "mdu")}</select></label>
          <button type="submit" class="button primary">Add site</button>
        </form>
        <p class="pmr-device-note">Added and completed sites are saved in this browser.</p>
      </div>`;

    field("month").addEventListener("change", (event) => {
      month = event.target.value;
      load();
    });
    field("fme").addEventListener("change", (event) => {
      fme = event.target.value;
      paint();
    });
    field("category").addEventListener("change", (event) => {
      category = event.target.value;
      paint();
    });
    field("perDay").addEventListener("change", (event) => {
      perDay = Number(event.target.value);
      paint();
    });
    root.querySelector("[data-pmr-refresh]").addEventListener("click", load);
    root.querySelector("form").addEventListener("submit", addSite);
    list.addEventListener("click", handleListAction);
    list.addEventListener("toggle", (event) => {
      if (event.target.matches(".pmr-completed")) completedOpen = event.target.open;
    }, true);

    load();
    ticker = setInterval(() => {
      const activeMonth = currentPmrMonth();
      if (activeMonth !== currentMonth) {
        if (month === currentMonth) month = activeMonth;
        currentMonth = activeMonth;
        load();
      } else if (data) {
        list.querySelectorAll("[data-change-start]").forEach((badge) => {
          const {status} = changeValidity({start:Number(badge.dataset.changeStart), end:Number(badge.dataset.changeEnd)});
          badge.textContent = status;
          badge.dataset.validity = status;
        });
      }
    }, 30000);
  }

  let completedOpen = false;
  function field(name) {
    return root.querySelector(`[name="${name}"]`);
  }

  function status(message, error = false) {
    const element = root.querySelector(".pmr-status");
    element.textContent = message;
    element.classList.toggle("pmr-error", error);
  }

  function showMonths(months) {
    const available = [...new Set([currentMonth, month, ...months.filter((value) => monthPattern.test(value))])].sort().reverse();
    field("month").innerHTML = optionList(available.map((value) => [value, esc(monthLabel(value))]), month);
  }

  async function load() {
    request?.abort();
    request = new AbortController();
    const {signal} = request;
    const selected = month;
    data = null;
    paint();
    showMonths([]);
    field("month").disabled = true;
    status("Loading monthly PMR…");
    try {
      const [available, result] = await Promise.all([
        fetchPmr(endpoint, "pmrMonths", "", signal),
        fetchPmr(endpoint, "pmrMonth", selected, signal)
      ]);
      if (signal.aborted) return;
      showMonths(available);
      data = result;
      paint();
    } catch (error) {
      if (!signal.aborted) status(error.message, true);
    } finally {
      if (!signal.aborted) field("month").disabled = false;
    }
  }

  function paint() {
    const select = field("fme");
    const tools = root.querySelector(".pmr-assignment-tools");
    const names = new Map(data?.assignments.map((row) => [fmeKey(row.fme), row.fme]));
    const hasFme = names.has(fme);
    select.innerHTML = '<option value="">Select your name</option>' + optionList(
      [...names].sort((a,b) => a[1].localeCompare(b[1])).map(([value, label]) => [esc(value), esc(label)]), esc(hasFme ? fme : "")
    );
    select.disabled = !names.size;
    tools.hidden = !hasFme;
    list.hidden = !hasFme;

    if (!hasFme) {
      list.replaceChildren();
      renderPlan([], perDay, "monthly");
      if (data) status(names.size ? "Select your name to see your assigned sites." : "No PMR assignments have been published for this month.");
      return;
    }

    const progress = localProgress(month, fme);
    const rows = assignmentsFor(data, fme, progress);
    const pending = rows.filter((row) => !row.complete);
    const visible = (row) => !category || pmrCategoriesFor(row).includes(category);
    const pendingVisible = pending.filter(visible);
    const complete = rows.filter((row) => row.complete && visible(row));
    status(`${pending.length} remaining · ${rows.length - pending.length} completed`);
    const changesBySite = new Map();
    if (month === currentPmrMonth()) {
      for (const change of data.changes || []) {
        const stack = changesBySite.get(change.siteId) ?? [];
        stack.push(change);
        changesBySite.set(change.siteId, stack);
      }
    }
    list.innerHTML = `
      <div class="pmr-list-heading"><h3>Remaining sites</h3><span>${pendingVisible.length}</span></div>
      ${pendingVisible.length ? `<ul class="pmr-sites">${pendingVisible.map((row) => siteRow(row, changesBySite.get(row.siteId))).join("")}</ul>`
        : '<p class="pmr-empty">No remaining sites in this view.</p>'}
      ${complete.length ? `<details class="pmr-completed"${completedOpen ? " open" : ""}><summary>Completed sites (${complete.length})</summary>
        <ul class="pmr-sites">${complete.map((row) => siteRow(row, changesBySite.get(row.siteId))).join("")}</ul></details>` : ""}`;
    renderPlan(pendingVisible.map((row) => ({...row, category:category || pmrCategoriesFor(row)[0], woType:pmrTypeLabel(row)})), perDay, "monthly");
  }

  function siteRow(row, changes = []) {
    const id = esc(row.siteId);
    const restriction = restrictionFor(row.siteId);
    const site = siteById(row.siteId);
    return `<li class="pmr-site">
      <div class="pmr-site-head">
        <div><strong class="pmr-site-id">${id}</strong><div class="pmr-tags">
          <span class="pmr-tag" data-category="${pmrCategoriesFor(row)[0]}">${esc(pmrTypeLabel(row))}</span>
          ${restriction ? '<span class="pmr-tag pmr-no-photo">No photography</span>' : ""}
          ${site?.hasCoords ? "" : '<span class="pmr-tag">No coordinates</span>'}
        </div></div>
        <button type="button" class="button" data-progress="${id}" data-complete="${!row.complete}" aria-label="${row.complete ? "Restore" : "Complete"} ${id}">${row.complete ? "Restore" : "Complete"}</button>
      </div>
      ${restriction?.reason ? `<p class="pmr-restriction">${esc(restriction.reason)}</p>` : ""}
      ${changes.map(changeRow).join("") || (month === currentPmrMonth() ? '<p class="pmr-no-change">No approved Change ID</p>' : "")}
    </li>`;
  }

  function changeRow(change) {
    const {status, range} = changeValidity(change);
    return `<div class="pmr-change">
      <div><span class="pmr-change-label">Change ID</span><strong>${esc(change.changeId)}</strong></div>
      <button type="button" class="button" data-copy-change="${esc(change.changeId)}">Copy ID</button>
      <p><span data-validity="${status}" data-change-start="${Number(change.start)}" data-change-end="${Number(change.end)}">${status}</span> ${esc(range)}</p>
    </div>`;
  }

  function saveProgress(progress) {
    try {
      localStorage.setItem(progress.key, JSON.stringify({added:progress.added, completion:progress.completion}));
      return true;
    } catch {
      toast("This browser could not save PMR progress.", "error");
      return false;
    }
  }

  function addSite(event) {
    event.preventDefault();
    const input = field("site");
    const siteId = pmrSiteId(input.value);
    if (!siteById(siteId)) {
      toast("Enter a Site ID from the MASTER directory.", "error");
      input.focus();
      return;
    }
    const progress = localProgress(month, fme);
    if (assignmentsFor(data, fme, progress).some((row) => row.siteId === siteId)) {
      toast("This site is already assigned. Check Completed sites if needed.", "error");
      return;
    }
    progress.added.push({siteId, category:field("addCategory").value, complete:false});
    if (!saveProgress(progress)) return;
    input.value = "";
    category = "";
    field("category").value = "";
    paint();
    toast(`${siteId} added`);
  }

  function handleListAction(event) {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.copyChange) {
      copyText(button.dataset.copyChange, "Change ID copied");
      return;
    }
    const siteId = button.dataset.progress;
    if (!siteId) return;
    const progress = localProgress(month, fme);
    const complete = button.dataset.complete === "true";
    progress.completion[siteId] = complete;
    if (!saveProgress(progress)) return;
    if (complete) completedOpen = true;
    paint();
    list.querySelector(`[data-progress="${CSS.escape(siteId)}"]`)?.focus({preventScroll:true});
    toast(`${siteId} ${complete ? "completed" : "restored"}`);
  }

  return {mount, stop, refreshSites:() => { if (root && data) paint(); }};
}
