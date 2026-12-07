import {changeValidity, parseMonthlyRows, pmrSiteId} from "./pmr-data.js";

const PROFILE_STORAGE = "dmm_tcn_profiles_v1";
const entryDelayMinutes = 5;
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone:"Asia/Riyadh", day:"2-digit", month:"short", year:"numeric"
});
const timeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone:"Asia/Riyadh", hour:"2-digit", minute:"2-digit", hour12:true
});

function profileKey(name) {
  const normalized = name.trim().toLowerCase().replace(/\s+/g, " ");
  return normalized === "nabeel" || normalized === "nabeel jaan" ? "fme:nabeel jaan" : `fme:${normalized}`;
}

function storedProfiles() {
  try {
    return JSON.parse(localStorage.getItem(PROFILE_STORAGE) || "{}") || {};
  } catch {
    return {};
  }
}

function profileFor(name) {
  const key = profileKey(name);
  const isNabeel = key === "fme:nabeel jaan";
  const phone = isNabeel ? "0508130494" : "";
  const defaults = {
    team:isNabeel ? "Nabeel Jaan" : name,
    whatsapp:phone,
    mobile:phone,
    company:"MME",
    operator:"STC"
  };
  return {...defaults, ...storedProfiles()[key]};
}

export function rememberTcnContacts(contacts) {
  if (!contacts?.length) return;
  const profiles = storedProfiles();
  for (const {name, phone} of contacts) {
    const key = profileKey(name);
    profiles[key] = {whatsapp:phone, mobile:phone, ...profiles[key]};
  }
  localStorage.setItem(PROFILE_STORAGE, JSON.stringify(profiles));
}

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

