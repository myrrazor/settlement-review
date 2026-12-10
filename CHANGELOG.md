# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-09

### Added

- Local reconciliation workspace that compares checkouts with payment-provider settlement records before a customer is asked to pay again, with 32 fictional checkouts.
- Findings per checkout: matched, missing settlement, amount or currency mismatch, and duplicate settlement, based on integer minor units for the same reference and channel.
- CSV import with a preview of each provider record, its matching checkout, and the case changes it would cause, followed by an explicit confirm step.
- Idempotent imports: resubmitting an identical batch returns the saved receipt, while changed fields under a previously used batch or record ID roll back the whole import.
- Import receipts and import history with a Recheck file action, plus a SHA-256 manifest of the ordered rows.
- Case review actions (wait for evidence, specialist review) with version checks that return HTTP 409 when the evidence changed, and a copyable customer update without internal references.
- Case activity history and a SQLite store for checkouts, settlement rows, receipts, assessments, and activity.
