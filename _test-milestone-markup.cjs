const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });

  const checks = await page.evaluate(() => {
    const get = (id) => document.getElementById(id);
    return {
      hudDistanceExists: !!get('hud-distance'),
      milestoneToastExists: !!get('milestone-toast'),
      milestoneToastTextExists: !!get('milestone-toast-text'),
      bestDistanceExists: !!get('best-distance'),
      bestDistanceHiddenByDefault: get('best-distance')?.hidden,
      crashDistanceExists: !!get('crash-distance'),
      crashBestDistanceExists: !!get('crash-best-distance'),
      crashBestDistanceHiddenByDefault: get('crash-best-distance')?.hidden,
    };
  });

  console.log('checks:', checks);

  const expected = {
    hudDistanceExists: true,
    milestoneToastExists: true,
    milestoneToastTextExists: true,
    bestDistanceExists: true,
    bestDistanceHiddenByDefault: true,
    crashDistanceExists: true,
    crashBestDistanceExists: true,
    crashBestDistanceHiddenByDefault: true,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (checks[key] !== value) throw new Error(`${key}: expected ${value}, got ${checks[key]}`);
  }

  console.log('milestone-markup: all checks passed');
  await browser.close();
})();
