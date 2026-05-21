import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { fetchWalkabilityReportFromSources } from "./src/report-service.js";
import { normalizeAddress } from "./src/report-core.js";

const localReportCache = new Map();
const LOCAL_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 14;

export default defineConfig({
  root: process.cwd(),
  plugins: [
    react(),
    {
      name: "streetsense-report-api",
      configureServer(server) {
        server.middlewares.use("/api/report", async (request, response) => {
          const url = new URL(request.url ?? "", "http://localhost");
          const address = url.searchParams.get("address") ?? "";
          const normalizedAddress = normalizeAddress(address);

          response.setHeader("Content-Type", "application/json");

          if (!normalizedAddress) {
            response.statusCode = 400;
            response.end(JSON.stringify({ error: "Enter an address to build a report." }));
            return;
          }

          const cached = localReportCache.get(normalizedAddress);

          if (cached && Date.now() - cached.cachedAt < LOCAL_CACHE_TTL_MS) {
            response.setHeader("X-StreetSense-Cache", "HIT");
            response.end(
              JSON.stringify({
                ...cached.report,
                meta: {
                  ...cached.report.meta,
                  source: "local-cache",
                  cachedAt: new Date(cached.cachedAt).toISOString(),
                },
              }),
            );
            return;
          }

          try {
            const report = await fetchWalkabilityReportFromSources(address);
            localReportCache.set(normalizedAddress, {
              report,
              cachedAt: Date.now(),
            });
            response.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=1209600");
            response.setHeader("X-StreetSense-Cache", "MISS");
            response.end(JSON.stringify(report));
          } catch (error) {
            response.statusCode = 502;
            response.end(JSON.stringify({ error: error.message || "The report service failed." }));
          }
        });
      },
    },
  ],
});
