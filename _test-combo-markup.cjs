const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });

  const checks = await page.evaluate(() => {
    const get = (id) => document.getElementById(id);
    return {
      comboBadgeExists: !!get('combo-badge'),
      comboBadgePlacement: get('combo-badge')?.dataset.placement,
      comboBadgeTier: get('combo-badge')?.dataset.tier,
      comboMultText: get('combo-mult')?.textContent,
      comboStreakText: get('combo-streak')?.textContent,
      bestComboExists: !!get('best-combo'),
      bestComboHiddenByDefault: get('best-combo')?.hidden,
      crashBestComboExists: !!get('crash-best-combo'),
    };
  });

  console.log('checks:', checks);

  const expected = {
    comboBadgeExists: true,
    comboBadgePlacement: 'score',
    comboBadgeTier: '0',
    comboMultText: 'x1',
    comboStreakText: '0 combo',
    bestComboExists: true,
    bestComboHiddenByDefault: true,
    crashBestComboExists: true,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (checks[key] !== value) throw new Error(`${key}: expected ${value}, got ${checks[key]}`);
  }

  console.log('combo-markup: all checks passed');
  await browser.close();
})();
