/**
 * DMM Field Operations — secure Google Sheets write gateway.
 *
 * One-time setup in Apps Script > Project Settings > Script Properties:
 *   ADMIN_PASSWORD  A strong private password
 *   TOKEN_SECRET    A long random string (32+ characters)
 *   SHEET_ID        Optional; defaults to the current production workbook
 *   PMR_SHEET_ID    Optional; a separate workbook for monthly PMR assignments
 *
 * Deploy as a Web app: Execute as Me, access Anyone.
 * The public deployment URL belongs in assets/config.js. The password stays here.
 */

var DEFAULT_SHEET_ID = "1Pv0nCKfSs1yVaKil9v9hApeNIh3bsMwebEVduY-LZp0";
var MASTER_GID = 0;
var RESTRICTIONS_GID = 1862410985;
var TOKEN_TTL_MS = 8 * 60 * 60 * 1000;

function doGet(event) {
  var params = (event && event.parameter) || {};
  try {
    if (params.action === "pmrMonths") return jsonResponse_({ ok: true, data: pmrMonths_() });
    if (params.action === "pmrMonth") return jsonResponse_({ ok: true, data: readPmrMonth_(params.month) });
    if (params.action === "tcnProfile") return jsonResponse_({ ok: true, data: readTcnProfile_(params) });
    return jsonResponse_({ ok: true, data: { service: "DMM Admin Gateway", status: "ready", directorySchema: 1, tcnProfileSchema: 1 } });
  } catch (error) {
    return jsonResponse_({ ok: false, error: error.message || "Request failed" });
  }
}

function doPost(event) {
  try {
    var request = JSON.parse((event && event.postData && event.postData.contents) || "{}");
    if (request.action === "auth") return authenticate_(request.password);
    verifyToken_(request.token);

    var result;
    if (request.action === "updateMasterSite") result = updateMasterSite_(request);
    else if (request.action === "upsertRestriction") result = upsertRestriction_(request);
    else if (request.action === "saveDirectorySite") result = saveDirectorySite_(request);
    else if (request.action === "setDirectorySiteArchived") result = setDirectorySiteArchived_(request);
    else if (request.action === "publishPmrMonth") result = publishPmrMonth_(request);
    else if (request.action === "publishPmrChanges") result = publishPmrChanges_(request);
    else if (request.action === "listTcnProfiles") result = listTcnProfiles_();
    else if (request.action === "saveTcnProfile") result = saveTcnProfile_(request);
    else if (request.action === "importTcnProfiles") result = importTcnProfiles_(request);
    else throw new Error("Unsupported action");
    return jsonResponse_({ ok: true, data: result });
  } catch (error) {
    return jsonResponse_({ ok: false, error: error.message || "Request failed" });
  }
}

function authenticate_(password) {
  var properties = PropertiesService.getScriptProperties();
  var expected = properties.getProperty("ADMIN_PASSWORD");
  var secret = properties.getProperty("TOKEN_SECRET");
  if (!expected || !secret) throw new Error("Server secrets are not configured");
  if (!safeEqual_(String(password || ""), expected)) throw new Error("Incorrect administrator password");
  var issuedAt = Date.now();
  var nonce = Utilities.getUuid().replace(/-/g, "");
  var payload = issuedAt + "." + nonce;
  var signature = sign_(payload, secret);
  return jsonResponse_({ ok: true, data: { token: payload + "." + signature, expiresAt: issuedAt + TOKEN_TTL_MS } });
}

function verifyToken_(token) {
  var parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("Unauthorized session");
  var issuedAt = Number(parts[0]);
  if (!isFinite(issuedAt) || Date.now() - issuedAt > TOKEN_TTL_MS || issuedAt > Date.now() + 60000) throw new Error("Admin session expired");
  var secret = PropertiesService.getScriptProperties().getProperty("TOKEN_SECRET");
  if (!secret || !safeEqual_(parts[2], sign_(parts[0] + "." + parts[1], secret))) throw new Error("Unauthorized session");
}

