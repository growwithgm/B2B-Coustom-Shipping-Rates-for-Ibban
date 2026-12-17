// Pure rate calculation — no I/O, fully unit-tested.

import { SHIPPING_CONFIG, type Pricing, type ShippingZone } from "./config.js";

/** Shape of an item inside Shopify's CarrierService rate request. */
export interface RateRequestItem {
  name?: string | null;
  sku?: string | null;
  quantity?: number | null;
  grams?: number | null;
  requires_shipping?: boolean | null;
}

/** The `rate` object Shopify POSTs to the callback. Only fields we use. */
export interface RateRequest {
  origin?: { country?: string | null } | null;
  destination?: {
    country?: string | null;
    /** Shopify province code, e.g. "GC" (Las Palmas), "PM" (Balearic Islands) */
    province?: string | null;
    postal_code?: string | null;
  } | null;
  items?: RateRequestItem[] | null;
  currency?: string | null;
}

/** One entry of the CarrierService JSON response. total_price is integer cents as a string. */
export interface CarrierRate {
  service_name: string;
  service_code: string;
  total_price: string;
  currency: string;
  description: string;
}

export interface RateResult {
  rates: CarrierRate[];
  diagnostics: {
    country: string;
    province: string;
    zone: string;
    pricing: Pricing;
    pieces: number;
    totalKg: number;
    priceCents: number;
    warnings: string[];
  };
}

function matchesZone(
  zone: ShippingZone,
  country: string,
  province: string,
  postalCode: string,
): boolean {
  if (!zone.countries.includes(country)) return false;
  if (!zone.provinces) return true; // whole country
  if (province) return zone.provinces.includes(province);
  // No province in the request: fall back to postal-code prefixes, if any.
  return Boolean(
    postalCode && zone.postalPrefixes?.some((prefix) => postalCode.startsWith(prefix)),
  );
}

export function calculateRates(rate: RateRequest): RateResult {
  const warnings: string[] = [];

  const shippable = (rate.items ?? []).filter((item) => item.requires_shipping !== false);
  const pieces = shippable.reduce((sum, item) => sum + Math.max(0, item.quantity ?? 0), 0);
  const totalGrams = shippable.reduce(
    (sum, item) => sum + Math.max(0, item.grams ?? 0) * Math.max(0, item.quantity ?? 0),
    0,
  );
  const totalKg = totalGrams / 1000;

  const country = (rate.destination?.country ?? "").trim().toUpperCase();
  const province = (rate.destination?.province ?? "").trim().toUpperCase();
  const postalCode = (rate.destination?.postal_code ?? "").replace(/\s+/g, "");
  if (!country) {
    warnings.push("Missing destination country — using the default rate.");
  }

  const zone = SHIPPING_CONFIG.zones.find((z) => matchesZone(z, country, province, postalCode));
  if (zone?.provinces && !province) {
    warnings.push(`No province in the request — matched "${zone.name}" by postal code ${postalCode}.`);
  }
  const pricing = zone ? zone.pricing : SHIPPING_CONFIG.defaultPricing;

  // Integer math in cents avoids floating-point drift.
  const rateCents = Math.round(pricing.eur * 100);
  const minimumCents = Math.round(SHIPPING_CONFIG.minimumCharge * 100);
  let priceCents: number;

  if (pricing.type === "perPiece") {
    priceCents = rateCents * pieces;
    if (pieces === 0) {
      warnings.push("No shippable pieces in the cart. Charging the minimum.");
    }
  } else {
    // € per kg × grams ÷ 1000
    priceCents = Math.round((rateCents * totalGrams) / 1000);
    if (totalGrams === 0) {
      warnings.push(
        "Total cart weight is 0 g — products are probably missing weights. Charging the minimum.",
      );
    }
  }
  priceCents = Math.max(priceCents, minimumCents);

  return {
    rates: [
      {
        service_name: SHIPPING_CONFIG.rateServiceName,
        service_code: SHIPPING_CONFIG.rateServiceCode,
        total_price: String(priceCents),
        currency: SHIPPING_CONFIG.currency,
        description: SHIPPING_CONFIG.descriptions[pricing.type],
      },
    ],
    diagnostics: {
      country: country || "??",
      province: province || "-",
      zone: zone ? zone.name : "default",
      pricing,
      pieces,
      totalKg,
      priceCents,
      warnings,
    },
  };
}

/** One-line summary for the server log, e.g. "€10.00/piece". */
export function describePricing(pricing: Pricing): string {
  return `€${pricing.eur.toFixed(2)}/${pricing.type === "perPiece" ? "piece" : "kg"}`;
}
