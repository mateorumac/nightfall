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

  await page.evaluate(() => {
    localStorage.removeItem('nightfall.bestScore');
    localStorage.removeItem('nightfall.bestCombo');
    localStorage.removeItem('nightfall.bestDistance');
  });

  await page.click('#start-btn');
  await page.waitForSelector('#hud:not([hidden])', { state: 'attached' });

  const result = await page.evaluate(async () => {
    const scene = window.__debug.scene;
    const ui = window.__debug.ui;

    // Freeze the render/update loop (distinct from pauseGame() -- state stays 'playing',
    // so the real onScore/onStats forwarding closures still work) so the automatic
    // per-frame distance accumulation and stats calls can't race with this test's manual
    // manipulation of scene.distance and direct callback invocations below.
    scene.pause();

    // --- Distance stat display, live via the real onStats path ---
    scene.distance = 940;
    scene.callbacks.onStats({ speed: 60, altitude: 100, score: 0, rings: 0, distance: 940, time: 10, nextRing: null });
    await new Promise((r) => setTimeout(r, 20));
    const distanceBelowKm = document.getElementById('hud-distance').textContent;

    scene.distance = 1234;
    scene.callbacks.onStats({ speed: 60, altitude: 100, score: 0, rings: 0, distance: 1234, time: 11, nextRing: null });
    await new Promise((r) => setTimeout(r, 20));
    const distanceAboveKm = document.getElementById('hud-distance').textContent;

    // The two onStats calls above incidentally crossed the 1km distance milestone and
    // the new-best-distance line too (kmThreshold and the first distanceThreshold are
    // both 1000m -- showing "km" and crossing that milestone are the same real moment).
    // Reset to a clean slate so the milestone-specific assertions below aren't polluted
    // by that incidental firing.
    ui.hud.reset();
    ui.milestones.reset();
    // Keep score/combo new-best out of the picture for the ring-milestone step below;
    // distance is set just under 1000 so the later distance:1000 call below fires BOTH
    // the distance threshold and the new-best-distance callout, in that order.
    ui._bestAtRunStart = { score: 999999, combo: 999999, distance: 500 };

    // --- Ring-count milestone fires exactly once via the real forwarding path ---
    let fired = [];
    ui.onMilestoneReached = (type, value) => fired.push({ type, value });

    scene.ringCourse.onScore(5, 1, 10); // crosses the 10-ring threshold
    await new Promise((r) => setTimeout(r, 20));
    const toastAfterRingMilestone = document.getElementById('milestone-toast-text').textContent;
    const toastVariantAfterRingMilestone = document.getElementById('milestone-toast').classList.contains('new-best');

    scene.ringCourse.onScore(6, 1, 10); // same passed count again -- must NOT re-fire
    await new Promise((r) => setTimeout(r, 20));

    // --- Distance milestone + mid-run new-best-distance (bestAtRunStart was 0) ---
    scene.callbacks.onStats({ speed: 60, altitude: 100, score: 6, rings: 10, distance: 1000, time: 12, nextRing: null });
    // Let the queue drain (ring milestone toast holds ~1.4s) before checking the next one.
    await new Promise((r) => setTimeout(r, 1600));
    const toastAfterDistanceMilestone = document.getElementById('milestone-toast-text').textContent;

    await new Promise((r) => setTimeout(r, 1600));
    const toastAfterNewBestDistance = document.getElementById('milestone-toast-text').textContent;
    const isNewBestVariant = document.getElementById('milestone-toast').classList.contains('new-best');

    return {
      distanceBelowKm,
      distanceAboveKm,
      fired,
      toastAfterRingMilestone,
      toastVariantAfterRingMilestone,
      toastAfterDistanceMilestone,
      toastAfterNewBestDistance,
      isNewBestVariant,
    };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', JSON.stringify(result, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));

  const r = result;
  const assertions = [
    [r.distanceBelowKm === '940 m', 'distance below threshold shows meters'],
    [r.distanceAboveKm === '1.2 km', 'distance above threshold rolls over to km'],
    [r.toastAfterRingMilestone === '10 RINGS', 'ring-count milestone toast text'],
    [r.toastVariantAfterRingMilestone === false, 'ring milestone uses the default (non-newBest) variant'],
    [r.toastAfterDistanceMilestone === '1 KM', 'distance milestone toast text'],
    [r.toastAfterNewBestDistance === 'NEW BEST!', 'new-best-distance toast text'],
    [r.isNewBestVariant === true, 'new-best toast uses the distinct newBest variant'],
    [r.fired.some((f) => f.type === 'rings' && f.value === 10), 'onMilestoneReached fired for the ring milestone'],
    [r.fired.filter((f) => f.type === 'rings' && f.value === 10).length === 1, 'ring milestone fired exactly once, no double-fire'],
    [r.fired.some((f) => f.type === 'distance' && f.value === 1000), 'onMilestoneReached fired for the distance milestone'],
    [r.fired.some((f) => f.type === 'newBestDistance'), 'onMilestoneReached fired for new-best distance'],
  ];
  const failed = assertions.filter(([ok]) => !ok);
  if (failed.length > 0) {
    throw new Error('Failed: ' + failed.map(([, msg]) => msg).join('; '));
  }

  console.log('milestone-integration: all assertions passed');
  await browser.close();
})();
