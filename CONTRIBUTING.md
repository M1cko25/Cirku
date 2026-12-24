# Contributing to Cirku

Thank you for helping. This page takes you from cloning the repo to a pull request. For how the code fits together, read
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Found a bug or missing something? [Open an issue](https://github.com/M1cko25/Cirku/issues/new). For a new feature or a
change of the screens, open an issue before you write code: UI changes are described and approved first.

## Set up

You need [Git LFS](https://git-lfs.com), Node (the version in [.nvmrc](.nvmrc)), Rust through [rustup](https://rustup.rs), and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```sh
git lfs install
git clone https://github.com/M1cko25/Cirku.git
cd Cirku
npm install
node apps/desktop/scripts/prefetch-toolchains.mjs   # once: arduino-cli and the AVR compiler
npm run dev
```

`npm run dev` opens the desktop app. The first start builds the Rust side and takes several minutes.

Working on the screens or the 3D view only? `npm run dev:web` opens the UI in a browser and needs no Rust. It can't compile
sketches. Don't want to install any of this? Use [Docker](README.md#run-it-with-docker).

Accounts and cloud saves are off without Supabase settings, and everything else works. To work on them, start Docker and run
`npx supabase start`, copy [.env.example](.env.example) to `.env.local`, and fill in the local address and publishable key.
Never commit keys.

If the 3D parts are missing, the models are still Git LFS placeholders: run `git lfs pull`.

## Make a change

1. Make a branch from `main`, such as `fix/servo-angle` or `feat/new-sensor`.
2. Keep the pull request to one subject.
3. Write commit messages as `type(scope): summary`, for example `fix(sim): keep the servo angle after a reset`. Types are `feat`,
   `fix`, `docs`, `test`, `refactor` and `chore`.

Rules that keep Cirku working:

- `packages/sim-core` and `packages/emulators` have no Vue and no DOM, and never read the real clock or `Math.random()`. The same
  project with the same seed must give the same run.
- Every change to a project goes through a command in `packages/project-api`. That gives undo, and lets AI apps do the same.
- TypeScript is strict. Avoid `any`; say why when you need it.
- Database changes are new files in `supabase/migrations`. Never edit one that is already on `main`. Every table has row level security.
- New dependencies need a reason in the pull request and an MIT, Apache or BSD licence.

## Test it

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
```

These four run on every pull request. While you work, run one package (`npm test -w @cirku/parts`) or one file
(`npx vitest run path/to/file.test.ts`). `npm run format` fixes the formatting.

A change of how something is simulated needs a test without the app: build a small project in code, run it and check the result.
`apps/desktop/src/sim` has many examples. Changes under `supabase/` also need `npm run test:rls`, with the local Supabase running.

GitHub then builds the installers for Windows, macOS and Linux and clicks through the real app on Windows and Linux. You don't need to do
that yourself.

## Add a part

A part is a folder `packages/parts/src/<category>/<part-id>/` with four files:

| File | What it is |
| --- | --- |
| `part.json` | Name, pins, voltages and properties |
| `model.glb` | The 3D model, in metres, with an empty node `pin_<id>` at every pin |
| `thumbnail.png` | The picture in the Parts panel |
| `symbol.svg` | The drawing for the 2D wiring view |

The part shows up by itself once the folder is there. If it does something in a run, add a behaviour module and a test. The full
steps are in [add-a-part](<vault/03 Skills/add-a-part.md>), and [blender-part-asset](<vault/03 Skills/blender-part-asset.md>) covers the
3D model.

Only add models you made or may share. Say in the pull request where a model comes from.

To make a part for yourself you don't need any of this: use the
[part builder](https://cirku-web.vercel.app/docs/part-builder) in the app.

## Open the pull request

Say what changes for the person using Cirku, how you tested it, and add a picture when the screens change. Write "not tested" where that
is true.

Cirku is licensed under [GPL-3.0-only](LICENSE), and so is what you contribute.

The website and the manual live in [Cirku-web](https://github.com/M1cko25/Cirku-web).
