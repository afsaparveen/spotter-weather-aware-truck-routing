
import React, { useMemo, useState } from 'react';
import {
  MapContainer, TileLayer, Polyline, CircleMarker, Popup, useMap
} from 'react-leaflet';
import {
  Truck, MapPin, Navigation, Clock3, Weight, CloudRain, Wind,
  Snowflake, ShieldCheck, AlertTriangle, LoaderCircle,
  Route as RouteIcon, SlidersHorizontal, Globe
} from 'lucide-react';

import {
  getUnitSystem,
  kgToLb,
  lbToKg,
  milesToKm,
  formatDistance,
  formatWeight,
  formatWind,
  formatPrecipitation,
  formatCheckpointInterval
} from './utils/units';

const API = import.meta.env.VITE_API_URL || '';

const colors = {
  Low: '#21a179',
  Moderate: '#e2b93b',
  High: '#f08a32',
  Severe: '#e05252',
  'No Travel': '#9d2638'
};

const fmtDuration = seconds => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  return `${hours}h ${minutes}m`;
};

const toLocalInput = date => {
  const adjusted = new Date(
    date.getTime() - date.getTimezoneOffset() * 60000
  );
  return adjusted.toISOString().slice(0, 16);
};

function FitBounds({ routes }) {
  const map = useMap();

  React.useEffect(() => {
    const points = routes.flatMap(route =>
      route.coordinates.map(([lon, lat]) => [lat, lon])
    );

    if (points.length) {
      map.fitBounds(points, { padding: [35, 35] });
    }
  }, [routes, map]);

  return null;
}

