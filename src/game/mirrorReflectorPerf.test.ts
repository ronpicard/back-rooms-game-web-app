import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Reflector } from "three/examples/jsm/objects/Reflector.js";

type PerfModule = typeof import("./mirrorReflectorPerf");

type FakeReflector = {
  reflector: Reflector;
  orig: ReturnType<typeof vi.fn>;
  material: THREE.ShaderMaterial;
  /** Invoke the wrapped onBeforeRender with a camera at the given distance along X. */
  render: (cameraDist: number) => void;
};

function makeFakeReflector(): FakeReflector {
  const orig = vi.fn();
  const material = {
    uniforms: { uSilverMix: { value: 0 } },
  } as unknown as THREE.ShaderMaterial;
  const reflector = {
    matrixWorld: new THREE.Matrix4(),
    onBeforeRender: orig,
  } as unknown as Reflector;
  const render = (cameraDist: number) => {
    const camera = { position: new THREE.Vector3(cameraDist, 0, 0) };
    (reflector.onBeforeRender as (...args: unknown[]) => void)(
      null,
      null,
      camera,
      null,
      material,
      null,
    );
  };
  return { reflector, orig, material, render };
}

// mirrorRenderGen is module-level state; reset the module so each test starts at gen 0.
let perf: PerfModule;
beforeEach(async () => {
  vi.resetModules();
  perf = await import("./mirrorReflectorPerf");
});

describe("wrapMirrorReflectorForPerf", () => {
  it("leaves a reflector without onBeforeRender untouched", () => {
    const reflector = {
      matrixWorld: new THREE.Matrix4(),
      onBeforeRender: undefined,
    } as unknown as Reflector;
    perf.wrapMirrorReflectorForPerf(reflector, 0);
    expect(reflector.onBeforeRender).toBeUndefined();
  });

  it("renders a nearby mirror during warmup and keeps silver mix at 0", () => {
    const fake = makeFakeReflector();
    perf.wrapMirrorReflectorForPerf(fake.reflector, 0);
    fake.render(2);
    expect(fake.orig).toHaveBeenCalledTimes(1);
    expect(
      (fake.material.uniforms.uSilverMix as THREE.IUniform).value,
    ).toBe(0);
  });

  it("skips the reflection render beyond max distance but still blends to silver", () => {
    const fake = makeFakeReflector();
    perf.wrapMirrorReflectorForPerf(fake.reflector, 0);
    fake.render(40);
    expect(fake.orig).not.toHaveBeenCalled();
    expect(
      (fake.material.uniforms.uSilverMix as THREE.IUniform).value,
    ).toBe(1);
  });

  it("blends silver mix smoothly inside the cutoff band", () => {
    const fake = makeFakeReflector();
    perf.wrapMirrorReflectorForPerf(fake.reflector, 0);
    fake.render(22);
    const mid = (fake.material.uniforms.uSilverMix as THREE.IUniform).value;
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });

  it("staggers reflection updates to every other frame after warmup", () => {
    const fake = makeFakeReflector();
    perf.wrapMirrorReflectorForPerf(fake.reflector, 0);
    // Advance past the 2-pass warmup.
    perf.incrementMirrorRenderGen();
    perf.incrementMirrorRenderGen();
    const calls: boolean[] = [];
    for (let frame = 0; frame < 4; frame++) {
      const before = fake.orig.mock.calls.length;
      fake.render(2);
      calls.push(fake.orig.mock.calls.length > before);
      perf.incrementMirrorRenderGen();
    }
    expect(calls).toEqual([true, false, true, false]);
  });

  it("offsets the update frame by the stagger seed", () => {
    const even = makeFakeReflector();
    const odd = makeFakeReflector();
    perf.wrapMirrorReflectorForPerf(even.reflector, 0);
    perf.wrapMirrorReflectorForPerf(odd.reflector, 1);
    perf.incrementMirrorRenderGen();
    perf.incrementMirrorRenderGen();
    // gen = 2: (2 + 0) % 2 === 0 renders, (2 + 1) % 2 !== 0 skips.
    even.render(2);
    odd.render(2);
    expect(even.orig).toHaveBeenCalledTimes(1);
    expect(odd.orig).not.toHaveBeenCalled();
    perf.incrementMirrorRenderGen();
    even.render(2);
    odd.render(2);
    expect(even.orig).toHaveBeenCalledTimes(1);
    expect(odd.orig).toHaveBeenCalledTimes(1);
  });
});
