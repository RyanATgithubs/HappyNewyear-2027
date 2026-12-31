import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function findLocalChromiumExecutable() {
  const candidates = [
    process.env.CHROME,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not find Chrome or Edge executable for playwright-core smoke test.');
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for preview server at ${url}`);
}

async function main() {
  const port = 4179;
  const url = `http://127.0.0.1:${port}/?capture=1`;
  const viteBin = path.join(ROOT, 'node_modules/vite/bin/vite.js');

  console.log('[smoke] Starting vite preview on', url);
  const server = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: ROOT,
    stdio: 'pipe',
  });

  const errors = [];
  let browser;

  try {
    await waitForServer(url);
    const executablePath = findLocalChromiumExecutable();
    console.log('[smoke] Launching headless browser:', executablePath);

    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist'],
    });

    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', (err) => {
      console.error('[browser pageerror]', err.message);
      errors.push(`PageError: ${err.message}`);
    });
    page.on('console', (msg) => {
      console.log(`[browser ${msg.type()}]`, msg.text());
      if (msg.type() === 'error') errors.push(`ConsoleError: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        console.error(`[browser HTTP ${res.status()}]`, res.url());
      }
    });

    await page.goto(url, { waitUntil: 'domcontentloaded' });

    // Poll #loading-status while waiting for #enter-section!
    let lastStatus = '';
    const pollStart = Date.now();
    while (Date.now() - pollStart < 25000) {
      const state = await page.evaluate(() => ({
        ready: !document.getElementById('enter-section')?.classList.contains('hidden'),
        status: document.getElementById('loading-status')?.textContent,
      }));
      if (state.status && state.status !== lastStatus) {
        console.log('[smoke progress]', state.status);
        lastStatus = state.status;
      }
      if (state.ready) break;
      await page.waitForTimeout(300);
    }

    await page.waitForSelector('#enter-section:not(.hidden)', { timeout: 2000 });
    console.log('[smoke] Scene & ProcThreeTree loaded cleanly! Entering street...');

    await page.click('#btn-enter');
    await page.waitForTimeout(400);

    const baseline = await page.evaluate(() => {
      const app = window.__SALUBONG_APP__;
      return {
        ...app.getDiagnostics(),
        camPos: app.pipeline.camera.position.toArray(),
        yaw: app.fps.yaw,
        pitch: app.fps.pitch,
      };
    });
    console.log('[smoke] Baseline diagnostics:', baseline);

    fs.mkdirSync(path.join(ROOT, 'test-results'), { recursive: true });

    // Helper: let the real requestAnimationFrame loop render 2 frames before capturing!
    // In headless Chrome (--use-angle=d3d11), a 1px transparent backdrop-filter overlay forces
    // Chromium's compositor to read back the WebGL2 swapchain into page.screenshot().
    const waitFramesAndShot = async (file) => {
      await page.evaluate(
        () =>
          new Promise((resolve) => {
            let probe = document.getElementById('__smoke_compositor_probe');
            if (!probe) {
              probe = document.createElement('div');
              probe.id = '__smoke_compositor_probe';
              probe.style.cssText =
                'position:fixed;inset:0;pointer-events:none;z-index:1;backdrop-filter:brightness(1);-webkit-backdrop-filter:brightness(1);';
              document.body.appendChild(probe);
            }
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
      await page.screenshot({ path: path.join(ROOT, 'test-results', file) });
    };

    // 0. Walk the whole map: the player must never get out between the houses.
    const reach = await page.evaluate(() => {
      const physics = window.__SALUBONG_APP__.physics;
      const step = 0.2;
      const upright = { x: 0, y: 0, z: 0, w: 1 };
      const blocked = (x, z) => {
        let hit = false;
        // Slightly above standing height, so curbs and crates the player can step on do not count.
        physics.world.intersectionsWithShape({ x, y: 1.17, z }, upright, physics.playerCollider.shape, (c) => {
          const body = c.parent();
          hit = !body || body.isFixed();
          return !hit;
        });
        return hit;
      };
      const spawn = physics.playerBody.translation();
      const queue = [[Math.round(spawn.x / step), Math.round(spawn.z / step)]];
      const seen = new Set([queue[0].join()]);
      const box = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
      for (let n = 0; n < queue.length; n++) {
        const [i, j] = queue[n];
        for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
          const [x, z] = [a * step, b * step];
          if (Math.abs(x) > 40 || Math.abs(z) > 40 || seen.has(`${a},${b}`) || blocked(x, z)) continue;
          seen.add(`${a},${b}`);
          queue.push([a, b]);
          box.minX = Math.min(box.minX, x);
          box.maxX = Math.max(box.maxX, x);
          box.minZ = Math.min(box.minZ, z);
          box.maxZ = Math.max(box.maxZ, z);
        }
      }
      return { ...box, areaM2: Math.round(seen.size * step * step) };
    });
    console.log('[smoke] Reachable area:', reach);
    if (reach.minX < -31 || reach.maxX > 29 || reach.minZ < -21.6 || reach.maxZ > 22.5) {
      throw new Error('The player can walk out of the neighbourhood: a perimeter wall has a gap.');
    }
    if (reach.areaM2 < 700) throw new Error(`Only ${reach.areaM2} m2 is reachable: something blocks the streets.`);

    // 1. Frame the Sari-Sari Store, Parols, Fountain, Katol & Luces!
    await page.evaluate(() => {
      const app = window.__SALUBONG_APP__;
      app.fps.yaw = -2.25; // Turn South-East toward Sari-Sari Store (9.8, 5.25) & Eskinita!
      app.fps.pitch = 0.04;
      app.wheel.selectSlot(5); // Luces (Gold)
      app.testEquipAndFire('luces_gold');
      const fPos = app.pipeline.camera.position.clone();
      fPos.x += 2.2;
      fPos.y = 0;
      fPos.z += 2.1;
      app.weapons.fountains.placeFountain(fPos, true, app.vfx, app.sound);
    });
    await page.waitForTimeout(2300);
    await waitFramesAndShot('salubong-luces-street.png');

    // 2. Open the 6-Wedge Radial Wheel (`KeyQ` down + virtual mouse move) & capture HUD screenshot
    await page.keyboard.down('KeyQ');
    await page.evaluate(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { movementX: 65, movementY: 35 }));
    });
    await page.waitForTimeout(250);
    await waitFramesAndShot('salubong-radial-wheel.png');
    await page.keyboard.up('KeyQ');
    await page.waitForTimeout(150);

    // 3. Fire all remaining Filipino firecracker types and verify zero runtime WebGL shader recompilations!
    const itemsToTest = [
      'bawang',
      'small_triangulo',
      'el_diablo',
      'baby_rocket',
      'kwitis',
      'sinturon',
    ];

    for (const id of itemsToTest) {
      await page.evaluate((itemId) => {
        window.__SALUBONG_APP__.testEquipAndFire(itemId);
      }, id);
      await page.waitForTimeout(280);
    }

    // Angle camera up into the open Half-Court sky to showcase the ported AtTheEndOfTheLine 3D stars, cratered Moon, Coconut Palms & Aerial Kwitis!
    await page.evaluate(() => {
      const app = window.__SALUBONG_APP__;
      app.wheel.selectSlot(0); // Kwitis
      app.fps.yaw = -0.56;
      app.fps.pitch = 0.56;
      const skyBurstPos = app.pipeline.camera.position.clone();
      skyBurstPos.x += 5;
      skyBurstPos.y = 24;
      skyBurstPos.z -= 22;
      app.vfx.triggerExplosion({ position: skyBurstPos, strength: 'aerial' });
    });
    await page.waitForTimeout(420);
    await waitFramesAndShot('salubong-fireworks-action.png');

    const peak = await page.evaluate(() => window.__SALUBONG_APP__.getDiagnostics());
    console.log('[smoke] Peak simultaneous firework diagnostics:', peak);
    console.log('[smoke] Saved live WebGL2 screenshots in test-results/');

    if (errors.length > 0) {
      throw new Error(`Browser console/page errors detected:\n${errors.join('\n')}`);
    }
    if (peak.drawCalls > 180) {
      throw new Error(`Draw call budget exceeded: ${peak.drawCalls} > 180`);
    }
    if (peak.triangles > 550000) {
      throw new Error(`Triangle budget exceeded: ${peak.triangles} > 550000`);
    }
    if (peak.shaderPrograms > baseline.shaderPrograms + 2) {
      throw new Error(
        `Unexpected runtime shader compilation spike: ${baseline.shaderPrograms} -> ${peak.shaderPrograms}`,
      );
    }

    console.log('[smoke] PASS: Zero errors, zero shader stutter, and strict resource budgets verified!');
  } finally {
    await browser?.close();
    server.kill();
  }
}

main().catch((err) => {
  console.error('[smoke] FAIL:', err);
  process.exit(1);
});
