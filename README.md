# Back Rooms

A first-person **Backrooms**-style horror prototype: a **5×5** procedural office maze (yellow wallpaper, fluorescents, desks, phones, static monitors) built with **Three.js**, **TypeScript**, and **Vite**. Web Audio drives office ambience, positional props, and a Level 1 chase after you pick up the key.

Rendering uses **EffectComposer** (scene → full-screen UV **liminal warp** → output) so the post pass affects the final image, plus light **fog** for depth.

## Gameplay (short)

1. **Start** from the title screen (short setup blurb, then play).
2. The **exit** in the far corner is **locked** — approach it to learn you need a **key** (listen for the handle try).
3. **Find the key** in the level, then **open the exit** and reach the exit volume to **win**.
4. After you take the key, **something hunts you** — avoid contact; you **lose** if it catches you.

## Requirements

- [Node.js](https://nodejs.org/) 18+ (recommended)

## Setup

```bash
npm install
```

## Scripts

| Command           | Description                                                                 |
| ----------------- | ----------------------------------------------------------------------------- |
| `npm run dev`     | Dev server (default: [http://localhost:5173](http://localhost:5173))          |
| `npm run build`   | Typecheck + production build to `dist/`                                       |
| `npm run preview` | Serve the production build locally                                            |
| `npm test`        | Run the unit tests once ([Vitest](https://vitest.dev/))                       |
| `npm run test:watch` | Run the unit tests in watch mode                                           |

## Controls

- **Click** the game view — pointer lock / resume after settings (and audio unlock where needed).
- **Mouse** — Look
- **W A S D** — Move
- **Shift** — Sprint
- **Esc** — Settings (volume, mouse sensitivity, mute, **restart**). Game pauses while the menu is open.

On coarse-touch devices, on-screen controls may appear; **gear** or **Esc** still opens settings.

## URL options

| Query             | Effect                                                                                                                                 |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `?seed=<n>`       | Unsigned 32-bit layout seed (default is built into the game). Same seed → same room graph and prop placement.                         |
| `?xray=1`         | **Dev only** — creature visible through walls (`level1Monster.ts`). Use `?xray=0` to force off.                                        |
| `?keydoorxray=1`  | **Dev only** — key / exit door / infill x-ray for layout tuning. `?keydoorxray=0` forces off.                                       |

Normal play keeps **depth testing on** for the monster, key, and door (defaults are off in code).

## Audio

Bundled samples and attribution live under **`public/audio/`**. See **`public/audio/CREDITS.txt`** for sources and licenses (e.g. OpenGameArt, Mixkit).

## 3D models

The stalker uses a bundled **`public/models/UserMonster.glb`** (replace this file to swap the creature; keep the same path or update the loader in **`src/game/level1Monster.ts`**). Notes and redistribution reminder: **`public/models/CREDITS.txt`**.

Wall art / textures may have their own **`public/textures/CREDITS.txt`** and **`public/wall-art/CREDITS.txt`**.

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — module map, per-frame data flow, and invariants.
- [`AGENTS.md`](AGENTS.md) — commands and conventions for coding agents and contributors.

## Testing

Unit tests live next to their source as `src/game/*.test.ts` and run with [Vitest](https://vitest.dev/) in a node environment (no DOM, canvas, or WebAudio):

```bash
npm test
```

Covered areas include chunk building and streaming, collision, level derivation, RRT* path planning, wall-hang placement, ceiling fans, mirror performance wrapping, and URL query parsing.

## Deployment (GitHub Pages)

Pushes to **`main`** run [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): build with `BASE_PATH` set to `/<repository-name>/`, then publish `dist/` to GitHub Pages.

**One-time repo setup**

1. GitHub → **Settings** → **Pages**
2. Under **Build and deployment**, set **Source** to **GitHub Actions**

After the first successful run, the site URL is **`https://<user>.github.io/<repo>/`** (for this repo, `back-rooms-game-web-app`).

## License

[MIT](LICENSE)
