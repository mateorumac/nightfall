const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.stack || err.message));

  await page.goto('http://localhost:5188/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  await page.waitForTimeout(500);

  const result = await page.evaluate(async () => {
    const scene = window.__debug.scene;
    const course = scene.ringCourse;

    let redHits = 0;
    let redAvoided = 0;
    let ambersPassed = 0;
    let ambersMissed = 0;
    course.onRedRingHit = () => { redHits++; };
    course.onScore = (score, points) => { if (points > 0) ambersPassed++; };
    course.onMiss = () => { ambersMissed++; };

    let lastKindSeen = null;
    for (let i = 0; i < 3000; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const ring = course.rings[0];
      if (ring && ring.kind === 'red' && ring !== lastKindSeen) lastKindSeen = ring;
    }

    return { redHits, ambersPassed, ambersMissed, ringsInBuffer: course.rings.length };
  });

  console.log('Natural autopilot run (3000 frames):', JSON.stringify(result, null, 2));
  console.log('pageErrors:', pageErrors);
  await browser.close();
})().catch((e) => { console.error('SCRIPT ERROR:', e.message); process.exit(1); });
