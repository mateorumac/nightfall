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

  const summary = await page.evaluate(async () => {
    const scene = window.__debug.scene;
    const ringCourse = scene.ringCourse;

    // Fly the real player-controlled loop with the real autopilot steering (same
    // technique the existing distance/combo playthrough smoke tests use), so rings are
    // actually crossed through real physics, not direct API calls.
    scene.input.get = () => scene._autopilotControl();

    let sawRed = false;
    let sawHazardClassWhileRedWasNext = false;
    let redRingHitFired = 0;
    // Per-hit invariants: a hit must never change the score, and the combo must be 0
    // right after (either it just got broken, or it was already 0 -- both are fine;
    // breakCombo() is a documented no-op at zero combo, see rings.js). Wrapping
    // _hitRedRing (rather than the onRedRingHit callback) is what makes this reliable --
    // _hitRedRing calls onRedRingHit *then* breakCombo(), in that order, so reading combo
    // from inside the onRedRingHit callback itself would observe the pre-break value.
    let scoreUnchangedOnEveryHit = true;
    let comboZeroAfterEveryHit = true;

    const originalHitRedRing = ringCourse._hitRedRing.bind(ringCourse);
    ringCourse._hitRedRing = (ring) => {
      redRingHitFired++;
      const scoreBefore = ringCourse.score;
      originalHitRedRing(ring);
      if (ringCourse.score !== scoreBefore) scoreUnchangedOnEveryHit = false;
      if (ringCourse.combo !== 0) comboZeroAfterEveryHit = false;
    };

    // The autopilot only tracks rings, not terrain -- it can and does crash the plane
    // during a long autonomous run (the same behavior the existing distance-playthrough
    // smoke test tolerates by just breaking the loop on crash). Retry across several
    // lives so a single unlucky short life before hitting anything doesn't starve the
    // sample of red-ring encounters.
    const totalFrameBudget = 9000;
    let framesSpent = 0;
    while (framesSpent < totalFrameBudget && redRingHitFired < 2) {
      if (scene.state === 'crashed') scene.retry();

      await new Promise((r) => requestAnimationFrame(r));
      framesSpent++;
      if (ringCourse.rings.some((r) => r.kind === 'red')) sawRed = true;
      if (ringCourse.rings[0] && ringCourse.rings[0].kind === 'red') {
        if (document.getElementById('reticle').classList.contains('hazard') ||
            document.getElementById('ring-indicator').classList.contains('hazard')) {
          sawHazardClassWhileRedWasNext = true;
        }
      }
    }

    return {
      sawRed,
      sawHazardClassWhileRedWasNext,
      redRingHitFired,
      scoreUnchangedOnEveryHit,
      comboZeroAfterEveryHit,
    };
  });

  console.log('pageErrors:', pageErrors);
  console.log('summary:', JSON.stringify(summary, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));

  const assertions = [
    [summary.sawRed === true, 'red rings actually spawn into the course during real play'],
    [summary.sawHazardClassWhileRedWasNext === true, 'the reticle/indicator show the hazard class while a red ring is next'],
  ];
  if (summary.redRingHitFired > 0) {
    assertions.push([summary.scoreUnchangedOnEveryHit === true, 'a red-ring hit never changes the score']);
    assertions.push([summary.comboZeroAfterEveryHit === true, 'the combo is always 0 immediately after a red-ring hit']);
  }
  const failed = assertions.filter(([ok]) => !ok);
  if (failed.length > 0) {
    throw new Error('Failed: ' + failed.map(([, msg]) => msg).join('; '));
  }

  console.log('red-ring-playthrough: all assertions passed');
  await browser.close();
})();
