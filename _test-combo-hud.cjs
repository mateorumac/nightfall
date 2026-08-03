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
    const hud = window.__debug.ui.hud;

    hud.comboIncrement({ combo: 1, multiplier: 1, points: 1 });
    await new Promise((r) => setTimeout(r, 20));
    const afterFirst = {
      visible: document.getElementById('combo-badge').classList.contains('visible'),
      tier: document.getElementById('combo-badge').dataset.tier,
      mult: document.getElementById('combo-mult').textContent,
      streak: document.getElementById('combo-streak').textContent,
    };

    hud.comboIncrement({ combo: 2, multiplier: 2, points: 2 });
    await new Promise((r) => setTimeout(r, 20));
    const afterTierUp = {
      tier: document.getElementById('combo-badge').dataset.tier,
      mult: document.getElementById('combo-mult').textContent,
      streak: document.getElementById('combo-streak').textContent,
      popped: document.getElementById('combo-badge').classList.contains('pop'),
    };

    hud.comboBreak({ reason: 'miss', brokenCombo: 2, brokenMultiplier: 2 });
    await new Promise((r) => setTimeout(r, 20));
    const afterBreak = {
      tier: document.getElementById('combo-badge').dataset.tier,
      mult: document.getElementById('combo-mult').textContent,
      streak: document.getElementById('combo-streak').textContent,
      broke: document.getElementById('combo-badge').classList.contains('break'),
      stillVisible: document.getElementById('combo-badge').classList.contains('visible'),
    };

    // ringPass(points) should show the actual points, not a hardcoded "+1".
    hud.ringPass(3);
    await new Promise((r) => setTimeout(r, 20));
    const popText = document.querySelector('.ring-pop')?.textContent;

    return { afterFirst, afterTierUp, afterBreak, popText };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', JSON.stringify(result, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));

  const r = result;
  const assertions = [
    [r.afterFirst.visible === true, 'badge visible after first comboIncrement'],
    [r.afterFirst.tier === '0', 'tier 0 at multiplier 1'],
    [r.afterFirst.mult === 'x1', 'mult text x1'],
    [r.afterFirst.streak === '1 combo', 'streak text "1 combo"'],
    [r.afterTierUp.tier === '1', 'tier 1 at multiplier 2'],
    [r.afterTierUp.mult === 'x2', 'mult text x2'],
    [r.afterTierUp.streak === '2 combo', 'streak text "2 combo"'],
    [r.afterTierUp.popped === true, 'pop class applied on increment'],
    [r.afterBreak.tier === '0', 'tier resets to 0 on break'],
    [r.afterBreak.mult === 'x1', 'mult resets to x1 on break'],
    [r.afterBreak.streak === '0 combo', 'streak resets to "0 combo" on break'],
    [r.afterBreak.broke === true, 'break class applied'],
    [r.afterBreak.stillVisible === true, 'badge stays visible (at x1) after a break'],
    [r.popText === '+3', 'ring-pop floaty text shows actual points, not a hardcoded +1'],
  ];
  const failed = assertions.filter(([ok]) => !ok);
  if (failed.length > 0) {
    throw new Error('Failed: ' + failed.map(([, msg]) => msg).join('; '));
  }

  console.log('combo-hud: all assertions passed');
  await browser.close();
})();
