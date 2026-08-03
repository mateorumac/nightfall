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

  // Autopilot the real player-controlled flight loop toward rings (same steering the
  // intro cinematic uses) so rings are actually passed/missed through the real physics
  // and collision path, not by calling internal APIs directly.
  const summary = await page.evaluate(async () => {
    const scene = window.__debug.scene;
    const originalGet = scene.input.get.bind(scene.input);
    scene.input.get = () => scene._autopilotControl();

    const samples = [];
    const start = performance.now();
    const maxFrames = 2500;
    for (let i = 0; i < maxFrames; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      if (scene.state === 'crashed') break;
      samples.push({
        t: Math.round(performance.now() - start),
        score: scene.ringCourse.score,
        combo: scene.ringCourse.combo,
        multiplier: scene.ringCourse.multiplier,
        bestComboRun: scene.ringCourse.bestComboRun,
        state: scene.state,
      });
    }

    scene.input.get = originalGet;

    const last = samples[samples.length - 1] ?? {};
    const maxMultiplierSeen = Math.max(0, ...samples.map((s) => s.multiplier));
    const maxComboSeen = Math.max(0, ...samples.map((s) => s.combo));
    const elapsedMs = Math.round(performance.now() - start);
    return {
      frames: samples.length,
      elapsedMs,
      finalState: last.state,
      finalScore: last.score,
      finalCombo: last.combo,
      finalMultiplier: last.multiplier,
      finalBestComboRun: last.bestComboRun,
      maxMultiplierSeen,
      maxComboSeen,
      comboBadgeVisible: document.getElementById('combo-badge')?.classList.contains('visible'),
    };
  });

  console.log('pageErrors:', pageErrors);
  console.log('summary:', JSON.stringify(summary, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred during autopiloted playthrough: ' + pageErrors.join(', '));
  if (summary.frames < 60) throw new Error('Too few frames sampled -- the loop likely stalled');

  console.log('combo-playthrough: no page errors across a real autopiloted flight/ring-pass session');
  await browser.close();
})();
