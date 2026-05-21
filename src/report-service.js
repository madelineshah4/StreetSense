import { buildOverpassQuery, buildWalkabilityReport } from "./report-core.js";

const APP_USER_AGENT = "StreetSenseOnFoot/0.1 (walkability research app)";
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

export async function fetchWalkabilityReportFromSources(address, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const location = await geocodeAddress(address, fetchImpl);
  const overpassData = await fetchOverpassData(location, fetchImpl);

  return buildWalkabilityReport({
    address,
    location,
    overpassData,
    meta: {
      source: "live",
      generatedAt: new Date().toISOString(),
    },
  });
}

async function geocodeAddress(address, fetchImpl) {
  const params = new URLSearchParams({
    q: address,
    format: "jsonv2",
    addressdetails: "1",
    limit: "1",
  });
  const response = await fetchImpl(`https://nominatim.openstreetmap.org/search?${params}`, {
    headers: {
      "Accept-Language": "en",
      "User-Agent": APP_USER_AGENT,
    },
  });

  if (!response.ok) {
    throw new Error("Nominatim could not geocode that address right now.");
  }

  const results = await response.json();

  if (!results.length) {
    throw new Error("No matching address was found. Try adding a city and state.");
  }

  const [result] = results;

  return {
    lat: Number(result.lat),
    lon: Number(result.lon),
    label: result.display_name,
  };
}

async function fetchOverpassData(location, fetchImpl) {
  const body = new URLSearchParams({ data: buildOverpassQuery(location) });
  let lastError = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        body,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          "User-Agent": APP_USER_AGENT,
        },
      });

      if (response.ok) {
        return response.json();
      }

      lastError = new Error(`Overpass returned ${response.status}.`);
    } catch (error) {
      lastError = error;
    }
  }

  throw new Error(lastError?.message || "OpenStreetMap data is temporarily unavailable. Please try again in a minute.");
}
