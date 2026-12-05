# provenance

NestJS 12 (ESM) MCP server: a registry of household assets, parts, documents and barcodes. There is no UI on purpose — the interface is MCP tools consumed by AI agents. `README.md` covers the domain model and env vars; this file covers what is easy to get wrong.

## Commands (verified)

- `npm run build` — `nest build`. Also the only typecheck: there are no lint, format or standalone typecheck scripts, and no CI.
- `npm test` — jest over `src/**/*.spec.ts`. Use in-memory SQLite via the `src/testing/harness.ts` harness (real service graph, no disk).
- `npm test -- assets.service` — single suite (jest `rootDir` is `src`, so patterns match inside `src/`).
- `npm run smoke` — build + end-to-end: spawns `dist/main.js` over stdio with a temp DB, OCR and outer barcode lookups disabled, exercises all 10 tools. This is the E2E acceptance gate; run it after anything touching tools, entities or the search index.
- `npm start` / `MCP_TRANSPORT=http npm start` — stdio (default) or Streamable HTTP on `PORT` at `/mcp`.

## ESM + Jest quirks

- `"type": "module"` with `nodenext`: every relative import must carry the `.js` extension, even when importing a `.ts` file (`./assets.module.js`).
- Jest is ESM (`useESM`, `extensionsToTreatAsEsm`) and relies on `NODE_OPTIONS=--experimental-vm-modules` (baked into the `test` scripts) plus the `moduleNameMapper` `"^(\\.{1,2}/.*)\\.js$": "$1"` in `package.json`. Never run bare `npx jest` — it fails on ESM. If you touch jest config, keep both pieces.
- `tsconfig.build.json` excludes `src/testing` and `*.spec.ts` from the build — keep test-only code out of `dist`.

## Architecture notes

- MCP tools are decorated provider methods in `src/mcp/*-tools.ts`, registered through `McpToolsModule`. Tool names are a fixed public contract: `create_asset`, `update_asset`, `delete_asset`, `get_asset`, `list_assets`, `search`, `lookup_barcode`, `add_document`, `read_document`, `delete_document`. Full-text search is the tool named `search` — there is no `search_assets`.
- Model-facing guidance (tool semantics, recommended workflow) lives in `SERVER_INSTRUCTIONS` in `src/app.module.ts` — change tool behavior there too, not just in code.
- Typed env config is `src/config/configuration.ts` (defaults inline). New env var → add it there and to `.env.example`.
- TypeORM entities are listed explicitly in `src/database/database.module.ts`; add new entities there.
- No migrations: schema comes from `DB_SYNCHRONIZE` (default `true`). SQLite has no `FOREIGN KEY` constraints — referential integrity is enforced in the service layer; don't rely on the DB to cascade.
- The FTS5 tables (`asset_search`, `document_search`) are derived mirrors maintained by `src/search` and rebuilt on demand. Never write to them directly or treat them as source of truth.
- `src/main.ts` uses an application context (not a full app) in stdio mode; the HTTP path is the only one with Express.

## Data and ops

- `data/` (SQLite file + uploaded documents) is gitignored user data — never commit it. Smoke tests use temp dirs, so they can't corrupt it.
- `.env` is gitignored and read-denied by `.opencode/opencode.jsonc` permissions; `.env.example` is the readable template.
- OCR is optional: needs the `tesseract` binary; without it images store with `ocr: "skipped"` instead of failing.
- `docs/database-schema.svg/png` are rendered from the mermaid diagram in `README.md` — regenerate them after schema changes.
- Never run `git push` (denied by permissions in `.opencode/opencode.jsonc`).

## Where the agent workflow lives

Do not duplicate these here. Inside `.opencode/` OpenCode auto-discovers only `opencode.jsonc`, `agents/`, `commands/`, `skills/` and `plugins/`; any other file loads only if listed in the `instructions` array in `.opencode/opencode.jsonc` — register new instruction files there:

- `.opencode/project.md` — operating notes, report format pointer, scope exclusions.
- `.opencode/instructions/agent-handoff.md` — task-brief contract, report format, concurrency/model policy.
- `.opencode/agents/`, `.opencode/commands/` — orchestrator/planner/scout/builder/reviewer roles and `/orchestrate`, `/plan`, `/research`, `/review`, `/e2e`.