#!/usr/bin/env node
/**
 * check-site.mjs: static checks for yashadake.com.
 *
 * Usage (from the repo root):   node tools/check-site.mjs
 * Optional:                     node tools/check-site.mjs <path-to-site-root>
 *
 * Node 20+, standard library only. Exits 1 when any check fails, 0 otherwise.
 * Run by .github/workflows/ci.yml on every push and pull request to prod/main.
 *
 * What fails the check:
 *  - a required file is missing (CNAME, .nojekyll, index.html, 404.html,
 *    robots.txt, sitemap.xml);
 *  - a local href/src (also srcset, poster, data-img) in a page that points to
 *    a file that does not exist. File names are compared case-sensitively,
 *    like GitHub Pages does, even when the check runs on Windows;
 *  - a link on the site's own domain (https://yashadake.com/...), including
 *    og:image and twitter:image, whose file does not exist;
 *  - a url(...) in css/*.css (a font or an image) whose file does not exist;
 *  - a #fragment link (same page, or page.html#id) whose id does not exist;
 *  - a relative path in 404.html (that page is shown at any address, so its
 *    links must start with "/");
 *  - an indexable page (no "noindex" robots meta) without a <title>, a meta
 *    description or a canonical link, or whose canonical is another page;
 *  - the same id used twice in one page;
 *  - an <img> without alt, or without both width and height (an <img> with an
 *    empty or absent src is allowed: the lightbox fills it in later);
 *  - a file over 300 KB (fonts/ and *.pdf are exempt);
 *  - a sitemap <loc> that is not on https://yashadake.com/, has a #fragment,
 *    or whose file does not exist;
 *  - a JavaScript syntax error in js/*.js, cloudflare-worker-api.js or
 *    google-apps-script/Code.gs (the code is parsed, never run).
 *
 * Pages checked: *.html in the repo root, and everything under work/ and
 * notes/. HTML is read with regular expressions (no dependencies); comments
 * and the contents of <script> and <style> are ignored.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const SITE_ORIGIN = "https://yashadake.com";
const SITE_ORIGINS = [SITE_ORIGIN, "https://www.yashadake.com"];
const MAX_FILE_BYTES = 300 * 1024;
const REQUIRED_FILES = ["CNAME", ".nojekyll", "index.html", "404.html", "robots.txt", "sitemap.xml"];
const PAGE_DIRS = ["work", "notes"]; // plus *.html directly in the root
const SKIP_DIRS = new Set([".git", "node_modules"]);
const SIZE_EXEMPT = (rel) => rel.startsWith("fonts/") || rel.toLowerCase().endsWith(".pdf");
/** JavaScript that is parsed for syntax errors (never run). */
const IS_CHECKED_SCRIPT = (rel) =>
  (rel.startsWith("js/") && rel.endsWith(".js")) || rel === "cloudflare-worker-api.js" || rel === "google-apps-script/Code.gs";

/** Attributes that hold one URL, and attributes that hold a srcset list. */
const URL_ATTRS = ["href", "src", "xlink:href", "poster", "data-img"];
const SRCSET_ATTRS = ["srcset", "imagesrcset"];
/** <meta property|name="..."> whose content is a URL. */
const META_URL_KEYS = new Set(["og:image", "og:image:secure_url", "og:url", "twitter:image", "twitter:image:src"]);

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));

// ---------------------------------------------------------------- file tree

/** Every file under ROOT as "posix/relative/path" -> size, with exact case. */
const files = new Map();
/** Every directory under ROOT, same form ("" is the root). */
const dirs = new Set([""]);

function walk(relDir) {
  for (const entry of readdirSync(path.join(ROOT, relDir), { withFileTypes: true })) {
    const rel = relDir ? relDir + "/" + entry.name : entry.name;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      dirs.add(rel);
      walk(rel);
    } else if (entry.isFile()) {
      files.set(rel, statSync(path.join(ROOT, rel)).size);
    }
  }
}

function readText(rel) {
  return readFileSync(path.join(ROOT, rel), "utf8").replace(/^\uFEFF/, "");
}

// ---------------------------------------------------------------- reporting

/** file -> [{ line, message }] */
const problems = new Map();
const warnings = [];
let linksChecked = 0;

