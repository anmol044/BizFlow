export type CatalogUnit = "g" | "kg" | "ml" | "L" | "pcs" | "pack";

export interface CatalogVariantSeed {
  packLabel: string;
  unit: CatalogUnit;
  referenceMrp: string;
}

export interface PackagedProductSeed {
  category: string;
  brand: string;
  name: string;
  defaultGstRatePct: string;
  variants: CatalogVariantSeed[];
}

export interface LoosePresetSeed {
  name: string;
  category: string;
  defaultUnit: "kg" | "L";
  defaultGstRatePct: string;
}

function v(packLabel: string, unit: CatalogUnit, mrp: number): CatalogVariantSeed {
  return { packLabel, unit, referenceMrp: mrp.toFixed(2) };
}

// 77 packaged Indian retail products / 226 pack-size variants.
// Reference MRPs and GST rates are starter defaults editable per store.
export const PACKAGED_CATALOG: PackagedProductSeed[] = [
  // Biscuits & Bakery (8)
  {
    category: "Biscuits & Bakery",
    brand: "Parle",
    name: "Parle-G Original Gluco Biscuits",
    defaultGstRatePct: "5",
    variants: [v("50 g", "g", 5), v("100 g", "g", 10), v("250 g", "g", 25), v("800 g", "g", 90)],
  },
  {
    category: "Biscuits & Bakery",
    brand: "Parle",
    name: "Krackjack",
    defaultGstRatePct: "5",
    variants: [v("63 g", "g", 10), v("200 g", "g", 35)],
  },
  {
    category: "Biscuits & Bakery",
    brand: "Britannia",
    name: "Good Day Butter",
    defaultGstRatePct: "5",
    variants: [v("50 g", "g", 10), v("100 g", "g", 20), v("200 g", "g", 40), v("600 g", "g", 120)],
  },
  {
    category: "Biscuits & Bakery",
    brand: "Britannia",
    name: "Marie Gold",
    defaultGstRatePct: "5",
    variants: [v("80 g", "g", 10), v("150 g", "g", 25), v("250 g", "g", 40)],
  },
  {
    category: "Biscuits & Bakery",
    brand: "Britannia",
    name: "Bourbon",
    defaultGstRatePct: "5",
    variants: [v("60 g", "g", 10), v("150 g", "g", 35)],
  },
  {
    category: "Biscuits & Bakery",
    brand: "Sunfeast",
    name: "Dark Fantasy Choco Fills",
    defaultGstRatePct: "5",
    variants: [v("75 g", "g", 40), v("150 g", "g", 80), v("300 g", "g", 170)],
  },
  {
    category: "Biscuits & Bakery",
    brand: "Cadbury",
    name: "Oreo Vanilla",
    defaultGstRatePct: "5",
    variants: [v("50 g", "g", 10), v("120 g", "g", 35), v("300 g", "g", 90)],
  },
  {
    category: "Biscuits & Bakery",
    brand: "McVitie's",
    name: "Digestive",
    defaultGstRatePct: "5",
    variants: [v("100 g", "g", 20), v("250 g", "g", 55), v("400 g", "g", 90)],
  },

  // Noodles & Ready-to-Cook (6)
  {
    category: "Noodles & Ready-to-Cook",
    brand: "Nestlé",
    name: "Maggi 2-Minute Masala Noodles",
    defaultGstRatePct: "5",
    variants: [v("70 g", "g", 14), v("140 g", "g", 28), v("280 g", "g", 56), v("560 g", "g", 110)],
  },
  {
    category: "Noodles & Ready-to-Cook",
    brand: "Sunfeast",
    name: "YiPPee! Magic Masala Noodles",
    defaultGstRatePct: "5",
    variants: [v("70 g", "g", 14), v("240 g", "g", 48), v("420 g", "g", 84)],
  },
  {
    category: "Noodles & Ready-to-Cook",
    brand: "Top Ramen",
    name: "Curry Noodles",
    defaultGstRatePct: "5",
    variants: [v("70 g", "g", 15), v("280 g", "g", 58)],
  },
  {
    category: "Noodles & Ready-to-Cook",
    brand: "Ching's Secret",
    name: "Veg Hakka Noodles",
    defaultGstRatePct: "5",
    variants: [v("140 g", "g", 30), v("600 g", "g", 120)],
  },
  {
    category: "Noodles & Ready-to-Cook",
    brand: "Bambino",
    name: "Roasted Vermicelli",
    defaultGstRatePct: "5",
    variants: [v("200 g", "g", 32), v("400 g", "g", 60), v("850 g", "g", 115)],
  },
  {
    category: "Noodles & Ready-to-Cook",
    brand: "MTR",
    name: "Rava Idli Mix",
    defaultGstRatePct: "5",
    variants: [v("200 g", "g", 70), v("500 g", "g", 155), v("1 kg", "kg", 290)],
  },

  // Packaged Staples (9)
  {
    category: "Packaged Staples",
    brand: "Tata",
    name: "Tata Salt",
    defaultGstRatePct: "0",
    variants: [v("500 g", "g", 15), v("1 kg", "kg", 28), v("2 kg", "kg", 55)],
  },
  {
    category: "Packaged Staples",
    brand: "Aashirvaad",
    name: "Shudh Chakki Atta",
    defaultGstRatePct: "5",
    variants: [v("1 kg", "kg", 60), v("5 kg", "kg", 260), v("10 kg", "kg", 490)],
  },
  {
    category: "Packaged Staples",
    brand: "Fortune",
    name: "Chakki Fresh Atta",
    defaultGstRatePct: "5",
    variants: [v("5 kg", "kg", 245), v("10 kg", "kg", 470)],
  },
  {
    category: "Packaged Staples",
    brand: "India Gate",
    name: "Classic Basmati Rice",
    defaultGstRatePct: "5",
    variants: [v("1 kg", "kg", 135), v("5 kg", "kg", 620)],
  },
  {
    category: "Packaged Staples",
    brand: "Daawat",
    name: "Rozana Gold Basmati Rice",
    defaultGstRatePct: "5",
    variants: [v("1 kg", "kg", 105), v("5 kg", "kg", 495)],
  },
  {
    category: "Packaged Staples",
    brand: "Tata Sampann",
    name: "Unpolished Toor Dal",
    defaultGstRatePct: "5",
    variants: [v("500 g", "g", 115), v("1 kg", "kg", 220)],
  },
  {
    category: "Packaged Staples",
    brand: "Tata Sampann",
    name: "Unpolished Moong Dal",
    defaultGstRatePct: "5",
    variants: [v("500 g", "g", 95), v("1 kg", "kg", 180)],
  },
  {
    category: "Packaged Staples",
    brand: "Rajdhani",
    name: "Besan",
    defaultGstRatePct: "5",
    variants: [v("500 g", "g", 70), v("1 kg", "kg", 135)],
  },
  {
    category: "Packaged Staples",
    brand: "Madhur",
    name: "Pure & Hygienic Sugar",
    defaultGstRatePct: "5",
    variants: [v("1 kg", "kg", 60), v("5 kg", "kg", 285)],
  },

  // Cooking Oils & Ghee (6)
  {
    category: "Cooking Oils & Ghee",
    brand: "Fortune",
    name: "Sunlite Refined Sunflower Oil",
    defaultGstRatePct: "5",
    variants: [v("500 ml", "ml", 75), v("1 L", "L", 145), v("5 L", "L", 720)],
  },
  {
    category: "Cooking Oils & Ghee",
    brand: "Fortune",
    name: "Kachi Ghani Mustard Oil",
    defaultGstRatePct: "5",
    variants: [v("500 ml", "ml", 90), v("1 L", "L", 175), v("2 L", "L", 345)],
  },
  {
    category: "Cooking Oils & Ghee",
    brand: "Saffola",
    name: "Gold Blended Oil",
    defaultGstRatePct: "5",
    variants: [v("1 L", "L", 195), v("2 L", "L", 380), v("5 L", "L", 930)],
  },
  {
    category: "Cooking Oils & Ghee",
    brand: "Gemini",
    name: "Refined Sunflower Oil",
    defaultGstRatePct: "5",
    variants: [v("1 L", "L", 140), v("5 L", "L", 700)],
  },
  {
    category: "Cooking Oils & Ghee",
    brand: "Amul",
    name: "Pure Cow Ghee",
    defaultGstRatePct: "5",
    variants: [v("200 ml", "ml", 145), v("500 ml", "ml", 330), v("1 L", "L", 640)],
  },
  {
    category: "Cooking Oils & Ghee",
    brand: "Gowardhan",
    name: "Pure Cow Ghee",
    defaultGstRatePct: "5",
    variants: [v("200 ml", "ml", 155), v("500 ml", "ml", 360), v("1 L", "L", 700)],
  },

  // Spices & Sauces (8)
  {
    category: "Spices & Sauces",
    brand: "Everest",
    name: "Turmeric Powder",
    defaultGstRatePct: "5",
    variants: [v("100 g", "g", 40), v("200 g", "g", 76), v("500 g", "g", 180)],
  },
  {
    category: "Spices & Sauces",
    brand: "Everest",
    name: "Red Chilli Powder",
    defaultGstRatePct: "5",
    variants: [v("100 g", "g", 55), v("200 g", "g", 105), v("500 g", "g", 250)],
  },
  {
    category: "Spices & Sauces",
    brand: "Everest",
    name: "Garam Masala",
    defaultGstRatePct: "5",
    variants: [v("50 g", "g", 55), v("100 g", "g", 105)],
  },
  {
    category: "Spices & Sauces",
    brand: "MDH",
    name: "Deggi Mirch",
    defaultGstRatePct: "5",
    variants: [v("100 g", "g", 92), v("200 g", "g", 180)],
  },
  {
    category: "Spices & Sauces",
    brand: "Kissan",
    name: "Fresh Tomato Ketchup",
    defaultGstRatePct: "5",
    variants: [v("90 g", "g", 15), v("200 g", "g", 50), v("500 g", "g", 105), v("950 g", "g", 175)],
  },
  {
    category: "Spices & Sauces",
    brand: "Maggi",
    name: "Hot & Sweet Tomato Chilli Sauce",
    defaultGstRatePct: "5",
    variants: [v("200 g", "g", 65), v("500 g", "g", 145), v("1 kg", "kg", 240)],
  },
  {
    category: "Spices & Sauces",
    brand: "Veeba",
    name: "Veg Mayonnaise",
    defaultGstRatePct: "5",
    variants: [v("100 g", "g", 35), v("250 g", "g", 80), v("500 g", "g", 145)],
  },
  {
    category: "Spices & Sauces",
    brand: "Dabur",
    name: "Honey",
    defaultGstRatePct: "5",
    variants: [v("100 g", "g", 65), v("250 g", "g", 145), v("500 g", "g", 265), v("1 kg", "kg", 495)],
  },

  // Tea, Coffee & Health Drinks (7)
  {
    category: "Tea, Coffee & Health Drinks",
    brand: "Tata Tea",
    name: "Gold",
    defaultGstRatePct: "5",
    variants: [v("100 g", "g", 65), v("250 g", "g", 165), v("500 g", "g", 325), v("1 kg", "kg", 630)],
  },
  {
    category: "Tea, Coffee & Health Drinks",
    brand: "Tata Tea",
    name: "Agni",
    defaultGstRatePct: "5",
    variants: [v("250 g", "g", 80), v("500 g", "g", 155), v("1 kg", "kg", 300)],
  },
  {
    category: "Tea, Coffee & Health Drinks",
    brand: "Brooke Bond",
    name: "Red Label Tea",
    defaultGstRatePct: "5",
    variants: [v("100 g", "g", 50), v("250 g", "g", 135), v("500 g", "g", 265), v("1 kg", "kg", 520)],
  },
  {
    category: "Tea, Coffee & Health Drinks",
    brand: "Wagh Bakri",
    name: "Premium Leaf Tea",
    defaultGstRatePct: "5",
    variants: [v("250 g", "g", 140), v("500 g", "g", 275), v("1 kg", "kg", 540)],
  },
  {
    category: "Tea, Coffee & Health Drinks",
    brand: "Nescafé",
    name: "Classic Instant Coffee",
    defaultGstRatePct: "5",
    variants: [v("24 g", "g", 95), v("45 g", "g", 185), v("90 g", "g", 360), v("180 g", "g", 690)],
  },
  {
    category: "Tea, Coffee & Health Drinks",
    brand: "Bru",
    name: "Instant Coffee",
    defaultGstRatePct: "5",
    variants: [v("25 g", "g", 70), v("50 g", "g", 135), v("100 g", "g", 260)],
  },
  {
    category: "Tea, Coffee & Health Drinks",
    brand: "Cadbury",
    name: "Bournvita",
    defaultGstRatePct: "5",
    variants: [v("200 g", "g", 105), v("500 g", "g", 245), v("750 g", "g", 355), v("1 kg", "kg", 450)],
  },

  // Dairy & Beverages (8)
  {
    category: "Dairy & Beverages",
    brand: "Amul",
    name: "Taaza Toned Milk",
    defaultGstRatePct: "0",
    variants: [v("200 ml", "ml", 16), v("500 ml", "ml", 28), v("1 L", "L", 72)],
  },
  {
    category: "Dairy & Beverages",
    brand: "Amul",
    name: "Pasteurised Butter",
    defaultGstRatePct: "5",
    variants: [v("100 g", "g", 60), v("200 g", "g", 118), v("500 g", "g", 285)],
  },
  {
    category: "Dairy & Beverages",
    brand: "Amul",
    name: "Processed Cheese Cubes",
    defaultGstRatePct: "5",
    variants: [v("100 g", "g", 75), v("200 g", "g", 135), v("400 g", "g", 255)],
  },
  {
    category: "Dairy & Beverages",
    brand: "Mother Dairy",
    name: "Classic Curd",
    defaultGstRatePct: "5",
    variants: [v("200 g", "g", 25), v("400 g", "g", 45), v("1 kg", "kg", 100)],
  },
  {
    category: "Dairy & Beverages",
    brand: "Coca-Cola",
    name: "Soft Drink",
    defaultGstRatePct: "40",
    variants: [v("250 ml", "ml", 20), v("750 ml", "ml", 45), v("1.25 L", "L", 70), v("2.25 L", "L", 105)],
  },
  {
    category: "Dairy & Beverages",
    brand: "Thums Up",
    name: "Soft Drink",
    defaultGstRatePct: "40",
    variants: [v("250 ml", "ml", 20), v("750 ml", "ml", 45), v("1.25 L", "L", 70), v("2.25 L", "L", 105)],
  },
  {
    category: "Dairy & Beverages",
    brand: "Bisleri",
    name: "Packaged Drinking Water",
    defaultGstRatePct: "5",
    variants: [v("500 ml", "ml", 10), v("1 L", "L", 20), v("2 L", "L", 30), v("5 L", "L", 70)],
  },
  {
    category: "Dairy & Beverages",
    brand: "Frooti",
    name: "Mango Drink",
    defaultGstRatePct: "18",
    variants: [v("150 ml", "ml", 10), v("600 ml", "ml", 40), v("1.2 L", "L", 75)],
  },

  // Snacks & Chocolates (6)
  {
    category: "Snacks & Chocolates",
    brand: "Lay's",
    name: "Classic Salted Chips",
    defaultGstRatePct: "5",
    variants: [v("26 g", "g", 10), v("50 g", "g", 20), v("90 g", "g", 35)],
  },
  {
    category: "Snacks & Chocolates",
    brand: "Kurkure",
    name: "Masala Munch",
    defaultGstRatePct: "5",
    variants: [v("45 g", "g", 10), v("82 g", "g", 20)],
  },
  {
    category: "Snacks & Chocolates",
    brand: "Haldiram's",
    name: "Aloo Bhujia",
    defaultGstRatePct: "5",
    variants: [v("150 g", "g", 45), v("400 g", "g", 110), v("1 kg", "kg", 265)],
  },
  {
    category: "Snacks & Chocolates",
    brand: "Haldiram's",
    name: "Moong Dal",
    defaultGstRatePct: "5",
    variants: [v("150 g", "g", 50), v("400 g", "g", 120)],
  },
  {
    category: "Snacks & Chocolates",
    brand: "Cadbury",
    name: "Dairy Milk",
    defaultGstRatePct: "5",
    variants: [v("13.2 g", "g", 10), v("24 g", "g", 20), v("52 g", "g", 45), v("112 g", "g", 95)],
  },
  {
    category: "Snacks & Chocolates",
    brand: "Cadbury",
    name: "5 Star",
    defaultGstRatePct: "5",
    variants: [v("19.5 g", "g", 10), v("40 g", "g", 20)],
  },

  // Personal Care (8)
  {
    category: "Personal Care",
    brand: "Colgate",
    name: "Strong Teeth Toothpaste",
    defaultGstRatePct: "5",
    variants: [v("50 g", "g", 30), v("100 g", "g", 65), v("200 g", "g", 125), v("500 g", "g", 285)],
  },
  {
    category: "Personal Care",
    brand: "Sensodyne",
    name: "Fresh Mint Toothpaste",
    defaultGstRatePct: "5",
    variants: [v("40 g", "g", 65), v("75 g", "g", 125), v("150 g", "g", 235)],
  },
  {
    category: "Personal Care",
    brand: "Lifebuoy",
    name: "Total 10 Soap",
    defaultGstRatePct: "5",
    variants: [v("56 g", "g", 10), v("100 g", "g", 28), v("125 g", "g", 36)],
  },
  {
    category: "Personal Care",
    brand: "Dove",
    name: "Cream Beauty Bar",
    defaultGstRatePct: "5",
    variants: [v("50 g", "g", 30), v("100 g", "g", 62), v("125 g", "g", 78)],
  },
  {
    category: "Personal Care",
    brand: "Dettol",
    name: "Original Soap",
    defaultGstRatePct: "5",
    variants: [v("75 g", "g", 35), v("125 g", "g", 58)],
  },
  {
    category: "Personal Care",
    brand: "Head & Shoulders",
    name: "Cool Menthol Shampoo",
    defaultGstRatePct: "5",
    variants: [v("80 ml", "ml", 95), v("180 ml", "ml", 215), v("340 ml", "ml", 385), v("650 ml", "ml", 690)],
  },
  {
    category: "Personal Care",
    brand: "Parachute",
    name: "Pure Coconut Hair Oil",
    defaultGstRatePct: "5",
    variants: [v("100 ml", "ml", 45), v("200 ml", "ml", 90), v("500 ml", "ml", 220)],
  },
  {
    category: "Personal Care",
    brand: "Vaseline",
    name: "Petroleum Jelly",
    defaultGstRatePct: "5",
    variants: [v("21 g", "g", 20), v("42 g", "g", 42), v("85 g", "g", 80)],
  },

  // Home Care & Cleaning (7)
  {
    category: "Home Care & Cleaning",
    brand: "Surf Excel",
    name: "Easy Wash Detergent Powder",
    defaultGstRatePct: "18",
    variants: [v("500 g", "g", 75), v("1 kg", "kg", 145), v("2 kg", "kg", 280), v("4 kg", "kg", 535)],
  },
  {
    category: "Home Care & Cleaning",
    brand: "Tide",
    name: "Plus Detergent Powder",
    defaultGstRatePct: "18",
    variants: [v("500 g", "g", 65), v("1 kg", "kg", 125), v("2 kg", "kg", 240)],
  },
  {
    category: "Home Care & Cleaning",
    brand: "Ariel",
    name: "Matic Liquid Detergent",
    defaultGstRatePct: "18",
    variants: [v("500 ml", "ml", 120), v("1 L", "L", 230), v("2 L", "L", 440)],
  },
  {
    category: "Home Care & Cleaning",
    brand: "Vim",
    name: "Lemon Dishwash Bar",
    defaultGstRatePct: "18",
    variants: [v("130 g", "g", 10), v("200 g", "g", 20), v("300 g", "g", 30)],
  },
  {
    category: "Home Care & Cleaning",
    brand: "Vim",
    name: "Lemon Dishwash Liquid",
    defaultGstRatePct: "18",
    variants: [v("250 ml", "ml", 65), v("500 ml", "ml", 115), v("750 ml", "ml", 165)],
  },
  {
    category: "Home Care & Cleaning",
    brand: "Harpic",
    name: "Power Plus Toilet Cleaner",
    defaultGstRatePct: "18",
    variants: [v("200 ml", "ml", 45), v("500 ml", "ml", 105), v("1 L", "L", 205)],
  },
  {
    category: "Home Care & Cleaning",
    brand: "Lizol",
    name: "Citrus Surface Cleaner",
    defaultGstRatePct: "18",
    variants: [v("200 ml", "ml", 45), v("500 ml", "ml", 110), v("975 ml", "ml", 215), v("2 L", "L", 410)],
  },

  // Household & Stationery (4)
  {
    category: "Household & Stationery",
    brand: "Duracell",
    name: "Ultra Alkaline AA Battery",
    defaultGstRatePct: "18",
    variants: [v("2 pack", "pack", 105), v("4 pack", "pack", 195)],
  },
  {
    category: "Household & Stationery",
    brand: "Eveready",
    name: "Red Zinc AA Battery",
    defaultGstRatePct: "18",
    variants: [v("4 pack", "pack", 72), v("10 pack", "pack", 175)],
  },
  {
    category: "Household & Stationery",
    brand: "Goodknight",
    name: "Gold Flash Liquid Refill",
    defaultGstRatePct: "18",
    variants: [v("45 ml", "ml", 85), v("90 ml", "ml", 165)],
  },
  {
    category: "Household & Stationery",
    brand: "Classmate",
    name: "Single Line Notebook",
    defaultGstRatePct: "0",
    variants: [v("172 pages", "pcs", 60), v("240 pages", "pcs", 80)],
  },
];

// 16 loose staple presets (isLoosePreset: true, brand: "Loose", no variants/barcodes).
export const LOOSE_PRESETS: LoosePresetSeed[] = [
  { name: "Toor Dal (Arhar)", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Moong Dal (Yellow)", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Chana Dal", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Masoor Dal (Red)", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Urad Dal (White)", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Basmati Rice (Loose)", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Kolam / Sona Masoori Rice", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Wheat (Gehu)", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Sugar (Loose)", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Poha (Thick / Medium)", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Sooji / Rava", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Besan (Loose)", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Maida", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Peanuts / Groundnut", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Jaggery (Gud)", category: "Loose Staples", defaultUnit: "kg", defaultGstRatePct: "0" },
  { name: "Loose Cooking Oil", category: "Loose Staples", defaultUnit: "L", defaultGstRatePct: "5" },
];
