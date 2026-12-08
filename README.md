# provenance

MCP-driven registry for household devices, parts and purchase documents. There is no UI on purpose: the whole interface is an AI agent talking to the MCP server. Ask "when was my Ibanez guitar bought and until when is the warranty valid?" and the agent finds the asset, reads the purchase date and warranty, and answers.


[![Provenance MCP server](https://mcprush.com/badge/maciejwitalinski-provenance-mcp/card.svg)](https://mcprush.com/to/maciejwitalinski-provenance-mcp?ref=badge)

## What it does

- **Assets** — anything worth tracking: a drone you built, a guitar, a laptop, a tool. Each asset can carry a purchase date, warranty (months or explicit end date), serial number, location, tags and arbitrary metadata.
- **Parts** — components of a bigger asset are assets themselves, linked with `parentId` (drone → motor → propeller).
- **Warranty** — the end date is computed from `purchaseDate + warrantyMonths` (or an explicit `warrantyExpiresAt`), and every read returns a warranty block: `active` / `expired` / `unknown` plus the computed `endsAt`.
- **Documents** — receipts, warranty cards, manuals, photos attached to assets. Single files or multi-page documents: a manual can be stored page by page (`pages` in `add_document`), each page optionally with its own image and extracted text. Images are OCR-ed automatically with [tesseract](https://github.com/tesseract-ocr/tesseract) when it is installed; agents can also pass pre-extracted text.
- **Barcodes** — products carry an EAN/UPC code; store it in the `barcode` field. `lookup_barcode` matches it against the registry first and then against public databases. Public databases cover food and cosmetics well but rarely household electronics — for appliances the useful path is the model number from the rating plate, which the agent searches the web for.
- **Search** — SQLite FTS5 full-text index over asset fields (including barcodes and serial numbers) and document OCR text, so "receipt 2024 ibanez" finds both the asset and the receipt scan.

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
  barcodes/     public product database lookup (Open Food Facts)
  search/       FTS5 index maintenance and query service
  mcp/          MCP tool providers (asset tools, document tools, search tools, barcode tools)
  config/       typed environment configuration
  database/     TypeORM bootstrap
  common/       date utilities
  testing/      test harness (excluded from the build)
scripts/
  smoke-mcp.mjs end-to-end check: spawns the built server over stdio and exercises every tool
```

## Database schema

Three TypeORM entities in SQLite (`data/assets.sqlite`), plus two FTS5 virtual tables that back `search`. Dashed lines are logical relations — SQLite has no `FOREIGN KEY` constraints here, referential integrity is maintained in the service layer. The FTS5 tables are derived data, rebuilt from the rows on demand.

```mermaid
erDiagram
    assets {
        varchar id PK "UUID"
        varchar name
        varchar type "indexed, default 'item'"
        text description
        text notes
        varchar purchaseDate "ISO date string"
        integer warrantyMonths
        varchar warrantyExpiresAt "ISO date string"
        varchar serialNumber
        varchar barcode "indexed"
        varchar location
        varchar parentId "indexed, self-reference"
        text tags "JSON array"
        text metadata "JSON object"
        datetime createdAt
        datetime updatedAt
    }

    documents {
        varchar id PK "UUID"
        varchar assetId "FK to assets.id, indexed"
        varchar fileName
        varchar mimeType
        varchar kind "indexed: receipt / warranty / manual / photo / other"
        integer sizeBytes
        varchar storagePath "file under DOCUMENTS_DIR"
        text ocrText "extracted or provided text"
        datetime createdAt
    }

    document_pages {
        varchar id PK "UUID"
        varchar documentId "FK to documents.id, indexed"
        integer pageNumber
        varchar storagePath "page image under DOCUMENTS_DIR"
        varchar mimeType
        integer sizeBytes
        text ocrText "per-page extracted text"
        datetime createdAt
    }

    asset_search {
        varchar asset_id "UNINDEXED, points to assets.id"
        varchar name "FTS5 indexed"
        varchar body "FTS5 indexed"
    }

    document_search {
        varchar document_id "UNINDEXED, points to documents.id"
        varchar asset_id "UNINDEXED, points to assets.id"
        varchar page_number "UNINDEXED"
        varchar text "FTS5 indexed"
    }

    assets ||..o{ assets : "parentId (parts tree)"
    assets ||..o{ documents : "assetId"
    documents ||..o{ document_pages : "documentId"
    assets ||..o{ asset_search : "FTS5 mirror"
    documents ||..o{ document_search : "FTS5 mirror"
```

Rendered copies of the diagram: [docs/database-schema.svg](docs/database-schema.svg) and [docs/database-schema.png](docs/database-schema.png) — regenerate them from the diagram above after schema changes.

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
| `BARCODE_OUTER_ENABLED` | `true` | Let `lookup_barcode` query the public Open Food Facts database (no API key needed) |

## Running

```bash
npm start              # stdio server (default)
MCP_TRANSPORT=http npm start   # HTTP server on http://localhost:3000/mcp
```

### Run it with Docker

A prebuilt image is published on GHCR:

```bash
docker run -i --rm \
  -v ./data:/app/data \
  ghcr.io/maciejwitalinski/provenance:v0.1.0
```

The volume keeps the SQLite database and documents under `./data` on your disk — everything stays local. Pass configuration through `-e` (e.g. `-e BARCODE_OUTER_ENABLED=false`). The image is also listed in the [GitHub MCP Registry](https://github.com/modelcontextprotocol/registry) as `io.github.maciejwitalinski/provenance`, so MCP clients that resolve servers from the registry can find it.

### Connecting an agent

Any MCP client works. Example configuration for a client that spawns local servers:

```json
{
  "mcpServers": {
    "provenance": {
      "command": "node",
      "args": ["/absolute/path/to/provenance/dist/main.js"],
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
| `lookup_barcode` | Match a barcode against the registry, then public product databases; for appliances it points the agent to model-number search |
| `add_document` | Attach a receipt/manual/photo (base64): a single file, a multi-page document via `pages`, or both; auto-OCR for images |
| `read_document` | Read metadata and pages; `includeContent=true` returns images as native image blocks, `page=N` reads one page |
| `delete_document` | Delete the document, its pages and their stored files |

### Example flow

> "When did I buy the Ibanez guitar and until when is the warranty valid?"

1. `search("ibanez warranty")` → asset id (plus receipt hits from OCR text)
2. `get_asset(id)` → `asset.purchaseDate: "2024-10-27"`, `asset.warranty: { status: "expired", endsAt: "2025-10-27", months: 12 }`
3. The agent answers with the date and the warranty status.

### Multi-page manuals

A manual without a single stored file is added page by page — the agent reads the pages itself (PDF or photos) and passes the text, the page scans, or both:

```json
{
  "name": "add_document",
  "arguments": {
    "assetId": "…",
    "fileName": "ibanez-manual.pdf",
    "kind": "manual",
    "pages": [
      { "ocrText": "page 1 text…" },
      { "contentBase64": "…", "mimeType": "image/png", "ocrText": "page 2 text…" }
    ]
  }
}
```

`search` returns page-level hits with the page number, and `read_document` with `page=N` returns that page (image content comes back as a native image block for vision-capable agents).

### Barcodes

A barcode is only an identifier (GTIN/EAN) — the product data lives in external databases. `lookup_barcode` therefore works in two steps:

1. **Registry first** — if an asset is already stored with this barcode, you get its id (deduplication: "this is the washing machine I already have").
2. **Public databases second** — [Open Food Facts](https://world.openfoodfacts.org) (free, no API key) resolves food and cosmetics barcodes. Household electronics (washing machines, drones, 3D printers) are rarely there; for those, read the **model number** from the rating plate and let the agent search the web for it — that is where manuals, specs and firmware live.

Set `BARCODE_OUTER_ENABLED=false` to disable the external call and keep lookups fully local.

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

## Support

If provenance is useful to you, consider buying me a coffee: https://buycoffee.to/mwitalinski ☕
