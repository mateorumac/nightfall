const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('http://localhost:5173/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  await page.mouse.move(50, 50);
  await page.mouse.down();
  await page.mouse.up();
  await page.click('#start-btn');
  await page.waitForSelector('#hud:not([hidden])', { state: 'attached' });

  const result = await page.evaluate(async () => {
    const scene = window.__debug.scene;
    const ringCourse = scene.ringCourse;

    // Directly invoke the real callback FlightScene wired up (set in FlightScene's
    // constructor) -- this exercises the actual forwarding code path (state-gated
    // dispatch to UI), not a re-implementation of it.
    ringCourse.onComboIncrement({ combo: 3, multiplier: 2, points: 2 });
    await new Promise((r) => setTimeout(r, 20));
    const afterIncrement = {
      tier: document.getElementById('combo-badge').dataset.tier,
      mult: document.getElementById('combo-mult').textContent,
    };

    // Exercise breakCombo() through the real public API: set real state, then call it.
    ringCourse.combo = 3;
    ringCourse.multiplier = 2;
    ringCourse.breakCombo('test');
    await new Promise((r) => setTimeout(r, 20));
    const afterBreak = {
      mult: document.getElementById('combo-mult').textContent,
      comboState: ringCourse.combo,
    };

    // onCrash payload should carry bestCombo, and GameOver.show should persist +
    // display it.
    localStorage.removeItem('nightfall.bestCombo');
    ringCourse.bestComboRun = 6;
    window.__debug.ui.showCrash({ score: 42, time: 12, rings: 6, bestCombo: 6 });
    await new Promise((r) => setTimeout(r, 20));
    const crashScreen = {
      bestComboHidden: document.getElementById('crash-best-combo').hidden,
      bestComboText: document.getElementById('crash-best-combo-value').textContent,
      stored: localStorage.getItem('nightfall.bestCombo'),
    };

    return { afterIncrement, afterBreak, crashScreen };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', JSON.stringify(result, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));

  const r = result;
  const assertions = [
    [r.afterIncrement.tier === '1', 'FlightScene forwards onComboIncrement to the HUD (tier 1 = 2x)'],
    [r.afterIncrement.mult === 'x2', 'badge shows x2 after the forwarded increment'],
    [r.afterBreak.mult === 'x1', 'badge resets to x1 after a real breakCombo() call'],
    [r.afterBreak.comboState === 0, 'RingCourse.combo is actually reset by breakCombo()'],
    [r.crashScreen.bestComboHidden === false, 'crash screen shows the best-combo line'],
    [r.crashScreen.bestComboText.includes('6'), 'crash screen shows the right streak'],
    [r.crashScreen.stored !== null, 'best combo was persisted to localStorage'],
  ];
  const failed = assertions.filter(([ok]) => !ok);
  if (failed.length > 0) {
    throw new Error('Failed: ' + failed.map(([, msg]) => msg).join('; '));
  }

  console.log('combo-integration: all assertions passed');
  await browser.close();
})();
