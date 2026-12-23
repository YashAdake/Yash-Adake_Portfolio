# Running and deploying yashadake.com

Quick reference for previewing the site locally and publishing it.
Hand-built **static site** (plain HTML/CSS/JS, no build step): one stylesheet
(`css/site.css`) and three scripts (`js/app.js`, `js/analytics.js`,
`js/demo-json.js`). Hosted on **GitHub Pages** behind **Cloudflare**; the
contact form and the page view counter go through a **Cloudflare Worker**.

---

## Run it locally

A local **web server** is required. Do **not** open `index.html` by
double-clicking it: a `file://` URL breaks web fonts, `fetch` and relative
paths. Always use the `http://localhost` address.

1. **Pick the branch** in GitHub Desktop > *Current Branch*. `prod` is the live
   site; work in progress is on a `feat/<name>` branch. The files on disk
   change to match the selected branch.
2. **Open a terminal in the project folder** (`d:\my\Yash-Adake_Portfolio`):
   - GitHub Desktop > menu **Repository > Open in Command Prompt** (or PowerShell), **or**
   - File Explorer > click the address bar > type `powershell` > Enter.
3. **Start a server** (Python is already installed):
   ```powershell
   cd d:\my\Yash-Adake_Portfolio
   python -m http.server 8080
   ```
4. **Open** http://localhost:8080
5. **Stop** the server: press `Ctrl + C` in that terminal.

**Alternatives**
- Node: `npx serve` (prints its URL, usually `http://localhost:3000`).
- Port already in use? Use another: `python -m http.server 8081`, then open `http://localhost:8081`.

**One-click launcher (optional).** Save this as `serve.bat` in the repo root,
then double-click it:
```bat
@echo off
cd /d "%~dp0"
start "" http://localhost:8080
python -m http.server 8080
```

---

## Expected on localhost (NOT bugs)

The Cloudflare Worker only answers pages on `https://yashadake.com`, so two
things behave differently on localhost:

- **Page view counter:** the browser is not allowed to read the count, so the
  counter cannot show a fresh number. The request itself still reaches the
  Worker, so each local page load still adds one to the live count.
- **Contact form:** it shows an error. Do not submit it from localhost: until
  the Worker from this repo is deployed, the message may still be delivered
  even though the page shows an error. Test the form on the live site only.

---

## Check before you push

```powershell
node tools/check-site.mjs
```

It fails on broken links and anchors, missing required files, missing titles,
descriptions or canonical links, duplicate ids, images without `alt`, `width`
or `height`, files over 300 KB, and JavaScript that does not parse. GitHub
Actions runs the same script on every push and pull request to `prod` and
`main`.

---

## Deploy (GitHub Pages)

**Branch workflow.** `prod` is the release branch and the only one Pages
deploys. `main` is old and is not deployed.
1. `git checkout prod && git checkout -b feat/<name>`: every change starts here.
2. Commit, then `git checkout prod && git merge --no-ff feat/<name>`.
3. `git push origin prod`. Live about 1-2 minutes later.

One-time setting: GitHub repo > **Settings > Pages** > Source **Deploy from a branch**,
branch **`prod`**, folder **`/ (root)`**. The `CNAME` file (yashadake.com) is committed
in the branch, so the custom domain carries over.

Request path: **Visitor > Cloudflare > GitHub Pages.**
Rollback: revert the merge commit on `prod` (`git revert -m 1 <merge-commit>`) and push.

**The Worker and the Apps Script are not deployed by a push.** They are pasted
by hand; the steps are in [DEPLOY-BACKEND.md](DEPLOY-BACKEND.md).
