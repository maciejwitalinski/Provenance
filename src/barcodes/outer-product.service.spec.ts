import { normalizeOffProduct } from './outer-product.service.js';

describe('normalizeOffProduct', () => {
  it('extracts the product fields from an Open Food Facts payload', () => {
    const product = normalizeOffProduct({
      status: 1,
      product: {
        product_name: 'Colata',
        brands: 'Coca-Cola',
        quantity: '330 ml',
        categories_tags: ['pl:napoje', 'en:colas', 'en:sodas'],
        image_front_url: 'https://images.example/cola.jpg',
        ingredients_text: 'water, sugar',
      },
    });
    expect(product).toEqual({
      name: 'Colata',
      brand: 'Coca-Cola',
      quantity: '330 ml',
      categories: ['pl:napoje', 'en:colas', 'en:sodas'],
      imageUrl: 'https://images.example/cola.jpg',
    });
  });

  it('returns null when the product is not in the database', () => {
    expect(normalizeOffProduct({ status: 0, status_verbose: 'product not found' })).toBeNull();
  });

  it('returns null for malformed payloads', () => {
    expect(normalizeOffProduct(null)).toBeNull();
    expect(normalizeOffProduct('nope')).toBeNull();
    expect(normalizeOffProduct({ status: 1 })).toBeNull();
  });

  it('tolerates missing optional fields', () => {
    const product = normalizeOffProduct({
      status: 1,
      product: { product_name: '  X ' },
    });
    expect(product).toEqual({
      name: 'X',
      brand: null,
      quantity: null,
      categories: [],
      imageUrl: null,
    });
  });
});