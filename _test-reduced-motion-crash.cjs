const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 500, height: 500 }, reducedMotion: 'reduce' });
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
    window.__debug.ui.showCrash({ score: 24, time: 24, rings: 8, bestCombo: 8 });
    await new Promise((r) => setTimeout(r, 300));
    const achievement = document.getElementById('new-best');
    const style = getComputedStyle(achievement);
    return {
      opacity: style.opacity,
      animationName: style.animationName,
    };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', result);
  if (pageErrors.length > 0) throw new Error('Page errors: ' + pageErrors.join(', '));
  if (result.opacity !== '1') throw new Error('Expected achievement opacity 1 under reduced motion, got ' + result.opacity);
  if (result.animationName !== 'none') throw new Error('Expected animation none under reduced motion, got ' + result.animationName);

  console.log('reduced-motion-crash: passed');
  await browser.close();
})();
