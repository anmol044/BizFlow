import type {PrismaClient} from "@prisma/client";
import {database} from "../src/database.js";

import "dotenv/config";
import { pathToFileURL } from "node:url";
import { LOOSE_PRESETS, PACKAGED_CATALOG } from "./data/universalCatalog.js";

// Deterministic valid EAN-13 generator using GS1's 200 internal/test prefix
// so placeholder barcodes never collide with real retail 890 Indian products.
export function makeTestEan13(seq: number): string {
  const body = `200${String(seq).padStart(9, "0")}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
  const check = (10 - (sum % 10)) % 10;
  return `${body}${check}`;
}

export async function seedCatalog(db: PrismaClient) {
  let seq = 1;
  let packagedCount = 0;
  let variantCount = 0;
  let looseCount = 0;

  for (const item of PACKAGED_CATALOG) {
    const product = await db.catalogProduct.upsert({
      where: { brand_name: { brand: item.brand, name: item.name } },
      create: {
        brand: item.brand,
        name: item.name,
        category: item.category,
        isLoosePreset: false,
        defaultGstRatePct: item.defaultGstRatePct,
        source: "SEED",
      },
      update: {
        category: item.category,
        isLoosePreset: false,
        defaultGstRatePct: item.defaultGstRatePct,
      },
    });
    packagedCount++;

    for (const spec of item.variants) {
      const barcode = makeTestEan13(seq++);
      const byBarcode = await db.catalogVariant.findUnique({
        where: { barcode },
      });
      if (byBarcode) {
        await db.catalogVariant.update({
          where: { id: byBarcode.id },
          data: {
            catalogProductId: product.id,
            packLabel: spec.packLabel,
            unit: spec.unit,
            referenceMrp: spec.referenceMrp,
          },
        });
      } else {
        await db.catalogVariant.upsert({
          where: {
            catalogProductId_packLabel: {
              catalogProductId: product.id,
              packLabel: spec.packLabel,
            },
          },
          create: {
            catalogProductId: product.id,
            packLabel: spec.packLabel,
            unit: spec.unit,
            barcode,
            referenceMrp: spec.referenceMrp,
          },
          update: {
            unit: spec.unit,
            barcode,
            referenceMrp: spec.referenceMrp,
          },
        });
      }
      variantCount++;
    }
  }

  for (const preset of LOOSE_PRESETS) {
    await db.catalogProduct.upsert({
      where: { brand_name: { brand: "Loose", name: preset.name } },
      create: {
        brand: "Loose",
        name: preset.name,
        category: preset.category,
        isLoosePreset: true,
        defaultGstRatePct: preset.defaultGstRatePct,
        source: "SEED",
      },
      update: {
        category: preset.category,
        isLoosePreset: true,
        defaultGstRatePct: preset.defaultGstRatePct,
      },
    });
    looseCount++;
  }

  return {
    packagedProducts: packagedCount,
    loosePresets: looseCount,
    products: packagedCount + looseCount,
    variants: variantCount,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const db = database(process.env.DATABASE_URL);
  try {
    await seedCatalog(db);
    const [totalProducts, looseProducts, totalVariants] = await Promise.all([
      db.catalogProduct.count(),
      db.catalogProduct.count({ where: { isLoosePreset: true } }),
      db.catalogVariant.count(),
    ]);
    console.log(
      `Catalog counts: ${totalProducts} products (${totalProducts - looseProducts} packaged + ${looseProducts} loose), ${totalVariants} variants.`,
    );
  } finally {
    await db.$disconnect();
  }
}
