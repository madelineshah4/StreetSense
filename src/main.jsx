import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { fetchWalkabilityReport } from "./walkability";
import "./styles.css";

const initialCategories = [
  { key: "groceries", label: "Groceries", value: "Waiting for address", tone: "green" },
  { key: "thirdPlaces", label: "Cafes & Third Places", value: "Waiting for address", tone: "gold" },
  { key: "transit", label: "Transit Access", value: "Waiting for address", tone: "blue" },
  { key: "walkingEnvironment", label: "Walking Environment", value: "Waiting for address", tone: "coral" },
];

function App() {
  const [address, setAddress] = useState("");
  const [report, setReport] = useState(null);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");

  const isLoading = status === "loading";

  const reportStatus = useMemo(() => {
    if (isLoading) {
      return {
        eyebrow: "Collecting Data",
        title: "Checking real map sources...",
        body: "Geocoding the address, then asking OpenStreetMap for nearby daily needs, transit, and walking-environment signals.",
      };
    }

    if (error) {
      return {
        eyebrow: "Needs Another Try",
        title: "The report could not be built.",
        body: error,
      };
    }

    if (report) {
      return {
        eyebrow: "Phase 3 Report",
        title: `${report.score}/100 overall`,
        body: report.location.label,
      };
    }

    return {
      eyebrow: "Phase 3",
      title: "Enter an address to get real walkability signals.",
      body: "This version checks nearby destinations, transit and bike-share access, crossings, sidewalks, and major-road stress.",
    };
  }, [error, isLoading, report]);

  const categories = report
    ? report.categories.map((category) => ({
        ...category,
        value: `${category.score}/100`,
      }))
    : initialCategories;

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmedAddress = address.trim();

    if (!trimmedAddress || isLoading) {
      return;
    }

    setStatus("loading");
    setError("");

    try {
      const nextReport = await fetchWalkabilityReport(trimmedAddress);
      setReport(nextReport);
      setStatus("ready");
    } catch (requestError) {
      setReport(null);
      setError(requestError.message || "Something went wrong while building the walkability report.");
      setStatus("error");
    }
  }

  return (
    <main>
      <section className="hero" aria-labelledby="app-title">
        <div className="hero__content">
          <p className="eyebrow">StreetSense | On Foot</p>
          <h1 id="app-title">Walkability reports for real neighborhood life.</h1>
          <p className="hero__lede">
            Compare daily errands, transit, gathering spots, and the actual walking environment around a potential home.
          </p>

          <form className="address-form" onSubmit={handleSubmit}>
            <label htmlFor="address">Address</label>
            <div className="address-form__row">
              <input
                id="address"
                name="address"
                type="search"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                placeholder="123 Main St, Chicago, IL"
                autoComplete="street-address"
                disabled={isLoading}
              />
              <button type="submit" disabled={isLoading}>
                {isLoading ? "Building..." : "Start Report"}
              </button>
            </div>
          </form>
        </div>

        <div className="hero__panel" aria-live="polite" aria-label="Current report status">
          <p className="eyebrow">{reportStatus.eyebrow}</p>
          <h2>{reportStatus.title}</h2>
          <p>{reportStatus.body}</p>
          {report && <p className="data-route">Data route: {formatDataRoute(report.meta?.source)}</p>}
        </div>
      </section>

      <section className="report-layout" aria-label="Walkability report preview">
        <div className="report-summary">
          <div>
            <p className="eyebrow">Report Card</p>
            <h2>Neighborhood Signals</h2>
          </div>
          <p>
            Scores favor closer destinations within a 1.2 km walking radius, then adjust for mapped sidewalks,
            crossings, transit modes, bike-share access, and major-road barriers.
          </p>
        </div>

        <div className="metric-grid">
          {categories.map((category) => (
            <article className={`metric metric--${category.tone}`} key={category.key}>
              <div className="metric__header">
                <h3>{category.label}</h3>
                {report && <strong>{category.value}</strong>}
              </div>
              <p>{report ? category.summary : category.value}</p>
            </article>
          ))}
        </div>

        <div className="map-and-plan">
          <MapPanel report={report} isLoading={isLoading} />

          <section className="next-steps" aria-labelledby="next-steps-title">
            <p className="eyebrow">Nearby Matches</p>
            <h2 id="next-steps-title">{report ? "Closest Places" : "Phase 3 Data Hooks"}</h2>
            {report ? <PlaceList places={report.places.slice(0, 8)} /> : <PhaseList />}
          </section>
        </div>

        {report && <AnalysisPanel report={report} />}
      </section>
    </main>
  );
}

