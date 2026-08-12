import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';

type CanvasSample = {
  ok: boolean;
  reason: string;
  variance?: number;
  colorBuckets?: number;
  meanLuma?: number;
};

async function sampleCanvas(page: Page): Promise<CanvasSample> {
  const canvas = page.locator('#game-canvas');
  const box = await canvas.boundingBox();
  if (!box || box.width < 32 || box.height < 32) return { ok: false, reason: 'canvas-too-small' };

  const buffer = await canvas.screenshot();
  const png = PNG.sync.read(buffer);
  let min = 255;
  let max = 0;
  let alphaPixels = 0;
  let lumaTotal = 0;
  let samples = 0;
  const buckets = new Set<string>();
  const stride = Math.max(1, Math.floor((png.width * png.height) / 8192));

  for (let pixel = 0; pixel < png.width * png.height; pixel += stride) {
    const offset = pixel * 4;
    const r = png.data[offset];
    const g = png.data[offset + 1];
    const b = png.data[offset + 2];
    const a = png.data[offset + 3];
    min = Math.min(min, r, g, b);
    max = Math.max(max, r, g, b);
    if (a > 0) alphaPixels += 1;
    lumaTotal += r * 0.2126 + g * 0.7152 + b * 0.0722;
    samples += 1;
    buckets.add(`${r >> 4},${g >> 4},${b >> 4},${a >> 6}`);
  }

  const variance = max - min;
  return {
    ok: alphaPixels > 256 && variance > 18 && buckets.size > 12,
    reason: 'sampled',
    variance,
    colorBuckets: buckets.size,
    meanLuma: lumaTotal / samples,
  };
}

async function openQa(page: Page, time = 0): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`page: ${error.message}`));
  await page.goto(`/?qa=1&pace=1&time=${time}`);
  await expect(page.locator('#game-canvas')).toBeVisible();
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 10);
  await page.evaluate(() => window.__ECLIPSE_QA__?.start());
  return errors;
}

async function attachScreenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const captureDirectory = path.resolve('output/playwright/captures');
  await mkdir(captureDirectory, { recursive: true });
  const capturePath = path.join(captureDirectory, `${name}.png`);
  await page.screenshot({ path: capturePath, fullPage: true });
  await testInfo.attach(name, { path: capturePath, contentType: 'image/png' });
}

