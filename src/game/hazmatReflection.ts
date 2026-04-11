import * as THREE from "three";
import { EYE_HEIGHT } from "./PlayerController";

/** Layer used for the hazmat body: main camera ignores it; mirror virtual cameras render it. */
export const HAZMAT_REFLECTION_LAYER = 1;

/** Visor mesh `position.y` in local space before reflection height scale. */
const VISOR_LOCAL_Y = 1.2;

const _fwd = new THREE.Vector3();

function setLayerRecursive(root: THREE.Object3D, layer: number): void {
  root.layers.set(layer);
  for (const c of root.children) {
    setLayerRecursive(c, layer);
  }
}

/** Stretch reflection vertically so visor aligns with first-person eye height. */
const REFLECTION_HEIGHT_SCALE = EYE_HEIGHT / VISOR_LOCAL_Y;

/**
 * Procedural hazmat-style suit (yellow coveralls, dark visor) for mirror reflections only.
 * Sync position/yaw with the player camera each frame.
 */
export function createHazmatReflectionGroup(): THREE.Group {
  const group = new THREE.Group();
  group.name = "hazmatReflection";
  group.scale.set(1, REFLECTION_HEIGHT_SCALE, 1);

  const suit = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#d8ce3a"),
    roughness: 0.62,
    metalness: 0.06,
  });
  const stripe = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2e3034"),
    roughness: 0.88,
    metalness: 0.08,
  });
  const visor = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#14161a"),
    roughness: 0.35,
    metalness: 0.55,
  });
  const boot = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#3a3c42"),
    roughness: 0.78,
    metalness: 0.12,
  });

  const legGeo = new THREE.CylinderGeometry(0.11, 0.12, 0.52, 10);
  const legL = new THREE.Mesh(legGeo, suit);
  legL.position.set(-0.13, 0.26, 0);
  const legR = legL.clone();
  legR.position.x = 0.13;

  const bootGeo = new THREE.BoxGeometry(0.2, 0.12, 0.28);
  const bootL = new THREE.Mesh(bootGeo, boot);
  bootL.position.set(-0.13, 0.06, 0.02);
  const bootR = bootL.clone();
  bootR.position.x = 0.13;

  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.58, 0.26),
    suit,
  );
  torso.position.y = 0.72;

  const belt = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.08, 0.28),
    stripe,
  );
  belt.position.y = 0.48;

  const armGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.46, 8);
  const armL = new THREE.Mesh(armGeo, suit);
  armL.position.set(-0.32, 0.78, 0);
  armL.rotation.z = 0.12;
  const armR = armL.clone();
  armR.position.x = 0.32;
  armR.rotation.z = -0.12;

  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.21, 18, 14),
    suit,
  );
  helmet.position.y = 1.22;
  helmet.scale.set(1.02, 1.08, 1.05);

  const visorMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.11, 0.16),
    visor,
  );
  visorMesh.position.set(0, VISOR_LOCAL_Y, 0.14);

  const tank = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.1, 0.22, 10),
    stripe,
  );
  tank.rotation.x = Math.PI / 2;
  tank.position.set(-0.18, 0.82, -0.12);

  group.add(
    bootL,
    bootR,
    legL,
    legR,
    torso,
    belt,
    armL,
    armR,
    helmet,
    visorMesh,
    tank,
  );

  setLayerRecursive(group, HAZMAT_REFLECTION_LAYER);
  return group;
}

/** Feet on the floor; body yaw matches horizontal look direction. */
export function updateHazmatReflection(
  camera: THREE.PerspectiveCamera,
  group: THREE.Group,
): void {
  group.position.x = camera.position.x;
  group.position.z = camera.position.z;
  group.position.y = 0;

  camera.getWorldDirection(_fwd);
  _fwd.y = 0;
  if (_fwd.lengthSq() < 1e-8) {
    _fwd.set(0, 0, -1);
  } else {
    _fwd.normalize();
  }
  group.rotation.y = Math.atan2(_fwd.x, _fwd.z);
  group.rotation.x = 0;
  group.rotation.z = 0;
}
