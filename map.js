import { t, label, count, metric, language } from "./i18n.js";

export const keyOf = p => `${p.lat},${p.lon}`;

export function createAtlas(onChoose) {
  const map = L.map("map", {
    crs: L.CRS.EPSG4326, zoomSnap: 0, maxZoom: 9, scrollWheelZoom: false,
    maxBounds: [[-130, -205], [130, 205]], maxBoundsViscosity: 1, preferCanvas: true,
    trackResize: false
  });
  map.zoomControl.setPosition("bottomright");
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  map.attributionControl.addAttribution('<a href="https://naturalearthdata.com">Natural Earth</a> &middot; <a href="https://geonames.org">GeoNames</a>');
  const grid = { color: "#679499", opacity: 0.19, weight: 1, interactive: false };
  for (let lon = -180; lon <= 180; lon += 30) L.polyline([[-90, lon], [90, lon]], grid).addTo(map);
  for (let lat = -60; lat <= 90; lat += 30) L.polyline([[lat, -180], [lat, 180]], grid).addTo(map);
  const markers = L.layerGroup().addTo(map);
  let places = [];
  let selected = new Set();

  function reset() {
    map.invalidateSize({ pan: false });
    const zoom = Math.log2((map.getSize().x - 36) / 512);
    if (!Number.isFinite(zoom)) return;
    map.setMinZoom(zoom).setView([8, 0], zoom, { animate: false });
  }

  function draw() {
    markers.clearLayers();
    const groups = [];
    const bounds = map.getBounds().pad(0.1);
    // Combine nearby markers in screen pixels, never by altering their source coordinates.
    for (const entry of places) {
      const { lat, lon } = entry.place;
      if (!bounds.contains([lat, lon])) continue;
      const xy = map.latLngToLayerPoint([lat, lon]);
      const group = groups.find(g => g.xy.distanceTo(xy) < 35);
      if (group) {
        group.entries.push(entry);
        group.total += entry.count;
      } else {
        groups.push({ xy, entries: [entry], total: entry.count });
      }
    }
    for (const { entries, total } of groups) {
      const active = entries.find(e => selected.has(keyOf(e.place)));
      const { place } = active ?? entries[0];
      const size = total >= 100 ? 34 : total >= 10 ? 28 : total > 1 ? 23 : 13;
      const extra = entries.length > 1 ? ` +${count(entries.length - 1)}` : "";
      const caption = `${label(place)}${extra} · ${metric(t.reports, total)}`;
      const icon = L.divIcon({
        className: `cluster${active ? " active" : ""}${total === 1 ? " single" : ""}`,
        iconSize: [size, size], html: total === 1 ? "" : count(total)
      });
      const tip = document.createElement("span");
      tip.textContent = caption;
      tip.dir = "auto";
      tip.lang = language;
      const marker = L.marker([place.lat, place.lon], { icon, keyboard: true, title: caption })
        .bindTooltip(tip, { direction: "top", offset: [0, -size / 2] })
        .on("click", () => onChoose(entries)).addTo(markers);
      marker.getElement().setAttribute("aria-label", caption);
    }
  }

  map.on("moveend", draw);
  reset();
  new ResizeObserver(() => {
    if (map.getContainer().clientWidth) reset();
  }).observe(map.getContainer());

  async function loadLand() {
    const response = await fetch("/world.json");
    if (!response.ok) throw new Error(`World map unavailable (${response.status})`);
    const world = await response.json();
    L.geoJSON(world, {
      coordsToLatLng: ([x, y]) => L.latLng(-y, x),
      interactive: false, smoothFactor: 0.45,
      style: { color: "#1c4048", fillColor: "#48767a", fillOpacity: 1, weight: 0.75 }
    }).addTo(map);
  }
  loadLand().catch(error => {
    const box = document.querySelector("#mapError");
    box.hidden = false;
    console.error(error);
    box.textContent = `${t.map}: ${t.unavailable}`;
  });

  return {
    reset,
    show(entries, keys) {
      for (const [selector, text] of [[".leaflet-control-zoom-in", t.zoomIn], [".leaflet-control-zoom-out", t.zoomOut]]) {
        const button = map.getContainer().querySelector(selector);
        button.title = text;
        button.setAttribute("aria-label", text);
      }
      places = entries;
      selected = keys;
      draw();
    },
    focus(entries) {
      if (!entries.length) return reset();
      const points = entries.map(e => [e.place.lat, e.place.lon]);
      const zoom = entries.length > 1 ? map.getZoom() + 1.6 : entries[0].place.type === "country" ? 2.7 : 5;
      map.setView(points[0], Math.max(map.getZoom(), zoom), { animate: false });
    }
  };
}
