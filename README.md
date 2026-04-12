# Back Rooms

A first-person **Backrooms**-style horror prototype: a **5×5** procedural office maze (yellow wallpaper, fluorescents, desks, phones, static monitors) built with **Three.js**, **TypeScript**, and **Vite**. Web Audio drives office ambience, positional props, and a Level 1 chase after you pick up the key.

## Gameplay (short)

1. The **exit** in the far corner is **locked** — approach it to learn you need a **key** (listen for the handle try).
2. **Find the key** in the level, then **open the exit** and reach the exit volume to **win**.
3. After you take the key, **something hunts you** — avoid contact to **lose** if it catches you.

## Requirements

- [Node.js](https://nodejs.org/) 18+ (recommended)

## Setup

```bash
npm install
```

## Scripts

| Command           | Description                                 |
| ----------------- | ------------------------------------------- |
| `npm run dev`     | Dev server (default: [http://localhost:5173](http://localhost:5173)) |
| `npm run build`   | Typecheck + production build to `dist/`     |
| `npm run preview` | Serve the production build locally          |

## Controls

- **Click** the game view — pointer lock / resume after settings
- **Mouse** — Look
- **W A S D** — Move
- **Shift** — Sprint
- **Esc** — Settings (volume, mouse sensitivity, mute, **restart**). Game pauses while the menu is open.

## URL options

| Query        | Effect |
| ------------ | ------ |
| `?seed=<n>`  | Unsigned 32-bit layout seed (default is built into the game). Same seed → same room graph and prop placement. |
| `?xray=1`    | **Dev only** — creature visible through walls (`DEBUG_MONSTER_XRAY_THROUGH_WALLS` path in `src/game/level1Monster.ts`). Use `?xray=0` to force off. |
| `?keydoorxray=1` | **Dev only** — key / exit door / infill x-ray for layout tuning. `?keydoorxray=0` forces off. |

Normal play keeps **depth testing on** for the monster, key, and door (defaults are off in code).

## Audio

Bundled samples and attribution live under **`public/audio/`**. See **`public/audio/CREDITS.txt`** for sources and licenses (e.g. OpenGameArt, Mixkit).

## Deployment (GitHub Pages)

Pushes to **`main`** run [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): build with `BASE_PATH` set to `/<repository-name>/`, then publish `dist/` to GitHub Pages.

**One-time repo setup**

1. GitHub → **Settings** → **Pages**
2. Under **Build and deployment**, set **Source** to **GitHub Actions**

After the first successful run, the site URL is **`https://<user>.github.io/<repo>/`** (for this repo, `back-rooms-game-web-app`).

## License

[MIT](LICENSE)
