# Claude Crew

A desktop app for running a crew of Claude agents as a small company. You talk to a CEO, who
hands work to managers (each with their own folder or git worktree, and optionally their own
staff). Everyone lives in a pixel-art office: you can watch them walk to their desks, hold
briefings and play games in the hangout while they wait for work.

Built with Electron, React and TypeScript on the
[Claude Agent SDK](https://docs.anthropic.com/en/docs/agent-sdk). It runs only on a Claude plan
login (Pro or Max), not an API key.

## What it does

- **CEO and managers:** ask the CEO for anything. It does small jobs itself, delegates the rest
  to the right manager, follows the work and reports back. Managers can also be given tasks directly in Comms.
- **Approvals:** teammates work on Auto access by default: safe actions go through and anything
  risky waits for your OK, colour-coded by risk, with Always allow rules and an approvals inbox.
  Set a teammate to Ask first to approve every change and command. Away mode lets the crew carry
  on safely while you're gone.
- **Several projects:** each project is a crew of its own, shown as a building on the Campus.
- **Planning and tracking:** Plan first, a Steps checklist, a to-do list routed through the CEO,
  schedules, a queue you can reorder or interrupt with Send now, and searchable History.
- **Review:** see what a manager changed, checkpoint it, and publish it as a pull request.
- **The office map:** Map, Follow, Walk the office (arrow keys) and Build (rearrange rooms).
  Settings has palettes, sounds and weather.

Guide (the receptionist, top-right **?**) answers questions about any of it.

## Running it

```bash
npm install
npm run dev
```

`npm run build:mac` (or `build:win`, `build:linux`) makes an installable app.

### Releasing

`npm run release` builds all three files to hand out into `dist-release/`:

- `Claude Crew <version> (Mac Apple-Silicon).dmg`
- `Claude Crew <version> (Mac Intel).dmg`
- `Claude Crew <version> (Windows).zip` (unzip and run `Claude Crew.exe`)

Run it on a Mac. It clears `dist-release/` first, type-checks, then builds each file in turn
(a few minutes; the Windows zip needs no Wine or extra tools).

Each app carries the Agent SDK's native Claude program for its own platform, but npm installs
only the one for the machine it runs on. So `build:win`, `build:mac` and `release` first run
`scripts/ensure-sdk.mjs` (a `prebuild` step), which downloads any missing platform package at the
version pinned in `package-lock.json`, checks its hash, and unpacks it into `node_modules`.
It changes neither `package.json` nor the lockfile, so nothing needs installing by hand.

Your crews live in the app's data folder (`~/Library/Application Support/claude-crew` on a
Mac): `crews/` holds each crew's roster, conversations and board, `worktrees/` the managers' git
worktrees, and `workspaces/` the folders of managers without a repo. In `npm run dev`, managers
without a repo work in `sandbox/` inside this checkout.

## Checks

```bash
npm run typecheck
npm run lint
```

`scripts/` holds the app's own checks, run with `npx tsx scripts/<name>.mts`. The pure ones run
on their own (`policy-check`, `risk-check`, `resume-check`). Most others drive the built app
(`npx electron-vite build` first) against a throwaway data folder and say at the top which
environment variable names it. Some, marked `LIVE=1` or "live", send small real tasks to Claude
(on Haiku).

## Layout

- `src/main/`: the Electron main process. `crew.ts` runs a crew; `agent.ts` runs one agent's
  SDK session; `policy.ts` decides what needs approval; `fleet.ts` and `crews.ts` handle several
  crews.
- `src/preload/`: the bridge the window talks through (`window.api`).
- `src/renderer/src/`: the window. `world/` is the office map (canvas drawing, characters,
  Campus); `components/` the panels.
- `src/shared/`: types and logic both sides use, and `manual.ts`, Guide's handbook.