function updateMasterSite_(request) {
  var siteId = required_(request.siteId, "Site ID");
  var latitude = Number(request.latitude), longitude = Number(request.longitude);
  if (!isFinite(latitude) || Math.abs(latitude) > 90) throw new Error("Invalid latitude");
  if (!isFinite(longitude) || Math.abs(longitude) > 180) throw new Error("Invalid longitude");

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = sheetByGid_(MASTER_GID);
    var table = sheet.getDataRange().getValues();
    var headers = headerLookup_(table[0]);
    var siteColumn = column_(headers, ["site id", "site#", "site"]);
    var row = findRow_(table, siteColumn, siteId);
    if (row < 1) throw new Error("Site ID was not found in MASTER");

    setCell_(sheet, row, headers, ["new fme cluster", "fme", "owner"], required_(request.owner, "FME name"));
    setCell_(sheet, row, headers, ["latitude", "lat"], latitude);
    setCell_(sheet, row, headers, ["longitude", "lng", "long"], longitude);
    setCell_(sheet, row, headers, ["em-msp", "em msp", "power owner"], clean_(request.powerOwner));
    setCell_(sheet, row, headers, ["connectivity type", "connectivity"], clean_(request.connectivity));
    setCell_(sheet, row, headers, ["site type", "type"], clean_(request.siteType));
    audit_("MASTER_UPDATE", siteId, request);
    return { siteId: siteId, updated: true };
  } finally { lock.releaseLock(); }
}

function upsertRestriction_(request) {
  var siteId = required_(request.siteId, "Site ID");
  var reason = required_(request.reason, "Restriction reason");
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sheet = sheetByGid_(RESTRICTIONS_GID);
    var table = sheet.getDataRange().getValues();
    var headers = headerLookup_(table[0]);
    var siteColumn = column_(headers, ["site id", "site#", "site"]);
    var row = findRow_(table, siteColumn, siteId);
    if (row < 1) {
      sheet.appendRow([nextSequence_(table), siteId, clean_(request.region), clean_(request.district), reason]);
    } else {
      setCell_(sheet, row, headers, ["region"], clean_(request.region));
      setCell_(sheet, row, headers, ["distrcit", "district"], clean_(request.district));
      setCell_(sheet, row, headers, ["access/no photography", "reason", "restriction"], reason);
    }
    audit_("RESTRICTION_UPSERT", siteId, request);
    return { siteId: siteId, updated: true };
  } finally { lock.releaseLock(); }
}

function sheetByGid_(gid) {
  var id = PropertiesService.getScriptProperties().getProperty("SHEET_ID") || DEFAULT_SHEET_ID;
  var spreadsheet = SpreadsheetApp.openById(id);
  var sheet = spreadsheet.getSheets().filter(function(item) { return item.getSheetId() === Number(gid); })[0];
  if (!sheet) throw new Error("Configured sheet tab was not found");
  return sheet;
}

function headerLookup_(headers) {
  var result = {};
  headers.forEach(function(header, index) { result[clean_(header).toLowerCase().replace(/[\s_-]+/g, " ")] = index; });
  return result;
}

function column_(headers, aliases) {
  for (var i = 0; i < aliases.length; i++) if (headers[aliases[i]] !== undefined) return headers[aliases[i]];
  throw new Error("Required sheet column is missing: " + aliases[0]);
}

function findRow_(table, column, value) {
  var target = clean_(value).toUpperCase();
  for (var row = 1; row < table.length; row++) if (clean_(table[row][column]).toUpperCase() === target) return row;
  return -1;
}

function setCell_(sheet, zeroBasedRow, headers, aliases, value) {
  var column = column_(headers, aliases);
  sheet.getRange(zeroBasedRow + 1, column + 1).setValue(value);
}

function nextSequence_(table) {
  var values = table.slice(1).map(function(row) { return Number(row[0]); }).filter(function(value) { return isFinite(value); });
  return values.length ? Math.max.apply(null, values) + 1 : 1;
}

function audit_(action, siteId, request) {
  var id = PropertiesService.getScriptProperties().getProperty("SHEET_ID") || DEFAULT_SHEET_ID;
  var spreadsheet = SpreadsheetApp.openById(id);
  var sheet = spreadsheet.getSheetByName("Admin Audit") || spreadsheet.insertSheet("Admin Audit");
  if (sheet.getLastRow() === 0) sheet.appendRow(["Timestamp", "Action", "Site ID", "Details"]);
  var safe = JSON.parse(JSON.stringify(request));
  delete safe.token; delete safe.password;
  sheet.appendRow([new Date(), action, siteId, JSON.stringify(safe)]);
}

