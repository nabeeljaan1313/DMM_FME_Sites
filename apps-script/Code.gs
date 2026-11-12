/**
 * DMM Field Operations — secure Google Sheets write gateway.
 *
 * One-time setup in Apps Script > Project Settings > Script Properties:
 *   ADMIN_PASSWORD  A strong private password
 *   TOKEN_SECRET    A long random string (32+ characters)
 *   SHEET_ID        Optional; defaults to the current production workbook
 *
 * Deploy as a Web app: Execute as Me, access Anyone.
 * The public deployment URL belongs in assets/config.js. The password stays here.
 */

var DEFAULT_SHEET_ID = "1Pv0nCKfSs1yVaKil9v9hApeNIh3bsMwebEVduY-LZp0";
var MASTER_GID = 0;
var RESTRICTIONS_GID = 1862410985;
var TOKEN_TTL_MS = 8 * 60 * 60 * 1000;

function doGet() {
  return jsonResponse_({ ok: true, data: { service: "DMM Admin Gateway", status: "ready" } });
}

function doPost(event) {
  try {
    var request = JSON.parse((event && event.postData && event.postData.contents) || "{}");
    if (request.action === "auth") return authenticate_(request.password);
    verifyToken_(request.token);

    var result;
    if (request.action === "updateMasterSite") result = updateMasterSite_(request);
    else if (request.action === "upsertRestriction") result = upsertRestriction_(request);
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
