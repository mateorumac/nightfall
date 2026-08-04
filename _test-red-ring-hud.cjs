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
    const hud = window.__debug.ui.hud;
    const sound = window.__debug.ui.sound;

    // 1) Hazard toggling on the reticle/indicator via a synthetic nextRing payload.
    hud.updateStats({
      speed: 10, altitude: 50, score: 0, time: 0, distance: 0,
      nextRing: { ndcX: 0, ndcY: 0, behindCamera: false, visible: true, distance: 50, hazard: true },
    });
    const hazardOnReticle = document.getElementById('reticle').classList.contains('hazard');

    hud.updateStats({
      speed: 10, altitude: 50, score: 0, time: 0, distance: 0,
      nextRing: { ndcX: 0, ndcY: 0, behindCamera: false, visible: true, distance: 50, hazard: false },
    });
    const hazardClearedOnReticle = document.getElementById('reticle').classList.contains('hazard');

    // 2) comboBreak('redRing') skips the generic sound; any other reason plays it.
    let comboBreakCalls = 0;
    const originalPlayComboBreak = sound.playComboBreak.bind(sound);
    sound.playComboBreak = () => { comboBreakCalls++; return originalPlayComboBreak(); };
    hud.comboBreak('redRing');
    const callsAfterRedRingReason = comboBreakCalls;
    hud.comboBreak('miss');
    const callsAfterMissReason = comboBreakCalls;
    sound.playComboBreak = originalPlayComboBreak;

    // 3) redRingHit() triggers the flash element and the dedicated sound.
    let redRingHitSoundCalls = 0;
    const originalPlayRedRingHit = sound.playRedRingHit.bind(sound);
    sound.playRedRingHit = () => { redRingHitSoundCalls++; return originalPlayRedRingHit(); };
    hud.redRingHit();
    const flashHiddenAfterHit = document.getElementById('redring-flash').hidden;
    const flashHasClassAfterHit = document.getElementById('redring-flash').classList.contains('flashing');
    sound.playRedRingHit = originalPlayRedRingHit;

    return {
      hazardOnReticle,
      hazardClearedOnReticle,
      callsAfterRedRingReason,
      callsAfterMissReason,
      redRingHitSoundCalls,
      flashHiddenAfterHit,
      flashHasClassAfterHit,
    };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', JSON.stringify(result, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));

  const r = result;
  const assertions = [
    [r.hazardOnReticle === true, 'reticle gets .hazard when nextRing.hazard is true'],
    [r.hazardClearedOnReticle === false, 'reticle drops .hazard when nextRing.hazard is false'],
    [r.callsAfterRedRingReason === 0, "comboBreak('redRing') must not play the generic combo-break sound"],
    [r.callsAfterMissReason === 1, "comboBreak('miss') must still play the generic combo-break sound"],
    [r.redRingHitSoundCalls === 1, 'redRingHit() plays the dedicated sound exactly once'],
    [r.flashHiddenAfterHit === false, 'redRingHit() un-hides the flash element'],
    [r.flashHasClassAfterHit === true, 'redRingHit() adds the .flashing class'],
  ];
  const failed = assertions.filter(([ok]) => !ok);
  if (failed.length > 0) {
    throw new Error('Failed: ' + failed.map(([, msg]) => msg).join('; '));
  }

  console.log('red-ring-hud: all assertions passed');
  await browser.close();
})();
