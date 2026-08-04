import { FlightScene } from './FlightScene.js';
import { UI } from './ui/UI.js';

const container = document.getElementById('scene-container');
const ui = new UI();

const scene = new FlightScene(container, {
  onStats: (stats) => ui.updateStats(stats),
  onRingPass: (score, points, passed) => ui.ringPass(score, points, passed),
  onMiss: () => ui.miss(),
  onComboIncrement: (payload) => ui.comboIncrement(payload),
  onComboBreak: (payload) => ui.comboBreak(payload),
  onRedRingHit: (payload) => ui.redRingHit(payload),
  onSpecialRingHit: (payload) => ui.specialRingHit(payload),
  onShieldConsumed: (payload) => ui.shieldConsumed(payload),
  onAltitudeDanger: (severity) => ui.altitudeDanger(severity),
  onImpact: () => ui.impactCrash(),
  onCrash: (result) => ui.showCrash(result),
});

ui.onStart(() => {
  scene.takeOff();
  ui.showFlying();
});

ui.onRetry(() => {
  scene.retry();
  ui.showFlying();
});

ui.onMenu(() => {
  scene.returnToMenu();
  ui.showIntro();
});

ui.onPauseResume(() => {
  scene.resumeGame();
  ui.hidePauseToFlying();
});

ui.onPauseMenu(() => {
  scene.returnToMenu(); // unconditionally sets state to 'intro', regardless of 'paused'
  ui.hidePauseToMenu();
});

window.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape') return;
  if (scene.state === 'paused') {
    scene.resumeGame();
    ui.hidePauseToFlying();
  } else if (scene.state === 'playing') {
    scene.pauseGame();
    ui.showPause();
  }
});

ui.showIntro();
scene.start();

window.__debug = { ui, scene };
