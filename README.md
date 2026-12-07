# DMM Field Operations

A mobile-first field operations workspace for Dammam FMEs. The frontend is a buildless static application designed for Cloudflare Pages. It reads live operational data from Google Sheets and uses a small Google Apps Script gateway for authenticated admin edits.

## Included tools

- **Sites home** — instant site search, clickable FME/FTK/unassigned filters, highly readable clickable cards, detail/copy actions, direct Maps links and integrated no-photo reasons.
- **Nearby** — radius search from a Site ID, coordinates, a Maps link or the phone's current location.
- **PMR Planner** — monthly FME assignments, Change IDs and validity, category and photography markers, completion tracking, and Google Maps daily routes. Paste site IDs for an ad hoc plan.
- **Admin** — authenticated editing for MASTER details and photography restrictions.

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

## Monthly PMR workflow

1. Deploy the latest `apps-script/Code.gs` to the existing Apps Script web app URL. In **Deploy → Manage deployments**, edit the deployment and select a new version. The setup for Admin editing above also applies to PMR.
2. Open **Admin → Monthly PMR uploads**. Choose the report month, upload the PMR `.xlsx`, review skipped rows and publish. The importer reads `Site #`, `FME`, `PM OWS WO Type` and optional `Status` from the `DB` tab. `WL` and `WL + MDU` share the Wireless map color. MDU, SCECO and Wi-Fi have separate map colors. Unrecognized work types appear under Other with their workbook labels. The import keeps all rows with a Site ID, combines types for repeated sites assigned to the same FME, and strips trailing FME phone numbers. Republish a previously imported month to recover its original PMR types.
3. Upload the approved Change Request export in the same Admin section, using the same month. The CSV uses `Opco Site Id` when that column exists, plus Change ID, planned timestamps and approval status. The planner shows approved IDs, start/end times in Riyadh time, and a Copy ID button. Change IDs are hidden once their report month ends in Riyadh. Historical PMR assignments remain selectable.
4. Open **Planner → Monthly** and select the FME name. Added and completed sites are saved in the browser by month and FME. The published monthly workbook and Change Requests are shared across devices. Coordinates and no-photography rules come from the live site directory. Sites without coordinates remain in the list.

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
- `assets/app.js` — site data, navigation, Nearby and Admin.
- `assets/planner.js` and `assets/monthly-planner.js` — manual routes, monthly assignments and map markers.
- `assets/pmr-data.js`, `assets/pmr-import.js` and `assets/workbook.js` — PMR and Change Request parsing, review and publishing.
- `assets/config.js` — public workbook IDs and Apps Script deployment URL.
- `apps-script/Code.gs` — private write gateway; deploy in Apps Script, not Cloudflare.
- `_headers` — Cloudflare Pages security headers.

## License

MIT — Copyright © 2026 Nabeel Jaan.
