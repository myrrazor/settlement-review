# Developer guide

Start with the [sample walkthrough](../README.md). This guide covers the CSV format, other cases to try, the matching rules, and local tests.

## Local settings

The default server address is `http://127.0.0.1:4313`. If the port is busy, stop the other instance or set `PORT` to a free port before starting. Open the address the server prints. The first build needs npm to download dependencies. After that, the app runs offline. The default database is `data/desk.sqlite`. To use a different file, set `SETTLEMENT_DB` to its path.

## Other cases to try

The counts in this example assume the starter ledger. For a fresh ledger, follow the [disposable rehearsal instructions](../README.md#stop-or-start-fresh).

1. Select `RN-1042` to see a checkout for CRD 1,280.00 and a provider record for CRD 1,240.00. The case lists the CRD 40.00 shortfall with the source file and provider reference.
2. Select `RN-1053`, which still lacks a cash settlement, and click **Wait for evidence**. In **Customer update**, click **Copy update** to get a reply without internal references. You choose where to send it.
3. Click **Import file**, then **Show 2 changed cases**. The file clears `RN-1053` and adds a second settlement to `RN-1044`. The duplicate opens a case. The third row repeats an existing record. Five checkouts still need review, although the customers involved have changed.
4. Open **Activity** on `RN-1053` to see the review and later confirmation. In **Import history**, click **Recheck file** to retrieve its receipt. Rechecking preserves the stored evidence.

## CSV format and upload settings

Open **Import CSV** and click **Preview sample**, or download the [example CSV](../server/sample-settlement.csv) and edit a copy. To preview your own file, click **Choose CSV file**. The preview lists each provider record, its amount, matching checkout, and whether it repeats an existing record. The second table shows how each affected case would change.

The bundled `CSV-CASH-1117` sample adds a cash settlement of CRD 609.19 for `RN-1065` and repeats an existing CRD 1,240.00 record for `RN-1042`. Its receipt shows **1 / 2** under **New / received**. If an import was interrupted, preview the same file again. **Saved receipt** means it went through, while **Import preview** lets you confirm it.

Click **Confirm import** to save the file. In **Import history**, click **View cases** on its receipt. The preview leaves the database untouched, even if the final row fails. Use the line number in the error to correct the file and choose it again.

Use UTF-8, comma-separated fields, and the header from the example. Version 1 accepts one batch per file, up to 250 data rows and 64 KiB. The parser accepts LF or CRLF line endings, a UTF-8 byte order mark, and optional quotes around scalar fields.

| Column | Accepted value |
| --- | --- |
| `schema_version` | `1` on every row |
| `batch_id` | A stable ID starting with `CSV-`, up to 48 characters in total |
| `settlement_id` | The provider's stable record ID, up to 48 characters |
| `reference`, `channel` | A reference and channel that exist together in the checkout ledger. Channels are `Card`, `BNPL`, `Cash`, and `Transfer`. |
| `currency` | `CRD`, a fictional demo currency |
| `amount_minor` | A positive whole number of minor units with up to 11 digits. For CRD 609.19, enter `60919`. |

Use uppercase letters, digits, and hyphens for identifiers. Keep rows in source order. If an identical batch arrives again, the server returns the saved receipt. It rejects changes under a previously used batch or record ID. If another reviewer changes an affected case between preview and confirmation, click **Preview again** to recheck the evidence.

The local default, `SETTLEMENT_UPLOADS=local`, accepts your file or the bundled sample. The shared gallery uses `SETTLEMENT_UPLOADS=sample`, which restricts the server to the bundled file. Set `SETTLEMENT_UPLOADS=disabled` to turn off CSV imports. The two built-in fixture operations still work in every mode.

## Where this fits

A payments team can compare a checkout with a provider settlement before asking the customer to pay again. This local desk keeps that comparison in one place, using fictional checkouts and its own file format. It does not connect to a payment provider or send a message.

## How a match works

The React and TypeScript client reads a snapshot from the Node HTTP API. SQLite keeps the checkouts, original settlement rows, import receipts, assessments, and activity. The two [sample files](../server/fixtures.js) cover 32 checkouts on 17 November 2026. The UI shows amounts in the fictional currency CRD. The [matching rules](../server/store.js) compare integer minor units.

| Evidence for the same reference and channel | Finding |
| --- | --- |
| No provider record | Missing settlement |
| One record with the same amount and currency | Matched |
| One record with a different amount or currency | Amount or currency mismatch |
| Two or more distinct provider records | Duplicate settlement |

Each import runs in a single SQLite write transaction. If a previously seen record ID arrives with changed fields, the entire import rolls back. An identical record counts as a repeat. SQLite commits the records, case history, receipt, and CSV manifest together. The manifest stores a SHA-256 digest of the ordered, typed rows with their schema and batch ID. Equivalent quoting and line endings produce the same digest. Reopening an older demo database adds the manifest table and keeps its existing cases.

Each manual review includes the case version the operator saw. If the evidence changed, the server returns HTTP 409 and the UI reloads the case. An operator can mark a case for specialist review or wait for evidence. Only a matching settlement clears the case.

## API

| Request | Result |
| --- | --- |
| `GET /api/health` | Process liveness and demo mode |
| `GET /api/desk` | Cases, receipts with affected checkout IDs, and upload mode |
| `GET /api/imports/sample.csv` | Download the example CSV |
| `POST /api/imports/preview` with `{"csv":"<file contents>"}` or `{"sample":true}` | Read row decisions, case changes, and the preview token |
| `POST /api/imports/confirm` | Submit the same payload with its `previewToken` and receive the saved receipt |
| `POST /api/batches/SET-1117-B/import` with `{}` | File receipt and replay status |
| `POST /api/cases/RN-1053/review` with `{"action":"request_evidence","version":1}` | Updated review state and version. The other action is `escalate`. |

The [HTTP server](../server/http.js) accepts local hosts, checks the request origin, and caps JSON requests at 2 KiB except for local CSV preview and confirmation, which allow 136 KiB for the encoded request. It serves bundled scripts and fonts, and binds to loopback. Anyone with local access can use the demo analyst role. A live service would need operator sign-in, tenant permissions, verified provider files, and rules for reversals, fees, partial settlements, and unknown references. This service stores local settlement evidence and case decisions. It cannot move funds or send messages.

## Tests and screenshots

```sh
npm test
npm run build
npm run test:browser
```

The 22 Node tests cover matching, CSV validation, stale previews, concurrent requests, and recovery from a failed receipt write. They also open a legacy database, restart a confirmed import, and verify sample-only access. The Chromium test uploads a file with a bad final row, copies a customer update, and checks that a second reviewer invalidates an older preview. It restarts the server to verify replay and conflict handling, checks mobile layout, and confirms the sample through the gallery path prefix.

Set `CHROMIUM_PATH` to an installed Chromium executable, or run `npx playwright-core install chromium`. If Playwright reports missing shared libraries on Linux, install the browser's OS dependencies. The browser test uses a temporary database and a fixed clock. To regenerate its four screenshots, run `npm run screenshots`.

## Development

Matching rules and reply templates run locally without a language model.

## Screenshots

[Exception queue](screenshots/01-workspace.png) · [Case history](screenshots/02-case-history.png) · [Mobile case view](screenshots/03-mobile.png) · [Operator CSV preview](screenshots/04-csv-preview.png)
