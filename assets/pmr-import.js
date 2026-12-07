import {rememberTcnContacts} from "./tcn-view.js";
import {parseCSV} from "./csv.js";
import {currentPmrMonth, monthLabel, parseChangeRows, parseMonthlyRows} from "./pmr-data.js";

export async function fetchPmr(endpoint, action, month, signal) {
  if (!endpoint) throw new Error("The PMR gateway is not configured.");
  const url = new URL(endpoint);
  url.searchParams.set("action", action);
  if (month) url.searchParams.set("month", month);
  const response = await fetch(url, {cache:"no-store", signal});
  if (!response.ok) throw new Error("The PMR gateway could not be reached.");
  const result = await response.json();
  if (!result.ok) throw new Error(result.error || "The PMR gateway could not load this month.");
  if (action === "pmrMonths" ? !Array.isArray(result.data) : !Array.isArray(result.data?.assignments)) {
    throw new Error("The Apps Script gateway needs the PMR update.");
  }
  return result.data;
}

const imports = [
  {
    title:"PMR assignments", extension:".xlsx", field:"assignments", version:"version", action:"publishPmrMonth", schema:2,
    help:"Select the Excel workbook containing DB. Contact numbers are saved on this device for TCN messages.",
    async parse(file) {
      const {readDbSheet} = await import("./workbook.js");
      return parseMonthlyRows(await readDbSheet(file));
    }
  },
  {
    title:"Change Requests", extension:".csv", field:"changes", version:"changeVersion", action:"publishPmrChanges",
    help:"Select the monthly CSV export with planned dates and approval status.",
    async parse(file, month) {
      if (file.size > 12 * 1024 * 1024) throw new Error("Choose a CSV smaller than 12 MB.");
      return parseChangeRows(parseCSV(await file.text()), month);
    }
  }
];

export function mountPmrImports(container, {endpoint, esc, apiPost, getToken, onAuthError}) {
  container.innerHTML = `<div class="pmr-import-grid">${imports.map((source) => `
    <form class="pmr-import-form">
      <div><h3>${source.title}</h3><p>${source.help}</p></div>
      <label class="field-group">Month <input class="text-field" type="month" name="month" required value="${currentPmrMonth()}" pattern="[0-9]{4}-(0[1-9]|1[0-2])"></label>
      <label class="field-group">File <input class="pmr-file" type="file" name="file" accept="${source.extension}" required></label>
      <button type="submit" class="button">Review upload</button>
      <div class="pmr-import-result" aria-live="polite"></div>
    </form>`).join("")}</div>`;

  container.querySelectorAll("form").forEach((form, index) => {
    const source = imports[index];
    const monthField = form.elements.namedItem("month");
    const fileField = form.elements.namedItem("file");
    const review = form.querySelector("button");
    const result = form.querySelector(".pmr-import-result");
    let revision = 0;

    form.addEventListener("change", (event) => {
      if (event.target !== monthField && event.target !== fileField) return;
      revision++;
      result.replaceChildren();
      review.disabled = false;
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const attempt = ++revision;
      const isCurrent = () => form.isConnected && revision === attempt;
      const month = monthField.value;
      const file = fileField.files[0];
      result.classList.remove("pmr-error");
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !file?.name.toLowerCase().endsWith(source.extension)) {
        result.textContent = `Choose a month and a ${source.extension} file.`;
        return;
      }
      review.disabled = true;
      result.textContent = "Reading upload…";

      try {
        const preview = await source.parse(file, month);
        const published = await fetchPmr(endpoint, "pmrMonth", month);
        if (!isCurrent()) return;
        const expectedVersion = published[source.version] || "";
        const rows = preview[source.field];
        const needsUpdate = source.schema && (published.assignmentSchema || 0) < source.schema;
        result.innerHTML = `<p><strong>${rows.length} ready for ${esc(monthLabel(month))}</strong></p>
          ${preview.skipped.length ? `<details><summary>${preview.skipped.length} skipped rows</summary><ul class="pmr-skipped">${preview.skipped.map((row) =>
            `<li>Row ${esc(row.number)}${row.siteId ? ` · ${esc(row.siteId)}` : ""} · ${esc(row.reason)}</li>`).join("")}</ul></details>` : ""}
          ${needsUpdate ? '<p class="pmr-error">Deploy the latest Apps Script version to publish all PMR types.</p>' : ""}
          ${expectedVersion ? '<label class="pmr-replace"><input type="checkbox"> Replace the published file for this month</label>' : ""}
          <button type="button" class="button primary">${expectedVersion ? "Replace upload" : "Publish upload"}</button>`;
        const confirm = result.querySelector("input");
        const publish = result.querySelector("button");
        publish.disabled = Boolean(needsUpdate || confirm);
        if (confirm) {
          confirm.disabled = Boolean(needsUpdate);
          confirm.addEventListener("change", () => { publish.disabled = !confirm.checked; });
        }
        publish.addEventListener("click", async () => {
          publish.disabled = true;
          [monthField, fileField, review].forEach((input) => { input.disabled = true; });
          if (confirm) confirm.disabled = true;
          try {
            const token = getToken();
            if (!token) throw new Error("Admin session expired. Unlock Admin again.");
            const saved = await apiPost(source.action, {token, month, expectedVersion, [source.field]:rows});
            if (isCurrent()) {
              fileField.value = "";
              result.textContent = `Published ${saved.count} for ${monthLabel(month)}.`;
              try {
                rememberTcnContacts(preview.contacts);
              } catch {
                result.textContent += " This device could not save the FME contacts.";
              }
            }
          } catch (error) {
            if (isCurrent()) {
              result.textContent = error.message;
              result.classList.add("pmr-error");
              onAuthError(error);
            }
          } finally {
            [monthField, fileField, review].forEach((input) => { input.disabled = false; });
          }
        });
      } catch (error) {
        if (isCurrent()) {
          result.textContent = error.message;
          result.classList.add("pmr-error");
        }
      } finally {
        if (isCurrent()) review.disabled = false;
      }
    });
  });
}
