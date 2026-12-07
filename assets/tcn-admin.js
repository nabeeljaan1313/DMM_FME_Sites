import {parseMonthlyRows} from "./pmr-data.js";

const fields = [
  ["team", "Team name", "text"],
  ["whatsapp", "WhatsApp contact", "tel"],
  ["mobile", "Mobile number", "tel"],
  ["company", "Company", "text"],
  ["operator", "Operator", "text"]
];

export function mountTcnAdmin(section, {request, esc, onError}) {
  const root = section.querySelector(".panel-body");
  let loaded = false;
  let profiles = [];
  let selected = "";

  function status(text, error = false) {
    const label = root.querySelector("[data-tcn-admin-status]");
    if (!label) return;
    label.textContent = text;
    label.classList.toggle("pmr-error", error);
  }

  function report(error) {
    status(error.message === "Unsupported action"
      ? "Deploy the latest Apps Script version to manage TCN profiles."
      : error.message, true);
    onError(error);
  }

  function paint() {
    const profile = profiles.find((item) => item.fme === selected);
    root.innerHTML = `
      <form class="tcn-profile-form" data-tcn-admin-form>
        <label class="field-group tcn-fme-field">FME
          <select class="select-field" name="fme" required>
            <option value="">Select an FME</option>
            ${profiles.map((item) => `<option value="${esc(item.fme)}"${item.fme === selected ? " selected" : ""}>${esc(item.fme)}</option>`).join("")}
          </select>
        </label>
        ${profile ? `
          ${fields.map(([name, label, type]) => `<label class="field-group">${label}
            <input class="text-field" type="${type}" name="${name}" value="${esc(profile[name])}" required maxlength="120">
          </label>`).join("")}
          <div class="tcn-profile-action"><button type="submit" class="button primary">Save FME details</button></div>
        ` : ""}
      </form>
      <form data-tcn-roster class="tcn-roster">
        <label class="field-group">Import FME contacts
          <input class="pmr-file" type="file" name="roster" accept=".xlsx" required>
        </label>
        <button type="submit" class="button">Import contacts</button>
        <p class="pmr-device-note">Adds missing profiles from the PMR workbook. Existing profiles are kept.</p>
      </form>
      <p class="tcn-admin-status" data-tcn-admin-status role="status"></p>`;

    const form = root.querySelector("[data-tcn-admin-form]");
    form.elements.namedItem("fme").addEventListener("change", (event) => {
      selected = event.target.value;
      paint();
      root.querySelector('select[name="fme"]').focus();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (profile) saveProfile(form);
    });
    root.querySelector("[data-tcn-roster]").addEventListener("submit", (event) => {
      event.preventDefault();
      importContacts(event.currentTarget);
    });
  }

  async function load() {
    const result = await request("listTcnProfiles");
    if (!section.isConnected) return;
    profiles = result.profiles;
    loaded = true;
    paint();
  }

  function setBusy(busy) {
    root.querySelectorAll("button, input, select").forEach((field) => { field.disabled = busy; });
  }

  async function saveProfile(form) {
    const profile = Object.fromEntries(new FormData(form));
    setBusy(true);
    status("Saving…");
    try {
      const saved = await request("saveTcnProfile", {profile});
      if (!section.isConnected) return;
      profiles = profiles.map((item) => item.fme === selected ? saved.profile : item);
      selected = saved.profile.fme;
      paint();
      status("FME details saved.");
    } catch (error) {
      if (section.isConnected) report(error);
    } finally {
      setBusy(false);
    }
  }

  async function importContacts(form) {
    const file = form.elements.namedItem("roster").files[0];
    setBusy(true);
    status("Reading workbook…");
    try {
      if (!file?.name.toLowerCase().endsWith(".xlsx")) throw new Error("Choose a PMR Excel workbook.");
      const {readDbSheet} = await import("./workbook.js");
      const {contacts} = parseMonthlyRows(await readDbSheet(file));
      if (!contacts.length) throw new Error("No FME contact numbers were found on the DB tab.");
      if (!section.isConnected) return;
      const {count, kept} = await request("importTcnProfiles", {contacts});
      if (!section.isConnected) return;
      await load();
      status(`${count} profiles added · ${kept} existing profiles kept.`);
    } catch (error) {
      if (section.isConnected) report(error);
    } finally {
      setBusy(false);
    }
  }

  section.addEventListener("toggle", async () => {
    if (!section.open || loaded || root.getAttribute("aria-busy") === "true") return;
    root.setAttribute("aria-busy", "true");
    root.innerHTML = '<p class="tcn-admin-status" data-tcn-admin-status role="status">Loading FME profiles…</p>';
    try {
      await load();
    } catch (error) {
      if (section.isConnected) report(error);
    } finally {
      root.removeAttribute("aria-busy");
    }
  });
}
