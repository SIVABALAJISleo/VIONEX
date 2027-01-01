import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PORT = 3099;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ROUTES = [
  '/',
  '/micro-drama',
  '/shorts',
  '/live',
  '/studio',
  '/advertiser',
  '/tv',
  '/partner',
  '/partner/storage',
  '/admin',
  '/admin/storage',
  '/grievance',
  '/legal',
  '/explore',
  '/playlists',
  '/history',
  '/settings',
];

function findChromiumExecutable() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const candidates = [
    path.join(localAppData, 'ms-playwright', 'chromium-1259', 'chrome-win', 'chrome.exe'),
    path.join(localAppData, 'ms-playwright', 'chromium-1259', 'chrome-win64', 'chrome.exe'),
    path.join(localAppData, 'ms-playwright', 'chromium_headless_shell-1259', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  return candidates.find((p) => fs.existsSync(p));
}

async function waitForServer(url, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  const exe = findChromiumExecutable();
  if (!exe) throw new Error('No Chromium/Chrome executable found');
  console.log(`[E2E] Using browser: ${exe}`);

  const nextBin = path.resolve(process.cwd(), '..', '..', 'node_modules', 'next', 'dist', 'bin', 'next');
  const server = spawn(process.execPath, [nextBin, 'start', '-p', String(PORT), '-H', '127.0.0.1'], {
    cwd: process.cwd(),
    stdio: 'pipe',
  });

  try {
    await waitForServer(BASE_URL);
    const browser = await chromium.launch({ executablePath: exe, headless: true });
    const page = await browser.newPage();
    const failures = [];

    for (const route of ROUTES) {
      const pageErrors = [];
      page.removeAllListeners('pageerror');
      page.on('pageerror', (err) => pageErrors.push(err.message));

      const res = await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
      const status = res ? res.status() : 0;
      const bodyLen = await page.evaluate(() => (document.body.innerText || '').trim().length);
      const ok = status === 200 && bodyLen > 10 && pageErrors.length === 0;
      console.log(`[E2E] ${ok ? 'PASS' : 'FAIL'} ${route} -> HTTP ${status}, textLen=${bodyLen}, errors=${pageErrors.length}`);
      if (!ok) {
        failures.push({ route, status, bodyLen, pageErrors });
      }
    }

    // Interactive micro-drama check
    await page.goto(`${BASE_URL}/micro-drama`, { waitUntil: 'domcontentloaded' });
    await page.getByText('Swipe Next Ep').click();
    await page.waitForTimeout(150);
    const text = await page.evaluate(() => document.body.innerText);
    const interactiveOk = text.includes('EP 2');
    console.log(`[E2E] ${interactiveOk ? 'PASS' : 'FAIL'} /micro-drama interactive swipe -> EP 2`);
    if (!interactiveOk) failures.push({ route: '/micro-drama#swipe', error: 'EP 2 not rendered' });

    await browser.close();
    if (failures.length > 0) {
      console.error('[E2E] FAILURES:', JSON.stringify(failures, null, 2));
      process.exitCode = 1;
    } else {
      console.log(`[E2E] ALL ${ROUTES.length} ROUTES + INTERACTIVE FLOW PASSED!`);
    }
  } finally {
    server.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('[E2E] Fatal:', err);
  process.exit(1);
});
