import { createTestContext, TestContext } from '../testing/harness.js';
import { buildMatchExpression } from './query.js';

describe('buildMatchExpression', () => {
  it('joins tokens with OR and quotes them', () => {
    expect(buildMatchExpression('ibanez warranty')).toBe('"ibanez" OR "warranty"');
  });

  it('strips double quotes and drops punctuation-only tokens', () => {
    expect(buildMatchExpression('"drop" ; -- 2024')).toBe('"drop" OR "2024"');
  });

  it('returns an empty expression for blank input', () => {
    expect(buildMatchExpression('   ; -- ')).toBe('');
  });
});

describe('SearchService', () => {
  let context: TestContext;

  beforeEach(async () => {
    context = await createTestContext();
  });

  afterEach(async () => {
    await context.cleanup();
  });

  it('finds assets by name, description, tag and serial number', async () => {
    const guitar = await context.assets.create({
      name: 'Ibanez AS53C',
      type: 'guitar',
      description: 'semi-hollow archtop',
      tags: ['music'],
      serialNumber: 'IBZ2024XX',
    });
    await context.assets.create({ name: 'Yamaha F310', type: 'guitar' });

    for (const query of ['ibanez', 'archtop', 'music', 'ibz2024xx']) {
      const { assets } = await context.search.search(query);
      expect(assets.map((hit) => hit.id)).toContain(guitar.id);
    }
  });

  it('finds documents through OCR text', async () => {
    const asset = await context.assets.create({ name: 'Ibanez AS53C' });
    await context.documents.add({
      assetId: asset.id,
      fileName: 'scan.pdf',
      mimeType: 'application/pdf',
      contentBase64: Buffer.from('x').toString('base64'),
      kind: 'receipt',
      ocrText: 'Paragon sklepu muzycznego, data 2024-05-01, gitara IBAANEZ',
    });
    const { documents } = await context.search.search('paragon sklepu');
    expect(documents).toHaveLength(1);
    expect(documents[0].snippet).toContain('[');
  });

  it('returns empty results for blank queries', async () => {
    await context.assets.create({ name: 'Ibanez AS53C' });
    const { assets, documents } = await context.search.search('   ');
    expect(assets).toHaveLength(0);
    expect(documents).toHaveLength(0);
  });

  it('survives injection-like queries', async () => {
    await context.assets.create({ name: 'Ibanez AS53C' });
    await expect(
      context.search.search('" ; DROP TABLE assets; --'),
    ).resolves.toBeDefined();
    const { dataSource } = context;
    const tables = await dataSource.query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='assets'",
    );
    expect(tables).toHaveLength(1);
  });

  it('respects the limit', async () => {
    for (let index = 0; index < 5; index += 1) {
      await context.assets.create({ name: `Guitar number ${index}`, tags: ['music'] });
    }
    const { assets } = await context.search.search('music', 2);
    expect(assets).toHaveLength(2);
  });

  it('finds assets by barcode', async () => {
    const asset = await context.assets.create({ name: 'Bosch pralka', barcode: '5901234123455' });
    const { assets } = await context.search.search('5901234123455');
    expect(assets).toHaveLength(1);
    expect(assets[0].id).toBe(asset.id);
  });

  it('finds page text of multi-page documents', async () => {
    const asset = await context.assets.create({ name: 'Ibanez AS53C' });
    await context.documents.add({
      assetId: asset.id,
      fileName: 'instrukcja.txt',
      kind: 'manual',
      pages: [{ ocrText: 'jak stroic gitare' }, { ocrText: 'jak zmienic struny' }],
    });
    const { documents } = await context.search.search('struny');
    expect(documents).toHaveLength(1);
    expect(documents[0].pageNumber).toBe(2);
    expect(documents[0].fileName).toBe('instrukcja.txt');
  });

  it('unindexes assets together with their documents', async () => {
    const asset = await context.assets.create({ name: 'Drone build', description: 'quadcopter' });
    await context.documents.add({
      assetId: asset.id,
      fileName: 'note.txt',
      mimeType: 'text/plain',
      contentBase64: Buffer.from('x').toString('base64'),
      ocrText: 'propeller guard spec',
    });

    await context.assets.remove(asset.id, true);

    const { assets, documents } = await context.search.search('quadcopter propeller');
    expect(assets).toHaveLength(0);
    expect(documents).toHaveLength(0);
  });

  it('reindexes an asset on update', async () => {
    const asset = await context.assets.create({ name: 'Oldname' });
    await context.assets.update(asset.id, { name: 'Brand new name' });
    const { assets: oldHits } = await context.search.search('oldname');
    const { assets: newHits } = await context.search.search('brand');
    expect(oldHits).toHaveLength(0);
    expect(newHits.map((hit) => hit.id)).toContain(asset.id);
  });
});