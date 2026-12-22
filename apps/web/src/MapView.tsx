import { useEffect, useRef, useState } from "react";
import { Map as MapLibre, Marker, NavigationControl, Popup, ScaleControl, setWorkerUrl, type GeoJSONSource, type MapMouseEvent } from "maplibre-gl";
import type * as GeoJSON from "geojson";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import styles from "./App.module.css";

setWorkerUrl(workerUrl);

type Feature = GeoJSON.Feature<GeoJSON.Geometry, Record<string, string | number | null>>;
interface MapData { mode: "clusters" | "parcels"; features: Feature[] }

// The synthetic region. There are no online tiles, only our own shapes.
const REGION: [number, number, number, number] = [-123.06, 45.24, -122.33, 45.77];
const EMPTY = { type: "FeatureCollection" as const, features: [] };
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error("The map data did not load.");
  return res.json();
}

function describe(p: Record<string, string | number | null>) {
  const box = document.createElement("div");
  const price = p.list_price === null || p.list_price === undefined ? "Not listed" : money.format(Number(p.list_price));
  for (const line of [`${p.address}, ${p.city}`, `${price} · ${String(p.status).replace("_", " ")}`,
    `${p.zoning_code}${p.lot_acres == null ? "" : ` · ${p.lot_acres} acres`}`]) {
    box.appendChild(document.createElement("div")).textContent = line;
  }
  return box;
}

export function MapView({ filters }: { filters: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre>();
  const [note, setNote] = useState("Loading map…");

  useEffect(() => {
    let created: MapLibre;
    try {
      created = new MapLibre({
        container: container.current!,
        style: { version: 8, sources: {}, layers: [{ id: "land", type: "background", paint: { "background-color": "#eef2ee" } }] },
        bounds: REGION,
        maxZoom: 19,
        attributionControl: false,
        dragRotate: false,
      });
    } catch {
      setNote("This browser cannot draw the map. The table below still works.");
      return;
    }
    created.addControl(new NavigationControl({ showCompass: false }));
    created.addControl(new ScaleControl({ unit: "imperial" }));
    created.on("load", () => {
      created.addSource("properties", { type: "geojson", data: EMPTY });
      created.addLayer({ id: "fill", type: "fill", source: "properties", filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#2f7d5f", "fill-opacity": 0.18 } });
      created.addLayer({ id: "outline", type: "line", source: "properties", filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "line-color": "#1f5c46", "line-width": 1 } });
      created.addLayer({ id: "points", type: "circle", source: "properties", filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-color": "#1f5c46", "circle-radius": 4, "circle-stroke-color": "#fff", "circle-stroke-width": 1 } });
      for (const layer of ["fill", "points"]) {
        created.on("click", layer, (event: MapMouseEvent & { features?: GeoJSON.Feature[] }) => {
          const properties = event.features?.[0]?.properties;
          if (properties) new Popup().setLngLat(event.lngLat).setDOMContent(describe({ list_price: null, ...properties })).addTo(created);
        });
        created.on("mouseenter", layer, () => { created.getCanvas().style.cursor = "pointer"; });
        created.on("mouseleave", layer, () => { created.getCanvas().style.cursor = ""; });
      }
      setMap(created);
    });
    return () => { created.remove(); setMap(undefined); };
  }, []);

  // A new search frames its matches.
  useEffect(() => {
    if (!map) return;
    if (!filters) {
      map.fitBounds(REGION, { duration: 0 });
      return;
    }
    const controller = new AbortController();
    getJson<{ bbox: typeof REGION | null }>(`/api/map/extent?${filters}`, controller.signal).then(
      ({ bbox }) => { if (bbox) map.fitBounds(bbox, { padding: 40, maxZoom: 16, duration: 0 }); },
      () => {},
    );
    return () => controller.abort();
  }, [map, filters]);

  // Reload whatever is visible after each move.
  useEffect(() => {
    if (!map) return;
    let controller = new AbortController();
    let markers: Marker[] = [];
    const clear = () => { markers.forEach((m) => m.remove()); markers = []; };

    const load = () => {
      controller.abort();
      controller = new AbortController();
      const b = map.getBounds();
      const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));
      const bbox = [clamp(b.getWest(), 180), clamp(b.getSouth(), 90), clamp(b.getEast(), 180), clamp(b.getNorth(), 90)].join();
      const query = new URLSearchParams(filters);
      query.set("bbox", bbox);
      query.set("zoom", map.getZoom().toFixed(2));

      getJson<MapData>(`/api/map?${query}`, controller.signal).then((data) => {
        clear();
        const source = map.getSource<GeoJSONSource>("properties")!;
        if (data.mode === "parcels") {
          source.setData({ type: "FeatureCollection", features: data.features });
          setNote(data.features.length ? "Click a parcel for details." : "No matching properties in this area.");
          return;
        }
        source.setData(EMPTY);
        for (const feature of data.features) {
          const count = Number(feature.properties.count);
          const at = (feature.geometry as GeoJSON.Point).coordinates as [number, number];
          const button = document.createElement("button");
          button.className = styles.cluster!;
          button.textContent = count.toLocaleString("en-US");
          button.style.width = button.style.height = `${Math.round(24 + Math.log10(count + 1) * 9)}px`;
          button.addEventListener("click", () => map.easeTo({ center: at, zoom: map.getZoom() + 2 }));
          const marker = new Marker({ element: button }).setLngLat(at).addTo(map);
          button.setAttribute("aria-label", `${count} properties, zoom in`);
          markers.push(marker);
        }
        setNote(data.features.length ? "Zoom in to see parcels." : "No matching properties in this area.");
      }).catch((error: Error) => { if (error.name !== "AbortError") setNote(error.message); });
    };

    map.on("moveend", load);
    load();
    return () => { map.off("moveend", load); controller.abort(); clear(); };
  }, [map, filters]);

  return (
    <section aria-label="Map" className={styles.mapSection}>
      <div ref={container} className={styles.map} />
      <p className={styles.note} role="status">{note}</p>
    </section>
  );
}
