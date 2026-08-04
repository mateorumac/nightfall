import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (err) => errors.push('PAGEERROR: ' + err.message));

await page.goto('http://localhost:5184/game/', { waitUntil: 'networkidle' });
await page.waitForTimeout(800);
await page.click('#sound-toggle');
await page.waitForTimeout(300);
await page.screenshot({ path: 'D:/tmp/shots/final-popover.png', clip: { x: 950, y: 10, width: 330, height: 110 } });

await page.click('#mute-toggle');
await page.waitForTimeout(200);
await page.screenshot({ path: 'D:/tmp/shots/final-muted.png', clip: { x: 950, y: 10, width: 330, height: 110 } });

await page.click('#mute-toggle');
await page.fill('#music-volume-slider', '42');
await page.dispatchEvent('#music-volume-slider', 'input');
await page.waitForTimeout(200);
await page.screenshot({ path: 'D:/tmp/shots/final-vol42.png', clip: { x: 950, y: 10, width: 330, height: 110 } });

console.log('ERRORS:', JSON.stringify(errors));
await browser.close();
