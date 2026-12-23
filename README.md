# Yash Adake: Portfolio

Personal site of Yash Adake, software engineer. Live at
**[yashadake.com](https://yashadake.com)**.

A hand-built static site: plain HTML, CSS and JavaScript, with no framework and
no build step. GitHub Pages serves the `prod` branch exactly as it is in the
repo, behind Cloudflare.

## Stack

- **HTML** written by hand, one file per page.
- **One stylesheet:** `css/site.css`.
- **Three scripts**, no libraries:
  - `js/app.js`: all page behaviour, including the contact form and the page
    view counter.
  - `js/analytics.js`: Google Analytics 4 and Microsoft Clarity. Nothing loads
    until the visitor accepts the consent banner.
  - `js/demo-json.js`: the small in-page demo on the MyJSON case study. It
    makes no network requests.
- **Fonts** are self-hosted in `fonts/` (woff2). **Icons** are inline SVG.
  No CSS or JavaScript is loaded from a CDN.
- **Backend for the form and the counter:** a Cloudflare Worker in front of a
  Google Apps Script bound to a Google Sheet.

## Layout

```
index.html                Home page (sections: home, products, work, about, writing, contact)
work/                     Case studies: optiresume.html, myjson.html, airdraw.html
notes/                    Engineering notes: floating-dependencies.html, latest-aliases.html,
                          falsifiable-privacy.html
404.html                  Not-found page (noindex)
coming-soon.html          Redirect for old "coming soon" links (?product=optiresume|airdraw|myjson)
css/site.css              The stylesheet
js/                       app.js, analytics.js, demo-json.js
fonts/                    Self-hosted woff2 fonts
photos/                   Images, certificates, social preview images (photos/og/), resume PDF
robots.txt, sitemap.xml   For search engines
CNAME, .nojekyll          GitHub Pages: custom domain, and "serve files as they are"

cloudflare-worker-api.js  Reference copy of the Worker (deployed by hand)
google-apps-script/       Reference copy of the Apps Script (deployed by hand) and its notes
tools/check-site.mjs      The check that CI runs (see "Checks")
.github/workflows/ci.yml  Runs the check on push and pull request
DEPLOY-BACKEND.md         Owner's steps for deploying the Worker and the Apps Script
RUNNING.md                Local preview and release steps
CHANGELOG_V2.md           History of the April 2026 infrastructure and SEO changes
```

## Contact form and page view counter

```
Browser  ->  Cloudflare Worker (yashadake-form)  ->  Google Apps Script web app  ->  Google Sheet
```

This section describes the Worker and the script as they are in this repo.

- **Form.** The page posts the form to the Worker as form data with the fields
  `Name`, `Email`, `Subject`, `Message` and a hidden `hp_note` field that real
  people leave empty. The Worker accepts posts only from `https://yashadake.com`
  (and `www`), limits the size, validates the four fields and forwards only
  those. The Apps Script appends a row to the sheet, emails the owner and sends
  an auto-reply, then answers with JSON. The Worker answers `{"success":true}`
  only when the script confirmed that the message was stored; otherwise the
  page shows an error.
- **Counter.** On load, every page calls `GET ?action=count` on the Worker.
  That adds one to a number kept by the Apps Script and returns the new total.
  The counter counts page views: every load of every page adds one, and so
  does a refresh. It does not count unique visitors. `?action=getCount` reads
  the number without adding to it.
- **Field names are a contract** between `index.html`, the Worker and
  `Code.gs`, and they are case-sensitive.
- **No secrets in the repo.** The Apps Script URL is stored as the Worker
  secret `GOOGLE_SCRIPT_URL`.
- **The Worker and the Apps Script are deployed by hand.** The two files in
  this repo are exactly what gets pasted. Changing them here changes nothing on
  the live site until the owner follows
  [DEPLOY-BACKEND.md](DEPLOY-BACKEND.md).

## Local preview

No install. Serve the folder with any static server and open the `localhost`
address (opening `index.html` by double-click does not work properly):

```
python -m http.server 8080
```

Then open http://localhost:8080. More detail, and what behaves differently on
localhost, is in [RUNNING.md](RUNNING.md).

## Checks

```
node tools/check-site.mjs
```

One script, Node 20 or newer, no dependencies. It fails on broken local links
and anchors, missing required files, pages without a title, description or
canonical link, duplicate ids, images without `alt` or without `width` and
`height`, files over 300 KB, sitemap entries without a file, and JavaScript
that does not parse. The full list is at the top of the script.

GitHub Actions runs the same script on every push and pull request to `prod`
and `main` (`.github/workflows/ci.yml`). Run it locally before you push.

## Branches and deployment

- **`prod` is the only deployed branch.** GitHub Pages publishes it about one
  to two minutes after a push.
- `main` is old and is not deployed.
- Work on a branch named `feat/<name>` created from `prod`, then merge it into
  `prod` and push. The steps are in [RUNNING.md](RUNNING.md).

## License

Copyright Yash Adake. All rights reserved. The code is shared for reference;
the brand, copy, photography and certificate images are not licensed for
reuse.
