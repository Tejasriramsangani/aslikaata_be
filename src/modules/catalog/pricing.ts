export type PricingModel = 'FIXED_PER_KG' | 'FIXED_PER_PIECE' | 'RANGE_PER_PIECE';

export function priceItem(input: {
  model: PricingModel;
  netWeightGrams?: number;
  pieceCount?: number;
  ratePaise?: number;
  minimumPaise?: number;
  maximumPaise?: number;
  evaluatedRatePaise?: number;
}): { unit: 'KG' | 'PIECE'; quantity: number; unitRatePaise: number; amountPaise: number } {
  const validMoney = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0;
  if (input.model === 'FIXED_PER_KG') {
    if (!Number.isSafeInteger(input.netWeightGrams) || input.netWeightGrams! <= 0 || !validMoney(input.ratePaise) || input.pieceCount !== undefined || input.evaluatedRatePaise !== undefined) throw new Error('Valid weight and kilogram rate are required.');
    const amountPaise = Math.round(input.netWeightGrams! * input.ratePaise! / 1000);
    if (!Number.isSafeInteger(amountPaise)) throw new Error('Calculated amount exceeds the supported range.');
    return { unit: 'KG', quantity: input.netWeightGrams!, unitRatePaise: input.ratePaise!, amountPaise };
  }
  if (!Number.isSafeInteger(input.pieceCount) || input.pieceCount! <= 0 || input.pieceCount! > 100_000 || input.netWeightGrams !== undefined) throw new Error('A positive piece count is required.');
  let unitRatePaise: number;
  if (input.model === 'FIXED_PER_PIECE') {
    if (!validMoney(input.ratePaise) || input.evaluatedRatePaise !== undefined) throw new Error('A fixed piece rate is required.');
    unitRatePaise = input.ratePaise!;
  } else if (input.model === 'RANGE_PER_PIECE') {
    if (!validMoney(input.minimumPaise) || !validMoney(input.maximumPaise) || input.minimumPaise! > input.maximumPaise! || !validMoney(input.evaluatedRatePaise) || input.evaluatedRatePaise! < input.minimumPaise! || input.evaluatedRatePaise! > input.maximumPaise!) throw new Error('Evaluated rate must fall within the published range.');
    unitRatePaise = input.evaluatedRatePaise!;
  } else throw new Error('Unsupported pricing model.');
  const amountPaise = input.pieceCount! * unitRatePaise;
  if (!Number.isSafeInteger(amountPaise)) throw new Error('Calculated amount exceeds the supported range.');
  return { unit: 'PIECE', quantity: input.pieceCount!, unitRatePaise, amountPaise };
}