function fail(file, line, message) {
  if (!problems.has(file)) problems.set(file, []);
  problems.get(file).push({ line: line || 0, message });
}

// ---------------------------------------------------------------- HTML reading

const TAG_BODY = `(?:"[^"]*"|'[^']*'|[^"'>])*`;
const SKIP_RE = new RegExp(
  `<!--[\\s\\S]*?-->` +
    `|(<script\\b${TAG_BODY}>)([\\s\\S]*?)(</script\\s*>)` +
    `|(<style\\b${TAG_BODY}>)([\\s\\S]*?)(</style\\s*>)`,
  "gi",
);
const TAG_RE = new RegExp(`<([a-zA-Z][a-zA-Z0-9:-]*)(?=[\\s/>])(${TAG_BODY})>`, "g");
const ATTR_RE = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** Replace every character except line breaks with a space (keeps offsets). */
const blank = (text) => text.replace(/[^\r\n]/g, " ");

/** Remove comments and script/style contents without moving anything else. */
function stripNonMarkup(html) {
  return html.replace(SKIP_RE, (match, sOpen, sBody, sClose, cOpen, cBody, cClose) => {
    if (sOpen !== undefined) return sOpen + blank(sBody) + sClose;
    if (cOpen !== undefined) return cOpen + blank(cBody) + cClose;
    return blank(match);
  });
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00A0" };
function decodeEntities(value) {
  return value.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, code) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, code) ? ENTITIES[code] : whole;
  });
}

const pageCache = new Map();

/**
 * Parse one HTML file into { tags, ids, head }.
 * tags: [{ name, attrs: Map<lowercase name, decoded value or "">, line }]
 * ids:  Map<id, [line, ...]>  (also holds <a name="..."> anchors)
 */
function parsePage(rel) {
  if (pageCache.has(rel)) return pageCache.get(rel);
  const clean = stripNonMarkup(readText(rel));

  const lineStarts = [0];
  for (let i = 0; i < clean.length; i++) if (clean.charCodeAt(i) === 10) lineStarts.push(i + 1);
  const lineOf = (index) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };

  const tags = [];
  const ids = new Map();
  const anchors = new Set();
  for (const m of clean.matchAll(TAG_RE)) {
    const attrs = new Map();
    for (const a of m[2].matchAll(ATTR_RE)) {
      const name = a[1].toLowerCase();
      if (attrs.has(name)) continue; // the first one wins, as in browsers
      attrs.set(name, decodeEntities(a[2] ?? a[3] ?? a[4] ?? ""));
    }
    const tag = { name: m[1].toLowerCase(), attrs, line: lineOf(m.index) };
    tags.push(tag);
    const id = attrs.get("id");
    if (id) {
      if (!ids.has(id)) ids.set(id, []);
      ids.get(id).push(tag.line);
    }
    if (tag.name === "a" && attrs.get("name")) anchors.add(attrs.get("name"));
  }

  // The <head> part only, so that an inline SVG <title> is never taken for
  // the page title. Without a </head> tag: everything before <body>.
  const headMatch = /<head\b[^>]*>([\s\S]*?)<\/head\s*>/i.exec(clean);
  const head = headMatch ? headMatch[1] : clean.split(/<body\b/i)[0];
  const page = { tags, ids, anchors, head };
  pageCache.set(rel, page);
  return page;
}

// ---------------------------------------------------------------- URL checks

const posix = path.posix;

/** Map a URL path ("/work/x.html", already without query and hash) to a file. */
function resolveLocal(fromFile, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return { error: "is not a valid URL (bad % escape)" };
  }
  const joined = decoded.startsWith("/")
    ? posix.normalize("./" + decoded.slice(1))
    : posix.normalize(posix.join(posix.dirname(fromFile), decoded));
  if (joined === ".." || joined.startsWith("../")) return { error: "points outside the site" };
  // "" is the site root; a trailing slash (or "." / "./") asks for a folder.
  const wantsDir = joined === "." || joined.endsWith("/");
  let rel = joined.replace(/\/+$/, "");
  if (rel === ".") rel = "";

  if (!wantsDir && files.has(rel)) return { file: rel };
  if (dirs.has(rel)) {
    const index = rel ? rel + "/index.html" : "index.html";
    return files.has(index) ? { file: index } : { error: `no such file: ${index}` };
  }
  if (wantsDir && files.has(rel)) return { error: `"${rel}" is a file, not a folder` };

  // Same name in a different case works on Windows and macOS but is a 404 on GitHub Pages.
  const lower = rel.toLowerCase();
  for (const known of files.keys()) {
    if (known.toLowerCase() === lower) return { error: `no such file: ${rel} (the file is named ${known}; names are case-sensitive on the live site)` };
  }
  return { error: `no such file: ${rel}` };
}

