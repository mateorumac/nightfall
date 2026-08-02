import { FlightScene } from './FlightScene.js';
import { UI } from './ui/UI.js';

const container = document.getElementById('scene-container');
const ui = new UI();

const scene = new FlightScene(container, {
  onStats: (stats) => ui.updateStats(stats),
  onRingPass: () => ui.ringPass(),
  onMiss: () => ui.miss(),
  onAltitudeDanger: (severity) => ui.altitudeDanger(severity),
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

ui.showIntro();
scene.start();

window.__debug = { ui, scene };