export function createTcnView({esc, copyText, toast}) {
  let root;
  let context;
  let search = "";

  function stop() {
    root = undefined;
  }

  function mount(container, next) {
    if (next.month !== context?.month || next.fme !== context?.fme) search = "";
    context = next;
    root = container;
    const profile = profileFor(next.fme);
    root.innerHTML = `
      <div class="tcn-toolbar">
        <label class="field-group">Search Site ID
          <input type="search" class="text-field" data-tcn-search autocomplete="off" autocapitalize="characters" value="${esc(search)}">
        </label>
        <div class="tcn-timing"><span>Proposed access time</span><strong data-tcn-entry></strong><span>Riyadh · ${entryDelayMinutes} minutes after copying</span></div>
      </div>
      ${next.activeMonth ? profileMarkup(profile) : '<p class="pmr-status">TCN details are available for the current month.</p>'}
      <p class="tcn-match-count" role="status"></p>
      <div data-tcn-results></div>`;

    root.querySelector("[data-tcn-search]").addEventListener("input", (event) => {
      search = event.target.value;
      paintResults();
    });
    if (next.activeMonth) {
      root.querySelector("[data-tcn-profile]").addEventListener("submit", saveProfile);
      root.querySelector("[data-tcn-roster]").addEventListener("submit", importContacts);
    }
    root.querySelector("[data-tcn-results]").addEventListener("click", copyMessage);
    paintResults();
  }

  function profileMarkup(profile) {
    const fields = [
      ["team", "Team name", "text"],
      ["whatsapp", "WhatsApp contact", "tel"],
      ["mobile", "Mobile number", "tel"],
      ["company", "Company", "text"],
      ["operator", "Operator", "text"]
    ];
    const complete = Object.values(profile).every(Boolean);
    return `<details class="tcn-profile">
      <summary>FME message details${complete ? "" : " · contacts needed"}</summary>
      <p class="pmr-device-note">Saved on this device. Importing a PMR workbook fills both contact fields where a number is listed.</p>
      <form data-tcn-profile class="tcn-profile-form">
        ${fields.map(([name, label, type]) => `<label class="field-group">${label}
          <input class="text-field" type="${type}" name="${name}" value="${esc(profile[name])}" required maxlength="120">
        </label>`).join("")}
        <div class="tcn-profile-action"><button type="submit" class="button">Save details</button></div>
      </form>
      <form data-tcn-roster class="tcn-roster">
        <label class="field-group">Import contacts from PMR workbook
          <input class="pmr-file" type="file" name="roster" accept=".xlsx" required>
        </label>
        <button type="submit" class="button">Import contacts</button>
      </form>
    </details>`;
  }

  function saveProfile(event) {
    event.preventDefault();
    const details = Object.fromEntries([...new FormData(event.currentTarget)].map(([field, value]) => [field, value.trim()]));
    if (Object.values(details).some((value) => !value)) return toast("Fill in all message details.", "error");
    try {
      localStorage.setItem(PROFILE_STORAGE, JSON.stringify({...storedProfiles(), [profileKey(context.fme)]:details}));
    } catch {
      return toast("Could not save the message details on this device.", "error");
    }
    root.querySelector(".tcn-profile").open = false;
    paintResults();
    toast("FME message details saved");
  }

  async function importContacts(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = form.elements.namedItem("roster").files[0];
    const button = event.submitter;
    button.disabled = true;
    try {
      if (!file?.name.toLowerCase().endsWith(".xlsx")) throw new Error("Choose a PMR Excel workbook.");
      const {readDbSheet} = await import("./workbook.js");
      const {contacts} = parseMonthlyRows(await readDbSheet(file));
      if (!contacts.length) throw new Error("No FME contact numbers were found on the DB sheet.");
      rememberTcnContacts(contacts);
      if (!root?.contains(form)) return;
      mount(root, context);
      toast(`${contacts.length} FME contacts saved on this device`);
    } catch (error) {
      toast(error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  function paintResults() {
    const {rows, changesBySite, activeMonth} = context;
    const term = pmrSiteId(search);
    const matches = rows.filter((row) => row.siteId.includes(term)).sort((a,b) => a.siteId.localeCompare(b.siteId));
    root.querySelector(".tcn-match-count").textContent = `${matches.length} ${matches.length === 1 ? "site" : "sites"}`;
    root.querySelector("[data-tcn-results]").innerHTML = matches.length
      ? `<ul class="pmr-sites">${matches.map((row) => {
        const changes = changesBySite.get(pmrSiteId(row.siteId)) || [];
        return `<li class="pmr-site"><strong class="pmr-site-id">${esc(row.siteId)}</strong>
          ${changes.length ? changes.map((change) => changeRow(row.siteId, change)).join("")
            : activeMonth ? '<p class="pmr-no-change">No approved TCN</p>' : ""}</li>`;
      }).join("")}</ul>`
      : '<p class="pmr-empty">No matching Site ID.</p>';
    refreshTime();
  }

  function changeRow(siteId, change) {
    const {status, range} = changeValidity(change);
    return `<div class="pmr-change tcn-record">
      <div><span class="pmr-change-label">TCN Number</span><strong>${esc(change.changeId)}</strong></div>
      <button type="button" class="button primary" data-tcn-copy="${esc(change.changeId)}" data-tcn-site="${esc(siteId)}"
        data-start="${Number(change.start)}" data-end="${Number(change.end)}" disabled>Copy message</button>
      <p><span data-tcn-validity data-validity="${status}">${status}</span> ${esc(range)}</p>
      <p data-tcn-copy-note hidden></p>
    </div>`;
  }

  function refreshTime(now = Date.now()) {
    if (!root) return;
    const entry = getTcnEntry(now);
    root.querySelector("[data-tcn-entry]").textContent = `${entry.date}, ${entry.time}`;
    const profileReady = Object.values(profileFor(context.fme)).every(Boolean);
    root.querySelectorAll("[data-tcn-copy]").forEach((button) => {
      const start = Number(button.dataset.start);
      const end = Number(button.dataset.end);
      const record = button.closest(".tcn-record");
      const badge = record.querySelector("[data-tcn-validity]");
      const validity = changeValidity({start, end}, now).status;
      badge.textContent = validity;
      badge.dataset.validity = validity;
      const entryValid = entry.timestamp >= start && entry.timestamp <= end;
      button.disabled = !profileReady || !entryValid;
      const note = record.querySelector("[data-tcn-copy-note]");
      note.textContent = !entryValid ? "Proposed access is outside this TCN’s validity." : !profileReady ? "Save the FME’s message details to copy." : "";
      note.hidden = !note.textContent;
    });
  }

  function copyMessage(event) {
    const button = event.target.closest("[data-tcn-copy]");
    if (!button || button.disabled) return;
    const now = Date.now();
    refreshTime(now);
    if (button.disabled) return toast("Check the access time and FME contact details.", "error");
    const entry = getTcnEntry(now);
    const profile = profileFor(context.fme);
    copyText(formatTcnMessage(profile, button.dataset.tcnSite, button.dataset.tcnCopy, entry), `TCN message copied · ${entry.time} Riyadh`);
  }

  return {mount, stop, refreshTime};
}
