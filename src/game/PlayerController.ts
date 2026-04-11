import * as THREE from "three";
import { PointerLockControls } from "three/examples/jsm/controls/PointerLockControls.js";
import { resolveHorizontalMove } from "./collision";

export const EYE_HEIGHT = 1.62;

/** Same baseline as PointerLockControls; 100% UI scale maps to this value. */
export const DEFAULT_MOUSE_SENSITIVITY = 1;

const MOUSE_SENS_PCT_MIN = 20;
const MOUSE_SENS_PCT_MAX = 300;

export type PlayerMoveSample = { moveDist: number; sprint: boolean };

export class PlayerController {
  readonly controls: PointerLockControls;
  private readonly keys = new Set<string>();
  private readonly moveForwardDir = new THREE.Vector3();
  private readonly moveRightDir = new THREE.Vector3();

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
  ) {
    this.controls = new PointerLockControls(camera, domElement);
    this.controls.pointerSpeed = DEFAULT_MOUSE_SENSITIVITY;
    const down = (e: KeyboardEvent) => this.keys.add(e.code);
    const up = (e: KeyboardEvent) => this.keys.delete(e.code);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
  }

  /** Percent of default look speed (100 = unchanged from pre-setting behavior). */
  setMouseSensitivityPercent(percent: number): void {
    const pct = Math.max(
      MOUSE_SENS_PCT_MIN,
      Math.min(MOUSE_SENS_PCT_MAX, percent),
    );
    this.controls.pointerSpeed = (DEFAULT_MOUSE_SENSITIVITY * pct) / 100;
  }

  update(
    delta: number,
    getSolidAABBs: () => readonly number[],
  ): PlayerMoveSample {
    if (!this.controls.isLocked) {
      return { moveDist: 0, sprint: false };
    }

    const sprint =
      this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
    const speed = sprint ? 11 : 5.5;

    let fwd = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) fwd += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) fwd -= 1;

    let strafe = 0;
    if (this.keys.has("KeyD")) strafe += 1;
    if (this.keys.has("KeyA")) strafe -= 1;

    if (fwd !== 0 || strafe !== 0) {
      const len = Math.hypot(fwd, strafe);
      fwd /= len;
      strafe /= len;
    }

    const cam = this.controls.object;
    this.moveForwardDir.setFromMatrixColumn(cam.matrix, 0);
    this.moveForwardDir.crossVectors(cam.up, this.moveForwardDir);
    this.moveForwardDir.y = 0;
    this.moveForwardDir.normalize();

    this.moveRightDir.setFromMatrixColumn(cam.matrix, 0);
    this.moveRightDir.y = 0;
    this.moveRightDir.normalize();

    const step = speed * delta;
    const dx =
      this.moveForwardDir.x * fwd * step + this.moveRightDir.x * strafe * step;
    const dz =
      this.moveForwardDir.z * fwd * step + this.moveRightDir.z * strafe * step;

    const solids = getSolidAABBs();
    const pos = cam.position;
    const x0 = pos.x;
    const z0 = pos.z;
    const resolved = resolveHorizontalMove(pos.x, pos.z, dx, dz, solids);
    pos.x = resolved.x;
    pos.z = resolved.z;
    pos.y = EYE_HEIGHT;

    const moveDist = Math.hypot(pos.x - x0, pos.z - z0);
    return { moveDist, sprint };
  }
}
