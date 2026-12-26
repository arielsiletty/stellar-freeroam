#!/usr/bin/env node
/**
 * Automated demo capture and assembly for Stellar Freeroam.
 *
 * The repository's reference environment has no display and no human
 * narrator, so this script is the documented honest substitute:
 *   1. Drives the production build in headless Chromium (SwiftShader WebGL)
 *      from the title screen through onboarding, chapters 0-3, contract
 *      deployment and invocation, capturing real 1280x720 screenshots.
 *   2. Renders captioned slides from those screenshots.
 *   3. Assembles a ~2.5 minute MP4 with ffmpeg, plus a narrated variant when
 *      the pre-existing `docs/demo/narration/narration-mix.wav` is present.
 *
 * Everything is clearly labelled as an automated capture in the output video.
 * It never talks to the live Stellar network; the app runs on the mock service.
 *
 * Usage:
 *   node scripts/record-demo.mjs                 # capture + assemble
 *   node scripts/record-demo.mjs --capture-only  # screenshots only
 *   node scripts/record-demo.mjs --assemble-only # reuse existing screenshots
 *   node scripts/record-demo.mjs --no-build      # skip npm run build
 *
 * Outputs (local-only, docs/ is gitignored):
 *   docs/demo/shots/*.png
 *   docs/demo/slides/*.png
 *   docs/demo/stellar-freeroam-demo.mp4
 *   docs/demo/stellar-freeroam-demo-narrated.mp4
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEMO_DIR = join(ROOT, 'docs', 'demo');
const SHOTS_DIR = join(DEMO_DIR, 'shots');
const SLIDES_DIR = join(DEMO_DIR, 'slides');
const VIDEO_PATH = join(DEMO_DIR, 'stellar-freeroam-demo.mp4');
const NARRATED_VIDEO_PATH = join(DEMO_DIR, 'stellar-freeroam-demo-narrated.mp4');
const NARRATION_MIX_PATH = join(DEMO_DIR, 'narration', 'narration-mix.wav');
const BASE_URL = process.env.DEMO_BASE_URL ?? 'http://127.0.0.1:4173';
const PROXY_KEYS = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy'];

const args = new Set(process.argv.slice(2));
const captureOnly = args.has('--capture-only');
const assembleOnly = args.has('--assemble-only');
const skipBuild = args.has('--no-build') || assembleOnly;

for (const key of PROXY_KEYS) delete process.env[key];

const VIEWPORT = { width: 1280, height: 720 };

const SLIDES = [
  {
    shot: '01-title',
    chapter: 'Stellar Freeroam · v0.1.0 MVP',
    title: 'A city on the Stellar testnet',
    caption:
      'Boot → onboarding → chapters 0–3 → deploy → invoke. Every meaningful action is a Stellar testnet transaction, with no mainnet funds involved.',
    duration: 9,
    narratedDuration: 11.0,
  },
  {
    shot: '02-onboarding',
    chapter: '01 · Birth',
    title: 'Create your Stellar resident',
    caption:
      'Choose a nickname and avatar. Onboarding creates a local testnet keypair stored only in this browser, with no account server or email.',
    duration: 9,
    narratedDuration: 10.3,
  },
  {
    shot: '03-game-start',
    chapter: '02 · Enter the city',
    title: 'Explore seven testnet districts',
    caption:
      'Walk, run, jump, fly or ride. The HUD keeps the compass, minimap, active mission, prompt and balance visible while you explore.',
    duration: 10,
    narratedDuration: 10.0,
  },
  {
    shot: '04-badge-explorer',
    chapter: '03 · First steps',
    title: 'Touch three guide signposts',
    caption:
      'Chapter 0 teaches exploration. Interacting with each signpost advances the mission and unlocks the Explorer badge.',
    duration: 9,
    narratedDuration: 9.5,
  },
  {
    shot: '05-friendbot-preview',
    chapter: '04 · Fund the wallet',
    title: 'Friendbot: preview before you act',
    caption:
      'Every action explains what will happen, its cost and the balance change before a 0.6 second hold confirms it.',
    duration: 10,
    narratedDuration: 10.0,
  },
  {
    shot: '06-friendbot-success',
    chapter: '04 · Fund the wallet',
    title: 'A testnet transaction settles',
    caption:
      'Friendbot funds 10,000 free testnet XLM. The result shows the transaction state, fee and ledger evidence with a calm learning card.',
    duration: 10,
    narratedDuration: 10.0,
  },
  {
    shot: '07-post-office-preview',
    chapter: '05 · Send a payment',
    title: 'Post Office: send coins',
    caption:
      'The payment preview shows destination, amount and fee. Hold to submit; in CI and this demo the deterministic mock ledger settles instantly.',
    duration: 9,
    narratedDuration: 9.2,
  },
  {
    shot: '08-payment-success',
    chapter: '05 · Send a payment',
    title: 'Success cues and learning',
    caption:
      'Clear visual and text success cues, synthesized SFX and a short learning card explain what happened on chain.',
    duration: 9,
    narratedDuration: 9.4,
  },
  {
    shot: '09-history',
    chapter: '06 · Read the ledger',
    title: 'History and ledger evidence',
    caption:
      'Ledger Tower opens transaction history. Expanding a row reveals the transaction hash, fee, ledger sequence and operation details.',
    duration: 10,
    narratedDuration: 10.5,
  },
  {
    shot: '10-workshop',
    chapter: '07 · Deploy a contract',
    title: 'Workshop: verified templates',
    caption:
      'Pick a Soroban template. WASM size and SHA-256 are verified before the counter deploy form unlocks with your wallet prefilled.',
    duration: 10,
    narratedDuration: 10.0,
  },
  {
    shot: '11-deploy-preview',
    chapter: '07 · Deploy a contract',
    title: 'Deploy preview',
    caption:
      'Review the constructor arguments and deploy preview, then hold to confirm the deployment transaction.',
    duration: 9,
    narratedDuration: 9.0,
  },
  {
    shot: '12-deploy-success',
    chapter: '07 · Deploy a contract',
    title: 'Contract deployed',
    caption:
      'The workshop records the deployed contract id and presents the transaction outcome alongside a learning card.',
    duration: 10,
    narratedDuration: 10.0,
  },
  {
    shot: '14-invoke-preview',
    chapter: '08 · Invoke the contract',
    title: 'Call a Soroban function',
    caption:
      'Select the increment function, inspect the invoke preview and hold to confirm the contract call.',
    duration: 9,
    narratedDuration: 9.1,
  },
  {
    shot: '15-invoke-success',
    chapter: '08 · Invoke the contract',
    title: 'Contract call confirmed',
    caption:
      'The invocation succeeds and a learning card connects the UI action to the Soroban call underneath.',
    duration: 9,
    narratedDuration: 9.0,
  },
  {
    shot: '16-readback',
    chapter: '08 · Invoke the contract',
    title: 'Read back state: 1',
    caption:
      'The workshop reads contract storage and shows the new counter value. Chapters 0–5 and all six badges are now complete.',
    duration: 10,
    narratedDuration: 11.2,
  },
  {
    shot: '17-city-final',
    chapter: 'Ready to play',
    title: 'Stellar Freeroam · v0.1.0 MVP',
    caption:
      'Automated demo captured in headless Chromium (SwiftShader, Low tier) with Playwright and assembled with ffmpeg. Testnet only. All balances and contracts are for practice.',
    duration: 10,
    narratedDuration: 12.9,
  },
];

function ensureDirs() {
  mkdirSync(SHOTS_DIR, { recursive: true });
  mkdirSync(SLIDES_DIR, { recursive: true });
}

async function previewReachable() {
  try {
    const response = await fetch(BASE_URL, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

async function startPreview() {
  if (await previewReachable()) return null;
  if (!skipBuild) {
    console.log('[demo] building production bundle…');
    const build = spawnSync('npm', ['run', 'build'], {
      cwd: ROOT,
      stdio: 'inherit',
      env: process.env,
    });
    if (build.status !== 0) throw new Error('npm run build failed');
  }
  console.log('[demo] starting preview server…');
  const child = spawn(
    'npm',
    ['run', 'preview', '--workspace', 'apps/web', '--', '--host', '127.0.0.1'],
    { cwd: ROOT, detached: true, stdio: 'ignore', env: process.env },
  );
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await delay(500);
    if (await previewReachable()) return child;
  }
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    // already stopped
  }
  throw new Error(`Preview server did not start at ${BASE_URL}`);
}

function stopPreview(child) {
  if (!child) return;
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    // already stopped
  }
}

async function waitVisible(locator, timeout = 90_000) {
  await locator.waitFor({ state: 'visible', timeout });
}

async function waitHidden(locator, timeout = 30_000) {
  await locator.waitFor({ state: 'hidden', timeout });
}

async function waitForAction(page, states, timeout = 180_000) {
  await page.waitForFunction(
    (allowed) => {
      const panel = document.querySelector('.action-panel');
      if (!panel) return false;
      const state = panel.getAttribute('data-action-state') ?? '';
      const phase = panel.getAttribute('data-action-phase') ?? '';
      return allowed.includes(state) && phase === 'done';
    },
    states,
    { timeout, polling: 250 },
  );
}

async function shot(page, name, settleMs = 900) {
  await delay(settleMs);
  const file = join(SHOTS_DIR, `${name}.png`);
  // Software WebGL (SwiftShader) renders the reference scene at ~1-3 FPS, so a
  // full 1280x720 screenshot can take several seconds to capture one frame.
  await page.screenshot({ path: file, timeout: 180_000 });
  console.log(`[demo] captured ${name}.png`);
}

async function setMockLatency(page, ms) {
  await page.evaluate((value) => {
    const debug = window;
    const mock = debug.__stellarUi?.mock;
    if (!mock) throw new Error('Mock service handle unavailable');
    mock.setLatency(value, 0);
  }, ms);
}

async function getStats(page) {
  return page.evaluate(() => window.__stellarWorld?.getStats() ?? null);
}

async function getMissions(page) {
  return page.evaluate(() => {
    const value = window.__stellarUi?.controller.store.missions.value;
    return value ? { completed: [...value.completed], badges: [...value.badges] } : null;
  });
}

async function teleport(page, id) {
  const ok = await page.evaluate((target) => window.__stellarWorld?.teleportToInteractable(target) ?? false, id);
  if (!ok) throw new Error(`Could not teleport to interactable ${id}`);
  await page.waitForFunction(
    (target) => window.__stellarWorld?.getStats().interactionId === target,
    id,
    { timeout: 30_000, polling: 200 },
  );
  await waitVisible(page.locator('[data-testid="hud-prompt"]'), 30_000);
}

async function interact(page, id) {
  await teleport(page, id);
  await page.keyboard.press('KeyE');
}

async function closeLearningCard(page) {
  const card = page.locator('.learning-card');
  if ((await card.count()) === 0 || !(await card.isVisible())) return false;
  await card.getByRole('button', { name: 'Close learning card' }).click();
  await waitHidden(card);
  return true;
}

async function closeActionPanel(page) {
  const panel = page.locator('.action-panel');
  if ((await panel.count()) === 0 || !(await panel.isVisible())) return;
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await waitHidden(panel);
}

async function holdAndConfirm(page) {
  const panel = page.locator('.action-panel');
  await waitVisible(panel, 60_000);
  await page.waitForFunction(
    () => document.querySelector('.action-panel')?.getAttribute('data-action-phase') === 'preview',
    undefined,
    { timeout: 60_000, polling: 150 },
  );
  const hold = panel.locator('.hold-button');
  await hold.hover();
  await page.mouse.down();
  try {
    await page.waitForFunction(
      () => {
        const phase = document.querySelector('.action-panel')?.getAttribute('data-action-phase');
        return phase !== null && phase !== 'preview';
      },
      undefined,
      { timeout: 120_000, polling: 150 },
    );
  } finally {
    await page.mouse.up();
  }
}

async function completeMarkers(page) {
  for (const id of ['marker-1', 'marker-2', 'marker-3']) {
    await interact(page, id);
    await delay(600);
    const learning = page.locator('.learning-card');
    if (id !== 'marker-3' && (await learning.count()) > 0 && (await learning.isVisible())) {
      await closeLearningCard(page);
    }
  }
  await page.waitForFunction(
    () => {
      const completed = window.__stellarUi?.controller.store.missions.value.completed ?? [];
      return completed.includes('bab-0-langkah-pertama');
    },
    undefined,
    { timeout: 60_000, polling: 250 },
  );
  return page.locator('.learning-card');
}

async function capture(page) {
  ensureDirs();
  console.log(`[demo] opening ${BASE_URL}`);
  page.setDefaultTimeout(180_000);
  await page.addInitScript(() => {
    localStorage.setItem(
      'sf:settings:v1',
      JSON.stringify({
        // Low tier keeps software WebGL capture responsive; every pixel is
        // still rendered by the real Three.js scene and UI.
        graphics: {
          quality: 'low',
          pixelRatio: 'auto',
          shadows: false,
          showFps: false,
          performanceMode: '60',
        },
      }),
    );
  });

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await waitVisible(page.locator('section[data-screen="title"]'), 90_000);
  await delay(1500);
  await shot(page, '01-title', 1200);

  await page.locator('section[data-screen="title"] button.button--primary').click();
  const onboarding = page.locator('section[data-screen="onboarding"]');
  await waitVisible(onboarding);
  await onboarding.locator('input.text-input').fill('Demo Nova');
  await delay(700);
  await shot(page, '02-onboarding', 700);

  await onboarding.locator('button[type="submit"]').click();
  await waitVisible(page.locator('div.screen-frame[data-screen="game"]'), 90_000);
  await page.waitForFunction(
    () => {
      const world = window.__stellarWorld;
      const ui = window.__stellarUi;
      return Boolean(
        world &&
          ui &&
          ui.mock !== null &&
          world.getStats().physicsReady &&
          ui.controller.store.wallet.value.address !== null,
      );
    },
    undefined,
    { timeout: 90_000, polling: 300 },
  );
  await setMockLatency(page, 20);
  await delay(800);
  await shot(page, '03-game-start', 1100);

  const learningAfterMarkers = await completeMarkers(page);
  if ((await learningAfterMarkers.count()) > 0 && (await learningAfterMarkers.isVisible())) {
    await delay(700);
    await shot(page, '04-badge-explorer', 600);
    await closeLearningCard(page);
  } else {
    await shot(page, '04-badge-explorer', 500);
  }

  // Chapter 1: fund the wallet at Friendbot.
  await interact(page, 'friendbot-fountain');
  const panel = page.locator('.action-panel');
  await waitVisible(panel, 60_000);
  await page.waitForFunction(
    () => document.querySelector('.action-panel')?.getAttribute('data-action-phase') === 'preview',
    undefined,
    { timeout: 60_000, polling: 150 },
  );
  await shot(page, '05-friendbot-preview', 800);
  await holdAndConfirm(page);
  await waitForAction(page, ['success']);
  const card1 = page.locator('.learning-card');
  await waitVisible(card1, 60_000);
  await shot(page, '06-friendbot-success', 700);
  await closeActionPanel(page);
  await closeLearningCard(page);

  // Chapter 2: send a payment at the Post Office.
  await interact(page, 'post-office');
  await waitVisible(panel, 60_000);
  await page.waitForFunction(
    () => document.querySelector('.action-panel')?.getAttribute('data-action-phase') === 'preview',
    undefined,
    { timeout: 60_000, polling: 150 },
  );
  await shot(page, '07-post-office-preview', 800);
  await holdAndConfirm(page);
  await waitForAction(page, ['success']);
  const card2 = page.locator('.learning-card');
  await waitVisible(card2, 60_000);
  await shot(page, '08-payment-success', 700);
  await closeActionPanel(page);
  await closeLearningCard(page);

  // Chapter 3: inspect the payment in history.
  await interact(page, 'ledger-tower');
  const history = page.locator('section[data-screen="history"]');
  await waitVisible(history, 60_000);
  const detailsToggle = history
    .locator('[data-testid="history-row"]')
    .first()
    .locator('.history-row__details-toggle button');
  await waitVisible(detailsToggle, 30_000);
  await detailsToggle.click();
  await waitVisible(page.locator('[data-testid="history-details"]').first(), 30_000);
  const card3 = page.locator('.learning-card');
  if ((await card3.count()) > 0) {
    try {
      await waitVisible(card3, 30_000);
    } catch {
      // history still works without the learning card
    }
  }
  await shot(page, '09-history', 800);
  await closeLearningCard(page);
  await history.locator('header button').first().click();
  await waitVisible(page.locator('div.screen-frame[data-screen="game"]'), 30_000);

  // Chapter 4: deploy the Counter contract.
  await interact(page, 'workshop');
  const workshop = page.locator('section[data-screen="workshop"]');
  await waitVisible(workshop, 60_000);
  await waitVisible(workshop.locator('[data-testid="workshop-template-counter"]'), 60_000);
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="workshop-wasm-state"]')?.getAttribute('data-status') === 'verified' &&
      Boolean(document.querySelector('#deploy-counter-owner')?.value),
    undefined,
    { timeout: 120_000, polling: 250 },
  );
  await shot(page, '10-workshop', 900);
  const deploySubmit = workshop
    .locator('section[aria-labelledby="workshop-deploy-title"]')
    .locator('button[type="submit"]');
  await deploySubmit.click();
  await waitVisible(panel, 60_000);
  await page.waitForFunction(
    () => document.querySelector('.action-panel')?.getAttribute('data-action-phase') === 'preview',
    undefined,
    { timeout: 60_000, polling: 150 },
  );
  await shot(page, '11-deploy-preview', 800);
  await holdAndConfirm(page);
  await waitForAction(page, ['success', 'failed']);
  const deployedState = await panel.getAttribute('data-action-state');
  if (deployedState !== 'success') throw new Error(`Deploy did not succeed: ${deployedState}`);
  const card4 = page.locator('.learning-card');
  await waitVisible(card4, 60_000);
  await shot(page, '12-deploy-success', 700);
  await closeActionPanel(page);
  await closeLearningCard(page);

  const invokeButton = workshop.getByTestId('workshop-invoke-button');
  await waitVisible(invokeButton, 60_000);

  // Chapter 5: invoke increment.
  await invokeButton.click();
  await waitVisible(panel, 60_000);
  await page.waitForFunction(
    () => document.querySelector('.action-panel')?.getAttribute('data-action-phase') === 'preview',
    undefined,
    { timeout: 60_000, polling: 150 },
  );
  await shot(page, '14-invoke-preview', 800);
  await holdAndConfirm(page);
  await waitForAction(page, ['success', 'failed']);
  const invokeState = await panel.getAttribute('data-action-state');
  if (invokeState !== 'success') throw new Error(`Invoke did not succeed: ${invokeState}`);
  const card5 = page.locator('.learning-card');
  await waitVisible(card5, 60_000);
  await shot(page, '15-invoke-success', 700);
  await closeActionPanel(page);
  await closeLearningCard(page);

  await waitVisible(workshop.getByTestId('workshop-readback'), 60_000);
  await page.waitForFunction(
    () => (document.querySelector('[data-testid="workshop-readback"]')?.textContent ?? '').includes('1'),
    undefined,
    { timeout: 60_000, polling: 250 },
  );
  await shot(page, '16-readback', 900);

  const missions = await getMissions(page);
  console.log('[demo] missions:', JSON.stringify(missions));
  const stats = await getStats(page);
  console.log(
    '[demo] world stats:',
    JSON.stringify({
      tier: stats?.tier,
      sceneTriangles: stats?.sceneTriangles,
      drawCalls: stats?.drawCalls,
      contractCount: stats?.contractCount,
    }),
  );

  await workshop.locator('header button').first().click();
  await waitVisible(page.locator('div.screen-frame[data-screen="game"]'), 30_000);
  await shot(page, '17-city-final', 1200);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

async function renderSlides(browser) {
  ensureDirs();
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const count = SLIDES.length;
  for (let index = 0; index < count; index += 1) {
    const slide = SLIDES[index];
    const imagePath = join(SHOTS_DIR, `${slide.shot}.png`);
    if (!existsSync(imagePath)) throw new Error(`Missing demo screenshot: ${imagePath}`);
    const background = `data:image/png;base64,${readFileSync(imagePath).toString('base64')}`;
    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 1280px; height: 720px; overflow: hidden; background: #0b0d14; }
  .slide { position: relative; width: 1280px; height: 720px; font-family: 'Lato', 'DejaVu Sans', sans-serif; color: #f6f2e6; }
  .bg { position: absolute; inset: 0; background-image: url('${background}'); background-size: cover; background-position: center; }
  .vignette { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(8,10,18,0.10) 0%, rgba(8,10,18,0.0) 38%, rgba(8,10,18,0.72) 76%, rgba(8,10,18,0.94) 100%); }
  .badge { position: absolute; top: 22px; right: 26px; padding: 7px 12px; border-radius: 999px; border: 1px solid rgba(246,242,230,0.28); background: rgba(8,10,18,0.68); font-size: 11px; letter-spacing: 0.16em; text-transform: uppercase; color: #e6dcc0; }
  .band { position: absolute; left: 0; right: 0; bottom: 0; padding: 26px 54px 30px; }
  .chapter { font-size: 13px; letter-spacing: 0.18em; text-transform: uppercase; color: #f2b84b; margin-bottom: 10px; }
  .title { font-family: Georgia, 'DejaVu Serif', serif; font-size: 36px; line-height: 1.12; font-weight: 600; margin: 0 0 10px; text-shadow: 0 2px 18px rgba(0,0,0,0.55); }
  .caption { font-size: 18px; line-height: 1.42; max-width: 1120px; color: #e9e4d6; margin: 0; text-shadow: 0 1px 10px rgba(0,0,0,0.5); }
  .footer { position: absolute; right: 32px; bottom: 14px; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(246,242,230,0.55); }
  .counter { position: absolute; left: 54px; bottom: 15px; font-size: 11px; letter-spacing: 0.14em; color: rgba(246,242,230,0.55); }
  .rule { position: absolute; left: 54px; right: 54px; bottom: 38px; height: 1px; background: linear-gradient(90deg, rgba(242,184,75,0.5), rgba(246,242,230,0.12)); }
</style>
</head>
<body>
  <div class="slide">
    <div class="bg"></div>
    <div class="vignette"></div>
    <div class="badge">Automated demo · headless Chromium (software WebGL)</div>
    <div class="band">
      <div class="chapter">${escapeHtml(slide.chapter)}</div>
      <h1 class="title">${escapeHtml(slide.title)}</h1>
      <p class="caption">${escapeHtml(slide.caption)}</p>
    </div>
    <div class="rule"></div>
    <div class="counter">${String(index + 1).padStart(2, '0')} / ${String(count).padStart(2, '0')}</div>
    <div class="footer">Stellar Freeroam · Testnet only</div>
  </div>
</body>
</html>`;
    await page.setContent(html, { waitUntil: 'load' });
    const slidePath = join(SLIDES_DIR, `slide-${String(index + 1).padStart(2, '0')}.png`);
    await page.screenshot({ path: slidePath });
    console.log(`[demo] rendered slide ${index + 1}/${count}`);
  }
  await page.close();
}

function slideDuration(slide, narrated) {
  return narrated ? slide.narratedDuration : slide.duration;
}

function assembleVideo(narrated) {
  const outputPath = narrated ? NARRATED_VIDEO_PATH : VIDEO_PATH;
  if (narrated && !existsSync(NARRATION_MIX_PATH)) {
    console.log(`[demo] skipping narrated video: missing ${NARRATION_MIX_PATH}`);
    return;
  }
  const ffmpegCheck = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  if (ffmpegCheck.status !== 0) throw new Error('ffmpeg is required to assemble the demo video');
  const inputs = [];
  for (let index = 0; index < SLIDES.length; index += 1) {
    const slidePath = join(SLIDES_DIR, `slide-${String(index + 1).padStart(2, '0')}.png`);
    if (!existsSync(slidePath)) throw new Error(`Missing slide image: ${slidePath}`);
    inputs.push(slidePath);
  }
  const transition = 0.6;
  const filters = [];
  for (let index = 0; index < SLIDES.length; index += 1) {
    filters.push(`[${index}:v]fps=30,format=yuv420p,settb=AVTB[v${index}]`);
  }
  let current = 'v0';
  let elapsed = slideDuration(SLIDES[0], narrated);
  for (let index = 1; index < SLIDES.length; index += 1) {
    const offset = (elapsed - transition).toFixed(3);
    const next = `x${index}`;
    filters.push(
      `[${current}][v${index}]xfade=transition=fade:duration=${transition}:offset=${offset}[${next}]`,
    );
    current = next;
    elapsed += slideDuration(SLIDES[index], narrated) - transition;
  }
  const filterGraph = `${filters.join(';')};[${current}]format=yuv420p[outv]`;
  const ffmpegArgs = ['-y', '-hide_banner', '-loglevel', 'error'];
  for (let index = 0; index < SLIDES.length; index += 1) {
    ffmpegArgs.push(
      '-loop',
      '1',
      '-framerate',
      '30',
      '-t',
      String(slideDuration(SLIDES[index], narrated)),
      '-i',
      inputs[index],
    );
  }
  if (narrated) ffmpegArgs.push('-i', NARRATION_MIX_PATH);
  ffmpegArgs.push('-filter_complex', filterGraph, '-map', '[outv]');
  if (narrated) ffmpegArgs.push('-map', `${SLIDES.length}:a`);
  ffmpegArgs.push(
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '21',
    '-pix_fmt',
    'yuv420p',
  );
  if (narrated) {
    ffmpegArgs.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000', '-shortest');
  } else {
    ffmpegArgs.push('-an');
  }
  ffmpegArgs.push('-movflags', '+faststart', outputPath);
  console.log(`[demo] assembling ${narrated ? 'narrated ' : ''}video with ffmpeg…`);
  const result = spawnSync('ffmpeg', ffmpegArgs, { stdio: 'inherit' });
  if (result.status !== 0) throw new Error('ffmpeg failed to assemble the demo video');
  const size = (readFileSync(outputPath).length / (1024 * 1024)).toFixed(1);
  console.log(`[demo] wrote ${outputPath} (${size} MB)`);
}

async function main() {
  ensureDirs();
  if (!assembleOnly) rmSync(SHOTS_DIR, { recursive: true, force: true });
  if (!captureOnly) rmSync(SLIDES_DIR, { recursive: true, force: true });
  ensureDirs();

  const preview = assembleOnly ? null : await startPreview();
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      args: [
        '--no-proxy-server',
        '--enable-unsafe-swiftshader',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--ignore-gpu-blocklist',
        '--disable-dev-shm-usage',
      ],
    });
    if (!assembleOnly) {
      const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
      await capture(page);
      await page.close();
    }
    if (!captureOnly) {
      await renderSlides(browser);
      assembleVideo(false);
      assembleVideo(true);
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    stopPreview(preview);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
