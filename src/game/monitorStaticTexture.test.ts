import { afterEach, describe, expect, it, vi } from "vitest";

// The path constant reads import.meta.env.BASE_URL at module load, so stub the
// env and re-import per test.
async function pathWithBase(base: string): Promise<string> {
  vi.stubEnv("BASE_URL", base);
  vi.resetModules();
  const { MONITOR_STATIC_TEXTURE_PATH } = await import("./monitorStaticTexture");
  return MONITOR_STATIC_TEXTURE_PATH;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("MONITOR_STATIC_TEXTURE_PATH", () => {
  it("resolves under a sub-path deploy (GitHub Pages project site)", async () => {
    await expect(pathWithBase("/back-rooms-game-web-app/")).resolves.toBe(
      "/back-rooms-game-web-app/textures/monitor-static-cc0.png",
    );
  });

  it("keeps the root path with the default dev base", async () => {
    await expect(pathWithBase("/")).resolves.toBe(
      "/textures/monitor-static-cc0.png",
    );
  });
});
