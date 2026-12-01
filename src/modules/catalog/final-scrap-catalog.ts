export interface FinalCatalogProduct {
  name: string;
  code: string;
}

export interface FinalCatalogCategory {
  name: string;
  code: string;
  displayOrder: number;
  emoji: string;
  products: readonly FinalCatalogProduct[];
}

/** Central development seed definition. Rates are intentionally absent. */
export const FINAL_SCRAP_CATALOG: readonly FinalCatalogCategory[] = [
  {
    name: 'Normal Recyclables', code: 'NORMAL_RECYCLABLES', displayOrder: 1, emoji: '♻️',
    products: [
      { name: 'Clothes', code: 'CLOTHES' },
      { name: 'Newspaper', code: 'NEWSPAPER' },
      { name: 'Office Paper (A3/A4)', code: 'WHITE_PAPER' },
      { name: 'Books', code: 'BOOKS' },
      { name: 'Cardboard', code: 'CARDBOARD' },
      { name: 'Plastic', code: 'PLASTIC' },
      { name: 'Glass', code: 'GLASS' },
      { name: 'Iron', code: 'IRON' },
      { name: 'Steel', code: 'STEEL' },
      { name: 'Aluminium Can', code: 'ALUMINIUM_CAN' },
      { name: 'Aluminium', code: 'ALUMINIUM' },
      { name: 'Brass', code: 'BRASS' },
      { name: 'Copper', code: 'COPPER' },
    ],
  },
  {
    name: 'Large Appliances', code: 'LARGE_APPLIANCES', displayOrder: 2, emoji: '🧺',
    products: [
      { name: 'Window / Split AC (2 Ton)', code: 'AC_2_TON' },
      { name: 'Window AC / Split AC (1.5 Ton)', code: 'AC_1_5_TON' },
      { name: 'Inverter Window AC / Split AC (1.5 Ton)', code: 'INVERTER_AC_1_5_TON' },
      { name: 'Window / Split AC Indoor + Outdoor (1 Ton)', code: 'AC_INDOOR_OUTDOOR_1_TON' },
      { name: 'Inverter Window AC / Split AC (1 Ton)', code: 'INVERTER_AC_1_TON' },
      { name: 'Side-by-Side Refrigerator', code: 'SIDE_BY_SIDE_REFRIGERATOR' },
      { name: 'Double-Door Refrigerator', code: 'DOUBLE_DOOR_REFRIGERATOR' },
      { name: 'Single-Door Refrigerator', code: 'SINGLE_DOOR_REFRIGERATOR' },
      { name: 'Fully Automatic Washing Machine (Front Load)', code: 'WASHING_MACHINE_FRONT_LOAD' },
      { name: 'Fully Automatic Washing Machine (Top Load)', code: 'WASHING_MACHINE_TOP_LOAD' },
      { name: 'Semi-Automatic Washing Machine (Double Drum)', code: 'WASHING_MACHINE_SEMI_AUTOMATIC' },
      { name: 'Microwave Oven', code: 'MICROWAVE_OVEN' },
    ],
  },
  {
    name: 'Small Appliances', code: 'SMALL_APPLIANCES', displayOrder: 3, emoji: '🔌',
    products: [
      { name: 'Light Metal Appliances (DVD / CD / VCR / Blu-ray Player)', code: 'LIGHT_METAL_APPLIANCES' },
      { name: 'Medium Metal Appliances (Motor / Ceiling Fan)', code: 'MEDIUM_METAL_APPLIANCES' },
      { name: 'Iron Cooler with Motor', code: 'IRON_COOLER_WITH_MOTOR' },
      { name: 'Plastic Appliances (Plastic Cooler / Vacuum Cleaner)', code: 'PLASTIC_APPLIANCES' },
      { name: 'Geyser', code: 'GEYSER' },
      { name: 'Heavy Metal Appliances (Stabilizer / Inverter)', code: 'HEAVY_METAL_APPLIANCES' },
      { name: 'UPS', code: 'UPS' },
      { name: 'Treadmill', code: 'TREADMILL' },
      { name: 'Battery (Used with Inverters)', code: 'BATTERY' },
    ],
  },
  {
    name: 'IT & E-Waste', code: 'IT_E_WASTE', displayOrder: 4, emoji: '💻',
    products: [
      { name: 'Laptop', code: 'LAPTOP' },
      { name: 'Computer CPU', code: 'COMPUTER_CPU' },
      { name: 'Printer / Scanner / Fax Machine / LCD TV / LED TV', code: 'PRINTER_SCANNER_FAX_LCD_LED_TV' },
      { name: 'CRT Monitor', code: 'CRT_MONITOR' },
      { name: 'CRT TV', code: 'CRT_TV' },
      { name: 'Tablet', code: 'TABLET' },
    ],
  },
  {
    name: 'Vehicle Scrap', code: 'VEHICLE_SCRAP', displayOrder: 5, emoji: '🚗',
    products: [
      { name: 'Scooty / Scooter', code: 'SCOOTY_SCOOTER' },
      { name: 'Bike / Motorcycle', code: 'BIKE_MOTORCYCLE' },
      { name: 'Car', code: 'CAR' },
    ],
  },
];

export interface ExistingCatalogCategory { _id: unknown; code: string; [key: string]: unknown }
export interface ExistingCatalogProduct { _id: unknown; code: string; categoryId: unknown; [key: string]: unknown }

export function planFinalCatalogReplacement(
  categories: readonly ExistingCatalogCategory[],
  products: readonly ExistingCatalogProduct[],
) {
  const conflicts: string[] = [];
  const categoriesByCode = new Map<string, ExistingCatalogCategory>();
  const productsByCode = new Map<string, ExistingCatalogProduct>();
  for (const category of categories) {
    const code = category.code.trim().toUpperCase();
    if (categoriesByCode.has(code)) conflicts.push(`Duplicate category code ${code}`);
    else categoriesByCode.set(code, category);
  }
  for (const product of products) {
    const code = product.code.trim().toUpperCase();
    if (productsByCode.has(code)) conflicts.push(`Duplicate product code ${code}`);
    else productsByCode.set(code, product);
  }

  const wantedCategoryCodes = new Set(FINAL_SCRAP_CATALOG.map((category) => category.code));
  const categoryRows = FINAL_SCRAP_CATALOG.map((wanted) => ({
    wanted,
    existing: categoriesByCode.get(wanted.code),
  }));
  const categoryByCode = new Map(categoryRows.map((row) => [row.wanted.code, row]));
  const wantedProductCodes = new Set(FINAL_SCRAP_CATALOG.flatMap((category) => category.products.map((product) => product.code)));
  const productRows = FINAL_SCRAP_CATALOG.flatMap((category) => category.products.map((wanted, displayOrder) => {
    const existing = productsByCode.get(wanted.code);
    const currentCategory = existing
      ? categories.find((candidate) => String(candidate._id) === String(existing.categoryId))
      : undefined;
    if (existing && !currentCategory) conflicts.push(`Product ${wanted.code} has an unresolved category reference`);
    return {
      wanted,
      categoryCode: category.code,
      category: categoryByCode.get(category.code),
      displayOrder: displayOrder + 1,
      existing,
      preserveId: existing ? String(existing._id) : null,
      reassignCategory: Boolean(existing && currentCategory && currentCategory.code !== category.code),
    };
  }));

  return {
    categoryRows,
    productRows,
    categoriesToArchive: categories.filter((category) => !wantedCategoryCodes.has(category.code.trim().toUpperCase())),
    productsToArchive: products.filter((product) => !wantedProductCodes.has(product.code.trim().toUpperCase())),
    conflicts,
  };
}
