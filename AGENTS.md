<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Developer log

`docs/DEVLOG.md` is the project's single developer log. After any change, add to today's entry in its "Daily journal" (what changed before → after, decisions, key files, commits, what was verified, follow-ups) and add a `D-NN` row to its "Decision register" for any decision later code depends on. Don't edit the generated "Commit ledger": `.githooks/pre-commit` refreshes it via `scripts/devlog.mjs` (`npm run devlog`).
