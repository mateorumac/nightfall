const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('http://localhost:5173/game/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#intro-title', { state: 'visible' });
  // A real user gesture unlocks the AudioContext (see UI._setupAudioUnlock).
  await page.mouse.move(50, 50);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(100);

  const result = await page.evaluate(() => {
    const sound = window.__debug.ui.sound;
    const freqs = [];
    // Capture the frequencies playRingPass schedules by intercepting
    // AudioContext.createOscillator for the duration of this call.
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

    for (const tier of [1, 2, 3, 4, 5]) {
      sound.playRingPass(tier);
    }
    sound.playComboBreak();

    ctx.createOscillator = originalCreateOscillator;
    return { freqCount: freqs.length, firstFiveTierOneFreqs: freqs.slice(0, 2) };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', result);

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));
  // Each playRingPass schedules 2 oscillators; 5 calls + 1 playComboBreak (1 oscillator) = 11.
  if (result.freqCount !== 11) throw new Error(`Expected 11 scheduled frequencies, got ${result.freqCount}`);

  console.log('combo-sound: no page errors, all oscillators scheduled successfully');
  await browser.close();
})();
