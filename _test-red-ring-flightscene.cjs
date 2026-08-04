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
    const scene = window.__debug.scene;
    const ringCourse = scene.ringCourse;

    // 1) onRedRingHit forwards to the FlightScene callback while playing.
    let hitPayload = null;
    scene.callbacks.onRedRingHit = (p) => { hitPayload = p; };
    ringCourse.onRedRingHit({ position: { x: 1, y: 2, z: 3 } });
    await new Promise((r) => setTimeout(r, 20));

    // 2) _projectNextRing reports hazard: true/false matching the front ring's kind.
    ringCourse.rings[0].kind = 'red';
    const hazardProjection = scene._projectNextRing();
    ringCourse.rings[0].kind = 'amber';
    const amberProjection = scene._projectNextRing();

    // 3) Attract-mode autopilot steers toward the first non-red ring, not rings[0], when
    // rings[0] is red -- exercised through the real _autopilotControl() method (not a
    // re-implementation of the selection logic), by checking it steers toward rings[1]'s
    // true bearing rather than rings[0]'s. Force rings[0] and rings[1] to very different
    // headings so their control outputs are unambiguously distinguishable.
    const prevState = scene.state;
    scene.state = 'intro';
    ringCourse.rings[0].kind = 'red';
    ringCourse.rings[0].center.set(scene.aircraft.position.x + 200, scene.aircraft.position.y, scene.aircraft.position.z);
    ringCourse.rings[1].kind = 'amber';
    ringCourse.rings[1].center.set(scene.aircraft.position.x, scene.aircraft.position.y, scene.aircraft.position.z - 200);
    scene.aircraft.heading = 0; // facing -Z; rings[0] is to the side (+X), rings[1] is straight ahead
    const controlWithRedFirst = scene._autopilotControl();

    // Swap kinds: now rings[0] (the +X one) is amber, rings[1] is red -- autopilot should
    // steer toward rings[0] instead (a strong turn), proving it actually reacts to kind,
    // not just always picking rings[1].
    ringCourse.rings[0].kind = 'amber';
    ringCourse.rings[1].kind = 'red';
    const controlWithRedSecond = scene._autopilotControl();
    scene.state = prevState;

    return {
      hitPayload,
      hazardProjection,
      amberProjection,
      turnWhenRedIsFirst: controlWithRedFirst.turn,
      turnWhenRedIsSecond: controlWithRedSecond.turn,
    };
  });

  console.log('pageErrors:', pageErrors);
  console.log('result:', JSON.stringify(result, null, 2));

  if (pageErrors.length > 0) throw new Error('Page errors occurred: ' + pageErrors.join(', '));

  const r = result;
  const assertions = [
    [r.hitPayload !== null, 'onRedRingHit forwards to FlightScene callback while playing'],
    [r.hazardProjection.hazard === true, '_projectNextRing reports hazard: true for a red front ring'],
    [r.amberProjection.hazard === false, '_projectNextRing reports hazard: false for an amber front ring'],
    // rings[0] to the side (+X) demands a hard turn; rings[1] straight ahead demands ~no turn.
    // When rings[0] is red, the autopilot must skip it and go for rings[1] (turn ~0). When
    // rings[0] is amber and rings[1] is red, it must target rings[0] (a hard turn instead).
    [Math.abs(r.turnWhenRedIsFirst) < 0.2, 'autopilot steers toward the straight-ahead ring, not the red one to the side'],
    [Math.abs(r.turnWhenRedIsSecond) > 0.5, 'autopilot steers toward the to-the-side ring once it is amber (red one is now second)'],
  ];
  const failed = assertions.filter(([ok]) => !ok);
  if (failed.length > 0) {
    throw new Error('Failed: ' + failed.map(([, msg]) => msg).join('; '));
  }

  console.log('red-ring-flightscene: all assertions passed');
  await browser.close();
})();
