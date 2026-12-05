# assets-storage

MCP-driven registry for household devices, parts and purchase documents. There is no UI on purpose: the whole interface is an AI agent talking to the MCP server. Ask "when was my Ibanez guitar bought and until when is the warranty valid?" and the agent finds the asset, reads the purchase date and warranty, and answers.

## What it does

- **Assets** — anything worth tracking: a drone you built, a guitar, a laptop, a tool. Each asset can carry a purchase date, warranty (months or explicit end date), serial number, location, tags and arbitrary metadata.
- **Parts** — components of a bigger asset are assets themselves, linked with `parentId` (drone → motor → propeller).
- **Warranty** — the end date is computed from `purchaseDate + warrantyMonths` (or an explicit `warrantyExpiresAt`), and every read returns a warranty block: `active` / `expired` / `unknown` plus the computed `endsAt`.
- **Documents** — receipts, warranty cards, manuals, photos attached to assets. Single files or multi-page documents: a manual can be stored page by page (`pages` in `add_document`), each page optionally with its own image and extracted text. Images are OCR-ed automatically with [tesseract](https://github.com/tesseract-ocr/tesseract) when it is installed; agents can also pass pre-extracted text.
- **Search** — SQLite FTS5 full-text index over asset fields and document OCR text, so "paragon 2024 ibanez" finds both the asset and the receipt scan.

## Stack

- NestJS 12 (ESM) with `@nestjs/mcp` — tools are decorated provider methods
- TypeORM + better-sqlite3 — SQLite with an FTS5 search index
- `@modelcontextprotocol/*` SDK v2
- tesseract (optional) for OCR

## Project layout

```
src/
  assets/       asset entity, service, warranty computation, MCP-facing views
  documents/    document entity, file storage, OCR service, document service
  search/       FTS5 index maintenance and query service
  mcp/          MCP tool providers (asset tools, document tools, search tools)
  config/       typed environment configuration
  database/     TypeORM bootstrap
  common/       date utilities
  testing/      test harness (excluded from the build)
scripts/
  smoke-mcp.mjs end-to-end check: spawns the built server over stdio and exercises every tool
```

## Getting started

```bash
npm install
npm run build
```

Configuration is optional — everything has sensible defaults. Copy `.env.example` to `.env` to change it. The important ones:

| Variable | Default | Meaning |
| --- | --- | --- |
| `DB_PATH` | `data/assets.sqlite` | SQLite file. Use an absolute path when an agent host launches the server, because relative paths resolve against the host's working directory |
| `DOCUMENTS_DIR` | `data/documents` | Where uploaded files are stored |
| `MCP_TRANSPORT` | `stdio` | `stdio` for local agent hosts, `http` to serve Streamable HTTP on `PORT` |
| `PORT` | `3000` | HTTP port (only in `http` mode, endpoint at `/mcp`) |
| `OCR_ENABLED` | `true` | Auto-OCR images when tesseract is installed |
| `OCR_LANGUAGES` | `eng` | Tesseract language codes, e.g. `pol+eng` (requires the language data) |

## Running

```bash
npm start              # stdio server (default)
MCP_TRANSPORT=http npm start   # HTTP server on http://localhost:3000/mcp
```

### Connecting an agent

Any MCP client works. Example configuration for a client that spawns local servers:

```json
{
  "mcpServers": {
    "assets-storage": {
      "command": "node",
      "args": ["/absolute/path/to/assets-storage/dist/main.js"],
      "env": {
        "DB_PATH": "/absolute/path/to/data/assets.sqlite",
        "DOCUMENTS_DIR": "/absolute/path/to/data/documents"
      }
    }
  }
}
```

The server sends model-facing `instructions` on connect, explaining the asset/parts/documents model and the recommended workflow (search → get_asset → answer).

## MCP tools

| Tool | Purpose |
| --- | --- |
| `create_asset` | Create an asset; `parentId` registers parts/components |
| `update_asset` | Patch fields; `null` clears an optional field |
| `delete_asset` | Delete; `cascade=true` deletes the whole parts subtree with documents |
| `get_asset` | Full detail: computed warranty, direct parts, parent, documents incl. OCR text |
| `list_assets` | Browse with filters (query, type, tag, parent) and paging |
| `search` | FTS5 across assets and document text |
| `add_document` | Attach a receipt/manual/photo (base64): a single file, a multi-page document via `pages`, or both; auto-OCR for images |
| `read_document` | Read metadata and pages; `includeContent=true` returns images as native image blocks, `page=N` reads one page |
| `delete_document` | Delete the document, its pages and their stored files |

### Example flow

> "Kiedy kupiłem gitarę Ibanez i do kiedy mam gwarancję?"

1. `search("ibanez gwarancja")` → asset id (plus receipt hits from OCR text)
2. `get_asset(id)` → `asset.purchaseDate: "2024-10-27"`, `asset.warranty: { status: "expired", endsAt: "2025-10-27", months: 12 }`
3. The agent answers with the date and the warranty status.

### Multi-page manuals

A manual without a single stored file is added page by page — the agent reads the pages itself (PDF or photos) and passes the text, the page scans, or both:

```json
{
  "name": "add_document",
  "arguments": {
    "assetId": "…",
    "fileName": "instrukcja-ibanez.pdf",
    "kind": "manual",
    "pages": [
      { "ocrText": "page 1 text…" },
      { "contentBase64": "…", "mimeType": "image/png", "ocrText": "page 2 text…" }
    ]
  }
}
```

`search` returns page-level hits with the page number, and `read_document` with `page=N` returns that page (image content comes back as a native image block for vision-capable agents).

## OCR

OCR is best-effort: if the `tesseract` binary is missing (or `OCR_ENABLED=false`), images are stored without text and the tool result says `ocr: "skipped"`. Agents may also do the reading themselves and pass `ocrText` to `add_document` — then `ocr: "done"` and the text is indexed.

## Data

Two things matter for backups: the SQLite file (`DB_PATH`) and the documents directory (`DOCUMENTS_DIR`). The FTS5 index is derived data and is rebuilt from the rows on demand.

## Development

```bash
npm run test       # unit tests (in-memory SQLite)
npm run smoke      # build + end-to-end stdio MCP scenario
npm run start:dev  # watch mode
```

Schema changes during development rely on `DB_SYNCHRONIZE=true` (default). For a long-lived database, turn it off and manage schema changes deliberately.

## Roadmap

- Embedding-based semantic search (RAG) as an alternative to FTS5 for fuzzy questions
- Best-effort PDF text extraction (e.g. pdftotext) as another automatic extractor next to tesseract
- Attachment kinds beyond documents (e.g. build logs, firmware versions)
- Optional read-only REST/health endpoints for monitoring