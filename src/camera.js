import * as THREE from 'three';
import { CONFIG } from './config.js';

const C = CONFIG.camera;

export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    this.currentPos = camera.position.clone();
    this.currentLookAt = new THREE.Vector3();
    this.currentRoll = 0;
    this._offsetVec = new THREE.Vector3();
    this._euler = new THREE.Euler();
    this._desiredPos = new THREE.Vector3();
    this._desiredLookAt = new THREE.Vector3();
  }

  update(dt, aircraft, bankInfluence = C.bankInfluence) {
    this._euler.set(aircraft.pitch * C.pitchInfluence, aircraft.heading, 0, 'YXZ');
    this._offsetVec.set(C.offset.x, C.offset.y, C.offset.z).applyEuler(this._euler);
    this._desiredPos.copy(aircraft.position).add(this._offsetVec);

    this.currentPos.x = THREE.MathUtils.damp(this.currentPos.x, this._desiredPos.x, C.positionLerp, dt);
    this.currentPos.y = THREE.MathUtils.damp(this.currentPos.y, this._desiredPos.y, C.positionLerp, dt);
    this.currentPos.z = THREE.MathUtils.damp(this.currentPos.z, this._desiredPos.z, C.positionLerp, dt);
    this.camera.position.copy(this.currentPos);

    this._desiredLookAt
      .copy(aircraft.position)
      .addScaledVector(aircraft.forward, C.lookAhead)
      .setY(this._desiredLookAt.y + 1.5);

    this.currentLookAt.x = THREE.MathUtils.damp(this.currentLookAt.x, this._desiredLookAt.x, C.lookLerp, dt);
    this.currentLookAt.y = THREE.MathUtils.damp(this.currentLookAt.y, this._desiredLookAt.y, C.lookLerp, dt);
    this.currentLookAt.z = THREE.MathUtils.damp(this.currentLookAt.z, this._desiredLookAt.z, C.lookLerp, dt);

    const targetRoll = aircraft.roll * bankInfluence;
    this.currentRoll = THREE.MathUtils.damp(this.currentRoll, targetRoll, 5, dt);

    this.camera.up.set(Math.sin(this.currentRoll), Math.cos(this.currentRoll), 0);
    this.camera.lookAt(this.currentLookAt);
  }

  snapTo(aircraft) {
    this._euler.set(aircraft.pitch * C.pitchInfluence, aircraft.heading, 0, 'YXZ');
    this._offsetVec.set(C.offset.x, C.offset.y, C.offset.z).applyEuler(this._euler);
    this.currentPos.copy(aircraft.position).add(this._offsetVec);
    this.camera.position.copy(this.currentPos);
    this.currentLookAt.copy(aircraft.position).addScaledVector(aircraft.forward, C.lookAhead);
    this.currentRoll = 0;
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.currentLookAt);
  }
}
