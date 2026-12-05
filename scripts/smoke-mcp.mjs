import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const ROOT = join(import.meta.dirname, '..');
const documentsDir = mkdtempSync(join(tmpdir(), 'provenance-smoke-'));
const serverEnv = {
  ...process.env,
  DB_PATH: join(documentsDir, 'smoke.sqlite'),
  DOCUMENTS_DIR: join(documentsDir, 'documents'),
  OCR_ENABLED: 'false',
  BARCODE_OUTER_ENABLED: 'false',
  MCP_TRANSPORT: 'stdio',
};

const client = new Client({ name: 'smoke', version: '0.0.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(ROOT, 'dist', 'main.js')],
  env: serverEnv,
});

const results = [];

const callTool = async (name, args) => {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    throw new Error(`Tool ${name} failed: ${JSON.stringify(result.content)}`);
  }
  const text = result.content.find((block) => block.type === 'text')?.text;
  return text ? JSON.parse(text) : result;
};

const expect = (condition, message) => {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
  results.push(message);
};

try {
  await client.connect(transport);

  const { tools } = await client.listTools();
  const toolNames = tools.map((tool) => tool.name).sort();
  expect(
    JSON.stringify(toolNames) ===
      JSON.stringify([
        'add_document',
        'create_asset',
        'delete_asset',
        'delete_document',
        'get_asset',
        'list_assets',
        'lookup_barcode',
        'read_document',
        'search',
        'update_asset',
      ]),
    `tools/list exposes 10 tools: ${toolNames.join(', ')}`,
  );

  const purchaseDate = new Date(Date.now() - 1000 * 60 * 60 * 24 * 400).toISOString().slice(0, 10);
  const guitar = await callTool('create_asset', {
    name: 'Ibanez AS53C',
    type: 'guitar',
    purchaseDate,
    warrantyMonths: 12,
    serialNumber: 'IBZ2024XX',
    tags: ['music', 'hollowbody'],
    location: 'music corner',
  });
  expect(
    guitar.warranty.status === 'expired',
    'guitar warranty computed as expired (12 months, ~400 days ago)',
  );
  expect(guitar.warranty.endsAt !== null, `warranty endsAt computed: ${guitar.warranty.endsAt}`);

  const drone = await callTool('create_asset', {
    name: 'Home-built drone',
    type: 'drone',
    description: '250 quadcopter build',
  });
  const motor = await callTool('create_asset', {
    name: 'Motor 2212',
    type: 'part',
    parentId: drone.id,
    metadata: { kv: '920', poles: '14' },
  });
  expect(motor.parentId === drone.id, 'part registered under drone via parentId');

  const detail = await callTool('get_asset', { id: drone.id });
  expect(
    detail.parts.length === 1 && detail.parts[0].id === motor.id,
    'get_asset returns the drone part',
  );

  const receipt = await callTool('add_document', {
    assetId: guitar.id,
    fileName: 'paragon-ibanez.txt',
    mimeType: 'text/plain',
    contentBase64: Buffer.from('PARAGON ZAKUPU GITARY IBAANEZ AS53C').toString('base64'),
    kind: 'receipt',
    ocrText: 'PARAGON ZAKUPU GITARY IBAANEZ AS53C, data zakupu 2024-10-27, sklepmuzyczny.pl',
  });
  expect(receipt.document.kind === 'receipt', 'receipt document attached');
  expect(receipt.ocr === 'done', 'provided OCR text stored');

  const found = await callTool('search', { query: 'ibanez paragon' });
  expect(
    found.assets.some((hit) => hit.id === guitar.id),
    'search finds the guitar',
  );
  expect(
    found.documents.some((hit) => hit.id === receipt.document.id),
    'search finds the receipt through OCR text',
  );

  const manual = await callTool('add_document', {
    assetId: guitar.id,
    fileName: 'instrukcja-ibanez.txt',
    kind: 'manual',
    pages: [
      { ocrText: 'Rozdzial 1: montaz quick-release' },
      { ocrText: 'Rozdzial 2: strojenie i ustawienie strun' },
    ],
  });
  expect(
    manual.pages.length === 2 && manual.pages[1].pageNumber === 2,
    'multi-page manual stored page by page',
  );

  const pageHit = await callTool('search', { query: 'strojenie' });
  expect(
    pageHit.documents.some((hit) => hit.id === manual.document.id && hit.pageNumber === 2),
    'search finds the manual page together with its page number',
  );

  const pageRead = await callTool('read_document', { id: manual.document.id, page: 2 });
  expect(
    typeof pageRead.page?.ocrText === 'string' && pageRead.page.ocrText.includes('strojenie'),
    'read_document returns the requested page',
  );

  const listed = await callTool('list_assets', { type: 'guitar' });
  expect(listed.total === 1, 'list_assets filters by type');

  let errored = false;
  try {
    await callTool('delete_asset', { id: drone.id });
  } catch {
    errored = true;
  }
  expect(errored, 'delete_asset refuses a tree without cascade');

  const deleted = await callTool('delete_asset', { id: drone.id, cascade: true });
  expect(deleted.deleted === true, 'delete_asset removes the whole subtree with cascade');

  const afterDelete = await callTool('search', { query: 'quadcopter' });
  expect(afterDelete.assets.length === 0, 'deleted assets leave the search index');

  const deletedDocument = await callTool('delete_document', { id: receipt.document.id });
  expect(deletedDocument.deleted === true, 'delete_document succeeds');

  const washer = await callTool('create_asset', {
    name: 'Bosch pralka',
    type: 'appliance',
    barcode: '5901234123455',
  });
  const barcodeHit = await callTool('lookup_barcode', { barcode: '5901234123455' });
  expect(
    barcodeHit.matches.some((match) => match.id === washer.id),
    'lookup_barcode finds the asset by barcode',
  );
  const barcodeMiss = await callTool('lookup_barcode', { barcode: '0000000000000' });
  expect(
    barcodeMiss.matches.length === 0 && barcodeMiss.source === 'disabled',
    'lookup_barcode skips the outer database when disabled',
  );

  console.log(`SMOKE OK (${results.length} checks)`);
  for (const line of results) {
    console.log(`  - ${line}`);
  }
} finally {
  await client.close().catch(() => {});
  rmSync(documentsDir, { recursive: true, force: true });
}