import { addMonths, todayIso } from '../common/dates.js';
import { describeWarranty } from './warranty.js';
import { createTestContext, TestContext } from '../testing/harness.js';

const base64 = (value: string): string => Buffer.from(value).toString('base64');

describe('AssetsService', () => {
  let context: TestContext;

  beforeEach(async () => {
    context = await createTestContext();
  });

  afterEach(async () => {
    await context.cleanup();
  });

  describe('create', () => {
    it('normalizes input', async () => {
      const asset = await context.assets.create({
        name: '  Ibanez AS53C ',
        type: ' guitar ',
        tags: [' music ', '', 'vintage'],
        purchaseDate: '2025-03-10',
        warrantyMonths: 24,
      });
      expect(asset.id).toMatch(/^[0-9a-f-]{36}$/i);
      expect(asset.name).toBe('Ibanez AS53C');
      expect(asset.type).toBe('guitar');
      expect(asset.tags).toEqual(['music', 'vintage']);
      expect(asset.purchaseDate).toBe('2025-03-10');
      expect(asset.warrantyMonths).toBe(24);
    });

    it('defaults type to item', async () => {
      const asset = await context.assets.create({ name: 'Hammer' });
      expect(asset.type).toBe('item');
    });

    it('rejects empty name', async () => {
      await expect(context.assets.create({ name: '   ' })).rejects.toThrow();
    });

    it('rejects invalid purchaseDate', async () => {
      await expect(
        context.assets.create({ name: 'X', purchaseDate: '10-03-2025' }),
      ).rejects.toThrow('ISO date');
    });

    it.each([0, -1, 1.5])('rejects warrantyMonths %s', async (months) => {
      await expect(context.assets.create({ name: 'X', warrantyMonths: months })).rejects.toThrow();
    });

    it('rejects unknown parentId', async () => {
      await expect(context.assets.create({ name: 'X', parentId: 'missing' })).rejects.toThrow();
    });

    it('stores, finds and clears the barcode', async () => {
      const created = await context.assets.create({
        name: 'Bosch pralka',
        barcode: ' 5901234123455 ',
      });
      expect(created.barcode).toBe('5901234123455');
      const matches = await context.assets.findByBarcode('5901234123455');
      expect(matches.map((asset) => asset.id)).toEqual([created.id]);
      const updated = await context.assets.update(created.id, { barcode: null });
      expect(updated.barcode).toBeNull();
      expect(await context.assets.findByBarcode('5901234123455')).toEqual([]);
    });

    it('returns every asset sharing a barcode', async () => {
      const first = await context.assets.create({ name: 'Pralka 1', barcode: '5900000000001' });
      const second = await context.assets.create({ name: 'Pralka 2', barcode: '5900000000001' });
      const matches = await context.assets.findByBarcode('5900000000001');
      expect(matches).toHaveLength(2);
      expect(matches.map((asset) => asset.id).sort()).toEqual([first.id, second.id].sort());
    });
  });

  describe('warranty', () => {
    it('computes an active warranty from purchase date and months', async () => {
      const asset = await context.assets.create({
        name: 'Guitar',
        purchaseDate: todayIso(),
        warrantyMonths: 6,
      });
      const warranty = describeWarranty(asset);
      expect(warranty.endsAt).toBe(addMonths(todayIso(), 6));
      expect(warranty.status).toBe('active');
    });

    it('computes an expired warranty', async () => {
      const asset = await context.assets.create({
        name: 'Old radio',
        purchaseDate: addMonths(todayIso(), -36),
        warrantyMonths: 12,
      });
      expect(describeWarranty(asset).status).toBe('expired');
    });

    it('prefers explicit warrantyExpiresAt', async () => {
      const asset = await context.assets.create({
        name: 'Extended cover',
        purchaseDate: todayIso(),
        warrantyMonths: 12,
        warrantyExpiresAt: addMonths(todayIso(), 3),
      });
      expect(describeWarranty(asset).endsAt).toBe(addMonths(todayIso(), 3));
    });

    it('is unknown without warranty data', async () => {
      const asset = await context.assets.create({ name: 'Mystery box' });
      expect(describeWarranty(asset).status).toBe('unknown');
    });
  });

  describe('update', () => {
    it('updates only provided fields', async () => {
      const asset = await context.assets.create({ name: 'Drill', type: 'tool', location: 'garage' });
      const updated = await context.assets.update(asset.id, { location: 'shed' });
      expect(updated.location).toBe('shed');
      expect(updated.name).toBe('Drill');
      expect(updated.type).toBe('tool');
    });

    it('clears optional fields with null', async () => {
      const asset = await context.assets.create({
        name: 'Drill',
        serialNumber: 'SN-1',
        tags: ['tools'],
      });
      const updated = await context.assets.update(asset.id, { serialNumber: null, tags: null });
      expect(updated.serialNumber).toBeNull();
      expect(updated.tags).toEqual([]);
    });

    it.each([null, ''])('rejects name %s', async (name) => {
      const asset = await context.assets.create({ name: 'Drill' });
      await expect(context.assets.update(asset.id, { name })).rejects.toThrow();
    });

    it('rejects unknown id', async () => {
      await expect(context.assets.update('missing', { location: 'x' })).rejects.toThrow();
    });

    it('rejects self parenting', async () => {
      const asset = await context.assets.create({ name: 'Drill' });
      await expect(context.assets.update(asset.id, { parentId: asset.id })).rejects.toThrow(
        'own parent',
      );
    });

    it('rejects circular parenting', async () => {
      const parent = await context.assets.create({ name: 'Drone' });
      const child = await context.assets.create({ name: 'Motor', parentId: parent.id });
      await expect(context.assets.update(parent.id, { parentId: child.id })).rejects.toThrow(
        'Circular',
      );
    });
  });

  describe('structure', () => {
    it('returns parts, parent and documents in getDetail', async () => {
      const drone = await context.assets.create({ name: 'Home-built drone' });
      const motor = await context.assets.create({ name: 'Motor 2212', parentId: drone.id });
      await context.documents.add({
        assetId: drone.id,
        fileName: 'receipt.txt',
        mimeType: 'text/plain',
        contentBase64: base64('receipt for drone parts'),
        kind: 'receipt',
      });

      const droneDetail = await context.assets.getDetail(drone.id);
      expect(droneDetail.parts.map((part) => part.id)).toEqual([motor.id]);
      expect(droneDetail.parent).toBeNull();
      expect(droneDetail.documents).toHaveLength(1);
      expect(droneDetail.documents[0].fileName).toBe('receipt.txt');

      const motorDetail = await context.assets.getDetail(motor.id);
      expect(motorDetail.parent).toEqual({ id: drone.id, name: 'Home-built drone' });
    });

    it('includes document pages in getDetail', async () => {
      const asset = await context.assets.create({ name: 'Ibanez AS53C' });
      await context.documents.add({
        assetId: asset.id,
        fileName: 'manual.txt',
        kind: 'manual',
        pages: [{ ocrText: 'page one' }, { ocrText: 'page two' }],
      });
      const detail = await context.assets.getDetail(asset.id);
      expect(detail.documents).toHaveLength(1);
      expect(detail.documents[0].pages.map((page) => page.pageNumber)).toEqual([1, 2]);
      expect(detail.documents[0].pages[1].ocrText).toBe('page two');
    });

    it('rejects unknown id in getDetail', async () => {
      await expect(context.assets.getDetail('missing')).rejects.toThrow();
    });
  });

  describe('list', () => {
    beforeEach(async () => {
      await context.assets.create({ name: 'Ibanez AS53C', type: 'guitar', tags: ['music'] });
      await context.assets.create({ name: 'Yamaha F310', type: 'guitar', tags: ['music'] });
      await context.assets.create({ name: 'Home-built drone', type: 'drone' });
    });

    it('filters by type', async () => {
      const { items, total } = await context.assets.list({ type: 'guitar' });
      expect(total).toBe(2);
      expect(items.every((item) => item.type === 'guitar')).toBe(true);
    });

    it('filters by tag', async () => {
      const { total } = await context.assets.list({ tag: 'music' });
      expect(total).toBe(2);
    });

    it('filters by name substring', async () => {
      const { items } = await context.assets.list({ query: 'ibanez' });
      expect(items.map((item) => item.name)).toEqual(['Ibanez AS53C']);
    });

    it('filters top-level assets with parentId null', async () => {
      const { total } = await context.assets.list({ parentId: null });
      expect(total).toBe(3);
    });

    it('pages results', async () => {
      const first = await context.assets.list({ limit: 2, offset: 0 });
      const second = await context.assets.list({ limit: 2, offset: 2 });
      expect(first.total).toBe(3);
      expect(first.items).toHaveLength(2);
      expect(second.items).toHaveLength(1);
      const ids = new Set([...first.items, ...second.items].map((item) => item.id));
      expect(ids.size).toBe(3);
    });
  });

  describe('remove', () => {
    it('deletes a standalone asset', async () => {
      const asset = await context.assets.create({ name: 'Hammer' });
      await context.assets.remove(asset.id, false);
      await expect(context.assets.getOrFail(asset.id)).rejects.toThrow();
    });

    it('refuses deletion of an asset with parts without cascade', async () => {
      const drone = await context.assets.create({ name: 'Drone' });
      await context.assets.create({ name: 'Motor', parentId: drone.id });
      await expect(context.assets.remove(drone.id, false)).rejects.toThrow('cascade');
    });

    it('refuses deletion of an asset with documents without cascade', async () => {
      const asset = await context.assets.create({ name: 'Drill' });
      await context.documents.add({
        assetId: asset.id,
        fileName: 'manual.txt',
        mimeType: 'text/plain',
        contentBase64: base64('manual'),
      });
      await expect(context.assets.remove(asset.id, false)).rejects.toThrow('cascade');
    });

    it('deletes the whole subtree with cascade and unindexes it', async () => {
      const drone = await context.assets.create({ name: 'Drone', description: 'quadcopter build' });
      const motor = await context.assets.create({ name: 'Motor', parentId: drone.id });
      const propeller = await context.assets.create({ name: 'Propeller', parentId: motor.id });
      await context.documents.add({
        assetId: propeller.id,
        fileName: 'spec.txt',
        mimeType: 'text/plain',
        contentBase64: base64('propeller spec'),
      });

      await context.assets.remove(drone.id, true);

      for (const id of [drone.id, motor.id, propeller.id]) {
        await expect(context.assets.getOrFail(id)).rejects.toThrow();
      }
      const { assets: assetHits } = await context.search.search('drone');
      expect(assetHits).toHaveLength(0);
    });
  });
});