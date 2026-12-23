# Deploying the backend (Apps Script, then the Worker)

The contact form and the page view counter run on two things that only you can
deploy, by pasting code:

1. the Google Apps Script bound to the responses sheet (`google-apps-script/Code.gs`);
2. the Cloudflare Worker `yashadake-form` (`cloudflare-worker-api.js`).

Pushing the repo does not deploy either of them. **The site keeps working with
the Worker and script that are live today until you do these steps.** Nothing is
broken today; allow about 15 minutes. Do it soon all the same, for the reason
under "Why a new address" below.

**Order: Apps Script first, then the Worker, then switch the old address off.**

**Why a new address.** The script's web address was published in the past (in
an old version of the site's JavaScript and in `CHANGELOG_V2.md`, which the
site serves; it is also in this repo's git history). Anyone who has it can call
the script directly and skip every check the Worker does. So this guide makes a
new address, moves the Worker to it, and then switches the old one off.

The counter's number is stored in the Apps Script project (Script Properties,
key `visitorCount`), not in the code and not in a web address. Nothing in this
guide resets or changes it.

## Step 1. Apps Script: new code, new address

1. Open the Google Sheet that receives the form messages, then
   **Extensions > Apps Script**.
2. In `Code.gs`, select everything, delete it, and paste the whole of
   `google-apps-script/Code.gs` from this repo. Save (Ctrl+S).
3. Optional: pick `showCounter` in the function list, click **Run**, and read
   the execution log. It prints the current count and changes nothing. Note the
   number.
4. Click **Deploy > New deployment**. Type: **Web app**. "Execute as: Me",
   "Who has access: Anyone". Click **Deploy**, approve the permissions if
   Google asks, and copy the **Web app URL** it shows (it ends in `/exec`).
   Keep it private: do not paste it into the repo, a chat or a screenshot.

The old deployment is untouched and keeps running the old code, so the live
site carries on working while you do step 2.

## Step 2. Cloudflare Worker

1. In the Cloudflare dashboard open **Workers & Pages** and select
   `yashadake-form`.
2. **Set the secret first.** Go to **Settings > Variables and Secrets**. Add
   (or edit) a variable of type **Secret** named `GOOGLE_SCRIPT_URL`, and paste
   the new web app URL from step 1 as its value. Click **Deploy**.

   Why first: the Worker that is live today most likely has the old address
   written inside its code (the April version did) and ignores this secret, so
   setting it changes nothing yet. The new Worker reads the address only from
   the secret; without it the form and the counter both answer "backend not
   configured".
3. Click **Edit code**. Select everything, delete it, and paste the whole of
   `cloudflare-worker-api.js` from this repo. Click **Deploy**.
## Step 3. Test

Counter:

1. Open https://yashadake.com and refresh twice. The number goes up by one on
   each refresh.
2. Once the new site release is live, open one case study page and check that
   the number goes up there too. From that release every page shows the
   counter, and every page load counts as one view.
3. Optional: open
   `https://yashadake-form.yashadake91.workers.dev/?action=getCount` in a new
   tab. It shows `{"success":true,"count":N}` and does not change the number.
   If it shows "backend not configured", the secret from step 2 is missing or
   is not an `https://` URL.

Contact form:

1. On the live site, send one real message through the form, using an email
   address of yours that is different from the notification inbox.
2. The page shows the thank-you message.
3. The sheet has a new row with the time, name, email, subject and message.
4. Your notification inbox has the "New Portfolio Contact" email.
5. The address you typed in the form has the "Thank you for contacting Yash
   Adake" auto-reply.

If the form shows an error instead, roll back the Worker (step 5). The form
then works as it did before.

## Step 4. Switch the old address off

Do this only after step 3 passes.

In Apps Script: **Deploy > Manage deployments**. Select the OLD deployment (the
one whose URL is not the one you copied in step 1), click **Archive**, and
confirm. From then on the published address answers nothing, and the only way
in is through the Worker.

## Step 5. Roll back

- **Worker:** **Workers & Pages > yashadake-form > Deployments**. Click the
  three dots next to the previous version and choose **Rollback**. If you have
  not archived the old Apps Script deployment yet, the form and counter then
  work exactly as before.
- **After step 4**, the old Worker can no longer reach the script (its address
  is archived). To go back at that point, keep the new Worker and fix forward,
  or edit the old Worker's address line to the new URL.
- **Apps Script code:** **Deploy > Manage deployments**, select the new
  deployment, **Edit**, and under **Version** pick an earlier version. The URL
  stays the same.

Rolling back does not touch the counter's number.
## Good to know

- **Restoring the count.** The counter only ever goes up by one per page view.
  If the number is ever lost (for example the script project is recreated),
  `Code.gs` has an owner-only tool, `setCounter(n)`, to put back the last
  number you noted with `showCounter`. Nothing calls it automatically. To use
  it, add a temporary one-line function in the editor that calls
  `setCounter` with that number, run it once, then delete it.
- **Field names are a contract.** The form sends `Name`, `Email`, `Subject`
  and `Message` (capital first letter), plus a hidden `hp_note` field that
  real people leave empty. The Worker and `Code.gs` expect exactly these names.
