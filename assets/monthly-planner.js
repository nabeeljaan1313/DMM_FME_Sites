import {changeValidity, currentPmrMonth, monthLabel, PMR_CATEGORIES, pmrCategoriesFor, pmrSiteId, pmrTypeLabel} from "./pmr-data.js";
import {fetchPmr} from "./pmr-import.js";
import {createTcnView} from "./tcn-view.js";

const PROGRESS_KEY = "dmm_pmr_progress_v1";
const fmeKey = (name) => name.toLowerCase();
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;

function localProgress(month, fme) {
  const key = `${PROGRESS_KEY}:${month}:${fme}`;
  try {
    const {added, completion, deleted} = JSON.parse(localStorage.getItem(key) || "{}");
    return {key, added:added || [], completion:completion || {}, deleted:new Set(deleted || [])};
  } catch {
    return {key, added:[], completion:{}, deleted:new Set()};
  }
}

function assignmentsFor(data, fme, progress) {
  const rows = new Map(data.assignments.filter((row) => fmeKey(row.fme) === fme).map((row) => [row.siteId, row]));
  for (const row of progress.added) {
    if (!rows.has(row.siteId)) rows.set(row.siteId, row);
  }
  return [...rows.values()].filter((row) => !progress.deleted.has(row.siteId))
    .map((row) => ({...row, complete:progress.completion[row.siteId] ?? row.complete}));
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
  const expanded = new Set();
  const tcn = createTcnView({endpoint, esc, siteById, copyText, toast});
  let tcnMode = false;
  let queue;
  let pendingDelete;

  function stop() {
    request?.abort();
    clearInterval(ticker);
    root = undefined;
    list = undefined;
    queue = undefined;
    pendingDelete = undefined;
    expanded.clear();
    tcn.stop();
  }

  function mount(container, siteList, {showTcn = false} = {}) {
    stop();
    root = container;
    list = siteList;
    tcnMode = showTcn;
    const active = currentPmrMonth();
    if (month === currentMonth) month = active;
    currentMonth = active;
    root.innerHTML = `
      <div class="pmr-control-grid pmr-filter-fields">
        <label class="field-group">Month <select class="select-field" name="month"></select></label>
        <label class="field-group">FME <select class="select-field" name="fme" disabled></select></label>
        <button type="button" class="button" data-pmr-refresh aria-label="Refresh monthly assignments" title="Refresh monthly assignments">${icons.refresh} <span>Refresh</span></button>
      </div>
      <p class="pmr-status" role="status"></p>
      ${tcnMode ? "" : `<div class="pmr-assignment-tools" hidden>
        <div class="pmr-control-grid">
          <label class="field-group">Category <select class="select-field" name="category">
            <option value="">All categories</option>${optionList(Object.entries(PMR_CATEGORIES), category)}
          </select></label>
          <label class="field-group">Sites per day <select class="select-field" name="perDay">${optionList([2,3,4,5].map((n) => [n,n]), perDay)}</select></label>
        </div>
        <details class="pmr-add-toggle">
          <summary>Add a site</summary>
          <form class="pmr-add-form">
            <label class="field-group">Site ID <input class="text-field" name="site" required maxlength="100" autocomplete="off" autocapitalize="characters"></label>
            <label class="field-group">Category <select class="select-field" name="addCategory">${optionList(Object.entries(PMR_CATEGORIES), "mdu")}</select></label>
            <button type="submit" class="button primary">Add site</button>
          </form>
        </details>
        <p class="pmr-device-note">Your changes to this plan are saved on this device.</p>
      </div>
      <dialog class="directory-dialog pmr-delete-dialog" aria-labelledby="pmrDeleteTitle">
        <form method="dialog">
          <h3 id="pmrDeleteTitle">Delete <span data-pmr-delete-id></span>?</h3>
          <p>This removes the site from your plan for this month on this device.</p>
          <div class="directory-actions">
            <button type="submit" class="button" value="cancel" autofocus>Cancel</button>
            <button type="submit" class="button danger" value="delete">Delete site</button>
          </div>
        </form>
      </dialog>`}`;

    field("month").addEventListener("change", (event) => {
      month = event.target.value;
      expanded.clear();
      load();
    });
    field("fme").addEventListener("change", (event) => {
      fme = event.target.value;
      expanded.clear();
      paint();
    });
    root.querySelector("[data-pmr-refresh]").addEventListener("click", load);
    if (!tcnMode) {
      field("category").addEventListener("change", (event) => {
        category = event.target.value;
        paint();
      });
      field("perDay").addEventListener("change", (event) => {
        perDay = Number(event.target.value);
        paint();
      });
      root.querySelector(".pmr-add-form").addEventListener("submit", addSite);
      const dialog = root.querySelector("dialog");
      dialog.addEventListener("close", () => {
        if (dialog.returnValue === "delete" && pendingDelete) deleteSite(pendingDelete);
        pendingDelete = undefined;
      });
      list.addEventListener("click", handleListAction);
      list.addEventListener("toggle", (event) => {
        const section = event.target;
        if (!list.contains(section) || !section.matches("[data-pmr-group]")) return;
        if (section.open) {
          expanded.add(section.dataset.pmrGroup);
          if (!section.querySelector("[data-queue-body]").firstElementChild) renderQueueSection(section);
        } else {
          expanded.delete(section.dataset.pmrGroup);
          section.querySelector("[data-queue-body]").replaceChildren();
        }
      }, true);
    }

    load();
    ticker = setInterval(() => {
      const activeMonth = currentPmrMonth();
      if (activeMonth !== currentMonth) {
        if (month === currentMonth) month = activeMonth;
        currentMonth = activeMonth;
        expanded.clear();
        load();
      } else if (data && tcnMode) {
        tcn.refreshTime();
      } else if (data) {
        list.querySelectorAll("[data-change-start]").forEach((badge) => {
          const {status} = changeValidity({start:Number(badge.dataset.changeStart), end:Number(badge.dataset.changeEnd)});
          badge.textContent = status;
          badge.dataset.validity = status;
        });
      }
    }, 30000);
  }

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

  function paint({keepMapView = false} = {}) {
    const select = field("fme");
    const tools = root.querySelector(".pmr-assignment-tools");
    const names = new Map(data?.assignments.map((row) => [fmeKey(row.fme), row.fme]));
    const hasFme = names.has(fme);
    select.innerHTML = '<option value="">Select your name</option>' + optionList(
      [...names].sort((a,b) => a[1].localeCompare(b[1])).map(([value, label]) => [esc(value), esc(label)]), esc(hasFme ? fme : "")
    );
    select.disabled = !names.size;
    if (tools) tools.hidden = !hasFme;
    list.hidden = !hasFme;

    if (!hasFme) {
      queue = undefined;
      list.replaceChildren();
      if (tcnMode) tcn.stop();
      else renderPlan([], perDay, "monthly");
      if (data) status(names.size ? "Select your name to see your assigned sites." : "No PMR assignments have been published for this month.");
      return;
    }

    const progress = localProgress(month, fme);
    const rows = assignmentsFor(data, fme, progress);
    status("");
    const visible = (row) => !category || pmrCategoriesFor(row).includes(category);
    const shown = rows.filter(visible);
    const activeMonth = month === currentPmrMonth();
    const changesBySite = new Map();
    if (activeMonth) {
      for (const change of data.changes || []) {
        const id = pmrSiteId(change.siteId);
        const stack = changesBySite.get(id) ?? [];
        stack.push(change);
        changesBySite.set(id, stack);
      }
    }

    const approvedSites = Array.isArray(data.approvedTcnSites)
      ? new Set(data.approvedTcnSites.map(pmrSiteId))
      : activeMonth ? new Set(changesBySite.keys()) : null;
    if (tcnMode) {
      tcn.mount(list, {month, fme:names.get(fme), rows, changesBySite, activeMonth, approvedSites});
      return;
    }
    const withoutTcn = approvedSites ? rows.filter((row) => !approvedSites.has(row.siteId)).length : null;
    queue = {
      remaining:shown.filter((row) => !row.complete),
      completed:shown.filter((row) => row.complete),
      total:rows.length,
      withoutTcn,
      approvedSites,
      changesBySite
    };
    status(`${monthLabel(month)} · ${rows.length} ${rows.length === 1 ? "PMR" : "PMRs"}`);
    paintQueue();
    renderPlan(queue.remaining.map((row) => ({...row, category:category || pmrCategoriesFor(row)[0], woType:pmrTypeLabel(row)})),
      perDay, "monthly", {keepMapView});
  }

  function paintQueue() {
    if (!queue) return;
    const {remaining, completed, total, withoutTcn} = queue;
    const tabs = [["remaining", "Remaining PMR", remaining], ["completed", "Completed PMR", completed]];
    list.innerHTML = `
      <div class="pmr-queue-header">
        <h3>Monthly assignments</h3>
        <p class="pmr-tcn-summary${withoutTcn ? " pmr-tcn-missing" : ""}" role="status">${withoutTcn === null
          ? "TCN coverage unavailable for this month"
          : `<strong>${withoutTcn} of ${total}</strong> sites without an approved TCN`}</p>
      </div>
      <div class="pmr-queue-groups">
        ${tabs.map(([name, label, rows]) => `<details class="pmr-queue-group" data-pmr-group="${name}"${expanded.has(name) ? " open" : ""}>
          <summary><span>${label}</span><strong aria-label="${rows.length} sites">${rows.length}</strong></summary>
          <div class="pmr-queue-body" data-queue-body></div>
        </details>`).join("")}
      </div>`;
    list.querySelectorAll("[data-pmr-group][open]").forEach(renderQueueSection);
  }

  function renderQueueSection(section) {
    const key = section.dataset.pmrGroup;
    const rows = queue[key];
    const {changesBySite, approvedSites} = queue;
    section.querySelector("[data-queue-body]").innerHTML = rows.length
      ? `<ul class="pmr-sites${key === "completed" ? " pmr-completed-sites" : ""}">${rows.map((row) =>
        key === "completed" ? completedRow(row) : siteRow(row, changesBySite.get(row.siteId),
          approvedSites && !approvedSites.has(row.siteId))).join("")}</ul>`
      : `<p class="pmr-empty">No ${key} sites in this view.</p>`;
  }

  function completedRow(row) {
    const id = esc(row.siteId);
    return `<li class="pmr-site pmr-completed-site">
      <strong class="pmr-site-id">${id}</strong>
      <div class="pmr-site-actions">
        <button type="button" class="button" data-progress="${id}" data-complete="false" aria-label="Restore ${id}">Restore</button>
        <button type="button" class="button danger" data-pmr-delete="${id}" aria-label="Delete ${id}">Delete</button>
      </div>
    </li>`;
  }

  function siteRow(row, changes = [], missingTcn) {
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
        <div class="pmr-site-actions">
          <button type="button" class="button primary" data-progress="${id}" data-complete="true" aria-label="Complete ${id}">Complete</button>
        </div>
      </div>
      ${restriction?.reason ? `<p class="pmr-restriction">${esc(restriction.reason)}</p>` : ""}
      ${changes.map(changeRow).join("") || (missingTcn ? '<p class="pmr-no-change">No approved TCN</p>' : "")}
    </li>`;
  }

  function changeRow(change) {
    const {status, range} = changeValidity(change);
    return `<div class="pmr-change">
      <div><span class="pmr-change-label">TCN</span><strong>${esc(change.changeId)}</strong></div>
      <button type="button" class="button" data-copy-change="${esc(change.changeId)}">Copy TCN</button>
      <p><span data-validity="${status}" data-change-start="${Number(change.start)}" data-change-end="${Number(change.end)}">${status}</span> ${esc(range)}</p>
    </div>`;
  }

  function saveProgress(progress) {
    try {
      localStorage.setItem(progress.key, JSON.stringify({added:progress.added, completion:progress.completion, deleted:[...progress.deleted]}));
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
    progress.deleted.delete(siteId);
    progress.completion[siteId] = false;
    if (!data.assignments.some((row) => row.siteId === siteId && fmeKey(row.fme) === fme)) {
      progress.added.push({siteId, category:field("addCategory").value, complete:false});
    }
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
    if (button.dataset.copyChange) return copyText(button.dataset.copyChange, "TCN copied");
    if (button.dataset.pmrDelete) {
      pendingDelete = {siteId:button.dataset.pmrDelete, month, fme};
      const dialog = root.querySelector("dialog");
      dialog.returnValue = "";
      dialog.querySelector("[data-pmr-delete-id]").textContent = pendingDelete.siteId;
      dialog.showModal();
      return;
    }
    const siteId = button.dataset.progress;
    if (!siteId) return;
    const complete = button.dataset.complete === "true";
    if (setCompletion(siteId, complete)) {
      list.querySelector(`[data-pmr-group="${complete ? "remaining" : "completed"}"] summary`)?.focus({preventScroll:true});
    }
  }

  function setCompletion(siteId, complete, options) {
    const activeRows = queue?.[complete ? "remaining" : "completed"];
    const id = activeRows?.find((row) => pmrSiteId(row.siteId) === pmrSiteId(siteId))?.siteId;
    if (!root || tcnMode || !id) return false;
    const progress = localProgress(month, fme);
    progress.completion[id] = complete;
    if (!saveProgress(progress)) return false;
    paint(options);
    toast(`${id} ${complete ? "completed" : "restored"}`);
    return true;
  }

  function deleteSite(target) {
    if (target.month !== month || target.fme !== fme || !queue?.completed.some((row) => row.siteId === target.siteId)) return;
    const progress = localProgress(month, fme);
    progress.deleted.add(target.siteId);
    progress.added = progress.added.filter((row) => row.siteId !== target.siteId);
    delete progress.completion[target.siteId];
    if (!saveProgress(progress)) return;
    paint();
    list.querySelector('[data-pmr-group="completed"] summary')?.focus({preventScroll:true});
    toast(`${target.siteId} removed from your plan`);
  }

  return {
    mount, stop,
    completeFromMap:(siteId) => setCompletion(siteId, true, {keepMapView:true}),
    refreshSites:() => { if (root && data) paint(); }
  };
}
