import { describe, expect, it } from "vitest";
import { SHIPPING_CONFIG } from "./config.js";
import { calculateRates, type RateRequest } from "./rates.js";

function request(
  country: string,
  items: RateRequest["items"],
  extra: { province?: string; postal_code?: string } = {},
): RateRequest {
  return { destination: { country, ...extra }, items, currency: "EUR" };
}

/** n pieces of a 500 g item */
const pieces = (n: number) => [{ grams: 500, quantity: n }];

function price(req: RateRequest): string {
  return calculateRates(req).rates[0].total_price;
}

describe("Spain mainland — €1/kg (unchanged)", () => {
  it("2 kg → €2.00", () => {
    const { rates, diagnostics } = calculateRates(
      request("ES", [{ grams: 1000, quantity: 2 }], { province: "M" }),
    );
    expect(rates[0].total_price).toBe("200");
    expect(rates[0].currency).toBe("EUR");
    expect(rates[0].description).toBe("Calculated by weight");
    expect(diagnostics.zone).toBe("Spain");
  });

  it("1.3 kg → €1.30 (true per-kg, not bracket-rounded)", () => {
    expect(price(request("ES", [{ grams: 1300, quantity: 1 }], { province: "B" }))).toBe("130");
  });

  it("no province and a mainland postal code → mainland", () => {
    const { diagnostics } = calculateRates(
      request("ES", [{ grams: 1000, quantity: 1 }], { postal_code: "28947" }),
    );
    expect(diagnostics.zone).toBe("Spain");
    expect(diagnostics.priceCents).toBe(100);
  });

  it("sums weight across line items and quantities", () => {
    const { diagnostics } = calculateRates(
      request("ES", [
        { grams: 250, quantity: 2 },
        { grams: 1500, quantity: 1 },
      ]),
    );
    expect(diagnostics.totalKg).toBeCloseTo(2.0);
    expect(diagnostics.pieces).toBe(3);
    expect(diagnostics.priceCents).toBe(200);
  });

  it("zero total weight returns the minimum charge and a warning", () => {
    const { rates, diagnostics } = calculateRates(request("ES", [{ grams: 0, quantity: 3 }]));
    expect(rates[0].total_price).toBe("0");
    expect(diagnostics.warnings.length).toBeGreaterThan(0);
  });
});

describe("Spain islands (Canary, Balearic, Ceuta, Melilla) — €10/piece", () => {
  it.each(["GC", "TF", "PM", "CE", "ML"])("province %s, 3 pieces → €30.00", (province) => {
    const { rates, diagnostics } = calculateRates(request("ES", pieces(3), { province }));
    expect(rates[0].total_price).toBe("3000");
    expect(rates[0].description).toBe("Calculated per piece");
    expect(diagnostics.zone).toBe("Spain islands");
  });

  it("weight is ignored: 2 pieces of 5 kg → €20.00", () => {
    expect(price(request("ES", [{ grams: 5000, quantity: 2 }], { province: "GC" }))).toBe("2000");
  });

  it("lowercase province code still matches", () => {
    expect(price(request("es", pieces(1), { province: "gc" }))).toBe("1000");
  });

  it.each([
    ["35001", "Las Palmas"],
    ["38001", "Santa Cruz de Tenerife"],
    ["07001", "Balearic Islands"],
    ["51001", "Ceuta"],
    ["52001", "Melilla"],
  ])("no province, postal code %s (%s) → islands", (postal_code) => {
    const { diagnostics } = calculateRates(request("ES", pieces(2), { postal_code }));
    expect(diagnostics.zone).toBe("Spain islands");
    expect(diagnostics.priceCents).toBe(2000);
  });

  it("a mainland province code wins over an island-looking postal code", () => {
    const { diagnostics } = calculateRates(
      request("ES", [{ grams: 1000, quantity: 1 }], { province: "M", postal_code: "35001" }),
    );
    expect(diagnostics.zone).toBe("Spain");
  });
});

