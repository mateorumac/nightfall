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
    localStorage.removeItem('nightfall.bestDistance');
    const ui = window.__debug.ui;

    ui.showCrash({ score: 10, time: 20, bestCombo: 3, rings: 5, distance: 3456 });
    await new Promise((r) => setTimeout(r, 50));
    const firstRun = {
      crashDistanceText: document.getElementById('crash-distance').textContent,
      bestDistanceHidden: document.getElementById('crash-best-distance').hidden,
      bestDistanceText: document.getElementById('crash-best-distance-value').textContent,
      stored: localStorage.getItem('nightfall.bestDistance'),
    };

    // A shorter second run should NOT overwrite the stored best.
    ui.showCrash({ score: 1, time: 5, bestCombo: 1, rings: 1, distance: 200 });
    await new Promise((r) => setTimeout(r, 50));
    const secondRun = {
      crashDistanceText: document.getElementById('crash-distance').textContent,
      bestDistanceText: document.getElementById('crash-best-distance-value').textContent,
    };

    // Intro screen shows the same persisted best.
    ui.showIntro();
    await new Promise((r) => setTimeout(r, 50));
    const intro = {
      bestDistanceHidden: document.getElementById('best-distance').hidden,
      bestDistanceText: document.getElementById('best-distance-value').textContent,
    };

    return { firstRun, secondRun, intro };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', JSON.stringify(result, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));

  const r = result;
  const assertions = [
    [r.firstRun.crashDistanceText === '3.5 km', 'crash screen shows this run\'s distance, rolled to km'],
    [r.firstRun.bestDistanceHidden === false, 'best-distance chip shown after a first run'],
    [r.firstRun.bestDistanceText === '3.5 km', 'best-distance chip matches the new record'],
    [r.firstRun.stored === '3456', 'best distance persisted to localStorage'],
    [r.secondRun.crashDistanceText === '200 m', 'second (shorter) run shows its own distance'],
    [r.secondRun.bestDistanceText === '3.5 km', 'best-distance chip still shows the earlier, higher record'],
    [r.intro.bestDistanceHidden === false, 'intro screen shows the best-distance line'],
    [r.intro.bestDistanceText === '3.5 km', 'intro screen shows the correct persisted best'],
  ];
  const failed = assertions.filter(([ok]) => !ok);
  if (failed.length > 0) {
    throw new Error('Failed: ' + failed.map(([, msg]) => msg).join('; '));
  }

  console.log('crash-distance: all assertions passed');
  await browser.close();
})();
