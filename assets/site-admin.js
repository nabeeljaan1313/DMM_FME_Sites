export function mountSiteAdmin(root, {esc, icons, key, getSites, reloadSites, request, toast, onError}) {
  let selectedId = "";
  let showArchived = false;
  let creating = false;
  let busy = false;

  root.innerHTML = `
    <div class="admin-layout directory-layout">
      <section class="panel directory-index" aria-label="Site directory">
        <div class="panel-body directory-index-controls">
          <div class="directory-index-title"><h3>Site directory</h3><button type="button" class="button primary" data-directory-add>+ Add site</button></div>
          <div class="directory-tabs" aria-label="Site status">
            <button type="button" data-directory-filter="active" aria-pressed="true">Active</button>
            <button type="button" data-directory-filter="archived" aria-pressed="false">Removed</button>
          </div>
          <label class="search-field">
            ${icons.search}
            <input type="search" data-directory-query aria-label="Search sites" placeholder="Search Site ID or FME" autocomplete="off">
          </label>
        </div>
        <div class="admin-search-results" data-directory-results></div>
      </section>
      <section class="panel directory-editor" data-directory-editor aria-label="Site editor"></section>
    </div>
    <dialog class="directory-dialog" aria-labelledby="directory-remove-title">
      <form method="dialog">
        <h3 id="directory-remove-title">Remove <span data-directory-remove-id></span>?</h3>
        <p>It will disappear from the active directory and map. You can restore it under Removed.</p>
        <div class="directory-actions">
          <button type="submit" class="button" value="cancel" autofocus>Cancel</button>
          <button type="submit" class="button danger" value="remove">Remove site</button>
        </div>
      </form>
    </dialog>`;

  const query = root.querySelector("[data-directory-query]");
  const results = root.querySelector("[data-directory-results]");
  const editor = root.querySelector("[data-directory-editor]");
  const dialog = root.querySelector("dialog");
  const add = root.querySelector("[data-directory-add]");

  function selectedSite() {
    return getSites().find((site) => site.siteId.toUpperCase() === selectedId.toUpperCase());
  }

  function selectFilter(archived) {
    showArchived = archived;
    root.querySelectorAll("[data-directory-filter]").forEach((button) => {
      button.setAttribute("aria-pressed", String((button.dataset.directoryFilter === "archived") === archived));
    });
  }

  function paintIndex() {
    const terms = key(query.value).split(" ").filter(Boolean);
    const matches = getSites().filter((site) => site.archived === showArchived &&
      terms.every((term) => key(site.search).includes(term)));
    const shown = matches.slice(0, 80);
    results.innerHTML = shown.length
      ? shown.map((site) => `<button type="button" class="admin-result" data-directory-site="${esc(site.siteId)}"${site.siteId === selectedId ? ' aria-current="true"' : ""}>
          <strong>${esc(site.siteId)}</strong><span>${esc(site.owner || (site.isNewInstall ? "FTK" : "Unassigned"))}</span></button>`).join("") +
        (matches.length > shown.length ? `<p class="directory-empty">Showing ${shown.length} of ${matches.length}. Search to narrow the list.</p>` : "")
      : '<p class="directory-empty">No matching sites.</p>';
  }

  function paintEditor() {
    const site = creating ? null : selectedSite();
    if (!site && !creating) {
      editor.innerHTML = '<div class="directory-editor-empty"><h3>Select a site</h3><p>Choose a Site ID to edit its location and access rules.</p></div>';
      return;
    }

    const heading = creating ? "Add a site" : site.siteId;
    const restriction = site?.restriction;
    const ownerNames = [...new Set(getSites().map((item) => item.sheetOwner).filter(Boolean))].sort();
    const photoStatus = creating ? "" : restriction ? "restricted" : "allowed";
    const field = (label, name, value, options = "") => `<label class="field-group">${label}<input class="text-field" name="${name}" value="${esc(value ?? "")}" ${options}></label>`;
    editor.innerHTML = `
      <header class="panel-header directory-editor-title"><div><h3>${esc(heading)}</h3><p>${site?.archived ? "Removed from the active directory" : "MASTER site record"}</p></div>
        ${site ? `<span class="badge ${restriction ? "restricted" : "success"}">${restriction ? "No photography" : "Photography allowed"}</span>` : ""}</header>
      ${site?.archived ? '<div class="panel-body"><button type="button" class="button primary" data-directory-restore>Restore site</button></div>' : `
      <form class="panel-body directory-form">
        <div class="form-grid">
          ${field("Site ID", "siteId", site?.siteId, creating ? 'required maxlength="100" autocapitalize="characters" autocomplete="off"' : "readonly")}
          ${field("FME", "owner", site?.sheetOwner, 'list="directory-fme-names"')}
          <datalist id="directory-fme-names">${ownerNames.map((name) => `<option value="${esc(name)}"></option>`).join("")}</datalist>
          ${field("Latitude", "latitude", site?.latitudeInput, 'required type="number" step="any" min="-90" max="90"')}
          ${field("Longitude", "longitude", site?.longitudeInput, 'required type="number" step="any" min="-180" max="180"')}
          ${field("Power owner", "powerOwner", site?.powerOwner)}
          ${field("Connectivity", "connectivity", site?.connectivity)}
          ${field("Site type", "siteType", site?.siteType)}
        </div>
        <div class="directory-photo">
          <div class="field-group">
            <label for="directoryPhotography">Photography</label>
            <select class="select-field" id="directoryPhotography" name="photography" required>
              <option value="">Select access</option>
              <option value="allowed"${photoStatus === "allowed" ? " selected" : ""}>Allowed</option>
              <option value="restricted"${photoStatus === "restricted" ? " selected" : ""}>Not allowed</option>
            </select>
          </div>
          <div class="form-grid directory-restriction" data-directory-restriction hidden>
            ${field("Region", "region", restriction?.region)}
            ${field("District", "district", restriction?.district)}
            <label class="field-group wide">Restriction reason <textarea class="textarea-field" name="reason" rows="3">${esc(restriction?.reason || "")}</textarea></label>
          </div>
        </div>
        <div class="directory-actions">
          ${site ? '<button type="button" class="button danger" data-directory-remove>Remove site</button>' : ""}
          <button type="submit" class="button primary">${creating ? "Add site to MASTER" : "Save changes"}</button>
        </div>
      </form>`}
      <p class="directory-message" data-directory-message role="status"></p>`;

    if (site?.archived) {
      editor.querySelector("[data-directory-restore]").addEventListener("click", () => changeStatus(false));
      return;
    }

    const form = editor.querySelector("form");
    const access = form.elements.namedItem("photography");
    const details = editor.querySelector("[data-directory-restriction]");
    function syncPhotography() {
      const restricted = access.value === "restricted";
      details.hidden = !restricted;
      form.elements.namedItem("reason").required = restricted;
    }
    access.addEventListener("change", syncPhotography);
    syncPhotography();
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const fields = Object.fromEntries(new FormData(form));
      const payload = {...fields, create: creating};
      runWrite("saveDirectorySite", payload, (saved) => {
        selectedId = saved.siteId;
        creating = false;
        selectFilter(false);
        query.value = saved.siteId;
      }, () => payload.create ? "Site added to MASTER." : "Site details saved.");
    });
    editor.querySelector("[data-directory-remove]")?.addEventListener("click", () => {
      dialog.returnValue = "";
      dialog.querySelector("[data-directory-remove-id]").textContent = site.siteId;
      dialog.showModal();
    });
  }

  function setBusy(value) {
    busy = value;
    root.setAttribute("aria-busy", String(value));
    root.querySelectorAll("button, input, select, textarea").forEach((control) => { control.disabled = value; });
  }

  async function runWrite(action, payload, onSaved, message) {
    if (busy) return;
    const status = editor.querySelector("[data-directory-message]");
    status.textContent = "Saving…";
    status.classList.remove("pmr-error");
    setBusy(true);
    try {
      const saved = await request(action, payload);
      if (!root.isConnected) return;
      onSaved(saved);
      const refreshed = await reloadSites();
      if (!root.isConnected) return;
      paintIndex();
      paintEditor();
      toast(refreshed ? message() : message() + " Refresh to load the latest directory.");
    } catch (error) {
      if (!root.isConnected) return;
      status.textContent = error.message === "Unsupported action"
        ? "Deploy the latest Apps Script version to manage the site directory."
        : error.message;
      status.classList.add("pmr-error");
      onError(error);
    } finally {
      setBusy(false);
    }
  }

  function changeStatus(archived) {
    if (!selectedId) return;
    runWrite("setDirectorySiteArchived", {siteId:selectedId, archived}, () => {
      selectFilter(archived);
      query.value = selectedId;
    }, () => archived ? "Site removed from the active directory." : "Site restored.");
  }

  dialog.addEventListener("close", () => {
    if (dialog.returnValue === "remove") changeStatus(true);
  });
  query.addEventListener("input", paintIndex);
  add.addEventListener("click", () => {
    creating = true;
    selectedId = "";
    selectFilter(false);
    paintIndex();
    paintEditor();
    editor.querySelector('[name="siteId"]').focus();
  });
  root.querySelectorAll("[data-directory-filter]").forEach((button) => button.addEventListener("click", () => {
    selectFilter(button.dataset.directoryFilter === "archived");
    paintIndex();
  }));
  results.addEventListener("click", (event) => {
    const button = event.target.closest("[data-directory-site]");
    if (!button) return;
    selectedId = button.dataset.directorySite;
    creating = false;
    paintIndex();
    paintEditor();
    if (matchMedia("(max-width: 760px)").matches) editor.scrollIntoView({block:"start"});
  });
  paintIndex();
  paintEditor();
  return {refresh:paintIndex};
}
