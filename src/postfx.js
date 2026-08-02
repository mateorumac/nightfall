import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/**
 * RenderPass -> UnrealBloomPass -> SMAAPass -> OutputPass.
 * The composer's intermediate buffers are linear HDR (tonemapping only ever applies
 * when writing to the default framebuffer), so OutputPass is what applies the
 * renderer's ACES tonemapping and color space conversion, once, at the end. SMAAPass
 * must run before it: it expects linear-sRGB input. Because a composer is in the loop,
 * the renderer's own MSAA no longer runs, which is why SMAAPass is here.
 */
export class PostFX {
  constructor(renderer, scene, camera, width, height, bloomConfig) {
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      bloomConfig.strength,
      bloomConfig.radius,
      bloomConfig.threshold
    );
    composer.addPass(this.bloomPass);

    composer.addPass(new SMAAPass());
    composer.addPass(new OutputPass());

    composer.setSize(width, height);
    this.composer = composer;
  }

  render() {
    this.composer.render();
  }

  setSize(width, height) {
    this.composer.setSize(width, height);
  }

  dispose() {
    for (const pass of this.composer.passes) pass.dispose?.();
    this.composer.dispose();
  }
}