/** True when the fragment exists in the page (or needs no element at all). */
function fragmentExists(pageRel, fragment) {
  if (fragment === "" || fragment.toLowerCase() === "top") return true;
  let id = fragment;
  try {
    id = decodeURIComponent(fragment);
  } catch {
    /* keep the raw text */
  }
  const page = parsePage(pageRel);
  return page.ids.has(id) || page.anchors.has(id);
}

/**
 * Check one URL found in a page. label is how the problem is shown, for
 * example: href="work/x.html".
 */
function checkUrl(fromFile, line, label, rawValue) {
  let value = rawValue.trim();
  if (value === "") return;

  // Links to the site's own domain are checked like local links.
  const origin = SITE_ORIGINS.find((o) => value === o || value.startsWith(o + "/") || value.startsWith(o + "?") || value.startsWith(o + "#"));
  if (origin) {
    value = value.slice(origin.length);
    if (!value.startsWith("/")) value = "/" + value;
  } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) || value.startsWith("//")) {
    return; // http(s) to other sites, mailto:, tel:, data:, javascript: and so on
  }

  linksChecked++;
  const hashAt = value.indexOf("#");
  const fragment = hashAt === -1 ? null : value.slice(hashAt + 1);
  let urlPath = hashAt === -1 ? value : value.slice(0, hashAt);
  const queryAt = urlPath.indexOf("?");
  if (queryAt !== -1) urlPath = urlPath.slice(0, queryAt);

  // GitHub Pages serves 404.html at whatever address was asked for
  // (/a/b/c), so a relative path in it resolves against the wrong folder.
  if (fromFile === "404.html" && urlPath !== "" && !urlPath.startsWith("/")) {
    fail(fromFile, line, `relative path ${label}: 404.html is shown at any address, so its links must start with "/"`);
    return;
  }

  let target = fromFile;
  if (urlPath !== "") {
    const resolved = resolveLocal(fromFile, urlPath);
    if (resolved.error) {
      fail(fromFile, line, `broken link ${label}: ${resolved.error}`);
      return;
    }
    target = resolved.file;
  }

  if (fragment !== null && /\.html?$/i.test(target) && !fragmentExists(target, fragment)) {
    const where = target === fromFile ? "this page" : target;
    fail(fromFile, line, `broken anchor ${label}: no element with id="${fragment}" in ${where}`);
  }
}

// ---------------------------------------------------------------- page checks

const metaContent = (page, key) => {
  for (const tag of page.tags) {
    if (tag.name !== "meta") continue;
    const name = (tag.attrs.get("name") || tag.attrs.get("property") || "").toLowerCase();
    if (name === key) return { value: (tag.attrs.get("content") || "").trim(), line: tag.line };
  }
  return null;
};