function MapPanel({ report, isLoading }) {
  const mapNode = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);

  useEffect(() => {
    if (!mapNode.current || map.current) {
      return;
    }

    map.current = L.map(mapNode.current, {
      center: [41.8781, -87.6298],
      zoom: 12,
      scrollWheelZoom: false,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
  }, []);

  useEffect(() => {
    if (!map.current || !layer.current) {
      return;
    }

    layer.current.clearLayers();

    if (!report) {
      map.current.setView([41.8781, -87.6298], 12);
      return;
    }

    const center = [report.location.lat, report.location.lon];
    const bounds = L.latLngBounds([center]);

    L.circleMarker(center, {
      radius: 9,
      color: "#ffffff",
      fillColor: "#c95f4a",
      fillOpacity: 1,
      weight: 3,
    })
      .bindPopup("Searched address")
      .addTo(layer.current);

    report.places.slice(0, 40).forEach((place) => {
      const point = [place.lat, place.lon];
      bounds.extend(point);
      L.circleMarker(point, {
        radius: 5,
        color: "#ffffff",
        fillColor: "#1d5c50",
        fillOpacity: 0.9,
        weight: 2,
      })
        .bindPopup(`${place.name}<br>${Math.round(place.distance)} m away`)
        .addTo(layer.current);
    });

    map.current.fitBounds(bounds.pad(0.18), { maxZoom: 15 });
  }, [report]);

  return (
    <section className="map-shell" aria-label="Map preview">
      <div className="map-shell__map" ref={mapNode} />
      {!report && (
        <p className="map-shell__empty">
          {isLoading ? "Loading OpenStreetMap results..." : "Map results will appear after an address search."}
        </p>
      )}
    </section>
  );
}

function PlaceList({ places }) {
  if (!places.length) {
    return <p className="empty-note">No matching places were found in the first search radius.</p>;
  }

  return (
    <ol className="place-list">
      {places.map((place) => (
        <li key={place.id}>
          <span>{place.name}</span>
          <strong>{Math.round(place.distance)} m</strong>
        </li>
      ))}
    </ol>
  );
}

function PhaseList() {
  return (
    <ul>
      <li>Geocode addresses with Nominatim</li>
      <li>Query nearby POIs from OpenStreetMap and Overpass</li>
      <li>Inspect sidewalks, crossings, major roads, and traffic signals</li>
      <li>Summarize transit modes, system tags, and bike-share access</li>
    </ul>
  );
}

function AnalysisPanel({ report }) {
  const { environment, transit, confidence } = report;
  const transitModes = transit.modes.length ? transit.modes.join(", ") : "No mapped transit modes found";
  const networks = transit.networks.length ? transit.networks.join(", ") : "No agency/network tags nearby";
  const sidewalkCoverage =
    environment.sidewalkCoverage === null ? "Not well tagged" : `${Math.round(environment.sidewalkCoverage * 100)}%`;

  return (
    <section className="analysis-panel" aria-labelledby="analysis-title">
      <div className="analysis-panel__header">
        <p className="eyebrow">Phase 3 Detail</p>
        <h2 id="analysis-title">Street & Mobility Context</h2>
        <p>{confidence.summary}</p>
      </div>

      <div className="signal-grid">
        <SignalGroup title="Walking Positives" items={environment.highlights.positive} empty="Few positives mapped nearby." />
        <SignalGroup title="Street Stress" items={environment.highlights.caution} empty="No major cautions mapped nearby." />
        <dl className="signal-stats" aria-label="Transit and street statistics">
          <div>
            <dt>Transit Modes</dt>
            <dd>{transitModes}</dd>
          </div>
          <div>
            <dt>System Tags</dt>
            <dd>{networks}</dd>
          </div>
          <div>
            <dt>Bike Share</dt>
            <dd>{transit.bikeShareCount} mapped rental points</dd>
          </div>
          <div>
            <dt>Sidewalk Coverage</dt>
            <dd>{sidewalkCoverage}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

function SignalGroup({ title, items, empty }) {
  const visibleItems = items.length ? items : [empty];

  return (
    <section className="signal-group" aria-labelledby={`${title.toLowerCase().replace(/\s+/g, "-")}-title`}>
      <h3 id={`${title.toLowerCase().replace(/\s+/g, "-")}-title`}>{title}</h3>
      <ul>
        {visibleItems.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

function formatDataRoute(source) {
  const labels = {
    live: "fresh API request",
    "local-cache": "local dev cache",
    "edge-cache": "Cloudflare edge cache",
  };

  return labels[source] ?? "report API";
}

createRoot(document.getElementById("root")).render(<App />);