function sign_(payload, secret) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, secret)).replace(/=+$/g, "");
}
function safeEqual_(left, right) {
  left = String(left); right = String(right);
  if (left.length !== right.length) return false;
  var mismatch = 0;
  for (var i = 0; i < left.length; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}
function required_(value, label) { var cleaned = clean_(value); if (!cleaned) throw new Error(label + " is required"); return cleaned; }
function clean_(value) { return String(value === null || value === undefined ? "" : value).trim(); }
function jsonResponse_(payload) { return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON); }

var PMR_TAB_NAME = /^PMR (\d{4}-(?:0[1-9]|1[0-2]))$/;
var PMR_MAX_ASSIGNMENTS = 5000;
var PMR_CHANGE_COLUMNS = 5;
var PMR_ASSIGNMENT_COLUMNS = 6;

function pmrWorkbook_() {
  var properties = PropertiesService.getScriptProperties();
  return SpreadsheetApp.openById(properties.getProperty("PMR_SHEET_ID") || properties.getProperty("SHEET_ID") || DEFAULT_SHEET_ID);
}

function pmrTabName_(value) {
  var name = "PMR " + clean_(value);
  if (!PMR_TAB_NAME.test(name)) throw new Error("Choose a valid PMR month");
  return name;
}

function pmrMonths_() {
  return pmrWorkbook_().getSheets().reduce(function(months, sheet) {
    var match = sheet.getName().match(PMR_TAB_NAME);
    if (match && sheet.getLastRow() > 1) months.push(match[1]);
    return months;
  }, []).sort().reverse();
}

function readPmrMonth_(month) {
  var name = pmrTabName_(month);
  var workbook = pmrWorkbook_();
  var assignments = readPmrTab_(workbook.getSheetByName(name), PMR_ASSIGNMENT_COLUMNS);
  var approvals = readPmrTab_(workbook.getSheetByName(changePmrTabName_(month)), PMR_CHANGE_COLUMNS);
  var activeMonth = Utilities.formatDate(new Date(), "Asia/Riyadh", "yyyy-MM");
  var changes = month === activeMonth ? approvals.rows : [];
  return {
    version: assignments.version,
    assignmentSchema: 2,
    changeVersion: approvals.version,
    approvedTcnSites: Array.from(new Set(approvals.rows.map(function(row) { return String(row[0]); }))),
    assignments: assignments.rows.map(function(row) {
      return {
        siteId: String(row[0]), fme: String(row[1]), category: row[2],
        complete: row[3] === true, workTypes: readPmrWorkTypes_(row[5])
      };
    }),
    changes: changes.map(function(row) {
      return { siteId: String(row[0]), changeId: String(row[1]), start: row[2], end: row[3] };
    })
  };
}

function readPmrWorkTypes_(value) {
  if (!value) return [];
  try {
    var types = JSON.parse(value);
    return Array.isArray(types) ? types.filter(function(type) { return typeof type === "string"; }) : [];
  } catch (error) {
    return [];
  }
}

function readPmrTab_(sheet, width) {
  if (!sheet || sheet.getLastRow() < 2) return { version: "", rows: [] };
  var values = sheet.getRange(1, 1, sheet.getLastRow(), Math.min(width, sheet.getMaxColumns())).getValues();
  return { version: String(values[0][4] || ""), rows: values.slice(1).filter(function(row) { return !!row[0]; }) };
}

function pmrVersion_(sheet) {
  return sheet && sheet.getLastRow() > 1 ? String(sheet.getRange("E1").getValue()) : "";
}

function changePmrTabName_(month) {
  return pmrTabName_(month).replace("PMR ", "PMR Changes ");
}

