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
    const ctx = sound.ctx;
    let oscFreqs = [];
    let bufferSourcesStarted = 0;

    const originalCreateOscillator = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => {
      const osc = originalCreateOscillator();
      const originalSetValueAtTime = osc.frequency.setValueAtTime.bind(osc.frequency);
      osc.frequency.setValueAtTime = (value, time) => {
        oscFreqs.push(value);
        return originalSetValueAtTime(value, time);
      };
      return osc;
    };
    const originalCreateBufferSource = ctx.createBufferSource.bind(ctx);
    ctx.createBufferSource = () => {
      const src = originalCreateBufferSource();
      const originalStart = src.start.bind(src);
      src.start = (...args) => { bufferSourcesStarted++; return originalStart(...args); };
      return src;
    };

    sound.playRedRingHit();

    ctx.createOscillator = originalCreateOscillator;
    ctx.createBufferSource = originalCreateBufferSource;
    return { oscFreqs, bufferSourcesStarted };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', JSON.stringify(result));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));
  if (result.bufferSourcesStarted !== 1) throw new Error(`Expected 1 noise burst, got ${result.bufferSourcesStarted}`);
  if (result.oscFreqs.length !== 1) throw new Error(`Expected 1 scheduled oscillator, got ${result.oscFreqs.length}`);
  if (result.oscFreqs[0] !== 180) throw new Error(`Expected the tone to start at 180Hz, got ${result.oscFreqs[0]}`);

  console.log('red-ring-sound: no page errors, playRedRingHit schedules the expected nodes');
  await browser.close();
})();
