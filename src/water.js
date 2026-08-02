import * as THREE from 'three';
import { Water as ThreeWater } from 'three/addons/objects/Water.js';
import { CONFIG } from './config.js';
import { SUN_DIRECTION } from './sky.js';

const SNAP = 60; // recenter grid, avoids swimming/jitter of the reflection target

export class Water {
  constructor(scene) {
    const W = CONFIG.water;
    const geometry = new THREE.PlaneGeometry(W.size, W.size);

    const waterNormals = new THREE.TextureLoader().load(
      `${import.meta.env.BASE_URL}textures/waternormals.jpg`
    );
    waterNormals.wrapS = waterNormals.wrapT = THREE.RepeatWrapping;

    const water = new ThreeWater(geometry, {
      textureWidth: W.reflectionRes,
      textureHeight: W.reflectionRes,
      waterNormals,
      sunDirection: SUN_DIRECTION.clone(),
      sunColor: W.sunColor,
      waterColor: CONFIG.colors.water,
      distortionScale: W.distortionScale,
      alpha: 1.0,
      fog: true,
    });
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0;
    scene.add(water);

    this.geometry = geometry;
    this.waterNormals = waterNormals;
    this.mesh = water;

    this.anchorX = Infinity;
    this.anchorZ = Infinity;
  }

  update(playerX, playerZ, dt) {
    this.mesh.material.uniforms['time'].value += dt * CONFIG.water.flowSpeed;

    const anchorX = Math.round(playerX / SNAP) * SNAP;
    const anchorZ = Math.round(playerZ / SNAP) * SNAP;
    if (anchorX !== this.anchorX || anchorZ !== this.anchorZ) {
      this.anchorX = anchorX;
      this.anchorZ = anchorZ;
      this.mesh.position.set(anchorX, 0, anchorZ);
    }
  }

  dispose() {
    this.geometry.dispose();
    this.waterNormals.dispose();
    this.mesh.material.uniforms.mirrorSampler.value.dispose();
    this.mesh.material.dispose();
  }
}
