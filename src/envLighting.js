import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const HDRI_URL = `${import.meta.env.BASE_URL}sunset_fairway_2k.hdr`;

/**
 * Image-based lighting only: sets scene.environment so PBR materials pick up
 * realistic reflections/ambient, but never scene.background — the vertex-color sky
 * dome (see sky.js) stays the visible backdrop. Loads asynchronously; the scene
 * renders with its existing lights until this resolves.
 */
export class EnvironmentLighting {
  constructor(renderer, scene, config) {
    this.renderer = renderer;
    this.scene = scene;
    this.config = config;
    this.texture = null;
    this._disposed = false;
    this._load();
  }

  async _load() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();

    try {
      const hdrTexture = await new RGBELoader().loadAsync(HDRI_URL);

      if (this._disposed) {
        hdrTexture.dispose();
        pmrem.dispose();
        return;
      }

      const renderTarget = pmrem.fromEquirectangular(hdrTexture);
      hdrTexture.dispose();
      pmrem.dispose();

      this.texture = renderTarget.texture;
      this.scene.environment = this.texture;
      this._applyConfig();
    } catch (err) {
      pmrem.dispose();
      console.error('EnvironmentLighting: failed to load HDRI', err);
    }
  }

  _applyConfig() {
    const env = this.config.environment;

    if ('environmentIntensity' in this.scene) {
      this.scene.environmentIntensity = env.intensity;
    } else {
      // Older three versions without scene-level intensity: apply per material.
      this.scene.traverse((obj) => {
        if (obj.material && 'envMapIntensity' in obj.material) {
          obj.material.envMapIntensity = env.intensity;
        }
      });
    }

    if (this.scene.environmentRotation) {
      this.scene.environmentRotation.y = env.rotation;
    }
  }

  dispose() {
    this._disposed = true;
    if (this.texture) {
      if (this.scene.environment === this.texture) this.scene.environment = null;
      this.texture.dispose();
      this.texture = null;
    }
  }
}