function publishPmrMonth_(request) {
  var tabName = pmrTabName_(request.month);
  if (!Array.isArray(request.assignments) || !request.assignments.length || request.assignments.length > PMR_MAX_ASSIGNMENTS) {
    throw new Error("Upload between 1 and " + PMR_MAX_ASSIGNMENTS + " PMR assignments");
  }

  var seen = Object.create(null);
  var rows = request.assignments.map(function(item) {
    var siteId = clean_(item.siteId).toUpperCase();
    var fme = clean_(item.fme).replace(/\s+/g, " ");
    var category = item.category;
    if (!siteId || !fme || /[\u0000-\u001f\u007f]/.test(siteId + fme) ||
        ["mdu", "wireless", "sceco", "wifi", "other"].indexOf(category) === -1) {
      throw new Error("The upload contains an invalid PMR assignment");
    }
    var key = JSON.stringify([fme.toLowerCase(), siteId]);
    if (seen[key]) throw new Error("The upload contains a duplicate PMR assignment");
    seen[key] = true;
    // Escape spreadsheet formulas while keeping names and site IDs as text.
    var literalName = /^[=+@'-]/.test(fme) ? "'" + fme : fme;
    var workTypes = Array.isArray(item.workTypes) ? item.workTypes.map(clean_) : [];
    var typeData = JSON.stringify(workTypes);
    if (typeData.length > 50000) throw new Error("Too many PMR types for site " + siteId);
    return ["'" + siteId, literalName, category, item.complete === true, "", typeData];
  });

  return writePmrTab_(tabName, request.expectedVersion, ["Site ID", "FME", "Category", "Completed on upload", "", "PMR types from workbook"], rows);
}

function publishPmrChanges_(request) {
  var month = clean_(request.month);
  var tabName = changePmrTabName_(month);
  if (!Array.isArray(request.changes) || !request.changes.length || request.changes.length > PMR_MAX_ASSIGNMENTS) {
    throw new Error("Upload between 1 and " + PMR_MAX_ASSIGNMENTS + " Change IDs");
  }
  var monthStart = Date.parse(month + "-01T00:00:00+03:00");
  var numbers = month.split("-").map(Number);
  var monthEnd = Date.UTC(numbers[0], numbers[1], 1) - 3 * 60 * 60 * 1000;
  var seen = Object.create(null);
  var rows = request.changes.map(function(item) {
    var siteId = clean_(item.siteId).toUpperCase();
    var changeId = clean_(item.changeId);
    var start = item.start, end = item.end;
    if (!/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(siteId) || !/^[A-Z0-9][A-Z0-9_-]{0,79}$/.test(changeId) ||
        !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start || end < monthStart || start >= monthEnd) {
      throw new Error("The upload contains an invalid Change ID or validity period");
    }
    var key = siteId + "|" + changeId;
    if (seen[key]) throw new Error("The upload contains a duplicate Change ID");
    seen[key] = true;
    return ["'" + siteId, "'" + changeId, start, end, ""];
  });
  return writePmrTab_(tabName, request.expectedVersion, ["Site ID", "Change ID", "Valid from", "Valid until", ""], rows);
}

function writePmrTab_(tabName, expectedVersion, columns, rows) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var workbook = pmrWorkbook_();
    var sheet = workbook.getSheetByName(tabName);
    if (pmrVersion_(sheet) !== clean_(expectedVersion)) throw new Error("This month's upload changed. Review it before publishing again.");
    if (!sheet) sheet = workbook.insertSheet(tabName);

    var count = rows.length;
    var version = Utilities.getUuid();
    columns[4] = version;
    rows.unshift(columns);
    var previousRows = sheet.getLastRow();
    while (rows.length < previousRows) rows.push(Array(columns.length).fill(""));
    if (rows.length > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), rows.length - sheet.getMaxRows());
    if (columns.length > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), columns.length - sheet.getMaxColumns());
    sheet.getRange(1, 1, rows.length, columns.length).setValues(rows);
    SpreadsheetApp.flush();
    return { version: version, count: count };
  } finally { lock.releaseLock(); }
}

var DIRECTORY_STATUS = "Directory Status";

function directoryTable_(gid) {
  var sheet = sheetByGid_(gid);
  var values = sheet.getDataRange().getValues();
  return { sheet: sheet, values: values, headers: headerLookup_(values[0]) };
}

