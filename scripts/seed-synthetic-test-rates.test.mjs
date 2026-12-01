import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSafeTarget, buildMissingRatePlan, integerPaise, testPrice } from './seed-synthetic-test-rates.mjs';

const validUri = 'mongodb://localhost:27017/aslikaata_staging';

test('seed target requires development and the explicitly named staging database', () => {
  assert.equal(assertSafeTarget({ nodeEnv: 'development', uri: validUri }), 'aslikaata_staging');
  assert.throws(() => assertSafeTarget({ nodeEnv: 'production', uri: validUri }), /NODE_ENV=development/);
  assert.throws(() => assertSafeTarget({ nodeEnv: 'development', uri: 'mongodb://localhost:27017/aslikaata' }), /database must be aslikaata_staging/);
  assert.throws(() => assertSafeTarget({ nodeEnv: 'development', uri: 'mongodb://prod-db:27017/aslikaata_staging' }), /production\/live/);
  assert.throws(() => assertSafeTarget({ nodeEnv: 'development', uri: 'mongodb://cluster0.example.net:27017/aslikaata_staging' }), /not explicitly identified/);
  assert.throws(() => assertSafeTarget({ nodeEnv: 'development', uri: validUri, deploymentEnv: 'production' }), /production\/live/);
});

test('missing-rate plan includes only active products whose category is active and have no existing active rate', () => {
  const categories = [
    { _id: 'paper', name: 'Paper', isActive: true },
    { _id: 'archived', name: 'Archived', isActive: false },
  ];
  const products = [
    { _id: 'new', categoryId: 'paper', name: 'Newspaper', isActive: true },
    { _id: 'priced', categoryId: 'paper', name: 'Existing paper', isActive: true },
    { _id: 'inactive', categoryId: 'paper', name: 'Inactive', isActive: false },
    { _id: 'wrong-category', categoryId: 'archived', name: 'Archived', isActive: true },
  ];
  const rates = [{ productId: 'priced', effectiveTo: null }];

  assert.deepEqual(buildMissingRatePlan(categories, products, rates).map(({ product }) => product._id), ['new']);
});

test('generated test prices are positive, integer paise and match configured measurement model', () => {
  for (let index = 0; index < 30; index += 1) {
    const kg = testPrice({ name: 'Copper wire', pricingModel: 'FIXED_PER_KG' }, { name: 'Metal' });
    assert.equal(kg.measurementUnit, 'KG');
    assert.ok(Number.isSafeInteger(kg.ratePerKg) && kg.ratePerKg > 0);

    const piece = testPrice({ name: 'Air conditioner', pricingModel: 'FIXED_PER_PIECE' }, { name: 'Appliances' });
    assert.equal(piece.measurementUnit, 'PIECE');
    assert.ok(Number.isSafeInteger(piece.ratePerPiece) && piece.ratePerPiece > 0);

    const range = testPrice({ name: 'Vehicle', pricingModel: 'RANGE_PER_PIECE' }, { name: 'Vehicles' });
    assert.equal(range.measurementUnit, 'PIECE');
    assert.ok(Number.isSafeInteger(range.minimumPerPiece) && range.minimumPerPiece > 0);
    assert.ok(Number.isSafeInteger(range.maximumPerPiece) && range.maximumPerPiece >= range.minimumPerPiece);
  }
});

test('material classes use distinct price bands', () => {
  assert.notDeepEqual(integerPaise('Newspaper', 'Paper'), integerPaise('Iron', 'Metal'));
  assert.deepEqual(testPrice({ name: 'Glass bottle' }, { name: 'Glass' }).pricingModel, 'FIXED_PER_KG');
});
