// config.ts — single source of truth for the B2B shipping business rules.
//
// Each zone is priced either by weight (perKg) or by piece (perPiece):
//   perKg    → € per kg × total cart weight (grams of items that ship)
//   perPiece → € per piece × total quantity of items that ship
//              (weight is ignored)
//
// Zones are checked top to bottom and the FIRST match wins. A zone can also be
// limited to some provinces of a country (Shopify's destination.province code),
// which is how the Spanish islands are split off from mainland Spain — so the
// island zone must stay ABOVE the "Spain" zone. Any country not matched by a
// zone uses `defaultPricing`.
//
// IMPORTANT: `rateServiceName` is mirrored in the Delivery Customization
// Function at extensions/b2b-delivery-visibility/src/run.js (B2B_RATE_TITLE).
// The function tells B2B and DTC apart by this title. Do NOT change it unless
// you also change it there and redeploy the function (GitHub Actions →
// "Deploy Shopify function", which needs a valid SHOPIFY_SERVICE_ACCOUNT_TOKEN).
// Changing prices, zones or `description`s here needs no function deploy —
// pushing to GitHub redeploys the carrier service on Render.

export type Pricing =
  | { type: "perKg"; eur: number }
  | { type: "perPiece"; eur: number };

export interface ShippingZone {
  name: string;
  /** ISO 3166-1 alpha-2 country codes */
  countries: string[];
  /**
   * Optional: only match these Shopify province codes of those countries
   * (destination.province, e.g. "GC" = Las Palmas). Omit to match the whole
   * country.
   */
  provinces?: string[];
  /**
   * Optional fallback used ONLY when the rate request has no province code:
   * postal-code prefixes that identify the same area.
   */
  postalPrefixes?: string[];
  pricing: Pricing;
}

export interface ShippingConfig {
  currency: string;
  /** Title shown at checkout. Mirrored in the delivery function — see above. */
  rateServiceName: string;
  rateServiceCode: string;
  /** Line under the title at checkout, per pricing type (free to change). */
  descriptions: Record<Pricing["type"], string>;
  /** Name of the carrier service as registered in Shopify admin */
  carrierName: string;
  /** EUR; raise later if you want a price floor */
  minimumCharge: number;
  /** First match wins */
  zones: ShippingZone[];
  /** Pricing for every country NOT matched by a zone */
  defaultPricing: Pricing;
}

// EU member states except Spain, plus the rest of geographic Europe
// (decided Dec 2026: Andorra and Gibraltar count as Europe; Turkey does not).
const EUROPE = [
  // EU
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU",
  "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "SE",
  "AX", // Åland (Finland), its own country code in Shopify
  // Non-EU Europe
  "CH", "NO", "IS", "LI", "MC", "SM", "VA", "AD", "GI",
  "AL", "BA", "ME", "MK", "RS", "XK", "MD", "UA", "BY", "RU", "FO", "SJ",
];

const UK = ["GB", "JE", "GG", "IM"];

const MIDDLE_EAST = [
  "AE", "SA", "QA", "KW", "BH", "OM", // Gulf
  "IL", "JO", "LB", "PS", "IQ", "IR", "SY", "YE",
];

export const SHIPPING_CONFIG: ShippingConfig = {
  currency: "EUR",
  rateServiceName: "B2B Weight Shipping",
  rateServiceCode: "B2B_WEIGHT",
  descriptions: {
    perKg: "Calculated by weight",
    perPiece: "Calculated per piece",
  },
  carrierName: "ibBan B2B Shipping",
  minimumCharge: 0.0,
  zones: [
    {
      // Canary Islands (Las Palmas, Santa Cruz de Tenerife), Balearic Islands,
      // Ceuta and Melilla. Must stay above "Spain".
      name: "Spain islands",
      countries: ["ES"],
      provinces: ["GC", "TF", "PM", "CE", "ML"],
      postalPrefixes: ["35", "38", "07", "51", "52"],
      pricing: { type: "perPiece", eur: 10.0 },
    },
    { name: "Spain", countries: ["ES"], pricing: { type: "perKg", eur: 1.0 } },
    { name: "UK", countries: UK, pricing: { type: "perPiece", eur: 6.0 } },
    { name: "Europe", countries: EUROPE, pricing: { type: "perPiece", eur: 4.0 } },
    { name: "Middle East", countries: MIDDLE_EAST, pricing: { type: "perPiece", eur: 10.0 } },
    { name: "USA", countries: ["US"], pricing: { type: "perPiece", eur: 10.0 } },
  ],
  // Rest of the world (Canada, Australia, Asia, Africa, Latin America, Turkey,
  // Egypt, …): by weight, as before.
  defaultPricing: { type: "perKg", eur: 4.0 },
};
