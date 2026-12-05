import { readFile, stat } from 'node:fs/promises';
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

  describe('pages', () => {
    it('adds a multi-page document without a main file', async () => {
      const { document, pages, ocr, pagesOcr } = await context.documents.add({
        assetId,
        kind: 'manual',
        pages: [
          { ocrText: 'Rozdzial 1: montaz' },
          { pageNumber: 5, ocrText: 'Rozdzial 5: strojenie' },
        ],
      });
      expect(document.storagePath).toBeNull();
      expect(document.fileName).toBeNull();
      expect(document.sizeBytes).toBeNull();
      expect(pages.map((page) => page.pageNumber)).toEqual([1, 5]);
      expect(ocr).toBe('skipped');
      expect(pagesOcr).toEqual([
        { pageNumber: 1, ocr: 'done' },
        { pageNumber: 5, ocr: 'done' },
      ]);
    });

    it('stores page images', async () => {
      const content = Buffer.from('page-image-bytes');
      const { pages } = await context.documents.add({
        assetId,
        pages: [{ contentBase64: content.toString('base64'), mimeType: 'image/png' }],
      });
      expect(pages[0].mimeType).toBe('image/png');
      expect(pages[0].sizeBytes).toBe(content.byteLength);
      const stored = await readFile(`${context.documentsDir}/${pages[0].storagePath}`);
      expect(stored.equals(content)).toBe(true);
    });

    it('requires mimeType for page content', async () => {
      await expect(
        context.documents.add({
          assetId,
          pages: [{ contentBase64: Buffer.from('x').toString('base64') }],
        }),
      ).rejects.toThrow('mimeType');
    });

    it('rejects duplicate page numbers', async () => {
      await expect(
        context.documents.add({
          assetId,
          pages: [{ pageNumber: 1 }, { pageNumber: 1 }],
        }),
      ).rejects.toThrow('Duplicate');
    });

    it('requires content or pages', async () => {
      await expect(
        context.documents.add({ assetId, fileName: 'x.txt' }),
      ).rejects.toThrow('contentBase64 or pages');
    });

    it('indexes page text with page numbers', async () => {
      await context.documents.add({
        assetId,
        fileName: 'instrukcja.txt',
        kind: 'manual',
        pages: [{ ocrText: 'strojenie strun' }, { ocrText: 'montaz mostka' }],
      });
      const { documents } = await context.search.search('strojenie');
      expect(documents).toHaveLength(1);
      expect(documents[0].pageNumber).toBe(1);
      expect(documents[0].fileName).toBe('instrukcja.txt');

      const byFileName = await context.search.search('instrukcja');
      expect(byFileName.documents).toHaveLength(1);
      expect(byFileName.documents[0].pageNumber).toBe(0);
    });

    it('reads a single page', async () => {
      const content = Buffer.from('page-two-bytes');
      const { document } = await context.documents.add({
        assetId,
        pages: [{ contentBase64: content.toString('base64'), mimeType: 'image/png' }],
      });
      const page = await context.documents.findPage(document.id, 1);
      const stored = await context.documents.readPageContent(page);
      expect(stored.equals(content)).toBe(true);
      await expect(context.documents.findPage(document.id, 9)).rejects.toThrow();
    });

    it('removes pages together with the document', async () => {
      const { document, pages } = await context.documents.add({
        assetId,
        pages: [
          {
            contentBase64: Buffer.from('a').toString('base64'),
            mimeType: 'image/png',
            ocrText: 'aaa',
          },
        ],
      });
      await context.documents.remove(document.id);
      for (const page of pages) {
        await expect(stat(`${context.documentsDir}/${page.storagePath}`)).rejects.toThrow();
      }
      const { documents } = await context.search.search('aaa');
      expect(documents).toHaveLength(0);
    });
  });
});