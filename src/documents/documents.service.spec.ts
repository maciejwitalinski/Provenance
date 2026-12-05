import { stat } from 'node:fs/promises';
import { createTestContext, TestContext } from '../testing/harness.js';

const CONTENT = Buffer.from('PARAGON 2024 ibanez as53c');
const BASE64 = CONTENT.toString('base64');

describe('DocumentsService', () => {
  let context: TestContext;
  let assetId: string;

  beforeEach(async () => {
    context = await createTestContext();
    const asset = await context.assets.create({ name: 'Ibanez AS53C', type: 'guitar' });
    assetId = asset.id;
  });

  afterEach(async () => {
    await context.cleanup();
  });

  const addReceipt = async (overrides: Record<string, unknown> = {}) =>
    context.documents.add({
      assetId,
      fileName: 'paragon-ibanez.txt',
      mimeType: 'text/plain',
      contentBase64: BASE64,
      kind: 'receipt',
      ...overrides,
    });

  it('stores the file and the row', async () => {
    const { document, ocr } = await addReceipt();
    expect(document.assetId).toBe(assetId);
    expect(document.kind).toBe('receipt');
    expect(document.sizeBytes).toBe(CONTENT.byteLength);
    expect(ocr).toBe('skipped');

    const onDisk = await stat(`${context.documentsDir}/${document.storagePath}`);
    expect(onDisk.size).toBe(CONTENT.byteLength);
  });

  it('keeps the original base name and sanitizes the stored path', async () => {
    const { document } = await addReceipt({ fileName: '../../evil name.txt' });
    expect(document.fileName).toBe('evil name.txt');
    expect(document.storagePath).toMatch(/^[0-9a-f-]{36}\/[0-9a-f-]{36}-evil_name\.txt$/);
  });

  it('indexes the document for search', async () => {
    await addReceipt();
    const { documents } = await context.search.search('paragon');
    expect(documents).toHaveLength(1);
    expect(documents[0].assetName).toBe('Ibanez AS53C');
  });

  it('stores provided ocr text and reports it as done', async () => {
    const { document, ocr } = await addReceipt({ ocrText: 'Data zakupu: 2024-05-01' });
    expect(document.ocrText).toBe('Data zakupu: 2024-05-01');
    expect(ocr).toBe('done');
    const { documents } = await context.search.search('zakupu');
    expect(documents).toHaveLength(1);
  });

  it('rejects unknown asset', async () => {
    await expect(
      context.documents.add({
        assetId: 'missing',
        fileName: 'x.txt',
        mimeType: 'text/plain',
        contentBase64: BASE64,
      }),
    ).rejects.toThrow();
  });

  it('rejects invalid base64', async () => {
    await expect(addReceipt({ contentBase64: 'not base64!!' })).rejects.toThrow('base64');
  });

  it('rejects empty content', async () => {
    await expect(addReceipt({ contentBase64: '' })).rejects.toThrow('empty');
  });

  it('reads content back', async () => {
    const { document } = await addReceipt();
    const { content } = await context.documents.readContent(document.id);
    expect(content.equals(CONTENT)).toBe(true);
  });

  it('removes row, file and index', async () => {
    const { document } = await addReceipt();
    await context.documents.remove(document.id);
    await expect(context.documents.getOrFail(document.id)).rejects.toThrow();
    await expect(stat(`${context.documentsDir}/${document.storagePath}`)).rejects.toThrow();
    const { documents } = await context.search.search('paragon');
    expect(documents).toHaveLength(0);
  });
});