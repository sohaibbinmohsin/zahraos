import { describe, it, expect } from "vitest";
import {
  CARD_CITY_NAME_LIMIT,
  MULTIPLE_CITIES_LABEL,
  cardCityLabel,
  driveCityDetailLabel,
  joinDriveCities,
  parseDriveCities,
} from "./driveCities";

describe("drive cities", () => {
  it("splits a stored list and ignores a venue packed into the same string", () => {
    expect(parseDriveCities("Lahore, Karachi, Islamabad")).toEqual([
      "Lahore",
      "Karachi",
      "Islamabad",
    ]);
    expect(parseDriveCities("Lahore, Karachi · Al-Hamra Hall")).toEqual(["Lahore", "Karachi"]);
    expect(parseDriveCities("  Lahore ")).toEqual(["Lahore"]);
    expect(parseDriveCities("")).toEqual([]);
  });

  it("names up to two cities on a card and uses a tag from the third", () => {
    expect(CARD_CITY_NAME_LIMIT).toBe(2);
    expect(cardCityLabel(["Lahore"])).toBe("Lahore");
    expect(cardCityLabel(["Lahore", "Karachi"])).toBe("Lahore, Karachi");
    expect(cardCityLabel(["Lahore", "Karachi", "Islamabad"])).toBe(MULTIPLE_CITIES_LABEL);
    expect(cardCityLabel([])).toBeNull();
  });

  it("keeps every city for the detail card and pluralises the label", () => {
    const cities = ["Lahore", "Karachi", "Islamabad", "Rawalpindi"];
    expect(joinDriveCities(cities)).toBe("Lahore, Karachi, Islamabad, Rawalpindi");
    expect(driveCityDetailLabel(1)).toBe("City");
    expect(driveCityDetailLabel(cities.length)).toBe("Cities");
  });
});