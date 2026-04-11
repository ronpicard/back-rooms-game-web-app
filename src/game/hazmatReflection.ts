import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { EYE_HEIGHT } from "./PlayerController";

/** Layer used for the hazmat body: main camera ignores it; mirror virtual cameras render it. */
export const HAZMAT_REFLECTION_LAYER = 1;

/** Visor mesh center `y` in local space before reflection height scale (must match eye alignment). */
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
 * Procedural hazmat suit (Tyvek-style yellow, reflective tape, dark visor) for mirror reflections.
 * Sync position/yaw with the player camera each frame.
 */
export function createHazmatReflectionGroup(): THREE.Group {
  const group = new THREE.Group();
  group.name = "hazmatReflection";
  group.scale.set(1, REFLECTION_HEIGHT_SCALE, 1);

  const suit = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#c9b23a"),
    roughness: 0.48,
    metalness: 0,
    clearcoat: 0.22,
    clearcoatRoughness: 0.62,
  });
  const stripe = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2a2d32"),
    roughness: 0.82,
    metalness: 0.12,
  });
  const tape = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#9aa6b2"),
    roughness: 0.28,
    metalness: 0.45,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#07090c"),
    roughness: 0.06,
    metalness: 0.78,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
  });
  const boot = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2f3238"),
    roughness: 0.72,
    metalness: 0.1,
  });
  const glove = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#b8a632"),
    roughness: 0.55,
    metalness: 0,
    clearcoat: 0.12,
    clearcoatRoughness: 0.7,
  });
  const filterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#3d4249"),
    roughness: 0.45,
    metalness: 0.35,
  });

  const legR = 0.115;
  const legCylLen = 0.52 - 2 * legR;
  const legGeo = new THREE.CapsuleGeometry(legR, legCylLen, 6, 12);
  const legL = new THREE.Mesh(legGeo, suit);
  legL.position.set(-0.13, 0.26, 0);
  const legRMesh = legL.clone();
  legRMesh.position.x = 0.13;

  const bootGeo = new RoundedBoxGeometry(0.22, 0.12, 0.31, 3, 0.045);
  const bootL = new THREE.Mesh(bootGeo, boot);
  bootL.position.set(-0.13, 0.06, 0.02);
  const bootR = bootL.clone();
  bootR.position.x = 0.13;

  const torsoGeo = new RoundedBoxGeometry(0.44, 0.56, 0.25, 4, 0.042);
  const torso = new THREE.Mesh(torsoGeo, suit);
  torso.position.y = 0.72;

  const beltGeo = new RoundedBoxGeometry(0.49, 0.075, 0.27, 3, 0.032);
  const belt = new THREE.Mesh(beltGeo, stripe);
  belt.position.y = 0.48;

  const tapeStripGeo = new RoundedBoxGeometry(0.36, 0.038, 0.02, 2, 0.012);
  const tapeHi = new THREE.Mesh(tapeStripGeo, tape);
  tapeHi.position.set(0, 0.84, 0.128);
  const tapeLo = new THREE.Mesh(tapeStripGeo, tape);
  tapeLo.position.set(0, 0.62, 0.128);

  const armR = 0.076;
  const armCylLen = 0.46 - 2 * armR;
  const armGeo = new THREE.CapsuleGeometry(armR, armCylLen, 5, 10);
  const armL = new THREE.Mesh(armGeo, suit);
  armL.position.set(-0.31, 0.78, 0);
  armL.rotation.z = 0.12;
  const armRMesh = armL.clone();
  armRMesh.position.x = 0.31;
  armRMesh.rotation.z = -0.12;

  const gloveGeo = new RoundedBoxGeometry(0.13, 0.095, 0.11, 2, 0.03);
  const gloveL = new THREE.Mesh(gloveGeo, glove);
  gloveL.position.set(-0.34, 0.52, 0.02);
  gloveL.rotation.z = 0.12;
  const gloveR = gloveL.clone();
  gloveR.position.set(0.34, 0.52, 0.02);
  gloveR.rotation.z = -0.12;

  const helmetGeo = new THREE.SphereGeometry(0.195, 22, 16);
  const helmet = new THREE.Mesh(helmetGeo, suit);
  helmet.position.y = 1.21;
  helmet.scale.set(1.06, 1.11, 1.03);

  const hoodGeo = new THREE.TorusGeometry(0.22, 0.055, 8, 22);
  const hood = new THREE.Mesh(hoodGeo, suit);
  hood.rotation.x = Math.PI / 2;
  hood.scale.set(1, 0.38, 1);
  hood.position.set(0, 1.05, -0.02);

  const visorGeo = new RoundedBoxGeometry(0.36, 0.125, 0.14, 4, 0.05);
  const visorMesh = new THREE.Mesh(visorGeo, visorMat);
  visorMesh.position.set(0, VISOR_LOCAL_Y, 0.132);

  const filterGeo = new THREE.CylinderGeometry(0.042, 0.046, 0.1, 10);
  const filterL = new THREE.Mesh(filterGeo, filterMat);
  filterL.rotation.z = Math.PI / 2;
  filterL.position.set(-0.11, 1.14, 0.15);
  const filterR = filterL.clone();
  filterR.position.x = 0.11;

  const tank = new THREE.Mesh(
    new THREE.CylinderGeometry(0.088, 0.095, 0.24, 12),
    stripe,
  );
  tank.rotation.x = Math.PI / 2;
  tank.position.set(-0.17, 0.8, -0.13);

  const tankStrap = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.04, 0.06),
    stripe,
  );
  tankStrap.position.set(-0.17, 0.92, -0.11);

  group.add(
    bootL,
    bootR,
    legL,
    legRMesh,
    torso,
    tapeLo,
    tapeHi,
    belt,
    armL,
    armRMesh,
    gloveL,
    gloveR,
    hood,
    helmet,
    filterL,
    filterR,
    visorMesh,
    tankStrap,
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
