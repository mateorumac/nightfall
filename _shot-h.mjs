import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));

await page.goto('http://localhost:5184/game/', { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.click('#sound-toggle');
await page.waitForTimeout(300);
await page.screenshot({ path: 'D:/tmp/shots/horiz-1.png', clip: { x: 950, y: 10, width: 330, height: 130 } });

await page.click('#mute-toggle');
await page.waitForTimeout(200);
await page.screenshot({ path: 'D:/tmp/shots/horiz-2-muted.png', clip: { x: 950, y: 10, width: 330, height: 130 } });

console.log('CONSOLE ERRORS:', JSON.stringify(errors));
await browser.close();
