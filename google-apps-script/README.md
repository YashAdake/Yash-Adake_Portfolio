# Google Apps Script backend

`Code.gs` is the script bound to the Google Sheet that stores contact form
messages. It also keeps the page view counter. The site never calls it
directly: the Cloudflare Worker (`../cloudflare-worker-api.js`) sits in front
of it, and the web app URL is a Worker secret.

The file in this folder is a reference copy. It is deployed by hand, by pasting
it into the Apps Script editor. **To deploy a change, follow
[../DEPLOY-BACKEND.md](../DEPLOY-BACKEND.md).**

## What it does

| Request | Function | Result |
| --- | --- | --- |
| `POST` with `Name`, `Email`, `Subject`, `Message` | `doPost` | Appends a row to the sheet, emails the owner, sends an auto-reply to the sender. Replies `{"success":true}` or `{"success":false,"error":"..."}`. |
| `GET ?action=count` | `doGet` | Adds one to the counter and replies `{"success":true,"count":N}`. |
| `GET ?action=getCount` | `doGet` | Replies with the current count without changing it. |

Details worth knowing:

- Field names are case-sensitive and are shared with `index.html` and the
  Worker. The older field name `Feedback` is still accepted for the message.
- Apps Script always answers with HTTP 200, even on failure. That is why the
  reply body is JSON with a `success` flag, and why the Worker reads the body.
- A value that starts with `=`, `+`, `-` or `@` is stored with a leading
  apostrophe, so text typed into the form can never run as a spreadsheet
  formula.
- The counter is a Script Property named `visitorCount`. Adding one happens
  under `LockService`, so two page views at the same moment both count.
- Rows go to the first (leftmost) tab of the spreadsheet. Keep the responses
  tab first.
- Emails are plain text. `oneLine()` and `block()` clean and length-limit every
  value before it is used in an email or a row.

## Sheet columns

Timestamp, Name, Email, Subject, Message.

## Functions you run by hand

None of these run on their own, and no visitor can reach them: a web app only
exposes `doGet` and `doPost`.

| Function | Purpose |
| --- | --- |
| `showCounter()` | Logs the current count. Changes nothing. |
| `setCounter(n)` | Sets the count to an exact number. The Run button cannot pass a value, so call it from a temporary one-line function, as described in DEPLOY-BACKEND.md. |
| `setupSpreadsheet()` | Adds and formats the header row if the sheet is empty. |
| `addConditionalFormatting()` | Highlights rows from the last 24 hours. |
| `createDashboard()` | Builds a "Dashboard" tab with totals. It assumes the responses tab is named `Sheet1`. |
| `setupTriggers()` | Rebuilds the dashboard once a day. |

## First-time setup (new sheet only)

The live sheet is already set up. For a new one:

1. Create a Google Sheet, then **Extensions > Apps Script**, and paste `Code.gs`.
2. Set `OWNER_EMAIL` at the top of the file.
3. Run `setupSpreadsheet()` once and approve the permissions.
4. **Deploy > New deployment**, type **Web app**, execute as **Me**, access
   **Anyone**.
5. Store the web app URL as the `GOOGLE_SCRIPT_URL` secret of the Worker. Do
   not put it in the site's HTML or JavaScript.

## Troubleshooting

- **Form shows an error on the site:** in Apps Script open **Executions** and
  look at the latest `doPost` run. The log line starts with "Contact form
  error".
- **Row is stored but no email arrives:** the log shows "Email notification
  error" or "Auto-reply error". Check the Gmail sending quota and the spam
  folder.
- **Counter does not move:** look for "Counter error" in **Executions**, and
  check that the Worker's `GOOGLE_SCRIPT_URL` secret is the URL of the active
  deployment.
