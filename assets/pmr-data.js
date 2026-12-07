export const PMR_CATEGORIES = Object.freeze({
  mdu: "MDU",
  wireless: "Wireless / Wireless + MDU",
  sceco: "SCECO",
  wifi: "Wi-Fi",
  other: "Other"
});

export function pmrCategory(value) {
  const type = String(value ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (type === "MDU") return "mdu";
  if (["WL", "WIRELESS", "WL+MDU", "WIRELESS+MDU", "MDU+WL", "MDU+WIRELESS"].includes(type)) return "wireless";
  if (["SCECO", "SEC"].includes(type)) return "sceco";
  if (["WIFI", "WI-FI"].includes(type)) return "wifi";
  return "other";
}

export function pmrCategoriesFor(assignment) {
  return assignment.workTypes?.length
    ? [...new Set(assignment.workTypes.map(pmrCategory))]
    : [Object.hasOwn(PMR_CATEGORIES, assignment.category) ? assignment.category : "other"];
}

export function pmrTypeLabel(assignment) {
  return assignment.workTypes?.length
    ? assignment.workTypes.map((type) => type || PMR_CATEGORIES.other).join(" / ")
    : PMR_CATEGORIES[pmrCategoriesFor(assignment)[0]];
}

export function pmrSiteId(value) {
  return String(value ?? "").trim().toUpperCase();
}

const validSiteId = /^[A-Z0-9][A-Z0-9_-]{0,39}$/;
const aliases = {
  site: ["site #", "site id", "siteid", "site code"],
  fme: ["fme", "fme name", "assigned fme"],
  type: ["pm ows wo type", "pmr type", "work order type", "wo type"],
  status: ["status"]
};

function headers(values) {
  const labels = values.map((value) => String(value ?? "").replace(/\uFEFF/g, "").trim().toLowerCase().replace(/\s+/g, " "));
  return Object.fromEntries(Object.entries(aliases).map(([field, names]) => [field, labels.findIndex((label) => names.includes(label))]));
}

export function parseMonthlyRows(rows) {
  const start = rows.findIndex(({values}) => {
    const cols = headers(values);
    return cols.site >= 0 && cols.fme >= 0 && cols.type >= 0;
  });
  if (start === -1) throw new Error("DB must have Site #, FME and PM OWS WO Type columns.");
  const cols = headers(rows[start].values);
  const skipped = [];
  const assignments = new Map();
  const contacts = new Map();

  for (const {number, values} of rows.slice(start + 1)) {
    const cell = (column) => String(values[column] ?? "").trim();
    const siteId = pmrSiteId(cell(cols.site).replace(/[\u0000-\u001f\u007f]+/g, " "));
    const ownerCell = cell(cols.fme);
    const phone = ownerCell.match(/\s*(\+?\s*\(?\d[\d ()-]{8,}\d\)?)\s*$/);
    const engineer = (phone ? ownerCell.slice(0, phone.index) : ownerCell).trim().replace(/\s+/g, " ");
    if (engineer && phone) contacts.set(engineer.toLowerCase(), {name:engineer, phone:phone[1].trim()});
    const fme = engineer || "Unassigned";
    const type = cell(cols.type);
    if (!siteId) {
      if (engineer || type || cell(cols.status)) skipped.push({number, reason:"No Site ID in this row"});
      continue;
    }

    const category = pmrCategory(type);
    const id = JSON.stringify([fme.toLowerCase(), siteId]);
    const complete = /^(complete|completed|done|closed)$/i.test(cell(cols.status));
    const existing = assignments.get(id);
    if (existing) {
      if (!existing.workTypes.includes(type)) existing.workTypes.push(type);
      existing.complete &&= complete;
    } else {
      assignments.set(id, {siteId, fme, category, complete, workTypes:[type]});
    }
  }

  if (!assignments.size) throw new Error("No PMR rows with a Site ID were found on DB.");
  return {assignments:[...assignments.values()], skipped, contacts:[...contacts.values()]};
}

export function currentPmrMonth() {
  const parts = new Intl.DateTimeFormat("en", {timeZone:"Asia/Riyadh", year:"numeric", month:"2-digit"}).formatToParts();
  return ["year", "month"].map((type) => parts.find((part) => part.type === type).value).join("-");
}

export function monthLabel(month) {
  return new Intl.DateTimeFormat("en", {month:"long", year:"numeric", timeZone:"UTC"}).format(new Date(`${month}-01T00:00:00Z`));
}

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const changeIdPattern = /^[A-Z0-9][A-Z0-9_-]{0,79}$/;
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone:"Asia/Riyadh", dateStyle:"medium", timeStyle:"short"
});

