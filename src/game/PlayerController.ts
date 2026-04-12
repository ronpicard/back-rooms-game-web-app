import * as THREE from "three";
import { PointerLockControls } from "three/examples/jsm/controls/PointerLockControls.js";
import { resolveHorizontalMove } from "./collision";

export const EYE_HEIGHT = 1.62;

/** Same baseline as PointerLockControls; 100% UI scale maps to this value. */
export const DEFAULT_MOUSE_SENSITIVITY = 1;

const MOUSE_SENS_PCT_MIN = 20;
const MOUSE_SENS_PCT_MAX = 300;

export type PlayerMoveSample = { moveDist: number; sprint: boolean };

const _PI_2 = Math.PI / 2;
const _touchEuler = new THREE.Euler(0, 0, 0, "YXZ");

export class PlayerController {
  readonly controls: PointerLockControls;
  private readonly keys = new Set<string>();
  private readonly moveForwardDir = new THREE.Vector3();
  private readonly moveRightDir = new THREE.Vector3();
  private sensitivityPct = 100;
  private cutsceneLookFrozen = false;
  /** When true, WASD movement is ignored (look still works unless forced yaw is set). */
  movementFrozen = false;
  /** If set, slerp camera yaw toward this angle (radians, Y rotation). */
  forcedYaw: number | null = null;
  /**
   * Mobile: pointer lock is often unavailable — when true, movement + touch look work without lock.
   */
  touchNavigationActive = false;
  /** While settings menu is open, ignore movement (mobile may still be “engaged”). */
  pauseMovementForMenu = false;
  /** Mobile: sticky sprint (Shift unavailable); OR’d with physical Shift keys. */
  touchSprintToggle = false;
  private virtualFwd = 0;
  private virtualStrafe = 0;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
  ) {
    this.controls = new PointerLockControls(camera, domElement);
    this.applyPointerSpeedFromPct();
    const down = (e: KeyboardEvent) => this.keys.add(e.code);
    const up = (e: KeyboardEvent) => this.keys.delete(e.code);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
  }

  /** Percent of default look speed (100 = unchanged from pre-setting behavior). */
  setMouseSensitivityPercent(percent: number): void {
    this.sensitivityPct = Math.max(
      MOUSE_SENS_PCT_MIN,
      Math.min(MOUSE_SENS_PCT_MAX, percent),
    );
    if (!this.cutsceneLookFrozen) this.applyPointerSpeedFromPct();
  }

  /** Disables mouse-look during scripted turns (restores slider sensitivity after). */
  setCutsceneLookFrozen(frozen: boolean): void {
    this.cutsceneLookFrozen = frozen;
    if (frozen) {
      this.controls.pointerSpeed = 0;
      return;
    }
    this.applyPointerSpeedFromPct();
  }

  private applyPointerSpeedFromPct(): void {
    this.controls.pointerSpeed =
      (DEFAULT_MOUSE_SENSITIVITY * this.sensitivityPct) / 100;
  }

  setTouchNavigationActive(on: boolean): void {
    this.touchNavigationActive = on;
  }

  setTouchSprintToggle(on: boolean): void {
    this.touchSprintToggle = on;
  }

  toggleTouchSprint(): boolean {
    this.touchSprintToggle = !this.touchSprintToggle;
    return this.touchSprintToggle;
  }

  /** Per-frame D-pad axes in [-1, 1] (forward positive = KeyW). */
  setVirtualMoveAxes(fwd: number, strafe: number): void {
    this.virtualFwd = Math.max(-1, Math.min(1, fwd));
    this.virtualStrafe = Math.max(-1, Math.min(1, strafe));
  }

  /**
   * Pixel deltas from touch drag; same convention as PointerLockControls (scaled by pointerSpeed).
   * `touchScale` boosts feel on phones vs mouse movement units.
   */
  applyTouchLookDelta(dx: number, dy: number, touchScale = 2.35): void {
    const canLook =
      (this.controls.isLocked || this.touchNavigationActive) &&
      !this.cutsceneLookFrozen;
    if (!canLook) return;
    const cam = this.controls.object;
    _touchEuler.setFromQuaternion(cam.quaternion);
    const s = 0.002 * this.controls.pointerSpeed * touchScale;
    _touchEuler.y -= dx * s;
    _touchEuler.x -= dy * s;
    _touchEuler.x = Math.max(
      _PI_2 - this.controls.maxPolarAngle,
      Math.min(_PI_2 - this.controls.minPolarAngle, _touchEuler.x),
    );
    cam.quaternion.setFromEuler(_touchEuler);
  }

  playInputActive(): boolean {
    return this.controls.isLocked || this.touchNavigationActive;
  }

  /**
   * Slerp camera yaw toward `forcedYaw`. Call after `forcedYaw` is set each frame
   * (e.g. monster catch); must not run at the start of `update()` before main sets it.
   */
  applyForcedYawLerp(delta: number): void {
    if ((!this.controls.isLocked && !this.touchNavigationActive) || this.forcedYaw === null)
      return;
    const cam = this.controls.object;
    let dy = this.forcedYaw - cam.rotation.y;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    cam.rotation.y += dy * Math.min(1, delta * 5.2);
  }

  update(
    delta: number,
    getSolidAABBs: () => readonly number[],
  ): PlayerMoveSample {
    if (!this.controls.isLocked && !this.touchNavigationActive) {
      return { moveDist: 0, sprint: false };
    }

    const cam = this.controls.object;

    if (this.pauseMovementForMenu) {
      return { moveDist: 0, sprint: false };
    }

    if (this.movementFrozen) {
      return { moveDist: 0, sprint: false };
    }

    const sprint =
      this.keys.has("ShiftLeft") ||
      this.keys.has("ShiftRight") ||
      this.touchSprintToggle;
    const speed = sprint ? 8.8 : 4.8;

    let fwd = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) fwd += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) fwd -= 1;
    fwd = Math.max(-1, Math.min(1, fwd + this.virtualFwd));

    let strafe = 0;
    if (this.keys.has("KeyD")) strafe += 1;
    if (this.keys.has("KeyA")) strafe -= 1;
    strafe = Math.max(-1, Math.min(1, strafe + this.virtualStrafe));

    if (fwd !== 0 || strafe !== 0) {
      const len = Math.hypot(fwd, strafe);
      fwd /= len;
      strafe /= len;
    }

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
