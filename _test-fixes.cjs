const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));

  await page.goto('http://localhost:5177/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });

  // --- Audio unlock test: before any gesture, context should be suspended (or not yet created). ---
  const stateBeforeGesture = await page.evaluate(() => {
    const ctx = window.__debug.ui.sound.ctx;
    return ctx ? ctx.state : 'no-context-yet';
  });
  console.log('AudioContext state before any gesture:', stateBeforeGesture);

  // Hover the start button before any click - should not throw, and sound stays unlocked=false.
  await page.hover('#start-btn');
  await page.waitForTimeout(100);

  // A generic pointerdown ANYWHERE (not the start button) should unlock audio now.
  await page.mouse.move(50, 50);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(200);
  const stateAfterGesture = await page.evaluate(() => window.__debug.ui.sound.ctx.state);
  console.log('AudioContext state after generic pointerdown:', stateAfterGesture);

  // --- Score tween test: simulate the FlightScene game loop calling updateStats every frame
  // while the underlying score jumps from 0 -> 5, as would happen after several ring passes. ---
  await page.click('#start-btn');
  await page.waitForSelector('#hud:not([hidden])', { state: 'attached' });

  const finalDisplayed = await page.evaluate(async () => {
    const hud = window.__debug.ui.hud;
    let target = 0;
    // Simulate 90 frames (~1.5s @60fps) of the game loop calling updateStats every frame,
    // with the real score jumping up at frame 10 and frame 40 (like two ring passes).
    for (let frame = 0; frame < 90; frame++) {
      if (frame === 10) target = 1;
      if (frame === 40) target = 2;
      hud.updateStats({ speed: 60, altitude: 100, score: target, time: frame / 60, nextRing: null });
      await new Promise((r) => requestAnimationFrame(r));
    }
    // let any in-flight tween settle
    await new Promise((r) => setTimeout(r, 400));
    return { displayedText: document.getElementById('hud-score').textContent, internalTarget: hud._scoreTarget, internalDisplayed: hud._displayedScore };
  });
  console.log('Score tween result (expect displayedText "2", target 2, displayed 2):', JSON.stringify(finalDisplayed));

  console.log('CONSOLE_ERRORS:', JSON.stringify(errors));
  await browser.close();
})();
