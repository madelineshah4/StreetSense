export const SEARCH_RADIUS_METERS = 1200;

export const categoryDefinitions = [
  {
    key: "groceries",
    label: "Groceries",
    tone: "green",
    match: (tags) =>
      ["supermarket", "convenience", "greengrocer", "health_food"].includes(tags.shop),
  },
  {
    key: "thirdPlaces",
    label: "Cafes & Third Places",
    tone: "gold",
    match: (tags) =>
      ["cafe", "restaurant", "bar", "pub", "library", "community_centre"].includes(tags.amenity) ||
      ["park", "garden", "playground"].includes(tags.leisure),
  },
  {
    key: "transit",
    label: "Transit Access",
    tone: "blue",
    match: (tags) =>
      tags.amenity === "bicycle_rental" ||
      tags.rental === "bicycle" ||
      ["bus_stop", "station", "tram_stop", "halt"].includes(tags.highway) ||
      ["station", "stop_position", "platform"].includes(tags.public_transport) ||
      ["station", "subway_entrance", "tram_stop"].includes(tags.railway),
  },
];

export function normalizeAddress(address) {
  return address.trim().toLowerCase().replace(/[^\w\s.-]/g, "").replace(/\s+/g, " ");
}

export function buildOverpassQuery({ lat, lon }) {
  const radius = SEARCH_RADIUS_METERS;

  return `
    [out:json][timeout:25];
    (
      nwr(around:${radius},${lat},${lon})["shop"~"^(supermarket|convenience|greengrocer|health_food)$"];
      nwr(around:${radius},${lat},${lon})["amenity"~"^(cafe|restaurant|bar|pub|library|community_centre)$"];
      nwr(around:${radius},${lat},${lon})["leisure"~"^(park|garden|playground)$"];
      nwr(around:${radius},${lat},${lon})["public_transport"~"^(station|stop_position|platform)$"];
      nwr(around:${radius},${lat},${lon})["railway"~"^(station|subway_entrance|tram_stop)$"];
      nwr(around:${radius},${lat},${lon})["highway"~"^(bus_stop|station|tram_stop|halt)$"];
      nwr(around:${radius},${lat},${lon})["amenity"="bicycle_rental"];
      nwr(around:${radius},${lat},${lon})["rental"="bicycle"];
      relation(around:${radius},${lat},${lon})["route"~"^(bus|tram|subway|train|light_rail|rail)$"];
      way(around:${radius},${lat},${lon})["highway"~"^(footway|path|pedestrian|living_street|cycleway|residential|service|tertiary|secondary|primary|trunk|motorway)$"];
      node(around:${radius},${lat},${lon})["highway"="crossing"];
      node(around:${radius},${lat},${lon})["crossing"];
      node(around:${radius},${lat},${lon})["highway"="traffic_signals"];
    );
    out center tags;
  `;
}

export function buildWalkabilityReport({ address, location, overpassData, meta = {} }) {
  const elements = overpassData.elements ?? [];
  const places = collectPlaces(elements, location);
  const transit = summarizeTransit(elements, places);
  const environment = summarizeEnvironment(elements);
  const categories = categoryDefinitions.map((definition) =>
    summarizeCategory(definition, places.filter((place) => definition.match(place.tags)), {
      environment,
      transit,
    }),
  );
  const score = calculateOverallScore(categories, environment);

  return {
    address,
    location,
    score,
    meta,
    categories: [
      ...categories,
      {
        key: "walkingEnvironment",
        label: "Walking Environment",
        tone: "coral",
        score: environment.score,
        count: environment.walkingWays,
        nearest: null,
        summary: summarizeWalkingEnvironment(environment),
      },
    ],
    environment,
    transit,
    confidence: summarizeConfidence(elements, environment, transit),
    places: places.slice(0, 80),
  };
}

