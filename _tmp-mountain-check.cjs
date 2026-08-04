const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.stack || err.message));

  await page.goto('http://localhost:5188/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  await page.waitForTimeout(300);

  const result = await page.evaluate(async () => {
    const { terrainHeight } = await import('/game/src/terrain.js');
    const scene = window.__debug.scene;
    const course = scene.ringCourse;
    const aircraft = scene.aircraft;

    // Search a wide grid for a real, sizeable peak to use as the obstacle.
    let best = { h: -Infinity, x: 0, z: 0 };
    for (let x = -2000; x <= 2000; x += 25) {
      for (let z = -2000; z <= 2000; z += 25) {
        const h = terrainHeight(x, z);
        if (h > best.h) best = { h, x, z };
      }
    }
    if (best.h < 60) return { error: `no sizeable peak found, tallest was ${best.h}` };

    // Place the aircraft on a direct line toward the peak (aircraft forward is -z after
    // reset()), with the target ring positioned just past the peak at a legitimately safe
    // -- but low -- altitude relative to LOCAL ground there, same as a real low ring near
    // water would be. A correct autopilot must climb to clear the peak in between even
    // though the final target is low.
    aircraft.reset();
    // Kept under CONFIG.rings.strayDistance (260) so RingCourse doesn't decide on frame 1
    // that the plane "strayed" from this forced ring and silently reseeds a random one in
    // its place -- separation here is 150 + 60 = 210.
    const startZ = best.z + 150; // aircraft starts 150 "ahead" (higher z) of the peak
    const targetZ = best.z - 60; // target ring sits 60 past the peak
    const startGround = Math.max(terrainHeight(best.x, startZ), 0);
    aircraft.position.set(best.x, startGround + 60, startZ);

    const targetGround = Math.max(terrainHeight(best.x, targetZ), 0);
    const minGroundClearance = 10; // mirrors CONFIG.rings.minGroundClearance at time of writing
    const targetY = targetGround + minGroundClearance + 4;

    const ring = course.rings[0];
    ring.center.set(best.x, targetY, targetZ);
    ring.axis.set(0, 0, -1);
    ring.kind = 'amber';
    // along = (aircraft - ring.center) . axis; must be seeded to match this frame's actual
    // along so the crossing/stray logic in RingCourse.update() treats this as "already
    // approaching", not a fresh, unset ring it might flag as immediately out of range.
    const toRing = aircraft.position.clone().sub(ring.center);
    ring._prevAlong = toRing.dot(ring.axis);

    let minClearanceSeen = Infinity;
    let minClearanceNearPeak = Infinity;
    let minClearanceFrame = null;
    let framesRun = 0;
    let ringReplaced = false;
    const timeline = [];
    for (let i = 0; i < 500; i++) {
      if (course.rings[0] !== ring) {
        ringReplaced = true; // sanity check: our forced ring got reseeded away mid-test
        break;
      }
      // Inspect the raw control signal the autopilot computes this frame, independent of
      // the real loop's own call, so we can see commanded pitch vs actual (inertia-limited)
      // pitch side by side.
      const control = scene._autopilotControl();
      await new Promise((r) => requestAnimationFrame(r));
      framesRun++;
      const groundHere = Math.max(terrainHeight(aircraft.position.x, aircraft.position.z), 0);
      const clearance = aircraft.position.y - groundHere;
      timeline.push({
        i,
        x: aircraft.position.x,
        y: aircraft.position.y,
        z: aircraft.position.z,
        groundHere,
        clearance,
        commandedPitch: control.pitch,
        actualPitch: aircraft.pitch,
      });
      if (clearance < minClearanceSeen) {
        minClearanceSeen = clearance;
        minClearanceFrame = timeline[timeline.length - 1];
      }
      if (Math.abs(aircraft.position.z - best.z) < 20) {
        minClearanceNearPeak = Math.min(minClearanceNearPeak, clearance);
      }
      if (aircraft.position.z < targetZ - 30) break; // well past the target, stop
    }

    return {
      peak: best,
      startY: startGround + 60,
      targetY,
      ringReplaced,
      minClearanceSeen,
      minClearanceFrame,
      minClearanceNearPeak,
      framesRun,
      finalAircraftPos: { x: aircraft.position.x, y: aircraft.position.y, z: aircraft.position.z },
      timelineSample: timeline.filter((_, idx) => idx % 5 === 0),
    };
  });

  console.log('Mountain-in-path test:', JSON.stringify(result, null, 2));
  console.log('pageErrors:', pageErrors);
  await browser.close();
})().catch((e) => { console.error('SCRIPT ERROR:', e.message); process.exit(1); });
