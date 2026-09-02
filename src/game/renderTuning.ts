/**
 * Viewport-dependent render tuning shared by the renderer and camera setup.
 */

/** Vertical FOV used on landscape / square viewports (the original desktop look). */
export const BASE_VERTICAL_FOV_DEG = 72;

/** Upper bound on vertical FOV so extreme portrait aspects don't fisheye. */
export const MAX_VERTICAL_FOV_DEG = 92;

/** On portrait viewports the horizontal FOV is held at least this wide. */
export const MIN_HORIZONTAL_FOV_DEG = 60;

/** DPR-3 phones render 9× the pixels of DPR 1; cap for a stable frame rate. */
export const MAX_RENDER_PIXEL_RATIO = 2;

export function capRenderPixelRatio(devicePixelRatio: number): number {
  if (!Number.isFinite(devicePixelRatio) || devicePixelRatio <= 0) return 1;
  return Math.min(devicePixelRatio, MAX_RENDER_PIXEL_RATIO);
}

/**
 * Vertical FOV for the given aspect ratio. Landscape keeps the base FOV; portrait
 * widens it so the horizontal FOV reaches `MIN_HORIZONTAL_FOV_DEG` (clamped so the
 * vertical FOV never exceeds `MAX_VERTICAL_FOV_DEG`).
 */
export function verticalFovDegForAspect(aspect: number): number {
  if (!Number.isFinite(aspect) || aspect <= 0) return BASE_VERTICAL_FOV_DEG;
  if (aspect >= 1) return BASE_VERTICAL_FOV_DEG;
  const halfHRad = (MIN_HORIZONTAL_FOV_DEG * Math.PI) / 360;
  const vFromHDeg = (Math.atan(Math.tan(halfHRad) / aspect) * 360) / Math.PI;
  return Math.min(
    MAX_VERTICAL_FOV_DEG,
    Math.max(BASE_VERTICAL_FOV_DEG, vFromHDeg),
  );
}
