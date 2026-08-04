const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.stack || err.message));

  await page.goto('http://localhost:5188/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  await page.waitForTimeout(500); // let the intro autopilot cinematic actually be flying

  // --- Test 1: red ring placed directly ahead should be AVOIDED (never hit dead-center) ---
  const redTest = await page.evaluate(async () => {
    const scene = window.__debug.scene;
    const course = scene.ringCourse;
    const aircraft = scene.aircraft;

    let hitCount = 0;
    course.onRedRingHit = () => { hitCount++; };

    // Force the next ring into a red hazard directly ahead of the current flight path.
    const ring = course.rings[0];
    const ahead = aircraft.position.clone().addScaledVector(aircraft.forward, 260);
    ring.center.copy(ahead);
    ring.axis.copy(aircraft.forward).normalize();
    ring.kind = 'red';
    ring._prevAlong = undefined;

    const startRingRef = ring;
    let framesToResolve = 0;
    let resolved = false;
    for (let i = 0; i < 600; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      framesToResolve++;
      // Resolved once this specific ring object is no longer rings[0] (passed/avoided) or hit.
      if (course.rings[0] !== startRingRef || hitCount > 0) { resolved = true; break; }
    }

    return { hitCount, resolved, framesToResolve };
  });
  console.log('Red-ring avoidance test:', JSON.stringify(redTest, null, 2));

  // --- Test 2: amber ring placed low, right above water, directly ahead should be REACHABLE
  // (autopilot should fly through it, not stay high and miss it) ---
  const lowAmberTest = await page.evaluate(async () => {
    const scene = window.__debug.scene;
    const course = scene.ringCourse;
    const aircraft = scene.aircraft;

    let passCount = 0;
    let missCount = 0;
    course.onScore = () => { passCount++; };
    course.onMiss = () => { missCount++; };

    const ring = course.rings[0];
    const ahead = aircraft.position.clone().addScaledVector(aircraft.forward, 260);
    ahead.y = 8; // just above water -- deliberately below CONFIG.autopilot.minClearance (45)
    ring.center.copy(ahead);
    ring.axis.copy(aircraft.forward).normalize();
    ring.kind = 'amber';
    ring._prevAlong = undefined;

    const startRingRef = ring;
    let framesToResolve = 0;
    let resolved = false;
    let minAltitudeSeen = Infinity;
    for (let i = 0; i < 600; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      framesToResolve++;
      minAltitudeSeen = Math.min(minAltitudeSeen, aircraft.position.y);
      if (course.rings[0] !== startRingRef) { resolved = true; break; }
    }

    return { passCount, missCount, resolved, framesToResolve, minAltitudeSeen };
  });
  console.log('Low-amber-near-water reachability test:', JSON.stringify(lowAmberTest, null, 2));

  console.log('pageErrors:', pageErrors);
  await browser.close();
})().catch((e) => { console.error('SCRIPT ERROR:', e.message); process.exit(1); });
