// Where the service is set up (its jurisdiction) and where its clients are (their region). The installation is
// either Georgian or American: that decides the seller's country, the law of the terms, the base currency and
// how money reaches the seller by default. Clients come from exactly three regions: the USA, the European Union
// and Georgia.

export const INSTALLS = {
  GE: { country: "GE", currency: "GEL", law: { en: "the law of Georgia", ru: "право Грузии", ka: "საქართველოს კანონმდებლობა" }, vatRate: 18 },
  US: { country: "US", currency: "USD", law: { en: "the law of the State of Delaware, USA", ru: "право штата Делавэр, США", ka: "აშშ-ის დელავერის შტატის კანონმდებლობა" }, vatRate: 0 },
};

/** Members of the European Union (ISO 3166-1 alpha-2). */
export const EU_COUNTRIES = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];

export const REGIONS = {
  US: { currency: "USD", cell: "eu", countries: ["US"] },
  EU: { currency: "EUR", cell: "eu", countries: EU_COUNTRIES },
  GE: { currency: "GEL", cell: "eu", countries: ["GE"] },
};

/** The region of a country code, or null when the service does not sell there. */
export function regionOf(country) {
  const c = String(country ?? "").toUpperCase();
  for (const [r, v] of Object.entries(REGIONS)) if (v.countries.includes(c)) return r;
  return null;
}

export const PROVIDERS = ["paddle", "bog", "paypal", "transfer", "stripe"];
/** Providers that bill as the seller of record: they add and pay the taxes of the buyer's country themselves. */
export const MERCHANT_OF_RECORD = new Set(["paddle"]);
/** Providers that can charge a saved card without the client: renewals go through by themselves. */
export const AUTO_CHARGE = new Set(["bog"]);

/**
 * How a client of a region pays, in the order offered, by the jurisdiction of the installation. This is how
 * money reaches the seller by default: a Georgian installation takes cards of Georgian clients through Bank of
 * Georgia; an American one cannot hold a Georgian acquiring contract and sends them to PayPal or a transfer.
 */
export const ROUTES = {
  GE: { GE: ["bog", "transfer", "paypal"], EU: ["paddle", "transfer", "paypal"], US: ["paddle", "paypal", "transfer"] },
  US: { GE: ["paypal", "transfer"], EU: ["paddle", "transfer", "paypal"], US: ["paddle", "stripe", "paypal", "transfer"] },
};

/**
 * Providers a buyer may use: the route of the installation, those turned on, and the rules of taxes.
 *   buyer: { region, kind: "person" | "company", vatId }
 * A private person in the EU pays only through a seller of record: EU VAT on digital services to consumers is
 * due in the buyer's country, and only Paddle collects it for us.
 */
export function providersFor(install, buyer, enabled) {
  const route = ROUTES[install]?.[buyer.region] ?? [];
  return route.filter((p) => enabled.has(p)).filter((p) => {
    if (buyer.region === "EU" && buyer.kind !== "company" && !MERCHANT_OF_RECORD.has(p)) return false;
    return true;
  });
}

/**
 * Tax of an invoice the seller issues itself (not through a seller of record).
 *   seller: { country, vat: true when registered for VAT }
 * Returns { rate, note, export } — rate in percent; export when the buyer is outside the seller's country.
 */
export function taxOf(install, seller, buyer, provider) {
  const exp = buyer.region !== INSTALLS[install].country;
  if (MERCHANT_OF_RECORD.has(provider)) return { rate: 0, note: "tax.mor", export: exp };
  if (!exp) {
    if (install === "GE" && seller.vat) return { rate: INSTALLS.GE.vatRate, note: "tax.vat", export: false };
    return { rate: 0, note: install === "US" ? "tax.salesNone" : "tax.noVat", export: false };
  }
  if (buyer.region === "EU" && buyer.kind === "company" && buyer.vatId) return { rate: 0, note: "tax.reverse", export: true };
  return { rate: 0, note: "tax.export", export: true };
}

/** Totals of invoice lines with a tax rate, in minor units. */
export function totals(lines, rate) {
  const subtotal = lines.reduce((a, l) => a + Math.round(l.amount * (l.qty ?? 1)), 0);
  const tax = Math.round(subtotal * rate / 100);
  return { subtotal, tax, total: subtotal + tax };
}
