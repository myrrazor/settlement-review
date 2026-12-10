# Settlement Review

Check whether a payment provider received a customer payment before asking the customer to pay again. The app runs locally with 32 fictional checkouts. It never moves money or sends messages.

## Start the app

You need [Node.js 24 or later](https://nodejs.org/en/download) and npm. In the folder containing `package.json`, run

```sh
npm ci
npm run demo
```

Open [Settlement Review](http://127.0.0.1:4313). On the first run, **Payment exceptions** shows **27 of 32 checkouts matched**. If this desk already contains saved work, [start a disposable ledger](#stop-or-start-fresh) before trying the sample.

## Try the sample payment

1. Open **Import CSV** and click **Preview sample**. You'll see one new CRD 609.19 settlement for `RN-1065` and one repeat. To stop here without saving, click **Cancel**. [See the sample preview screenshot](docs/screenshots/sample-import.png)
2. Click **Confirm import**. The receipt shows **28 / 32** checkouts matched, up from 27. Click **View cases** to see `RN-1065` marked **Cleared**.
3. To try the same file again, open **Import CSV**, click **Preview sample**, then **View saved receipt**. The app reopens the original receipt.

## Stop or start fresh

Press Ctrl+C to stop the server. Running `npm start` reopens your saved ledger, so the starting counts may differ and a previously imported file opens its receipt.

To rehearse from scratch, stop the server and open another terminal in the project folder.

| Shell | Start a temporary ledger |
| --- | --- |
| macOS or Linux | `SETTLEMENT_DB=:memory: npm start` |
| PowerShell | `$env:SETTLEMENT_DB=':memory:'` followed by `npm start` |

When you stop the rehearsal with Ctrl+C, its changes disappear. Return to the original terminal and run `npm start` for your saved ledger.

[Developer guide, CSV format, tests, and project background](docs/DEVELOPMENT.md) · [Sample CSV file](server/sample-settlement.csv)