function parseRiyadhDate(value) {
  const match = /^(\d{1,2})-([a-z]{3})-(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/i.exec(value);
  if (!match) return null;
  const [, day, month, year, hour, minute, second = 0] = match;
  const index = months.findIndex((name) => name.toLowerCase() === month.toLowerCase());
  const local = new Date(Date.UTC(+year, index, +day, +hour, +minute, +second));
  if (index < 0 || local.getUTCFullYear() !== +year || local.getUTCMonth() !== index || local.getUTCDate() !== +day ||
      local.getUTCHours() !== +hour || local.getUTCMinutes() !== +minute || local.getUTCSeconds() !== +second) return null;
  return local.getTime() - 3 * 60 * 60 * 1000;
}

export function parseChangeRows(rows, month) {
  const labels = (rows[0] ?? []).map((value) => value.replace(/^\uFEFF/, "").trim().toLowerCase());
  const cols = {
    site: labels.indexOf("opco site id"),
    id: labels.indexOf("change id"),
    start: labels.indexOf("planned start date/time"),
    end: labels.indexOf("planned end date/time"),
    status: labels.indexOf("request status")
  };
  if (cols.site === -1) cols.site = labels.indexOf("site id");
  if (Object.values(cols).some((index) => index === -1)) {
    throw new Error("CSV must include Site ID, Change ID, Planned Start, Planned End and Request Status columns.");
  }

  const changes = [];
  const skipped = [];
  const ids = new Set();
  const monthStart = Date.parse(`${month}-01T00:00:00+03:00`);
  const [year, monthNumber] = month.split("-").map(Number);
  const monthEnd = Date.UTC(year, monthNumber, 1) - 3 * 60 * 60 * 1000;
  for (const [index, row] of rows.slice(1).entries()) {
    const cell = (column) => (row[column] ?? "").trim();
    const siteId = pmrSiteId(cell(cols.site));
    const changeId = cell(cols.id);
    if (!siteId && !changeId) continue;

    const start = parseRiyadhDate(cell(cols.start));
    const end = parseRiyadhDate(cell(cols.end));
    const status = cell(cols.status);
    const key = `${siteId}\u0000${changeId}`;
    let reason = "";
    if (!validSiteId.test(siteId) || !changeIdPattern.test(changeId)) reason = "Missing or invalid Site ID / Change ID";
    else if (!/^(?:level\s+\d+\s*[-–]\s*)?approved$/i.test(status)) reason = status || "No approval status";
    else if (start === null || end === null || end < start) reason = "Invalid planned dates";
    else if (end < monthStart || start >= monthEnd) reason = "Validity is outside the selected month";
    else if (ids.has(key)) reason = "Duplicate Change ID for this site";
    if (reason) {
      skipped.push({number:index + 2, siteId, reason});
      continue;
    }

    ids.add(key);
    changes.push({siteId, changeId, start, end});
  }

  if (!changes.length) throw new Error("No approved Change IDs with valid dates were found for this month.");
  return {changes, skipped};
}

export function changeValidity(change, now = Date.now()) {
  const status = now < change.start ? "Upcoming" : now > change.end ? "Expired" : "Valid now";
  return { status, range: `${dateFormat.format(change.start)} – ${dateFormat.format(change.end)} (Riyadh)` };
}