function collectPlaces(elements, origin) {
  return elements
    .map((element) => {
      const lat = element.lat ?? element.center?.lat;
      const lon = element.lon ?? element.center?.lon;

      if (!lat || !lon || !isPlaceElement(element.tags ?? {}) || !isUsefulPlace(element.tags ?? {})) {
        return null;
      }

      const tags = element.tags ?? {};
      const distance = getDistanceMeters(origin, { lat, lon });

      return {
        id: `${element.type}-${element.id}`,
        name: tags.name || getFallbackName(tags),
        lat,
        lon,
        distance,
        tags,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.distance - b.distance);
}

function isPlaceElement(tags) {
  return categoryDefinitions.some((definition) => definition.match(tags));
}

function isUsefulPlace(tags) {
  if (tags.leisure && !tags.name) {
    return false;
  }

  return true;
}

function summarizeCategory(definition, places, context) {
  const baseScore = Math.min(
    100,
    Math.round(places.reduce((total, place) => total + getDistanceWeight(place.distance), 0) * 18),
  );
  const nearest = places[0] ?? null;
  const score = definition.key === "transit" ? calculateTransitScore(baseScore, context.transit) : baseScore;

  return {
    key: definition.key,
    label: definition.label,
    tone: definition.tone,
    score,
    count: places.length,
    nearest,
    summary:
      definition.key === "transit"
        ? summarizeTransitCategory(places, context.transit)
        : nearest
          ? `${places.length} found. Nearest: ${nearest.name}, ${formatDistance(nearest.distance)} away.`
          : `No matches found within ${formatDistance(SEARCH_RADIUS_METERS)}.`,
  };
}

function summarizeEnvironment(elements) {
  const roadWays = elements.filter((element) => element.type === "way" && element.tags?.highway);
  const walkingWays = roadWays.filter((element) => isWalkFriendlyWay(element.tags)).length;
  const sidewalkTaggedRoads = roadWays.filter((element) => hasSidewalkTag(element.tags)).length;
  const sidewalkPositiveRoads = roadWays.filter((element) => hasPositiveSidewalk(element.tags)).length;
  const missingSidewalkRoads = roadWays.filter((element) => hasMissingSidewalk(element.tags)).length;
  const majorRoads = roadWays.filter((element) => isMajorRoad(element.tags)).length;
  const trafficSignals = elements.filter((element) => element.tags?.highway === "traffic_signals").length;
  const crossings = elements.filter((element) => element.tags?.highway === "crossing" || element.tags?.crossing).length;
  const protectedCrossings = elements.filter((element) =>
    ["traffic_signals", "marked", "zebra", "uncontrolled"].includes(element.tags?.crossing),
  ).length;
  const roadNetwork = roadWays.length;
  const sidewalkCoverage = sidewalkTaggedRoads ? sidewalkPositiveRoads / sidewalkTaggedRoads : null;
  const walkFriendlyShare = roadNetwork ? walkingWays / roadNetwork : 0;
  const majorRoadShare = roadNetwork ? majorRoads / roadNetwork : 0;
  const crossingDensity = Math.min(1, crossings / 24);
  const stressPenalty = Math.min(35, majorRoads * 3.2 + missingSidewalkRoads * 4.4 + majorRoadShare * 22);
  const score = clampScore(
    38 +
      walkFriendlyShare * 30 +
      crossingDensity * 22 +
      protectedCrossings * 0.8 +
      sidewalkPositiveRoads * 1.4 +
      trafficSignals * 0.4 -
      stressPenalty,
  );

  return {
    walkingWays,
    sidewalkTaggedRoads,
    sidewalkPositiveRoads,
    missingSidewalkRoads,
    majorRoads,
    trafficSignals,
    crossings,
    protectedCrossings,
    roadNetwork,
    sidewalkCoverage,
    walkFriendlyShare,
    majorRoadShare,
    score,
    highlights: buildEnvironmentHighlights({
      walkingWays,
      sidewalkTaggedRoads,
      sidewalkPositiveRoads,
      missingSidewalkRoads,
      majorRoads,
      trafficSignals,
      crossings,
      protectedCrossings,
      sidewalkCoverage,
    }),
  };
}

function summarizeWalkingEnvironment(environment) {
  const positives = environment.highlights.positive.slice(0, 2);
  const cautions = environment.highlights.caution.slice(0, 2);

  return `${positives.length ? positives.join(". ") : "Limited walk-friendly infrastructure mapped"}. ${
    cautions.length ? cautions.join(". ") : "No major street-stress warnings in the mapped data"
  }.`;
}

function summarizeTransit(elements, places) {
  const transitElements = elements.filter((element) => isTransitElement(element.tags ?? {}));
  const bikeSharePlaces = places.filter((place) => isBikeShare(place.tags));
  const modes = [...new Set(transitElements.map((element) => getTransitMode(element.tags)).filter(Boolean))].sort();
  const networks = [
    ...new Set(
      transitElements
        .map((element) => element.tags?.network || element.tags?.operator || element.tags?.brand)
        .filter(Boolean),
    ),
  ].slice(0, 5);
  const routeCount = elements.filter((element) => element.type === "relation" && element.tags?.route).length;
  const stopCount = transitElements.filter((element) => element.type !== "relation").length;

  return {
    bikeShareCount: bikeSharePlaces.length,
    modes,
    networks,
    routeCount,
    stopCount,
  };
}

function calculateTransitScore(baseScore, transit) {
  return clampScore(baseScore + Math.min(18, transit.routeCount * 2.5) + Math.min(10, transit.bikeShareCount * 3));
}

function summarizeTransitCategory(places, transit) {
  const nearest = places[0] ?? null;
  const modeText = transit.modes.length ? ` Modes mapped: ${transit.modes.join(", ")}.` : "";
  const networkText = transit.networks.length ? ` Nearby system tags: ${transit.networks.join(", ")}.` : "";
  const bikeText = transit.bikeShareCount ? ` ${transit.bikeShareCount} bike-share/rental points found.` : "";

  return nearest
    ? `${places.length} stops, stations, or mobility points found. Nearest: ${nearest.name}, ${formatDistance(
        nearest.distance,
      )} away.${modeText}${networkText}${bikeText}`
    : `No mapped stops, stations, or bike-share points found within ${formatDistance(SEARCH_RADIUS_METERS)}.`;
}

function calculateOverallScore(categories, environment) {
  const categoryAverage =
    categories.reduce((total, category) => total + category.score, 0) / Math.max(categories.length, 1);

  return Math.round(categoryAverage * 0.78 + environment.score * 0.22);
}

function buildEnvironmentHighlights(environment) {
  const positive = [];
  const caution = [];

  if (environment.walkingWays) {
    positive.push(`${environment.walkingWays} walk-friendly paths, pedestrian streets, or calm street segments`);
  }

  if (environment.crossings) {
    positive.push(`${environment.crossings} crossings, including ${environment.protectedCrossings} with mapped protection`);
  }

  if (environment.sidewalkCoverage !== null) {
    positive.push(`${Math.round(environment.sidewalkCoverage * 100)}% of sidewalk-tagged roads indicate sidewalk access`);
  }

  if (environment.majorRoads) {
    caution.push(`${environment.majorRoads} motorway, trunk, or primary road segments may add noise or crossing stress`);
  }

  if (environment.missingSidewalkRoads) {
    caution.push(`${environment.missingSidewalkRoads} road segments are tagged with missing sidewalks`);
  }

  if (!environment.sidewalkTaggedRoads) {
    caution.push("Sidewalk coverage is not well-tagged here, so path/crossing data carries more weight");
  }

  return { positive, caution };
}

function summarizeConfidence(elements, environment, transit) {
  const signalCount = elements.length;
  const sidewalkDetail = environment.sidewalkTaggedRoads > 0 ? "sidewalk tags present" : "limited sidewalk tagging";
  const transitDetail = transit.stopCount || transit.routeCount ? "transit mapped" : "limited transit mapping";
  const level = signalCount > 220 && environment.crossings > 8 ? "high" : signalCount > 80 ? "medium" : "low";

  return {
    level,
    summary: `${level} confidence: ${signalCount} OSM features reviewed, ${sidewalkDetail}, ${transitDetail}.`,
  };
}

function isWalkFriendlyWay(tags) {
  return ["footway", "path", "pedestrian", "living_street", "cycleway"].includes(tags.highway) || hasPositiveSidewalk(tags);
}

function isMajorRoad(tags) {
  return ["motorway", "trunk", "primary"].includes(tags.highway);
}

function hasSidewalkTag(tags) {
  return Boolean(tags.sidewalk || tags["sidewalk:left"] || tags["sidewalk:right"] || tags["sidewalk:both"]);
}

function hasPositiveSidewalk(tags) {
  return [tags.sidewalk, tags["sidewalk:left"], tags["sidewalk:right"], tags["sidewalk:both"]].some((value) =>
    ["both", "left", "right", "yes", "separate"].includes(value),
  );
}

function hasMissingSidewalk(tags) {
  return [tags.sidewalk, tags["sidewalk:left"], tags["sidewalk:right"], tags["sidewalk:both"]].some((value) =>
    ["no", "none"].includes(value),
  );
}

function isTransitElement(tags) {
  return (
    Boolean(tags.route) ||
    ["bus_stop", "station", "tram_stop", "halt"].includes(tags.highway) ||
    ["station", "stop_position", "platform"].includes(tags.public_transport) ||
    ["station", "subway_entrance", "tram_stop"].includes(tags.railway)
  );
}

function isBikeShare(tags) {
  return tags.amenity === "bicycle_rental" || tags.rental === "bicycle";
}

function getTransitMode(tags) {
  if (tags.route) return tags.route.replace("_", " ");
  if (tags.railway === "subway_entrance") return "subway";
  if (tags.railway === "tram_stop" || tags.highway === "tram_stop") return "tram";
  if (tags.railway === "station") return "rail";
  if (tags.highway === "bus_stop") return "bus";
  if (tags.public_transport) return tags.public_transport.replace("_", " ");
  return null;
}

function getDistanceWeight(distance) {
  if (distance <= 300) return 1;
  if (distance <= 600) return 0.72;
  if (distance <= 900) return 0.45;
  if (distance <= SEARCH_RADIUS_METERS) return 0.22;
  return 0;
}

function getDistanceMeters(start, end) {
  const earthRadiusMeters = 6371000;
  const lat1 = toRadians(start.lat);
  const lat2 = toRadians(end.lat);
  const deltaLat = toRadians(end.lat - start.lat);
  const deltaLon = toRadians(end.lon - start.lon);
  const a =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) * Math.sin(deltaLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return earthRadiusMeters * c;
}

function clampScore(value) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

function formatDistance(distance) {
  if (distance < 1609) {
    return `${Math.round(distance)} m`;
  }

  return `${(distance / 1609).toFixed(1)} mi`;
}

function getFallbackName(tags) {
  return tags.shop || tags.amenity || tags.leisure || tags.public_transport || tags.railway || "Mapped place";
}
