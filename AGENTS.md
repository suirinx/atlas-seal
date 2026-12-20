# AtlasSeal (`atlas-seal`) — Repo Rules

Standalone product repo (`repoRoot`, preset `shared-ts-app`). In Antigravity, shared platform skills auto-load from App Studio `.agents/skills/` via `skills.json`.

## Grep-First Navigation
1. Search `docs/module-map.md` (or `docs/module-map.json`) first for files and targeted test commands.
2. Read ONLY the relevant section of `ARCHITECTURE.md` by line range.

## L0–L3 Gates
- **L0** (Q&A/docs/read-only): 0 ceremony.
- **L1** (small fix/UI tweak): targeted test (`docs/module-map.md`) + `typecheck`/`lintDebug` + target view (0 packaging/receipt).
- **L2** (feature/cross-module): full unit tests + build + core E2E & privacy (`8362517`).
- **L3** (milestone/schema/release): packaging + real artifact/device check + `SHA256SUMS.txt`/`receipt.json` + compact `docs/acceptance.md` (zero local `file:///` links).

## Core Redlines
- Verify `git rev-parse --show-toplevel` & `remote -v` before worktree/release.
- UI via `frontend-design-workflow` + `Impeccable`: no Emoji icons; contrast ≥ 4.5:1; privacy masks views/modals/inputs (`8362517`); corrupted storage read-only recovery.
- Zero secrets/certs/DBs in Git (`node scripts/guard-sensitive-files.mjs`).
