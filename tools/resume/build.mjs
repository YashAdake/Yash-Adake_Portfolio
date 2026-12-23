// Builds photos/Yash-Adake_Resume.pdf from tools/resume/resume.html.
//
//   node tools/resume/build.mjs [output.pdf]
//
// Needs the "playwright-core" package and a Chromium it can start. If the
// package is not installed in this repo, point PLAYWRIGHT_CORE at a copy:
//   PowerShell:  $env:PLAYWRIGHT_CORE = 'D:/my/stockbook/node_modules/playwright-core'
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const source = path.join(here, 'resume.html');
const output = path.resolve(process.argv[2] || path.join(here, '..', '..', 'photos', 'Yash-Adake_Resume.pdf'));

let chromium;
try {
    ({ chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core'));
} catch (e) {
    console.error('playwright-core was not found. Set PLAYWRIGHT_CORE to its folder (see the top of this file).');
    process.exit(1);
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto(pathToFileURL(source).href, { waitUntil: 'load' });
await page.pdf({ path: output, format: 'A4', printBackground: false, preferCSSPageSize: true });
await browser.close();
console.log('written: ' + output);
