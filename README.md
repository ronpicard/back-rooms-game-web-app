# Back Rooms

A first-person **Backrooms**-style office exploration prototype built with **Three.js** and **Vite**. Wander procedurally generated yellow-tile corridors and rooms with desks, chairs, sofas, ceiling lights, and ambient audio.

## Requirements

- [Node.js](https://nodejs.org/) 18+ (recommended)

## Setup

```bash
npm install
```

## Scripts

| Command        | Description                          |
| -------------- | ------------------------------------ |
| `npm run dev`  | Start dev server (default: port 5173) |
| `npm run build` | Typecheck and production build to `dist/` |
| `npm run preview` | Serve the production build locally |

## Controls

- **Mouse** — Look around (click canvas to capture pointer)
- **W A S D** — Move
- **Esc** — Settings (volume, sensitivity, restart)

## Deployment (GitHub Pages)

Pushes to **`main`** run [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): build with `BASE_PATH` set to `/<repository-name>/`, then publish `dist/` to GitHub Pages.

**One-time repo setup**

1. GitHub → **Settings** → **Pages**
2. Under **Build and deployment**, set **Source** to **GitHub Actions**

After the first successful run, the site URL is **`https://<user>.github.io/<repo>/`** (for this repo, `back-rooms-game-web-app`).

## License

[MIT](LICENSE)

