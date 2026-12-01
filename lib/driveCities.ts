/**
 * How many city names still fit on a drive card.
 *
 * Volunteer cards are at least 300px wide. After padding and the pin icon,
 * the location line has about 240px at 0.82rem — enough for two city names,
 * or a short venue plus those two names. A third name overflows that line,
 * so the card says "Multiple cities" and the drive page lists them all.
 */
export const CARD_CITY_NAME_LIMIT = 2;

export const MULTIPLE_CITIES_LABEL = "Multiple cities";

/** Split a stored city value. Venue after " · " is ignored. */
export function parseDriveCities(raw: string | null | undefined): string[] {
  if (!raw?.trim()) return [];
  const cityPart = raw.split(" · ")[0] ?? "";
  const seen = new Set<string>();
  const cities: string[] = [];
  for (const part of cityPart.split(",")) {
    const city = part.trim();
    const key = city.toLowerCase();
    if (!city || seen.has(key)) continue;
    seen.add(key);
    cities.push(city);
  }
  return cities;
}

export function joinDriveCities(cities: string[]): string {
  return cities.join(", ");
}

/** Card text. Null when the drive has no city. */
export function cardCityLabel(cities: string[]): string | null {
  if (cities.length === 0) return null;
  if (cities.length <= CARD_CITY_NAME_LIMIT) return joinDriveCities(cities);
  return MULTIPLE_CITIES_LABEL;
}

export function driveCityDetailLabel(count: number): "City" | "Cities" {
  return count > 1 ? "Cities" : "City";
}