describe("Europe (Spain and UK excluded) — €4/piece", () => {
  it.each(["DE", "FR", "IT", "PT", "NL", "FI", "CH", "NO", "AD", "GI"])(
    "%s, 3 pieces → €12.00",
    (country) => {
      const { rates, diagnostics } = calculateRates(request(country, pieces(3)));
      expect(rates[0].total_price).toBe("1200");
      expect(diagnostics.zone).toBe("Europe");
    },
  );

  it("weight is ignored: 1 piece of 10 kg → €4.00", () => {
    expect(price(request("DE", [{ grams: 10000, quantity: 1 }]))).toBe("400");
  });
});

describe("UK — €6/piece", () => {
  it("12 pieces → €72.00 (the example from the brief)", () => {
    const { rates, diagnostics } = calculateRates(request("GB", pieces(12)));
    expect(rates[0].total_price).toBe("7200");
    expect(diagnostics.zone).toBe("UK");
  });

  it.each(["JE", "GG", "IM"])("%s counts as UK", (country) => {
    expect(price(request(country, pieces(1)))).toBe("600");
  });
});

describe("Middle East — €10/piece", () => {
  it.each(["AE", "SA", "QA", "KW", "BH", "OM", "IL", "JO", "LB"])("%s, 2 pieces → €20.00", (country) => {
    const { rates, diagnostics } = calculateRates(request(country, pieces(2)));
    expect(rates[0].total_price).toBe("2000");
    expect(diagnostics.zone).toBe("Middle East");
  });
});

describe("USA — €10/piece", () => {
  it("4 pieces → €40.00", () => {
    const { rates, diagnostics } = calculateRates(request("US", pieces(4)));
    expect(rates[0].total_price).toBe("4000");
    expect(diagnostics.zone).toBe("USA");
  });
});

describe("Rest of the world — €4/kg (unchanged)", () => {
  it.each(["CA", "AU", "JP", "IN", "BR", "TR", "EG"])("%s, 1.3 kg → €5.20", (country) => {
    const { rates, diagnostics } = calculateRates(request(country, [{ grams: 1300, quantity: 1 }]));
    expect(rates[0].total_price).toBe("520");
    expect(rates[0].description).toBe("Calculated by weight");
    expect(diagnostics.zone).toBe("default");
  });

  it("missing destination country falls back to the default rate with a warning", () => {
    const { rates, diagnostics } = calculateRates({ items: [{ grams: 1000, quantity: 1 }] });
    expect(rates[0].total_price).toBe("400");
    expect(diagnostics.warnings.length).toBeGreaterThan(0);
  });
});

describe("pieces and shipping", () => {
  it("items that do not require shipping are not counted (pieces or weight)", () => {
    const items = [
      { grams: 500, quantity: 2, requires_shipping: true },
      { grams: 9000, quantity: 5, requires_shipping: false },
    ];
    expect(price(request("GB", items))).toBe("1200"); // 2 pieces × €6
    expect(price(request("ES", items))).toBe("100"); // 1 kg × €1
  });

  it("an empty cart on a per-piece zone charges the minimum with a warning", () => {
    const { rates, diagnostics } = calculateRates(request("DE", []));
    expect(rates[0].total_price).toBe("0");
    expect(diagnostics.warnings.length).toBeGreaterThan(0);
  });
});

describe("config guards", () => {
  it("the rate title stays 'B2B Weight Shipping' everywhere (the delivery function depends on it)", () => {
    for (const country of ["ES", "GB", "DE", "AE", "US", "CA"]) {
      expect(calculateRates(request(country, pieces(1))).rates[0].service_name).toBe(
        "B2B Weight Shipping",
      );
    }
  });

  it("the island zone comes before mainland Spain", () => {
    const names = SHIPPING_CONFIG.zones.map((z) => z.name);
    expect(names.indexOf("Spain islands")).toBeLessThan(names.indexOf("Spain"));
  });

  it("no country is in two whole-country zones", () => {
    const seen = new Map<string, string>();
    for (const zone of SHIPPING_CONFIG.zones.filter((z) => !z.provinces)) {
      for (const c of zone.countries) {
        expect(seen.get(c), `${c} is in ${seen.get(c)} and ${zone.name}`).toBeUndefined();
        seen.set(c, zone.name);
      }
    }
    expect(seen.has("ES")).toBe(true);
    expect(seen.has("TR")).toBe(false);
    expect(seen.has("EG")).toBe(false);
  });
});
