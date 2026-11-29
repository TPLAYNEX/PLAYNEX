/**
 * Países donde un club puede darse de alta, con su moneda y zona horaria por
 * defecto. Ampliar esta lista es todo lo que hace falta para abrir un país
 * (más adelante, también impuestos y facturación).
 */
export const COUNTRIES = [
  { code: "ES", currency: "EUR", timeZone: "Europe/Madrid" },
  { code: "PT", currency: "EUR", timeZone: "Europe/Lisbon" },
  { code: "FR", currency: "EUR", timeZone: "Europe/Paris" },
  { code: "IT", currency: "EUR", timeZone: "Europe/Rome" },
  { code: "DE", currency: "EUR", timeZone: "Europe/Berlin" },
  { code: "NL", currency: "EUR", timeZone: "Europe/Amsterdam" },
  { code: "BE", currency: "EUR", timeZone: "Europe/Brussels" },
  { code: "AT", currency: "EUR", timeZone: "Europe/Vienna" },
  { code: "IE", currency: "EUR", timeZone: "Europe/Dublin" },
  { code: "FI", currency: "EUR", timeZone: "Europe/Helsinki" },
  { code: "GB", currency: "GBP", timeZone: "Europe/London" },
  { code: "SE", currency: "SEK", timeZone: "Europe/Stockholm" },
  { code: "DK", currency: "DKK", timeZone: "Europe/Copenhagen" },
  { code: "CH", currency: "CHF", timeZone: "Europe/Zurich" },
  { code: "AE", currency: "AED", timeZone: "Asia/Dubai" },
  { code: "QA", currency: "QAR", timeZone: "Asia/Qatar" },
  { code: "MX", currency: "MXN", timeZone: "America/Mexico_City" },
  { code: "AR", currency: "ARS", timeZone: "America/Argentina/Buenos_Aires" },
  { code: "CL", currency: "CLP", timeZone: "America/Santiago" },
  { code: "UY", currency: "UYU", timeZone: "America/Montevideo" },
  { code: "PY", currency: "PYG", timeZone: "America/Asuncion" },
  { code: "US", currency: "USD", timeZone: "America/New_York" },
] as const;

export type Country = (typeof COUNTRIES)[number];
export type CountryCode = Country["code"];

export const COUNTRY_CODES = COUNTRIES.map((c) => c.code) as unknown as readonly [
  CountryCode,
  ...CountryCode[],
];

export function getCountry(code: string): Country | undefined {
  return COUNTRIES.find((c) => c.code === code);
}
