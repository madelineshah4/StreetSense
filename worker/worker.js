import { normalizeAddress } from "../src/report-core.js";
import { fetchWalkabilityReportFromSources } from "../src/report-service.js";

const CACHE_TTL_SECONDS = 60 * 60 * 24 * 30;
const STALE_REVALIDATE_SECONDS = 60 * 60 * 24 * 14;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname !== "/api/report") {
      return json({ error: "Not found" }, 404);
    }

    const address = url.searchParams.get("address") ?? "";
    const normalizedAddress = normalizeAddress(address);

    if (!normalizedAddress) {
      return json({ error: "Enter an address to build a report." }, 400);
    }

    const cache = caches.default;
    const cacheKey = new Request(`${url.origin}/api/report?address=${encodeURIComponent(normalizedAddress)}`, {
      method: "GET",
    });
    const cachedResponse = await cache.match(cacheKey);

    if (cachedResponse) {
      const cachedReport = await cachedResponse.json();

      ctx.waitUntil(refreshCache(cache, cacheKey, address));

      return json(
        {
          ...cachedReport,
          meta: {
            ...cachedReport.meta,
            source: "edge-cache",
          },
        },
        200,
        { "X-StreetSense-Cache": "HIT" },
      );
    }

    try {
      const report = await fetchWalkabilityReportFromSources(address);
      const response = json(report, 200, {
        "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}, stale-while-revalidate=${STALE_REVALIDATE_SECONDS}`,
        "X-StreetSense-Cache": "MISS",
      });

      ctx.waitUntil(cache.put(cacheKey, response.clone()));
      return response;
    } catch (error) {
      return json({ error: error.message || "The report service failed." }, 502);
    }
  },
};

async function refreshCache(cache, cacheKey, address) {
  try {
    const report = await fetchWalkabilityReportFromSources(address);
    const response = json(report, 200, {
      "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}, stale-while-revalidate=${STALE_REVALIDATE_SECONDS}`,
    });

    await cache.put(cacheKey, response);
  } catch {
    // Keep serving the stale response if public map services are slow or rate-limited.
  }
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      ...headers,
    },
  });
}
