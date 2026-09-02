# Architecture

First-person Backrooms-style horror prototype built with Three.js, TypeScript, and Vite. This doc maps the module boundaries and the per-frame data flow; gameplay and controls are in the [README](../README.md).

## Entry point

[`index.html`](../index.html) hosts the canvas, HUD, settings menu, and end screens. [`src/main.ts`](../src/main.ts) is the composition root: it wires the DOM, builds the renderer and post pipeline, constructs the world/player/monster/audio systems below, and runs the game loop (pause, settings, win/lose, mobile touch UI).

Rendering goes through `EffectComposer`: `RenderPass` (scene) → `ShaderPass` with `LiminalWarpShader` ([`liminalScreenWarp.ts`](../src/game/liminalScreenWarp.ts), a full-screen UV warp) → `OutputPass`.

## Module map (`src/game/`)

### World generation and streaming

- [`Level1World.ts`](../src/game/Level1World.ts) — level rules: the 5×5 chunk grid, layout seed, key and exit-cell derivation (`deriveLevel1Params`), perimeter wall masks, exit-door and infill collision AABBs, and the door prop.
- [`ChunkWorld.ts`](../src/game/ChunkWorld.ts) — chunk streaming: loads/disposes chunk groups around the player by load radius (optionally Manhattan-pruned), and merges per-chunk caches (collision AABBs, fan positions, desk phones, thought probes) for the frame.
- [`chunkBuilder.ts`](../src/game/chunkBuilder.ts) — builds one chunk's geometry (floor, ceiling, walls with door cutouts, trim, ceiling lights) from a deterministic per-chunk seed (`hash2` / `chunkRngSeed`), and emits the chunk's solid AABBs.
- [`chunkFurniture.ts`](../src/game/chunkFurniture.ts) — seeded office props per chunk (desks, chairs, monitors, phones, sofas, cabinets) plus their obstacle boxes and probe/record metadata.
- [`ceilingFans.ts`](../src/game/ceilingFans.ts) — seeded ceiling fans per chunk; spinner animation and world positions for proximity audio.
- [`wallHangPlacement.ts`](../src/game/wallHangPlacement.ts) — slot solver for items hung on walls (door-jamb/corner clearance, overlap gaps), shared by art and mirrors.
- [`wallArtAssets.ts`](../src/game/wallArtAssets.ts) / [`loadWallArt.ts`](../src/game/loadWallArt.ts) — bundled wall-art paths (under `public/wall-art/`) and their texture loader.
- [`wallMirrors.ts`](../src/game/wallMirrors.ts) — Reflector-based wall mirrors with a silver-fallback shader; [`mirrorReflectorPerf.ts`](../src/game/mirrorReflectorPerf.ts) wraps each reflector with distance culling and staggered updates.
- [`materials.ts`](../src/game/materials.ts) — shared materials with procedural canvas textures (wallpaper, carpet, ceiling); browser-only (needs 2D canvas).

### Player and collision

- [`PlayerController.ts`](../src/game/PlayerController.ts) — pointer-lock look, WASD/arrow + touch movement, sprint, forced-yaw cutscene turns.
- [`collision.ts`](../src/game/collision.ts) — circle-vs-AABB tests and axis-separated horizontal move resolution against the flat AABB list.

### Monster and navigation

- [`level1Monster.ts`](../src/game/level1Monster.ts) — the stalker: GLB template loading (`public/models/UserMonster.glb`), chase/catch state machine, and the `?xray` / `?keydoorxray` debug toggles.
- [`rrtStar.ts`](../src/game/rrtStar.ts) — minimal 2D RRT* planner used for monster navigation around the obstacle rectangles.

### Audio

Web Audio starts after a user gesture (pointer lock / touch).

- [`backroomsAmbience.ts`](../src/game/backroomsAmbience.ts) — procedural office ambience (hum, HVAC, hiss, ballast dips) and master volume/mute.
- [`level1Audio.ts`](../src/game/level1Audio.ts) — sampled horror cues from `public/audio/` (chase, roar, key/door events).
- [`deskPhoneRing.ts`](../src/game/deskPhoneRing.ts) — positional desk-phone rings driven by the streamed phone records.
- [`deskMonitorStatic.ts`](../src/game/deskMonitorStatic.ts) / [`monitorStaticTexture.ts`](../src/game/monitorStaticTexture.ts) — CRT static voices near desk monitors and the bundled static texture.

### Presentation extras

- [`thoughtOverlay.ts`](../src/game/thoughtOverlay.ts) — interior-monologue HUD lines triggered by proximity to seeded probe points.
- [`hazmatReflection.ts`](../src/game/hazmatReflection.ts) — player body proxy on a mirror-only render layer so mirrors show a figure.
- [`urlQuery.ts`](../src/game/urlQuery.ts) — query-string parsing for `?seed`, `?xray`, `?keydoorxray`.

## Per-frame data flow

1. `main.ts` advances the clock and reads input state.
2. `ChunkWorld.update(x, z)` streams chunks around the player, then `syncFrameDerivedCaches()` merges per-chunk `userData` into flat frame caches.
3. `PlayerController.update()` resolves movement against `getCollisionAABBs()` (plus level door/infill AABBs) via `resolveHorizontalMove`.
4. The monster updates its plan/steering against the same obstacle data.
5. Audio managers consume the frame caches (fan positions, phone records, monitor records) for positional sound; the thought overlay consumes probe points.
6. The composer renders; `incrementMirrorRenderGen()` advances mirror stagger timing.

## Invariants

- Layout is deterministic: the same layout seed (default `LEVEL_LAYOUT_SEED`, overridable via `?seed=`) produces the same chunk geometry, furniture, key placement, and wall hangs. Randomness flows only through `hash2` / `chunkRngSeed` / seeded `mulberry32` generators.
- Chunk groups communicate with systems only through their `userData` contract (`collisionAABBs`, `ceilingFanWorldPositions`, `ceilingFanSpinners`, `deskPhones`, `deskStaticMonitors`, `thoughtProbes`); `ChunkWorld` owns the merged views.
- Collision uses flat `[minX, minY, minZ, maxX, maxY, maxZ, …]` arrays throughout; boxes are world-space.
- Pure logic (layout, collision, placement, parsing) stays free of DOM/canvas/WebAudio so it runs under Vitest's node environment; browser-only modules (`materials.ts`, audio managers, `main.ts`) keep that code at their own layer.

## Testing

Unit tests are colocated with their source as `src/game/*.test.ts` and run with `npm test` (Vitest, node environment — no DOM, canvas, or WebAudio available). Covered today: chunk building, chunk streaming, collision, level derivation, RRT* planning, wall-hang placement, ceiling fans, mirror perf wrapping, and URL query parsing.
