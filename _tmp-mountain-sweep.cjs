const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.stack || err.message));

  await page.goto('http://localhost:5188/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  await page.waitForTimeout(300);

  const results = await page.evaluate(async () => {
    const { terrainHeight } = await import('/game/src/terrain.js');
    const scene = window.__debug.scene;
    const course = scene.ringCourse;
    const aircraft = scene.aircraft;

    // Find several distinct sizeable peaks across the map.
    const peaks = [];
    for (let x = -2200; x <= 2200; x += 40) {
      for (let z = -2200; z <= 2200; z += 40) {
        const h = terrainHeight(x, z);
        if (h > 90) peaks.push({ x, z, h });
      }
    }
    // Sort by height desc, then greedily pick well-separated peaks.
    peaks.sort((a, b) => b.h - a.h);
    const chosen = [];
    for (const p of peaks) {
      if (chosen.every((c) => Math.hypot(c.x - p.x, c.z - p.z) > 300)) chosen.push(p);
      if (chosen.length >= 6) break;
    }

    const runOne = async (peak) => {
      aircraft.reset();
      const startZ = peak.z + 150;
      const targetZ = peak.z - 60;
      const startGround = Math.max(terrainHeight(peak.x, startZ), 0);
      aircraft.position.set(peak.x, startGround + 60, startZ);
      const targetGround = Math.max(terrainHeight(peak.x, targetZ), 0);
      const targetY = targetGround + 10 + 4;

      const ring = course.rings[0];
      ring.center.set(peak.x, targetY, targetZ);
      ring.axis.set(0, 0, -1);
      ring.kind = 'amber';
      const toRing = aircraft.position.clone().sub(ring.center);
      ring._prevAlong = toRing.dot(ring.axis);

      let minClearance = Infinity;
      for (let i = 0; i < 300; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        if (course.rings[0] !== ring) break; // passed (or, if it happened immediately, reseeded)
        const groundHere = Math.max(terrainHeight(aircraft.position.x, aircraft.position.z), 0);
        minClearance = Math.min(minClearance, aircraft.position.y - groundHere);
        if (aircraft.position.z < targetZ - 30) break;
      }
      return { peak: { x: peak.x, z: peak.z, h: peak.h }, minClearance };
    };

    const out = [];
    for (const peak of chosen) {
      out.push(await runOne(peak));
    }
    return out;
  });

  console.log('Mountain sweep results:', JSON.stringify(results, null, 2));
  console.log('pageErrors:', pageErrors);
  await browser.close();
})().catch((e) => { console.error('SCRIPT ERROR:', e.message); process.exit(1); });