function directoryText_(value) {
  var text = clean_(value);
  return /^[=+@'-]/.test(text) ? "'" + text : text;
}

function directoryCoordinate_(value, limit, label) {
  var number = Number(value);
  if (!clean_(value) || typeof value === "boolean" || !Number.isFinite(number) || Math.abs(number) > limit) {
    throw new Error("Enter a valid " + label);
  }
  return number;
}

function directoryRowEdit_(table, row, edits) {
  var sheet = table.sheet;
  var width = table.values[0].length;
  var index = row < 1 ? table.values.length : row;
  if (index >= sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), index + 1 - sheet.getMaxRows());
  var range = sheet.getRange(index + 1, 1, 1, width);
  var original = table.values[index] || Array(width).fill("");
  var formulas = range.getFormulas()[0];
  var before = original.map(function(value, column) {
    if (formulas[column]) return formulas[column];
    return typeof value === "string" && /^[=+@'-]/.test(value) ? "'" + value : value;
  });
  var after = before.slice();
  edits.forEach(function(edit) { after[edit[0]] = edit[1]; });
  return { range: range, before: before, after: after };
}

function commitDirectoryEdits_(edits, action, siteId, request) {
  var attempted = [];
  try {
    edits.forEach(function(edit) {
      attempted.push(edit);
      edit.range.setValues([edit.after]);
    });
    SpreadsheetApp.flush();
  } catch (error) {
    try {
      attempted.reverse().forEach(function(edit) { edit.range.setValues([edit.before]); });
      SpreadsheetApp.flush();
    } catch (rollbackError) {
      throw new Error("Could not confirm whether " + siteId + " was saved. Refresh the directory before retrying.");
    }
    throw error;
  }
  try {
    audit_(action, siteId, request);
  } catch (error) {
    console.error("Could not write directory audit: " + error.message);
  }
}

function photoDirectoryEdits_(siteId, photography, details) {
  var table = directoryTable_(RESTRICTIONS_GID);
  var headers = table.headers;
  var siteColumn = column_(headers, ["site id", "site#", "site"]);
  var related = [];
  for (var row = 1; row < table.values.length; row++) {
    if (clean_(table.values[row][siteColumn]).toUpperCase() === siteId.toUpperCase()) related.push(row);
  }
  var numberColumn = headers["#"];
  var region = column_(headers, ["region"]);
  var district = column_(headers, ["distrcit", "district"]);
  var reason = column_(headers, ["access/no photography", "reason", "restriction"]);
  if (photography === "allowed") {
    return related.map(function(row) {
      var clear = [[siteColumn, ""], [region, ""], [district, ""], [reason, ""]];
      if (numberColumn !== undefined) clear.push([numberColumn, ""]);
      return directoryRowEdit_(table, row, clear);
    });
  }

  var edits = [[siteColumn, "'" + siteId], [region, directoryText_(details.region)],
    [district, directoryText_(details.district)], [reason, directoryText_(details.reason)]];
  if (!related.length && numberColumn !== undefined) edits.push([numberColumn, nextSequence_(table.values)]);
  return (related.length ? related : [-1]).map(function(row) { return directoryRowEdit_(table, row, edits); });
}

function saveDirectorySite_(request) {
  var siteId = required_(request.siteId, "Site ID");
  var creating = request.create === true;
  if (creating) siteId = siteId.toUpperCase();
  if (siteId.length > 100 || /[\u0000-\u001f\u007f]/.test(siteId)) throw new Error("Enter a valid Site ID");
  var latitude = directoryCoordinate_(request.latitude, 90, "latitude");
  var longitude = directoryCoordinate_(request.longitude, 180, "longitude");
  if (latitude === 0 && longitude === 0) throw new Error("Enter the site's actual coordinates");

  var photography = request.photography;
  if (photography !== "allowed" && photography !== "restricted") throw new Error("Choose whether photography is allowed");
  var reason = photography === "restricted" ? required_(request.reason, "Restriction reason") : "";

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var table = directoryTable_(MASTER_GID);
    var headers = table.headers;
    var siteColumn = column_(headers, ["site id", "site#", "site"]);
    var row = findRow_(table.values, siteColumn, siteId);
    if (creating && row > 0) throw new Error("This Site ID already exists. Search active and removed sites.");
    if (!creating && row < 1) throw new Error("Site ID was not found in MASTER");
    if (!creating && isDirectorySiteArchived_(table.values[row][headers["directory status"]])) {
      throw new Error("Restore this site before editing it");
    }

    var master = [
      [column_(headers, ["latitude", "lat"]), latitude],
      [column_(headers, ["longitude", "lng", "long"]), longitude],
      [column_(headers, ["new fme cluster", "fme", "owner"]), directoryText_(request.owner)],
      [column_(headers, ["em-msp", "em msp", "power owner"]), directoryText_(request.powerOwner)],
      [column_(headers, ["connectivity type", "connectivity"]), directoryText_(request.connectivity)],
      [column_(headers, ["site type", "type"]), directoryText_(request.siteType)]
    ];
    if (creating) master.push([siteColumn, "'" + siteId]);
    var photoEdits = photoDirectoryEdits_(siteId, photography, {
      region: request.region, district: request.district, reason: reason
    });
    var edits = [directoryRowEdit_(table, row, master)].concat(photoEdits);
    commitDirectoryEdits_(edits, creating ? "MASTER_CREATE" : "MASTER_UPDATE", siteId, request);
    return { siteId: siteId, updated: true };
  } finally {
    lock.releaseLock();
  }
}

