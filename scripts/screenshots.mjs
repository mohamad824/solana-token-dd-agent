/**
 * Regenerates README screenshots from the local web UI.
 * Requires puppeteer-core (~/workspace/.tools/capture) + a chromium binary.
 *
 *   node scripts/screenshots.mjs [liveTokenAddress]
 *
 * Captures: sample BONK, sample sketchy, and (when an address is given)
 * a live run on that token.
 */
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const require = createRequire("/home/hatch/workspace/.tools/capture/package.json");
const puppeteer = require("puppeteer-core");
const EXEC = "/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const PORT = 4179;

const server = spawn("node", ["dist/web/server.js"], { env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(1500);

const browser = await puppeteer.launch({ executablePath: EXEC, headless: "new", args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1.5 });
await page.goto(`http://localhost:${PORT}/`, { waitUntil: "networkidle0" });

async function shot(name) {
  await page.waitForFunction(() => document.querySelector("#out .verdict") !== null, { timeout: 120_000 });
  await sleep(800);
  await page.screenshot({ path: `screenshots/${name}.png`, fullPage: true });
  console.log("saved", name);
}

await page.click('[data-sample="bonk"]');
await shot("web-bonk");
await page.click('[data-sample="sketchy"]');
await shot("web-sketchy");

// Compare sample view (BONK vs sketchy side by side).
await page.click("#compare-sample");
await page.waitForFunction(() => document.querySelector("#out table") !== null, { timeout: 120_000 });
await sleep(800);
await page.screenshot({ path: "screenshots/web-compare.png", fullPage: true });
console.log("saved web-compare");

// Discovery sample view (ranked shortlist + flagged).
await page.click("#discover-sample");
await page.waitForFunction(() => document.querySelector("#out table") !== null, { timeout: 120_000 });
await sleep(800);
await page.screenshot({ path: "screenshots/web-discover.png", fullPage: true });
console.log("saved web-discover");

const live = process.argv[2];
if (live) {
  await page.$eval("#q", (el, v) => { el.value = v; }, live);
  await page.click("#go");
  await shot("web-live-fresh-token");
}

await browser.close();
server.kill();
