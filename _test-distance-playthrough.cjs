const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') pageErrors.push('console.error: ' + msg.text());
  });

  await page.goto('http://localhost:5173/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  await page.mouse.move(50, 50);
  await page.mouse.down();
  await page.mouse.up();
  await page.click('#start-btn');
  await page.waitForSelector('#hud:not([hidden])', { state: 'attached' });

  // Autopilot the real player-controlled flight loop (same as the combo playthrough
  // check) so distance accrues through real physics, not a direct API call, and confirm
  // the live HUD text matches formatDistance(scene.distance) throughout.
  const summary = await page.evaluate(async () => {
    const scene = window.__debug.scene;
    const originalGet = scene.input.get.bind(scene.input);
    scene.input.get = () => scene._autopilotControl();

    let mismatches = 0;
    let samples = 0;
    const maxFrames = 1200;
    for (let i = 0; i < maxFrames; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      if (scene.state === 'crashed') break;
      samples++;
      const hudText = document.getElementById('hud-distance').textContent;
      const expected = scene.distance >= 1000
        ? `${(scene.distance / 1000).toFixed(1)} km`
        : `${Math.round(scene.distance)} m`;
      if (hudText !== expected) mismatches++;
    }

    scene.input.get = originalGet;

    return {
      frames: samples,
      finalDistance: scene.distance,
      finalHudText: document.getElementById('hud-distance').textContent,
      mismatches,
      finalState: scene.state,
    };
  });

  console.log('pageErrors:', pageErrors);
  console.log('summary:', JSON.stringify(summary, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred during autopiloted playthrough: ' + pageErrors.join(', '));
  if (summary.frames < 60) throw new Error('Too few frames sampled -- the loop likely stalled');
  if (summary.finalDistance <= 0) throw new Error('Distance never accrued during a real flight session');
  if (summary.mismatches > 0) throw new Error(`HUD distance text mismatched the real value on ${summary.mismatches} frame(s)`);

  console.log('distance-playthrough: distance accrued and displayed correctly with zero page errors');
  await browser.close();
})();
