# Agent notes

First-person Backrooms-style horror game: Three.js + TypeScript + Vite. Module map and data flow: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Working rules for agents live in [`.claude/rules/ai-rules/`](.claude/rules/ai-rules/).

## Commands

- `npm install` — install dependencies (Node.js 18+).
- `npm run dev` — Vite dev server at `http://localhost:5173`.
- `npm test` — run the Vitest suite once (`npm run test:watch` for watch mode).
- `npm run build` — `tsc --noEmit` type check, then production build to `dist/`.

There is no separate lint step; `tsc --noEmit` (part of `npm run build`) is the check to run before reporting done.

## Conventions

- Tests are colocated with their source as `src/game/<module>.test.ts` and run in Vitest's **node** environment (see `vite.config.ts`) — no DOM, canvas, or WebAudio. Keep testable logic out of browser-only modules (`src/game/materials.ts`, the audio managers, `src/main.ts`), or mock the browser-only imports.
- World layout must stay deterministic per seed: route any new randomness through the existing seeded helpers (`hash2` / `chunkRngSeed` in `src/game/chunkBuilder.ts`, or a seeded `mulberry32`), never `Math.random()` in generation code.
- Chunk-to-system communication goes through chunk group `userData` keys merged by `src/game/ChunkWorld.ts`; extend that contract rather than reaching into chunk children.
- Asset paths under `public/` must be built with `import.meta.env.BASE_URL` (GitHub Pages serves the app under `/<repo>/`).
- Bundled audio/model/texture assets have `CREDITS.txt` files next to them under `public/`; keep those updated when swapping assets.
