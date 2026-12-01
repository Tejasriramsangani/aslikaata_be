const { planImport, indexByCode, loopbackUrl } = require('../scripts/import-approved-catalog.cjs') as {
  planImport: (proposal: any, categories: any[]) => { categories: any[]; products: any[]; conflicts: any[]; warnings: any[] };
  indexByCode: (items: any[]) => Map<string, any>;
  loopbackUrl: (url: string) => boolean;
};

describe('approved catalog import planner', () => {
  const proposal = {
    groups: [
      { code: 'PAPER', name: 'Paper & Cardboard', legacyCodes: ['PAPER'], proposedActive: true },
      { code: 'E_WASTE', name: 'Electronic Waste', legacyCodes: [], proposedActive: false },
    ],
    products: [
      { category: { code: 'PAPER' }, product: { code: 'NEWSPAPER', proposedActive: true, pricingModel: 'FIXED_PER_KG' } },
      { category: { code: 'E_WASTE' }, product: { code: 'BOARD', proposedActive: false, pricingModel: 'FIXED_PER_KG' } },
    ],
  };

  it('plans only missing codes and preserves existing catalogue state', () => {
    const plan = planImport(proposal, [
      { id: 'c1', code: 'PAPER', name: 'Legacy Paper', isActive: true, products: [{ id: 'p1', code: 'NEWSPAPER', categoryId: 'c1', imageUrl: 'https://existing' }] },
    ]);

    expect(plan.categories.find(item => item.code === 'PAPER')).toMatchObject({ action: 'reuse', id: 'c1' });
    expect(plan.products.find(item => item.code === 'NEWSPAPER')).toMatchObject({ action: 'reuse', id: 'p1', imageUrl: 'https://existing' });
    expect(plan.categories.find(item => item.code === 'E_WASTE')).toMatchObject({ action: 'create', isActive: false });
    expect(plan.products.find(item => item.code === 'BOARD')).toMatchObject({ action: 'create', isActive: false });
    expect(plan.warnings.some(item => item.type === 'CATEGORY_LABEL_PRESERVED')).toBe(true);
  });

  it('plans the same missing codes idempotently after a simulated first import', () => {
    const first = planImport(proposal, []);
    const categories = first.categories.map((item, index) => ({ id: `c${index}`, code: item.code, name: proposal.groups[index].name, isActive: item.isActive, products: [] }));
    const products = first.products.map((item, index) => ({ id: `p${index}`, code: item.code, categoryId: categories.find(category => category.code === item.categoryCode)?.id, imageUrl: null }));
    for (const product of products) categories.find(category => category.id === product.categoryId).products.push(product);
    const second = planImport(proposal, categories);
    expect(second.categories.every(item => item.action === 'reuse')).toBe(true);
    expect(second.products.every(item => item.action === 'reuse')).toBe(true);
  });

  it('rejects ambiguous duplicate stable codes and remote API targets', () => {
    expect(() => indexByCode([{ code: 'PAPER' }, { code: 'paper' }])).toThrow(/duplicate code/i);
    expect(loopbackUrl('http://127.0.0.1:4000/api/v1')).toBe(true);
    expect(loopbackUrl('https://api.example.com/api/v1')).toBe(false);
  });

  it('blocks existing product category conflicts instead of reparenting or attaching images', () => {
    const plan = planImport(proposal, [
      { id: 'c1', code: 'PAPER', name: 'Paper & Cardboard', isActive: true, products: [] },
      { id: 'c2', code: 'OTHER', name: 'Other', isActive: true, products: [
        { id: 'p1', code: 'NEWSPAPER', imageUrl: null },
      ] },
    ]);
    expect(plan.conflicts.map(item => item.type)).toContain('PRODUCT_PARENT_MISMATCH');
    expect(plan.products.find(item => item.code === 'NEWSPAPER')).toMatchObject({ action: 'blocked' });
    expect(plan.products.find(item => item.code === 'NEWSPAPER')?.imageUrl).toBeUndefined();
  });
});
