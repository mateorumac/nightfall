import * as THREE from 'three';
import { CONFIG } from './config.js';

const SIZE = 5200;
const SEGMENTS = 40;
const SNAP = 60; // recenter grid, avoids swimming/jitter of the ripple pattern

export class Water {
  constructor(scene) {
    const geometry = new THREE.PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS);
    geometry.rotateX(-Math.PI / 2);
    this.basePos = geometry.attributes.position.array.slice();
    this.geometry = geometry;

    this.material = new THREE.MeshStandardMaterial({
      color: CONFIG.colors.water,
      roughness: CONFIG.water.roughness,
      metalness: 0.0,
      transparent: true,
      opacity: 0.88,
    });

    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.position.y = 0;
    scene.add(this.mesh);

    this.anchorX = Infinity;
    this.anchorZ = Infinity;
    this.time = 0;
  }

  update(playerX, playerZ, dt) {
    this.time += dt;

    const anchorX = Math.round(playerX / SNAP) * SNAP;
    const anchorZ = Math.round(playerZ / SNAP) * SNAP;
    if (anchorX !== this.anchorX || anchorZ !== this.anchorZ) {
      this.anchorX = anchorX;
      this.anchorZ = anchorZ;
      this.mesh.position.set(anchorX, 0, anchorZ);
    }

    const pos = this.geometry.attributes.position;
    const base = this.basePos;
    const t = this.time * 0.35;
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3] + anchorX;
      const z = base[i * 3 + 2] + anchorZ;
      const wave = Math.sin(x * 0.01 + t) * 0.7 + Math.sin(z * 0.014 - t * 0.8) * 0.5;
      pos.setY(i, wave);
    }
    pos.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
