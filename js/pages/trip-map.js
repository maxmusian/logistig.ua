import * as locations from "../data/locations.js";
import { getTripPosition, getTripProgress } from "../data/trip-progress.js";
import { element, locationLabel } from "./order-ui.js";

const LEAFLET_SCRIPT_URL = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
const TILE_LAYER_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
let leafletPromise = null;

function loadLeaflet() {
  if (globalThis.L) return Promise.resolve(globalThis.L);
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("Час очікування карти вичерпано."));
    }, 7000);
    script.src = LEAFLET_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timeout);
      if (settled) return;
      settled = true;
      if (globalThis.L) resolve(globalThis.L);
      else reject(new Error("Бібліотека карти не завантажилася."));
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      if (settled) return;
      settled = true;
      reject(new Error("Не вдалося завантажити бібліотеку карти."));
    };
    document.head.append(script);
  }).catch((error) => {
    leafletPromise = null;
    throw error;
  });
  return leafletPromise;
}

function progressLabel(trip) {
  return `${getTripProgress(trip).toFixed(0)}% маршруту пройдено`;
}

export function mountTripMap(container, trip) {
  const section = element("section", "trip-map-section");
  section.append(
    element("h2", "", "Маршрут на карті"),
    element("p", "trip-map__status", "Завантажую карту. Якщо вона недоступна, маршрутні пункти залишаться у списку."),
  );
  const status = section.querySelector(".trip-map__status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const mapContainer = element("div", "trip-map");
  mapContainer.setAttribute("role", "application");
  mapContainer.setAttribute("aria-label", `Карта маршруту рейсу ${trip.number}`);
  const fallback = element("div", "trip-map__fallback");
  fallback.append(element("h3", "", "Пункти маршруту"));
  const stopList = element("ol");
  const stopLocations = trip.stops.map((id) => locations.get(id)).filter(Boolean);
  stopLocations.forEach((location) => {
    stopList.append(element("li", "", locationLabel(location)));
  });
  fallback.append(stopList);
  section.append(mapContainer, fallback);
  container.append(section);

  let disposed = false;
  let map = null;
  let marker = null;
  let refreshTimer = null;
  let fallbackTimer = null;
  let tileLoaded = false;

  const showFallback = (message) => {
    if (disposed) return;
    if (map) {
      map.remove();
      map = null;
    }
    mapContainer.hidden = true;
    fallback.hidden = false;
    status.textContent = message;
  };
  const updatePosition = () => {
    const position = getTripPosition(trip, locations.list());
    if (!position || !marker || !map) return;
    marker.setLatLng([position.latitude, position.longitude]);
    marker.setPopupContent(`${progressLabel(trip)} · умовне положення`);
  };

  loadLeaflet().then((leaflet) => {
    if (disposed) return;
    const routePoints = stopLocations.map((location) => [location.latitude, location.longitude]);
    if (routePoints.length < 2) {
      showFallback("Для цього рейсу недостатньо координат; показано список пунктів.");
      return;
    }

    map = leaflet.map(mapContainer, { scrollWheelZoom: false });
    const routeLine = leaflet.polyline(routePoints, { color: "#12658a", weight: 4, opacity: 0.85 }).addTo(map);
    stopLocations.forEach((location, index) => {
      const markerNode = element("span", "", `${index + 1}. ${locationLabel(location)}`);
      leaflet.marker(routePoints[index], { title: markerNode.textContent }).addTo(map).bindPopup(markerNode);
    });
    const currentPosition = getTripPosition(trip, locations.list());
    if (currentPosition) {
      const vehicleLabel = element("span", "", `${progressLabel(trip)} · умовне положення`);
      marker = leaflet.circleMarker([currentPosition.latitude, currentPosition.longitude], {
        radius: 8,
        color: "#8a3d12",
        fillColor: "#f29b38",
        fillOpacity: 1,
        weight: 2,
      }).addTo(map).bindPopup(vehicleLabel);
    }
    map.fitBounds(routeLine.getBounds(), { padding: [24, 24] });

    const tiles = leaflet.tileLayer(TILE_LAYER_URL, {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    });
    tiles.on("tileload", () => {
      if (disposed || tileLoaded || !map) return;
      tileLoaded = true;
      window.clearTimeout(fallbackTimer);
      fallback.hidden = true;
      status.textContent = "Карту маршруту завантажено.";
      map.invalidateSize();
      refreshTimer = window.setInterval(updatePosition, 15000);
    });
    tiles.addTo(map);
    fallbackTimer = window.setTimeout(() => {
      if (!tileLoaded) showFallback("Карта недоступна. Показано список пунктів маршруту.");
    }, 7000);
  }).catch(() => {
    showFallback("Карта недоступна. Показано список пунктів маршруту.");
  });

  return () => {
    disposed = true;
    window.clearTimeout(fallbackTimer);
    window.clearInterval(refreshTimer);
    if (map) map.remove();
    section.remove();
  };
}