export default function App() {
  const [origin, setOrigin] = useState('Chicago, IL');
  const [destination, setDestination] = useState('Detroit, MI');

  const [departure, setDeparture] = useState(
    toLocalInput(new Date(Date.now() + 3600000))
  );

  const [load, setLoad] = useState('28000');
  const [unitSystem, setUnitSystem] = useState('imperial');
  const [countryCode, setCountryCode] = useState('us');

  const [interval, setInterval] = useState(25);
  const [forecastOffset, setForecastOffset] = useState(0);

  const [routes, setRoutes] = useState([]);
  const [recommended, setRecommended] = useState(null);
  const [selected, setSelected] = useState(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);

  const selectedRoute =
    routes.find(route => route.id === selected) || routes[0];

  const summary = useMemo(
    () =>
      routes.reduce(
        (result, route) => ({
          severe: result.severe + route.severe_miles,
          high: result.high + route.high_miles
        }),
        { severe: 0, high: 0 }
      ),
    [routes]
  );

  // Geocode a location and identify its country.
  async function geocode(query) {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&addressdetails=1&q=${encodeURIComponent(query)}`,
      {
        headers: {
          'Accept-Language': 'en'
        }
      }
    );

    if (!response.ok) {
      throw new Error('Location service is unavailable. Please try again.');
    }

    const data = await response.json();

    if (!data.length) {
      throw new Error(`Could not find location: ${query}`);
    }

    return {
      coordinates: [
        Number(data[0].lon),
        Number(data[0].lat)
      ],
      countryCode:
        data[0].address?.country_code?.toLowerCase() || ''
    };
  }

  async function runSearch(offset = forecastOffset) {
    setBusy(true);
    setError('');

    try {
      if (!Number.isFinite(Number(load)) || Number(load) < 0) {
        throw new Error('Enter a valid non-negative load weight.');
      }

      // Geocode both locations.
      const [originData, destinationData] = await Promise.all([
        geocode(origin),
        geocode(destination)
      ]);

      const a = originData.coordinates;
      const b = destinationData.coordinates;

      // Automatically select units from the origin country.
      const detectedCountry = originData.countryCode;
      const detectedUnits = getUnitSystem(detectedCountry);

      // Convert entered load to pounds for the assessment backend.
      const loadInLb =
        unitSystem === 'metric'
          ? kgToLb(Number(load))
          : Number(load);

      // Preserve the physical weight when changing displayed units.
      const convertedDisplayLoad =
        detectedUnits === 'metric'
          ? lbToKg(loadInLb)
          : loadInLb;

      setCountryCode(detectedCountry);
      setUnitSystem(detectedUnits);
      setLoad(
        String(Number(convertedDisplayLoad.toFixed(2)))
      );

      // Request route alternatives.
      const routeRes = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${a.join(',')};${b.join(',')}?overview=full&geometries=geojson&alternatives=true&steps=false`
      );

      if (!routeRes.ok) {
        throw new Error('Routing service could not calculate this trip.');
      }

      const routeData = await routeRes.json();

      if (
        routeData.code !== 'Ok' ||
        !routeData.routes?.length
      ) {
        throw new Error('No routes found for these locations.');
      }

      const options = routeData.routes.slice(0, 3).map((route, index) => ({
        id: `route-${index + 1}`,
        name: [
          'Fastest available',
          'Alternative route 1',
          'Alternative route 2'
        ][index],
        coordinates: route.geometry.coordinates,
        distanceMiles: route.distance / 1609.344,
        durationSeconds: route.duration
      }));

      // Forecast offset changes the departure used for weather analysis.
      const shifted = new Date(
        new Date(departure).getTime() + offset * 3600000
      );

      // Django always receives pounds and miles.
      const analysis = await fetch(`${API}/api/analyze/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          routes: options,
          loadWeight: loadInLb,
          intervalMiles: interval,
          departureTime: shifted.toISOString()
        })
      });

      const result = await analysis.json();

      if (!analysis.ok) {
        throw new Error(
          result.error || 'Unable to analyze route weather.'
        );
      }

      if (!result.routes?.length) {
        throw new Error('No valid routes could be analyzed.');
      }

      setRoutes(result.routes);
      setRecommended(result.recommendedRouteId);
      setSelected(
        result.recommendedRouteId || result.routes[0]?.id
      );
      setSearched(true);

    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function changeOffset(value) {
    setForecastOffset(Number(value));
  }

  const weightUnit = unitSystem === 'metric' ? 'KG' : 'LB';
  const distanceUnit = unitSystem === 'metric' ? 'KM' : 'MI';

  return (
    <div className="app-shell">

      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <span />
            <span />
            <span />
          </div>
          <span>spotter</span>
          <small>ROUTE INTELLIGENCE</small>
        </div>

        <div className="top-status">
          <span className="live-dot" />
          WEATHER ROUTING
          <span className="top-divider" />
          <Globe size={15} />
          INTERNATIONAL TRUCK SAFETY
        </div>
      </header>

      <main className="main-wrap">

        <section className="hero">
          <div>
            <div className="eyebrow">
              GLOBAL FLEET OPERATIONS / ROUTE PLANNER
            </div>
            <h1>
              Find the <em>safer way.</em>
            </h1>
            <p>
              Plan journeys worldwide with weather intelligence,
              load-aware risk scoring and international route comparisons.
            </p>
          </div>

          <div className="hero-icon">
            <Truck size={34} />
            <span>SAFETY FIRST</span>
          </div>
        </section>

        <section className="planner panel">

          <div className="section-heading">
            <div>
              <span className="step-tag">01 / TRIP DETAILS</span>
              <h2>Plan your journey</h2>
            </div>

            <span className="api-pill">
              <span className="live-dot" />
              GLOBAL API ROUTING
            </span>
          </div>

          <div className="form-grid">

            <label className="field">
              <span>
                <MapPin size={14} /> ORIGIN
              </span>
              <input
                value={origin}
                onChange={event => setOrigin(event.target.value)}
                placeholder="City, country or address"
              />
            </label>

            <label className="field">
              <span>
                <Navigation size={14} /> DESTINATION
              </span>
              <input
                value={destination}
                onChange={event => setDestination(event.target.value)}
                placeholder="City, country or address"
              />
            </label>

            <label className="field">
              <span>
                <Clock3 size={14} /> DEPARTURE DATE & TIME
              </span>
              <input
                type="datetime-local"
                value={departure}
                onChange={event => setDeparture(event.target.value)}
              />
            </label>

            <label className="field">
              <span>
                <Weight size={14} /> LOAD WEIGHT ({weightUnit})
              </span>
              <input
                type="number"
                min="0"
                value={load}
                onChange={event => setLoad(event.target.value)}
              />
            </label>

          </div>

          <div className="planner-bottom">

            <div className="interval-control">
              <span>
                <SlidersHorizontal size={14} />
                CHECKPOINT INTERVAL ({distanceUnit})
              </span>

              <div className="segmented">
                {[10, 25, 50].map(value => (
                  <button
                    key={value}
                    className={interval === value ? 'active' : ''}
                    onClick={() => setInterval(value)}
                  >
                    {formatCheckpointInterval(value, unitSystem)}
                  </button>
                ))}
              </div>
            </div>

            <button
              className="primary-btn"
              onClick={() => {
                setForecastOffset(0);
                runSearch(0);
              }}
              disabled={
                busy ||
                !origin ||
                !destination ||
                !departure ||
                load === ''
              }
            >
              {busy ? (
                <>
                  <LoaderCircle className="spin" size={17} />
                  ANALYZING ROUTES
                </>
              ) : (
                <>
                  <RouteIcon size={17} />
                  FIND SAFEST ROUTES
                </>
              )}
            </button>

          </div>

          <div className="unit-info">
            <Globe size={14} />
            <span>
              Automatic units: {unitSystem === 'metric' ? 'Metric' : 'Imperial'}
              {countryCode ? ` · Origin country: ${countryCode.toUpperCase()}` : ''}
            </span>
          </div>

          {error && (
            <div className="error-msg">
              <AlertTriangle size={16} />
              {error}
            </div>
          )}

        </section>

        {searched && routes.length > 0 && (
          <>

            <section className="results-heading">
              <div>
                <span className="step-tag">02 / ROUTE INTELLIGENCE</span>
                <h2>Trip analysis</h2>
              </div>

              <div className="result-meta">
                {routes.length} ROUTE OPTIONS
                <span />
                {formatCheckpointInterval(interval, unitSystem)} CHECKPOINTS
              </div>
            </section>

            <div className="metric-grid">

              <div className="metric-card">
                <span>ROUTES ANALYZED</span>
                <strong>{routes.length}</strong>
                <small>Available alternatives</small>
              </div>

              <div className="metric-card">
                <span>RECOMMENDED ROUTE</span>
                <strong className="metric-route">
                  {routes.find(route => route.id === recommended)?.name || 'None'}
                </strong>
                <small>
                  {recommended ? 'Best eligible risk profile' : 'No safe route available'}
                </small>
              </div>

              <div className="metric-card">
                <span>MINIMUM SEVERE EXPOSURE</span>
                <strong>
                  {formatDistance(
                    Math.min(...routes.map(route => route.severe_miles)),
                    unitSystem
                  )}
                </strong>
                <small>
                  Across route options: {
                    formatDistance(summary.severe, unitSystem)
                  }
                </small>
              </div>

              <div className="metric-card">
                <span>LOAD WEIGHT</span>
                <strong>
                  {formatWeight(Number(load), unitSystem)}
                </strong>
                <small>Load-aware wind thresholds</small>
              </div>

            </div>

            <section className="content-grid">

              <div className="map-panel panel">

                <div className="map-heading">
                  <div>
                    <span className="step-tag">LIVE ROUTE MAP</span>
                    <h3>Weather corridor</h3>
                  </div>

                  <div className="map-legend">
                    {Object.entries(colors).map(([name, color]) => (
                      <span key={name}>
                        <i style={{ background: color }} />
                        {name}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="map-wrap">

                  <MapContainer
                    center={[20, 0]}
                    zoom={3}
                    scrollWheelZoom
                  >

                    <TileLayer
                      attribution="Tiles &copy; Esri — Sources: Esri, HERE, Garmin, OpenStreetMap contributors, and the GIS User Community"
                      url="https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"
                      maxZoom={19}
                    />

                    {routes.map(route => (
                      <Polyline
                        key={route.id}
                        positions={route.coordinates.map(
                          ([lon, lat]) => [lat, lon]
                        )}
                        pathOptions={{
                          color: route.id === selected ? '#18b6a0' : '#82929a',
                          weight: route.id === selected ? 6 : 3,
                          opacity: route.id === selected ? 0.95 : 0.55,
                          dashArray: route.id === selected ? null : '7 7'
                        }}
                      />
                    ))}

                    {selectedRoute?.checkpoints.map((checkpoint, index) =>
                      index === 0 ? null : (
                        <Polyline
                          key={`heat-${index}`}
                          positions={[
                            [
                              selectedRoute.checkpoints[index - 1].coordinates[1],
                              selectedRoute.checkpoints[index - 1].coordinates[0]
                            ],
                            [
                              checkpoint.coordinates[1],
                              checkpoint.coordinates[0]
                            ]
                          ]}
                          pathOptions={{
                            color: colors[checkpoint.risk],
                            weight: 9,
                            opacity: 0.55,
                            lineCap: 'round'
                          }}
                        />
                      )
                    )}

                    {selectedRoute?.checkpoints.map((checkpoint, index) => (
                      <CircleMarker
                        key={`${selectedRoute.id}-${index}`}
                        center={[
                          checkpoint.coordinates[1],
                          checkpoint.coordinates[0]
                        ]}
                        radius={7}
                        pathOptions={{
                          color: '#fff',
                          weight: 2,
                          fillColor: colors[checkpoint.risk],
                          fillOpacity: 1
                        }}
                      >
                        <Popup>
                          <b>{checkpoint.risk} risk</b>
                          <br />
                          Checkpoint: {formatDistance(checkpoint.distance_miles, unitSystem)}
                          <br />
                          ETA: {new Date(checkpoint.eta).toLocaleString()}
                          <br />
                          Wind: {formatWind(checkpoint.wind_mph, unitSystem)}
                          <br />
                          Rain: {formatPrecipitation(checkpoint.rain_in_hr, unitSystem)}
                          <br />
                          Snow: {formatPrecipitation(checkpoint.snow_in_hr, unitSystem)}
                        </Popup>
                      </CircleMarker>
                    ))}

                    <FitBounds routes={routes} />

                  </MapContainer>

                </div>

                <div className="forecast-bar">

                  <div className="forecast-label">
                    <span>
                      <CloudRain size={15} />
                      WEATHER FORECAST WINDOW
                    </span>

                    <b>+{forecastOffset} HOURS</b>

                    <button
                      className="forecast-update"
                      onClick={() => runSearch(forecastOffset)}
                      disabled={busy}
                    >
                      {busy ? 'UPDATING…' : 'UPDATE FORECAST'}
                    </button>
                  </div>

                  <input
                    type="range"
                    min="0"
                    max="48"
                    step="1"
                    value={forecastOffset}
                    onChange={event => changeOffset(event.target.value)}
                  />

                  <div className="range-labels">
                    <span>DEPARTURE</span>
                    <span>12 HOURS</span>
                    <span>24 HOURS</span>
                    <span>36 HOURS</span>
                    <span>48 HOURS</span>
                  </div>

                  <p>
                    Adjust the slider to recalculate checkpoint weather
                    using the selected forecast departure offset.
                  </p>

                </div>

              </div>

              <aside className="routes-panel panel">

                <div className="routes-title">
                  <div>
                    <span className="step-tag">ROUTE OPTIONS</span>
                    <h3>Compare routes</h3>
                  </div>
                  <span className="count-badge">{routes.length}</span>
                </div>

                {routes.map(route => (
                  <button
                    key={route.id}
                    onClick={() => setSelected(route.id)}
                    className={`route-card ${selected === route.id ? 'chosen' : ''}`}
                  >

                    <div className="route-card-top">
                      <span className="route-name">{route.name}</span>

                      {route.id === recommended && (
                        <span className="recommended">
                          <ShieldCheck size={12} /> BEST
                        </span>
                      )}
                    </div>

                    <div className="route-stats">
                      <span>
                        {formatDistance(route.distance_miles, unitSystem)}
                      </span>
                      <span>{fmtDuration(route.duration_seconds)}</span>
                    </div>

                    <div className="risk-bars">
                      <span
                        style={{
                          width: `${Math.min(
                            100,
                            route.severe_miles / Math.max(route.distance_miles, 1) * 100
                          )}%`,
                          background: colors.Severe
                        }}
                      />
                      <span
                        style={{
                          width: `${Math.min(
                            100,
                            route.high_miles / Math.max(route.distance_miles, 1) * 100
                          )}%`,
                          background: colors.High
                        }}
                      />
                    </div>

                    <div className="route-foot">
                      <span>
                        Severe <b>{formatDistance(route.severe_miles, unitSystem)}</b>
                      </span>
                      <span>
                        High <b>{formatDistance(route.high_miles, unitSystem)}</b>
                      </span>
                      <span className={route.no_travel ? 'no-travel' : 'safe-label'}>
                        {route.no_travel ? 'NO TRAVEL' : 'ELIGIBLE'}
                      </span>
                    </div>

                  </button>
                ))}

              </aside>

            </section>

            {selectedRoute && (
              <section className="checkpoint-panel panel">

                <div className="checkpoint-head">
                  <div>
                    <span className="step-tag">03 / WEATHER DETAILS</span>
                    <h3>
                      Checkpoint conditions
                      <small> — {selectedRoute.name}</small>
                    </h3>
                  </div>

                  <span className="checkpoint-count">
                    {selectedRoute.checkpoints.length} CHECKPOINTS
                  </span>
                </div>

                <div className="table-scroll">
                  <table>

                    <thead>
                      <tr>
                        <th>CHECKPOINT</th>
                        <th>EST. ARRIVAL</th>
                        <th><Wind size={13} /> WIND</th>
                        <th><CloudRain size={13} /> RAIN</th>
                        <th><Snowflake size={13} /> SNOW</th>
                        <th>RISK LEVEL</th>
                      </tr>
                    </thead>

                    <tbody>
                      {selectedRoute.checkpoints.map((checkpoint, index) => (
                        <tr key={index}>
                          <td>
                            <b>
                              {formatDistance(checkpoint.distance_miles, unitSystem)}
                            </b>
                            <small>Along route</small>
                          </td>

                          <td>
                            {new Date(checkpoint.eta).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </td>

                          <td>{formatWind(checkpoint.wind_mph, unitSystem)}</td>

                          <td>
                            {formatPrecipitation(checkpoint.rain_in_hr, unitSystem)}
                          </td>

                          <td>
                            {formatPrecipitation(checkpoint.snow_in_hr, unitSystem)}
                          </td>

                          <td>
                            <span
                              className="risk-pill"
                              style={{
                                color: colors[checkpoint.risk],
                                background: `${colors[checkpoint.risk]}18`
                              }}
                            >
                              {checkpoint.risk}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>

                  </table>
                </div>

                <div className="logic-note">
                  <ShieldCheck size={16} />
                  <span>
                    <b>Recommendation logic:</b>
                    {' '}Fewest severe miles → fewest high miles →
                    lowest average risk → shortest travel time.
                    A route with any No Travel checkpoint is excluded
                    when an eligible alternative exists.
                  </span>
                </div>

              </section>
            )}

          </>
        )}

        {!searched && !busy && (
          <section className="empty-state">
            <div className="empty-icon">
              <Navigation size={25} />
            </div>

            <h3>Your route intelligence starts here</h3>

            <p>
              Enter locations worldwide to generate route alternatives,
              forecast checkpoint weather and find the safest eligible route.
            </p>

            <div className="empty-features">
              <span><Globe size={14} /> Worldwide locations</span>
              <span><CloudRain size={14} /> Weather checkpoints</span>
              <span><ShieldCheck size={14} /> Load-aware risk</span>
            </div>
          </section>
        )}

        <footer>
          <span>SPOTTER <b>GLOBAL ROUTE INTELLIGENCE</b></span>
          <span>
            Weather by Open-Meteo · Maps © OpenStreetMap · Routing by OSRM
          </span>
        </footer>

      </main>
    </div>
  );
}