function checkPage(rel) {
  const page = parsePage(rel);

  // Links, sources and anchors
  for (const tag of page.tags) {
    for (const attr of URL_ATTRS) {
      if (tag.attrs.has(attr)) checkUrl(rel, tag.line, `${attr}="${tag.attrs.get(attr)}"`, tag.attrs.get(attr));
    }
    for (const attr of SRCSET_ATTRS) {
      if (!tag.attrs.has(attr)) continue;
      for (const candidate of tag.attrs.get(attr).split(",")) {
        const url = candidate.trim().split(/\s+/)[0];
        if (url) checkUrl(rel, tag.line, `${attr} entry "${url}"`, url);
      }
    }
    if (tag.name === "meta") {
      const key = (tag.attrs.get("property") || tag.attrs.get("name") || "").toLowerCase();
      if (META_URL_KEYS.has(key) && tag.attrs.has("content")) {
        checkUrl(rel, tag.line, `${key} content="${tag.attrs.get("content")}"`, tag.attrs.get("content"));
      }
    }
  }

  // Duplicate ids
  for (const [id, lines] of page.ids) {
    if (lines.length > 1) fail(rel, lines[1], `duplicate id="${id}" (lines ${lines.join(", ")})`);
  }

  // Images
  for (const tag of page.tags) {
    if (tag.name !== "img") continue;
    const src = (tag.attrs.get("src") || "").trim();
    if (src === "") continue; // filled in by script (lightbox)
    if (!tag.attrs.has("alt")) fail(rel, tag.line, `<img src="${src}"> has no alt attribute (use alt="" for a decorative image)`);
    const missing = ["width", "height"].filter((a) => !(tag.attrs.get(a) || "").trim());
    if (missing.length) fail(rel, tag.line, `<img src="${src}"> has no ${missing.join(" and no ")} attribute (needed to avoid layout shift)`);
  }

  // Title, description, canonical (indexable pages only)
  const robots = metaContent(page, "robots");
  const indexable = !(robots && /\bnoindex\b/i.test(robots.value));
  if (indexable) {
    const title = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(page.head);
    if (!title || title[1].trim() === "") fail(rel, 0, "missing <title> in <head>");

    const description = metaContent(page, "description");
    if (!description || description.value === "") fail(rel, description ? description.line : 0, 'missing <meta name="description"> (or it is empty)');

    const canonical = page.tags.find(
      (t) => t.name === "link" && (t.attrs.get("rel") || "").toLowerCase().split(/\s+/).includes("canonical"),
    );
    const href = canonical ? (canonical.attrs.get("href") || "").trim() : "";
    if (href === "") {
      fail(rel, canonical ? canonical.line : 0, 'missing <link rel="canonical"> (or its href is empty)');
    } else if (href !== SITE_ORIGIN && !href.startsWith(SITE_ORIGIN + "/")) {
      fail(rel, canonical.line, `canonical "${href}" must be a full ${SITE_ORIGIN}/ address`);
    } else {
      const urlPath = href.slice(SITE_ORIGIN.length).split(/[?#]/)[0] || "/";
      const resolved = resolveLocal(rel, urlPath);
      if (resolved.file && resolved.file !== rel) {
        fail(rel, canonical.line, `canonical "${href}" is the address of another page (${resolved.file})`);
      }
      // A canonical whose file does not exist is already reported as a broken link.
    }
  }
  return { indexable };
}

// ---------------------------------------------------------------- stylesheets

/** url(...) references in a stylesheet (fonts, images) must exist. */
function checkStylesheet(rel) {
  const css = readText(rel).replace(/\/\*[\s\S]*?\*\//g, blank);
  for (const m of css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi)) {
    const url = m[1] ?? m[2] ?? m[3] ?? "";
    if (url.startsWith("#")) continue; // SVG paint reference, not a file
    checkUrl(rel, css.slice(0, m.index).split("\n").length, `url(${url})`, url);
  }
}

// ---------------------------------------------------------------- sitemap

function checkSitemap(indexablePages) {
  if (!files.has("sitemap.xml")) return;
  const xml = readText("sitemap.xml").replace(/<!--[\s\S]*?-->/g, blank);
  const listed = new Set();
  let count = 0;
  for (const m of xml.matchAll(/<loc\b[^>]*>([\s\S]*?)<\/loc\s*>/gi)) {
    count++;
    const loc = decodeEntities(m[1].trim());
    const line = xml.slice(0, m.index).split("\n").length;
    if (loc !== SITE_ORIGIN + "/" && !loc.startsWith(SITE_ORIGIN + "/")) {
      fail("sitemap.xml", line, `<loc>${loc}</loc> is not under ${SITE_ORIGIN}/`);
      continue;
    }
    if (loc.includes("#")) {
      fail("sitemap.xml", line, `<loc>${loc}</loc> has a #fragment (search engines ignore these)`);
      continue;
    }
    const resolved = resolveLocal("sitemap.xml", loc.slice(SITE_ORIGIN.length).split("?")[0]);
    if (resolved.error) fail("sitemap.xml", line, `<loc>${loc}</loc>: ${resolved.error}`);
    else listed.add(resolved.file);
  }
  if (count === 0) fail("sitemap.xml", 0, "no <loc> entries found");
  for (const page of indexablePages) {
    if (!listed.has(page)) warnings.push(`${page} is indexable but not listed in sitemap.xml`);
  }
}

// ---------------------------------------------------------------- JavaScript syntax

/**
 * Parse a script without running it. Returns null when the syntax is valid,
 * otherwise { line, message }. The file is first read as a classic script
 * (what a plain <script src> and Apps Script use); if that fails it is read
 * as an ES module (the Worker, or a <script type="module">), and only a file
 * that is neither is reported.
 */
function syntaxProblem(rel) {
  const source = readText(rel);
  try {
    new vm.Script(source, { filename: rel });
    return null;
  } catch (error) {
    if (!error || error.name !== "SyntaxError") throw error;
  }
  const dir = mkdtempSync(path.join(os.tmpdir(), "check-site-"));
  try {
    const copy = path.join(dir, "module.mjs");
    writeFileSync(copy, source);
    const result = spawnSync(process.execPath, ["--check", copy], { encoding: "utf8" });
    if (result.status === 0) return null;
    const stderr = result.stderr || "";
    const line = /module\.mjs:(\d+)/.exec(stderr);
    const message = /^SyntaxError: .*$/m.exec(stderr);
    return { line: line ? Number(line[1]) : 0, message: message ? message[0] : "SyntaxError" };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------- run

try {
  if (!statSync(ROOT).isDirectory()) throw new Error("not a folder");
} catch {
  console.error(`check-site: cannot read the site folder ${ROOT}`);
  process.exit(2);
}
walk("");

for (const name of REQUIRED_FILES) {
  if (!files.has(name)) fail(name, 0, "required file is missing");
}

for (const [rel, size] of files) {
  if (size > MAX_FILE_BYTES && !SIZE_EXEMPT(rel)) {
    fail(rel, 0, `file is ${Math.ceil(size / 1024)} KB, over the ${MAX_FILE_BYTES / 1024} KB limit (compress it or convert it to WebP)`);
  }
}

let scriptsChecked = 0;
for (const rel of [...files.keys()].filter(IS_CHECKED_SCRIPT).sort()) {
  scriptsChecked++;
  const problem = syntaxProblem(rel);
  if (problem) fail(rel, problem.line, `JavaScript does not parse: ${problem.message}`);
}

const pages = [...files.keys()]
  .filter((rel) => /\.html?$/i.test(rel))
  .filter((rel) => !rel.includes("/") || PAGE_DIRS.some((dir) => rel.startsWith(dir + "/")))
  .sort();

for (const rel of [...files.keys()].filter((f) => f.startsWith("css/") && f.endsWith(".css")).sort()) {
  checkStylesheet(rel);
}

const indexablePages = [];
for (const rel of pages) {
  if (checkPage(rel).indexable) indexablePages.push(rel);
}
checkSitemap(indexablePages);

// ---------------------------------------------------------------- output

const inActions = process.env.GITHUB_ACTIONS === "true";
const escapeData = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const escapeProp = (s) => escapeData(s).replace(/:/g, "%3A").replace(/,/g, "%2C");

console.log(`check-site: ${ROOT}`);
console.log(`            ${pages.length} pages, ${linksChecked} local links, ${scriptsChecked} scripts, ${files.size} files\n`);

let total = 0;
for (const file of [...problems.keys()].sort()) {
  const list = problems.get(file).sort((a, b) => a.line - b.line);
  total += list.length;
  console.log(file);
  for (const { line, message } of list) {
    console.log(`  ${line ? "line " + line + ": " : ""}${message}`);
    if (inActions) {
      console.log(`::error file=${escapeProp(file)}${line ? ",line=" + line : ""}::${escapeData(message)}`);
    }
  }
  console.log("");
}

for (const warning of warnings) {
  console.log(`warning: ${warning}`);
  if (inActions) console.log(`::warning::${escapeData(warning)}`);
}
if (warnings.length) console.log("");

if (total > 0) {
  console.log(`FAILED: ${total} problem${total === 1 ? "" : "s"} in ${problems.size} file${problems.size === 1 ? "" : "s"}.`);
  process.exit(1);
}
console.log(`OK: no problems in ${pages.length} pages (${linksChecked} local links, ${scriptsChecked} scripts, ${files.size} files).`);
