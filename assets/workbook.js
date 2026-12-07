// Read the cells needed by the PMR importer without loading ZIP entries, links or macros
// that are unrelated to the workbook's DB sheet.
const MAX_WORKBOOK_BYTES = 12 * 1024 * 1024;
const MAX_XML_BYTES = 20 * 1024 * 1024;
const utf8 = new TextDecoder();

async function openWorkbook(file) {
  if (file.size > MAX_WORKBOOK_BYTES) throw new Error("Choose an Excel file smaller than 12 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const zip = new DataView(bytes.buffer);
  const entries = new Map();
  let end = bytes.length - 22;

  while (end >= Math.max(0, bytes.length - 65557)) {
    if (zip.getUint32(end, true) === 0x06054b50 && end + 22 + zip.getUint16(end + 20, true) === bytes.length) break;
    end--;
  }
  if (end < Math.max(0, bytes.length - 65557)) throw new Error("This file is not a readable .xlsx workbook.");

  const count = zip.getUint16(end + 10, true);
  let offset = zip.getUint32(end + 16, true);
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || zip.getUint32(offset, true) !== 0x02014b50) throw new Error("The workbook ZIP directory is invalid.");
    const nameLength = zip.getUint16(offset + 28, true);
    const name = utf8.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    entries.set(name, {
      method: zip.getUint16(offset + 10, true),
      compressedSize: zip.getUint32(offset + 20, true),
      size: zip.getUint32(offset + 24, true),
      start: zip.getUint32(offset + 42, true)
    });
    offset += 46 + nameLength + zip.getUint16(offset + 30, true) + zip.getUint16(offset + 32, true);
  }

  return async (name, optional = false) => {
    const entry = entries.get(name);
    if (!entry && optional) return null;
    if (!entry || entry.size > MAX_XML_BYTES || entry.start + 30 > bytes.length ||
        zip.getUint32(entry.start, true) !== 0x04034b50) throw new Error("This workbook has an unsupported or oversized worksheet.");
    const start = entry.start + 30 + zip.getUint16(entry.start + 26, true) + zip.getUint16(entry.start + 28, true);
    if (start + entry.compressedSize > bytes.length) throw new Error("The workbook ZIP data is incomplete.");
    const compressed = bytes.subarray(start, start + entry.compressedSize);
    let xml;
    if (entry.method === 0 && entry.compressedSize === entry.size) xml = utf8.decode(compressed);
    else if (entry.method === 8) xml = await unzipXml(compressed, entry.size);
    else throw new Error("This workbook uses unsupported compression.");

    const document = new DOMParser().parseFromString(xml, "application/xml");
    if (elements(document, "parsererror").length) throw new Error("A workbook XML file could not be read.");
    return document;
  };
}

async function unzipXml(compressed, size) {
  const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const output = new Uint8Array(size);
  let offset = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      if (offset + value.length > size) throw new Error("A workbook ZIP entry exceeds its declared size.");
      output.set(value, offset);
      offset += value.length;
    }
  } finally {
    await reader.cancel();
  }
  if (offset !== size) throw new Error("A workbook ZIP entry is incomplete.");
  return utf8.decode(output);
}

function elements(node, tag) {
  return Array.from(node?.getElementsByTagNameNS("*", tag) ?? []);
}

function cellText(element) {
  return elements(element, "t").filter((text) => text.parentElement.localName !== "rPh")
    .map((text) => text.textContent).join("");
}

function columnIndex(reference) {
  const letters = reference.match(/^[A-Z]+(?=\d+$)/i)?.[0];
  if (!letters) return -1;
  return [...letters.toUpperCase()].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

export async function readDbSheet(file) {
  const read = await openWorkbook(file);
  const [workbook, relationships, strings] = await Promise.all([
    read("xl/workbook.xml"), read("xl/_rels/workbook.xml.rels"), read("xl/sharedStrings.xml", true)
  ]);
  const db = elements(workbook, "sheet").find((sheet) => sheet.getAttribute("name")?.trim().toUpperCase() === "DB");
  if (!db) throw new Error('The workbook must include a sheet named "DB".');
  const relationId = Array.from(db.attributes).find((attr) => attr.localName === "id")?.value;
  const relation = elements(relationships, "Relationship").find((item) => item.getAttribute("Id") === relationId);
  const target = relation?.getAttribute("Target");
  if (!target || relation.getAttribute("TargetMode") === "External") throw new Error("The DB worksheet could not be opened.");
  const path = new URL(target, "https://workbook.invalid/xl/workbook.xml");
  if (path.origin !== "https://workbook.invalid" || !path.pathname.startsWith("/xl/")) throw new Error("The DB worksheet path is invalid.");
  const sheet = await read(decodeURIComponent(path.pathname.slice(1)));
  const shared = elements(strings, "si").map(cellText);

  return elements(sheet, "row").map((row) => {
    const values = [];
    for (const cell of elements(row, "c")) {
      const index = columnIndex(cell.getAttribute("r") || "");
      if (index < 0 || index >= 16384) continue;
      const type = cell.getAttribute("t");
      const value = elements(cell, "v")[0]?.textContent ?? "";
      if (type === "s" && value !== "") values[index] = shared[Number(value)] ?? "";
      else values[index] = type === "inlineStr" ? cellText(cell) : value;
    }
    return {number: Number(row.getAttribute("r")), values};
  });
}