function isDirectorySiteArchived_(value) {
  return clean_(value).toLowerCase() === "archived";
}

function setDirectorySiteArchived_(request) {
  var siteId = required_(request.siteId, "Site ID");
  if (typeof request.archived !== "boolean") throw new Error("Choose whether to remove or restore this site");
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var table = directoryTable_(MASTER_GID);
    var siteColumn = column_(table.headers, ["site id", "site#", "site"]);
    var row = findRow_(table.values, siteColumn, siteId);
    if (row < 1) throw new Error("Site ID was not found in MASTER");
    var columnIndex = table.headers["directory status"];
    if (isDirectorySiteArchived_(table.values[row][columnIndex]) === request.archived) return { siteId: siteId, archived: request.archived };

    if (columnIndex === undefined) {
      columnIndex = table.values[0].length;
      if (columnIndex >= table.sheet.getMaxColumns()) table.sheet.insertColumnsAfter(table.sheet.getMaxColumns(), 1);
      table.sheet.getRange(1, columnIndex + 1).setValue(DIRECTORY_STATUS);
    }
    var cell = table.sheet.getRange(row + 1, columnIndex + 1);
    commitDirectoryEdits_([{
      range: cell, before: [cell.getValue()], after: [request.archived ? "archived" : ""]
    }], request.archived ? "MASTER_ARCHIVE" : "MASTER_RESTORE", siteId, request);
    return { siteId: siteId, archived: request.archived };
  } finally {
    lock.releaseLock();
  }
}

var TCN_PROFILE_PREFIX = "TCN_PROFILE_";

function tcnProfileKey_(fme) {
  var normalized = clean_(fme).replace(/\s+/g, " ").toLowerCase();
  if (normalized === "nabeel") normalized = "nabeel jaan";
  return TCN_PROFILE_PREFIX + encodeURIComponent(normalized);
}

function tcnProfileName_(fme) {
  return tcnProfileKey_(fme) === tcnProfileKey_("nabeel jaan") ? "Nabeel Jaan" : clean_(fme);
}

function defaultTcnProfile_(fme) {
  if (tcnProfileKey_(fme) !== tcnProfileKey_("nabeel jaan")) return null;
  return { fme: "Nabeel Jaan", team: "Nabeel Jaan", whatsapp: "0508130494", mobile: "0508130494", company: "MME", operator: "STC" };
}

function readStoredTcnProfile_(properties, fme) {
  var value = properties.getProperty(tcnProfileKey_(fme));
  return value ? JSON.parse(value) : defaultTcnProfile_(fme);
}

