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
  await page.waitForTimeout(100);

  const result = await page.evaluate(() => {
    const sound = window.__debug.ui.sound;
    const freqs = [];
    const ctx = sound.ctx;
    const originalCreateOscillator = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => {
      const osc = originalCreateOscillator();
      const originalSetValueAtTime = osc.frequency.setValueAtTime.bind(osc.frequency);
      osc.frequency.setValueAtTime = (value, time) => {
        freqs.push(value);
        return originalSetValueAtTime(value, time);
      };
      return osc;
    };

    sound.playMilestone();
    sound.playNewBest();

    ctx.createOscillator = originalCreateOscillator;
    return { freqCount: freqs.length };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', result);

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));
  // playMilestone schedules 2 oscillators, playNewBest schedules 3 -> 5 total.
  if (result.freqCount !== 5) throw new Error(`Expected 5 scheduled frequencies, got ${result.freqCount}`);

  console.log('milestone-sound: no page errors, all oscillators scheduled successfully');
  await browser.close();
})();
