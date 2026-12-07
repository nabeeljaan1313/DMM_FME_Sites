# DMM Field Operations

A mobile-first field operations workspace for Dammam FMEs. The frontend is a buildless static application designed for Cloudflare Pages. It reads live operational data from Google Sheets and uses a small Google Apps Script gateway for authenticated admin edits.

## Included tools

- **Sites home** — instant site search, clickable FME/FTK/unassigned filters, highly readable clickable cards, detail/copy actions, direct Maps links and integrated no-photo reasons.
- **Nearby** — radius search from a Site ID, coordinates, a Maps link or the phone's current location.
- **PMR Planner** — monthly FME assignments, Change IDs and validity, category and photography markers, completion tracking, and Google Maps daily routes. Paste site IDs for an ad hoc plan.
- **Admin** — add or edit MASTER sites, manage photography rules, and remove or restore sites from the active directory.

The previous WNI module and previous admin panel were removed.

## Data sources

The application reads these public Google Sheet tabs:

| Purpose | GID | Required columns |
|---|---:|---|
| MASTER | `0` | Site ID, EM-MSP, Latitude, Longitude, NEW FME Cluster, Connectivity Type, Site Type |
| No Photo | `1862410985` | #, Site ID, Region, Distrcit, Access/No photography |

Identifiers are configured in `assets/config.js`.

## Enable Admin editing

The public Cloudflare frontend must not contain a Google password or service-account key. Admin writes therefore use the included Apps Script gateway.

1. Open the Google Sheet and choose **Extensions → Apps Script**.
2. Paste the contents of `apps-script/Code.gs` into the editor.
3. Open **Project Settings → Script Properties** and add:
   - `ADMIN_PASSWORD`: your private dashboard password.
   - `TOKEN_SECRET`: a random secret of at least 32 characters.
   - `SHEET_ID`: optional; the production workbook ID is already the default.
4. Choose **Deploy → New deployment → Web app**.
5. Set **Execute as: Me** and **Who has access: Anyone**.
6. Copy the `/exec` URL and set it as `ADMIN_API_URL` in `assets/config.js`.

Admin sessions expire after eight hours. Every edit is also recorded in an automatically created `Admin Audit` sheet without passwords or session tokens.

## Manage the site directory

Open **Admin → Add site**, or select a Site ID from the active directory. Site ID, latitude, longitude and photography access are required. FME, power owner, connectivity and site type are optional. When photography is restricted, enter the reason and, if available, the region and district. Admin saves site details to MASTER and photography rules to the No Photo tab.

**Remove site** marks the row as archived in MASTER's `Directory Status` column. Archived sites are hidden from the active directory and its maps. Open **Admin → Removed** to restore a site. Historical PMR assignments still contain their Site IDs.

If you already have a gateway deployment, update it to a new version of `apps-script/Code.gs` under **Deploy → Manage deployments** before using the new directory controls. Keep the existing web app URL in `assets/config.js`.

## Monthly PMR workflow

1. Deploy the latest `apps-script/Code.gs` to the existing Apps Script web app URL. In **Deploy → Manage deployments**, edit the deployment and select a new version. The setup for Admin editing above also applies to PMR.
2. Open **Admin → Monthly PMR uploads**. Choose the report month, upload the PMR `.xlsx`, review skipped rows and publish. The importer reads `Site #`, `FME`, `PM OWS WO Type` and optional `Status` from the `DB` tab. `WL` and `WL + MDU` share the Wireless map color. MDU, SCECO and Wi-Fi have separate map colors. Unrecognized work types appear under Other with their workbook labels. The import keeps all rows with a Site ID, combines types for repeated sites assigned to the same FME, and strips trailing FME phone numbers. Republish a previously imported month to recover its original PMR types.
3. Upload the approved Change Request export in the same Admin section, using the same month. The CSV uses `Opco Site Id` when that column exists, plus Change ID, planned timestamps and approval status. The planner shows approved TCNs (Change IDs), their Riyadh-time validity, and a Copy TCN button. When the report month ends in Riyadh, the IDs are hidden and the monthly coverage count remains available.
4. Open **Planner → Monthly** and select the FME name. Expand the Remaining PMR or Completed PMR list to track the selected FME’s assignments. Completed sites can be restored to Remaining or deleted from the personal plan. Additions, completion and deletion are saved in the browser by month and FME. The published monthly workbook and Change Requests are shared across devices. Coordinates and no-photography rules come from the live site directory. Sites without coordinates remain in the list.

Use **Planner → Monthly plan** to see the selected FME’s PMR count. A site can be marked complete in the Remaining PMR list or by opening its map pin and selecting **Complete PMR**.

Use **Planner → TCN** to search approved TCNs by Site ID for the selected month and FME. **Copy message** fills the site, FME, TCN number and proposed Riyadh entry time five minutes after copying. The copy action checks that the proposed entry is within the TCN’s validity. **Not approved** shows the MASTER power owner for every site without an approved TCN. TAWAL-owned sites are highlighted, including regional TAWAL owner labels. **Copy TAWAL sites** copies only those sites for the selected FME and month.

Open **Admin → TCN message profiles** to edit a profile or import missing contact profiles from the PMR workbook. Existing profiles are kept on import. Profiles are shared across devices and saved through the authenticated Apps Script gateway. The TCN page reads the selected FME’s profile to format the clipboard message. Deploy the latest `apps-script/Code.gs` to enable Admin-managed profiles.

The gateway stores the selected columns in `PMR YYYY-MM` and `PMR Changes YYYY-MM` workbook tabs. They are readable through the planner. Set the optional `PMR_SHEET_ID` script property to store them in a separate workbook. Publishing again replaces that month's selected upload after confirmation.

## Deploy to Cloudflare Pages

This project does not need Node, npm or a build command.

1. Push this folder to a Git repository.
2. In Cloudflare, create a **Pages** project and connect the repository.
3. Framework preset: **None**.
4. Build command: leave empty.
5. Build output directory: `/`.
6. Deploy.

Cloudflare will serve `index.html`. The `_headers` file adds baseline browser security headers while permitting the external services used by the app.

## Local preview

ES modules need an HTTP server rather than opening `index.html` directly:

```powershell
python -m http.server 4173 --directory .
```

Then open `http://localhost:4173`.

## Architecture

- `index.html` — responsive application shell.
- `assets/styles.css` — shared design system and responsive layouts.
- `assets/app.js` and `assets/site-admin.js` — site data, navigation, Nearby and the Admin directory.
- `assets/planner.js` and `assets/monthly-planner.js` — manual routes, monthly assignments and map markers.
- `assets/pmr-data.js`, `assets/pmr-import.js` and `assets/workbook.js` — PMR and Change Request parsing, review and publishing.
- `assets/config.js` — public workbook IDs and Apps Script deployment URL.
- `apps-script/Code.gs` — private write gateway; deploy in Apps Script, not Cloudflare.
- `_headers` — Cloudflare Pages security headers.

## License

MIT — Copyright © 2026 Nabeel Jaan.