test.describe('Umbra 2026 rendered experience', () => {
  test('normal desktop entry locks the pointer, collides with the table, resizes, and controls audio', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    });
    page.on('pageerror', (error) => errors.push(`page: ${error.message}`));
    await page.goto('/');
    await expect(page.locator('#entry-card')).not.toHaveClass(/hidden/);
    await page.locator('#game-canvas').click({ position: { x: 640, y: 360 } });
    await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('game-canvas');
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.started)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.audio.unlocked)).toBe(true);

    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1900);
    await page.keyboard.up('KeyW');
    const position = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.player.position);
    const tableDistance = Math.hypot((position?.x ?? 0) - 2.2, (position?.z ?? 0) + 1.3);
    expect(tableDistance).toBeGreaterThanOrEqual(2.635);

    await page.evaluate(() => document.exitPointerLock());
    await page.setViewportSize({ width: 1100, height: 700 });
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.canvas.clientWidth)).toBe(1100);
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.canvas.clientHeight)).toBe(700);
    await page.locator('#audio-toggle').click();
    await expect(page.locator('#audio-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.audio.muted)).toBe(true);
    await page.locator('#audio-toggle').click();
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.audio.muted)).toBe(false);
    expect(errors).toEqual([]);
  });

  test('starts in first person with glasses on the picnic table and six NPCs', async ({ page }, testInfo) => {
    const errors = await openQa(page);
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.npcs.loaded)).toBe(true);
    await expect.poll(
      () => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.npcs.animationsReady),
      { timeout: 30_000 },
    ).toBe(true);
    const diagnostics = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__);
    expect(diagnostics?.glasses.state).toBe('table');
    expect(diagnostics?.npcs).toMatchObject({
      count: 6,
      loaded: true,
      animationsReady: true,
      animationClipCount: 4,
      activeActionCount: 6,
      walkingActorCount: 6,
      fallback: false,
    });
    const movementSamples = [diagnostics?.npcs.actors ?? []];
    await page.waitForTimeout(550);
    movementSamples.push(await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.npcs.actors ?? []));
    await page.waitForTimeout(550);
    movementSamples.push(await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.npcs.actors ?? []));
    for (const actor of movementSamples[0]) {
      const samples = movementSamples.map((sample) => sample.find((candidate) => candidate.name === actor.name));
      expect(samples.every((sample) => sample?.action === 'walk')).toBe(true);
      expect(samples.every((sample) => (sample?.pathPointCount ?? 0) >= 5)).toBe(true);
      expect(samples.every((sample) => sample?.pathClosed === false)).toBe(true);
      expect(samples.every((sample) => sample?.arrived === false)).toBe(true);
      expect(samples.slice(1).every((sample) => (sample?.walkTimeScale ?? 0) > 0.2)).toBe(true);
      expect(samples.slice(1).every((sample) => (sample?.walkTimeScale ?? 2) < 0.75)).toBe(true);
      expect(samples.slice(1).every((sample) => (sample?.strideSyncError ?? 1) < 0.002)).toBe(true);
      const furthest = Math.max(...samples.slice(1).map((sample) => Math.hypot(
        (sample?.x ?? actor.x) - actor.x,
        (sample?.z ?? actor.z) - actor.z,
      )));
      expect(furthest, `${actor.name} did not move along the walk route`).toBeGreaterThan(0.01);
      for (let index = 1; index < samples.length; index += 1) {
        const previous = samples[index - 1];
        const current = samples[index];
        if (!previous || !current) continue;
        expect(current.pathProgress, `${actor.name} route progress went backward`).toBeGreaterThan(previous.pathProgress);
        const displacementX = current.x - previous.x;
        const displacementZ = current.z - previous.z;
        const distance = Math.hypot(displacementX, displacementZ);
        const forwardX = -Math.sin(current.yaw);
        const forwardZ = -Math.cos(current.yaw);
        const forwardAlignment = distance > 0
          ? (displacementX * forwardX + displacementZ * forwardZ) / distance
          : -1;
        expect(forwardAlignment, `${actor.name} faces away from the walking direction`).toBeGreaterThan(0.8);
      }
    }
    expect(diagnostics?.eclipse.phase).toBe('pre-eclipse');
    expect(diagnostics?.canvas.clientWidth).toBeGreaterThan(1000);

    const sample = await sampleCanvas(page);
    expect(sample, JSON.stringify(sample)).toMatchObject({ ok: true });
    await attachScreenshot(page, testInfo, '01-picnic-start');
    expect(await page.evaluate(() => window.__ECLIPSE_QA__?.observeNpc('Elena'))).toBe(true);
    await page.waitForTimeout(350);
    await attachScreenshot(page, testInfo, '01b-npc-forward');
    const footSamples = await page.evaluate(() => window.__ECLIPSE_QA__?.sampleNpcWalk('Elena', 4) ?? []);
    const supportClearances = footSamples.map((sample) => Math.min(
      ...sample.leftSole.map((vertex) => vertex.y - sample.groundY),
      ...sample.rightSole.map((vertex) => vertex.y - sample.groundY),
    )).sort((a, b) => a - b);
    expect(supportClearances.length, 'walking ground-contact samples missing').toBeGreaterThan(120);
    const supportMinimum = supportClearances[0] ?? -1;
    const supportMedian = supportClearances[Math.floor(supportClearances.length * 0.5)] ?? 1;
    const supportP95 = supportClearances[Math.floor(supportClearances.length * 0.95)] ?? 1;
    expect(supportMinimum, 'walking sole penetrates the terrain').toBeGreaterThan(-0.012);
    expect(supportMedian, 'walking sole floats above the terrain').toBeLessThan(0.015);
    expect(supportP95, 'walking sole loses ground contact').toBeLessThan(0.03);
    const plantedLongitudinalSpeeds: number[] = [];
    for (const side of ['leftSole', 'rightSole'] as const) {
      const vertexCount = Math.min(...footSamples.map((sample) => sample[side].length));
      expect(vertexCount, `${side} contact vertices missing`).toBeGreaterThan(2);
      for (let vertexIndex = 0; vertexIndex < vertexCount; vertexIndex += 1) {
        const minimumClearance = Math.min(...footSamples.map(
          (sample) => sample[side][vertexIndex].y - sample.groundY,
        ));
        const plantedCeiling = minimumClearance + 0.008;
        for (let index = 1; index < footSamples.length; index += 1) {
          const previous = footSamples[index - 1];
          const current = footSamples[index];
          const previousFoot = previous[side][vertexIndex];
          const currentFoot = current[side][vertexIndex];
          if (previousFoot.y - previous.groundY > plantedCeiling || currentFoot.y - current.groundY > plantedCeiling) continue;
          const velocityX = (currentFoot.x - previousFoot.x) * 60;
          const velocityZ = (currentFoot.z - previousFoot.z) * 60;
          const forwardX = -Math.sin(current.yaw);
          const forwardZ = -Math.cos(current.yaw);
          plantedLongitudinalSpeeds.push(Math.abs(velocityX * forwardX + velocityZ * forwardZ));
        }
      }
    }
    plantedLongitudinalSpeeds.sort((a, b) => a - b);
    expect(plantedLongitudinalSpeeds.length).toBeGreaterThan(12);
    const plantedMedian = plantedLongitudinalSpeeds[Math.floor(plantedLongitudinalSpeeds.length * 0.5)] ?? 1;
    const plantedP95 = plantedLongitudinalSpeeds[Math.floor(plantedLongitudinalSpeeds.length * 0.95)] ?? 1;
    expect(plantedMedian, 'planted foot median slip').toBeLessThan(0.1);
    expect(plantedP95, 'planted foot p95 slip').toBeLessThan(0.24);
    expect(errors).toEqual([]);
  });

  test('picks up the same glasses, carries them at the right side, then raises and lowers them', async ({ page }, testInfo) => {
    const errors = await openQa(page);
    await page.evaluate(() => window.__ECLIPSE_QA__?.teleportToGlasses());
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.glasses.pickupAvailable)).toBe(true);
    await expect(page.locator('#interaction-prompt')).toHaveClass(/visible/);
    await expect(page.locator('#interaction-text')).toHaveText('Pick up the eclipse glasses');

    await page.keyboard.press('KeyE');
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.glasses.state)).toBe('carried');
    await page.waitForTimeout(500);
    await attachScreenshot(page, testInfo, '02-glasses-carried');

    await page.keyboard.press('KeyE');
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.glasses.state)).toBe('worn');
    await expect(page.locator('#glasses-filter')).toHaveClass(/active/);
    await page.waitForTimeout(350);
    await attachScreenshot(page, testInfo, '03-glasses-worn');

    await page.keyboard.press('KeyE');
    await expect.poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.glasses.state)).toBe('carried');
    await expect(page.locator('#glasses-filter')).not.toHaveClass(/active/);
    expect(errors).toEqual([]);
  });

  test('movement follows first-person heading and stays inside the arena', async ({ page }) => {
    const errors = await openQa(page);
    const before = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.player.position.z ?? 0);
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(550);
    await page.keyboard.up('KeyW');
    await expect
      .poll(() => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.player.position.z ?? 0))
      .toBeLessThan(before - 0.45);
    const position = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.player.position);
    expect(Math.abs(position?.x ?? 100)).toBeLessThan(32);
    expect(Math.abs(position?.z ?? 100)).toBeLessThan(24);
    expect(errors).toEqual([]);
  });

  test('unfiltered central gaze during partiality accumulates damage, while glasses prevent it', async ({ page }, testInfo) => {
    const errors = await openQa(page, 240);
    await page.evaluate(() => {
      window.__ECLIPSE_QA__?.setGlasses('carried');
      window.__ECLIPSE_QA__?.lookAtSun();
    });
    await page.waitForTimeout(1800);
    const unsafe = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__);
    expect(unsafe?.eclipse.phase).toBe('partial-ingress');
    expect(unsafe?.vision.gazeRisk).toBeGreaterThan(0.65);
    // The safety system is intentionally progressive: a short exposure must
    // register persistent injury feedback without implying instant blindness.
    expect(unsafe?.vision.damage).toBeGreaterThan(0.035);
    await attachScreenshot(page, testInfo, '04-unsafe-gaze-damage');

    await page.evaluate(() => window.__ECLIPSE_QA__?.setGlasses('worn'));
    const damageBefore = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.vision.damage ?? 0);
    await page.waitForTimeout(1200);
    const safe = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__);
    expect(safe?.glasses.worn).toBe(true);
    expect(safe?.vision.gazeRisk).toBeLessThan(0.01);
    expect((safe?.vision.damage ?? 1) - damageBefore).toBeLessThan(0.005);
    await attachScreenshot(page, testInfo, '05-safe-filtered-view');
    expect(errors).toEqual([]);
  });

  test('totality exposes the corona and is the sole direct-view-safe phase', async ({ page }, testInfo) => {
    const errors = await openQa(page, 310.3);
    await page.evaluate(() => {
      window.__ECLIPSE_QA__?.setGlasses('carried');
      window.__ECLIPSE_QA__?.lookAtSun();
    });
    await page.waitForTimeout(500);
    const totality = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__);
    expect(totality?.eclipse.phase).toBe('totality');
    expect(totality?.eclipse.safeForDirectViewing).toBe(true);
    expect(totality?.eclipse.obscuration).toBeGreaterThan(0.99999);
    expect(totality?.vision.gazeRisk).toBeLessThan(0.01);
    await expect(page.locator('#totality-callout')).toHaveClass(/visible/);
    await attachScreenshot(page, testInfo, '06-totality-corona');
    const sample = await sampleCanvas(page);
    expect(sample.ok).toBe(true);
    expect(errors).toEqual([]);
  });

  test('official contact anchors retain exact phase clocks and geometry', async ({ page }) => {
    const errors = await openQa(page);
    const anchors = [
      { time: 30, clock: '19:30:55.2 CEST', phase: 'partial-ingress', x: -2.0341080302, separation: 2.0342716474, obscuration: 0, magnitude: 0 },
      { time: 273.3, clock: '20:27:41.1 CEST', phase: 'totality', x: -0.0225585663, separation: 0.0342716474, obscuration: 1, magnitude: 1 },
      { time: 310.3, clock: '20:28:18.1 CEST', phase: 'totality', x: 0, separation: 0.0258003276, obscuration: 1, magnitude: 1.0042356599 },
      { time: 347, clock: '20:28:54.8 CEST', phase: 'partial-egress', x: 0.0225585663, separation: 0.0342716474, obscuration: 1, magnitude: 1 },
      { time: 574.5, clock: '21:21:59.2 CEST', phase: 'post-eclipse', x: 2.0341080302, separation: 2.0342716474, obscuration: 0, magnitude: 0 },
    ];
    for (const anchor of anchors) {
      const state = await page.evaluate((time) => {
        window.__ECLIPSE_QA__?.seek(time);
        return window.__ECLIPSE_QA__?.getState();
      }, anchor.time);
      expect(state?.eclipse.clock).toBe(anchor.clock);
      expect(state?.eclipse.phase).toBe(anchor.phase);
      expect(state?.eclipse.moonOffset.x).toBeCloseTo(anchor.x, 8);
      expect(state?.eclipse.moonOffset.y).toBeCloseTo(0.0258003276, 8);
      expect(state?.eclipse.moonOffset.separation).toBeCloseTo(anchor.separation, 8);
      expect(state?.eclipse.obscuration).toBeCloseTo(anchor.obscuration, 8);
      expect(state?.eclipse.photosphereFraction).toBeCloseTo(1 - anchor.obscuration, 8);
      expect(state?.eclipse.magnitude).toBeCloseTo(anchor.magnitude, 8);
    }
    expect(errors).toEqual([]);
  });
});