function readTcnProfile_(params) {
  var month = clean_(params.month);
  var fme = required_(params.fme, "FME");
  var tab = pmrTabName_(month);
  var current = Utilities.formatDate(new Date(), "Asia/Riyadh", "yyyy-MM");
  if (month !== current) return { profile: null };

  var key = tcnProfileKey_(fme);
  var assignments = readPmrTab_(pmrWorkbook_().getSheetByName(tab), PMR_ASSIGNMENT_COLUMNS);
  var listed = assignments.rows.some(function(row) { return tcnProfileKey_(row[1]) === key; });
  if (!listed) return { profile: null };

  var profile = readStoredTcnProfile_(PropertiesService.getScriptProperties(), fme);
  return { profile: profile ? {
    team: profile.team, whatsapp: profile.whatsapp, mobile: profile.mobile, company: profile.company, operator: profile.operator
  } : null };
}

function listTcnProfiles_() {
  var properties = PropertiesService.getScriptProperties();
  var entries = {};
  var names = {};
  var stored = properties.getProperties();
  Object.keys(stored).filter(function(key) { return key.indexOf(TCN_PROFILE_PREFIX) === 0; }).forEach(function(key) {
    entries[key] = JSON.parse(stored[key]);
    names[key] = entries[key].fme;
  });

  var fallback = defaultTcnProfile_("nabeel jaan");
  var nabeelKey = tcnProfileKey_(fallback.fme);
  if (!entries[nabeelKey]) entries[nabeelKey] = fallback;
  names[nabeelKey] = entries[nabeelKey].fme;

  var months = pmrMonths_();
  if (months.length) {
    var sheet = pmrWorkbook_().getSheetByName(pmrTabName_(months[0]));
    readPmrTab_(sheet, PMR_ASSIGNMENT_COLUMNS).rows.forEach(function(row) {
      if (row[1]) names[tcnProfileKey_(row[1])] = tcnProfileName_(row[1]);
    });
  }
  var profiles = Object.keys(names).map(function(key) {
    return entries[key] || { fme: names[key], team: names[key], whatsapp: "", mobile: "", company: "MME", operator: "STC" };
  });
  profiles.sort(function(a, b) { return a.fme.localeCompare(b.fme); });
  return { profiles: profiles };
}

function cleanTcnProfile_(input) {
  if (!input || typeof input !== "object") throw new Error("Enter valid TCN message details");
  var profile = {
    fme: tcnProfileName_(required_(input.fme, "FME")),
    team: required_(input.team, "Team name"),
    whatsapp: required_(input.whatsapp, "WhatsApp contact"),
    mobile: required_(input.mobile, "Mobile number"),
    company: required_(input.company, "Company"),
    operator: required_(input.operator, "Operator")
  };
  Object.keys(profile).forEach(function(field) {
    if (profile[field].length > 120 || /[\u0000-\u001f\u007f]/.test(profile[field])) {
      throw new Error("Use single-line TCN profile details of at most 120 characters");
    }
  });
  [profile.whatsapp, profile.mobile].forEach(function(value) {
    var digits = value.replace(/\D/g, "");
    if (!/^\+?[\d() -]+$/.test(value) || digits.length < 7 || digits.length > 15) {
      throw new Error("Enter a valid WhatsApp contact and mobile number");
    }
  });
  return profile;
}

function saveTcnProfile_(request) {
  var profile = cleanTcnProfile_(request.profile);
  var properties = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    properties.setProperty(tcnProfileKey_(profile.fme), JSON.stringify(profile));
    return { profile: profile };
  } finally {
    lock.releaseLock();
  }
}

function importTcnProfiles_(request) {
  if (!Array.isArray(request.contacts) || request.contacts.length < 1 || request.contacts.length > 200) {
    throw new Error("Choose a workbook with 1 to 200 FME contacts");
  }
  var profiles = request.contacts.map(function(contact) {
    return cleanTcnProfile_({
      fme: contact.name, team: tcnProfileName_(contact.name), whatsapp: contact.phone,
      mobile: contact.phone, company: "MME", operator: "STC"
    });
  });
  var properties = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var updates = {};
    profiles.forEach(function(profile) {
      var key = tcnProfileKey_(profile.fme);
      if (!readStoredTcnProfile_(properties, profile.fme)) updates[key] = JSON.stringify(profile);
    });
    var count = Object.keys(updates).length;
    if (count) properties.setProperties(updates);
    return { count: count, kept: profiles.length - count };
  } finally {
    lock.releaseLock();
  }
}
