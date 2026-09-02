import { describe, expect, it } from "vitest";
import {
  BASE_VERTICAL_FOV_DEG,
  MAX_RENDER_PIXEL_RATIO,
  MAX_VERTICAL_FOV_DEG,
  MIN_HORIZONTAL_FOV_DEG,
  capRenderPixelRatio,
  verticalFovDegForAspect,
} from "./renderTuning";

function horizontalFovDeg(verticalFovDeg: number, aspect: number): number {
  const halfV = (verticalFovDeg * Math.PI) / 360;
  return (Math.atan(Math.tan(halfV) * aspect) * 360) / Math.PI;
}

describe("capRenderPixelRatio", () => {
  it("passes through common desktop ratios unchanged", () => {
    expect(capRenderPixelRatio(1)).toBe(1);
    expect(capRenderPixelRatio(1.5)).toBe(1.5);
    expect(capRenderPixelRatio(2)).toBe(2);
  });

  it("caps high-DPI mobile ratios at the maximum", () => {
    expect(capRenderPixelRatio(3)).toBe(MAX_RENDER_PIXEL_RATIO);
    expect(capRenderPixelRatio(4)).toBe(MAX_RENDER_PIXEL_RATIO);
  });

  it("falls back to 1 for invalid input", () => {
    expect(capRenderPixelRatio(0)).toBe(1);
    expect(capRenderPixelRatio(-2)).toBe(1);
    expect(capRenderPixelRatio(Number.NaN)).toBe(1);
  });
});

describe("verticalFovDegForAspect", () => {
  it("keeps the base vertical FOV on landscape and square viewports", () => {
    expect(verticalFovDegForAspect(16 / 9)).toBe(BASE_VERTICAL_FOV_DEG);
    expect(verticalFovDegForAspect(1)).toBe(BASE_VERTICAL_FOV_DEG);
  });

  it("widens the vertical FOV on portrait phones, clamped to the maximum", () => {
    const fov = verticalFovDegForAspect(375 / 812);
    expect(fov).toBe(MAX_VERTICAL_FOV_DEG);
  });

  it("holds the minimum horizontal FOV on mild portrait aspects", () => {
    const aspect = 3 / 4;
    const fov = verticalFovDegForAspect(aspect);
    expect(fov).toBeGreaterThan(BASE_VERTICAL_FOV_DEG);
    expect(fov).toBeLessThan(MAX_VERTICAL_FOV_DEG);
    expect(horizontalFovDeg(fov, aspect)).toBeCloseTo(MIN_HORIZONTAL_FOV_DEG, 5);
  });

  it("never returns less than the base or more than the maximum", () => {
    for (const aspect of [0.2, 0.46, 0.75, 0.98, 1, 1.4, 2.5]) {
      const fov = verticalFovDegForAspect(aspect);
      expect(fov).toBeGreaterThanOrEqual(BASE_VERTICAL_FOV_DEG);
      expect(fov).toBeLessThanOrEqual(MAX_VERTICAL_FOV_DEG);
    }
  });

  it("falls back to the base FOV for invalid aspect", () => {
    expect(verticalFovDegForAspect(0)).toBe(BASE_VERTICAL_FOV_DEG);
    expect(verticalFovDegForAspect(-1)).toBe(BASE_VERTICAL_FOV_DEG);
    expect(verticalFovDegForAspect(Number.NaN)).toBe(BASE_VERTICAL_FOV_DEG);
  });
});
