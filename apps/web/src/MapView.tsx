import { useEffect, useRef, useState } from "react";
import { Map as MapLibre, Marker, NavigationControl, Popup, ScaleControl, setWorkerUrl, type GeoJSONSource, type MapMouseEvent } from "maplibre-gl";
import type * as GeoJSON from "geojson";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import styles from "./App.module.css";
import { formatDistance, pathFeet, type Point } from "./measure";

setWorkerUrl(workerUrl);

type Feature = GeoJSON.Feature<GeoJSON.Geometry, Record<string, string | number | null>>;
interface MapData { mode: "clusters" | "parcels"; features: Feature[] }

// The synthetic region. There are no online tiles, only our own shapes.
const REGION: [number, number, number, number] = [-123.06, 45.24, -122.33, 45.77];
const EMPTY = { type: "FeatureCollection" as const, features: [] };
const readArea = (value: string | null): Point[] =>
  value ? value.split(";").map((pair) => pair.split(",").map(Number) as Point) : [];

// A saved outline is a polygon. Points still being clicked are a line with its corners.
function outline(points: Point[], state: "saved" | "drawing" | "measuring"): GeoJSON.FeatureCollection {
  const shape = (geometry: GeoJSON.Geometry) => ({ type: "Feature" as const, geometry, properties: {} });
  if (points.length === 0) return EMPTY;
  const ring = [...points, points[0]!];
  if (state === "saved") return { type: "FeatureCollection", features: [shape({ type: "Polygon", coordinates: [ring] })] };
  const features = points.map((coordinates) => shape({ type: "Point", coordinates }));
  if (points.length > 1) features.push(shape({ type: "LineString", coordinates: state === "drawing" && points.length > 2 ? ring : points }));
  return { type: "FeatureCollection", features };
}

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

export function MapView({ filters, onAreaChange }: { filters: string; onAreaChange: (area: string | null) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre>();
  const [note, setNote] = useState("Loading map…");
  // The tool collecting clicks, if any: outlining an area or measuring a path.
  const [tool, setTool] = useState<{ kind: "area" | "measure"; points: Point[] } | null>(null);
  const picking = tool !== null;
  const pickingRef = useRef(picking);
  pickingRef.current = picking;
  const draft = tool?.kind === "area" ? tool.points : null;
  const path = tool?.kind === "measure" ? tool.points : null;
  const framed = useRef<{ map: MapLibre; rest: string }>(undefined);
  const area = new URLSearchParams(filters).get("area");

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
          if (properties && !pickingRef.current) new Popup().setLngLat(event.lngLat).setDOMContent(describe({ list_price: null, ...properties })).addTo(created);
        });
        created.on("mouseenter", layer, () => { if (!pickingRef.current) created.getCanvas().style.cursor = "pointer"; });
        created.on("mouseleave", layer, () => { if (!pickingRef.current) created.getCanvas().style.cursor = ""; });
      }
      created.addSource("area", { type: "geojson", data: EMPTY });
      created.addLayer({ id: "area-fill", type: "fill", source: "area", filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#c2621d", "fill-opacity": 0.08 } });
      created.addLayer({ id: "area-line", type: "line", source: "area", filter: ["!=", ["geometry-type"], "Point"],
        paint: { "line-color": "#c2621d", "line-width": 2, "line-dasharray": [3, 2] } });
      created.addLayer({ id: "area-points", type: "circle", source: "area", filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-color": "#c2621d", "circle-radius": 5, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
      created.addSource("measure", { type: "geojson", data: EMPTY });
      created.addLayer({ id: "measure-line", type: "line", source: "measure", filter: ["!=", ["geometry-type"], "Point"],
        paint: { "line-color": "#1d5fbf", "line-width": 2 } });
      created.addLayer({ id: "measure-points", type: "circle", source: "measure", filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-color": "#1d5fbf", "circle-radius": 5, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
      setMap(created);
    });
    return () => { created.remove(); setMap(undefined); };
  }, []);

  useEffect(() => {
    map?.getSource<GeoJSONSource>("area")!.setData(draft ? outline(draft, "drawing") : outline(readArea(area), "saved"));
    map?.getSource<GeoJSONSource>("measure")!.setData(outline(path ?? [], "measuring"));
  }, [map, draft, path, area]);

  useEffect(() => {
    if (!map || !picking) return;
    const add = (event: MapMouseEvent) => {
      const { lng, lat } = event.lngLat.wrap();
      const point: Point = [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
      setTool((current) => (current && current.points.length < 50 ? { ...current, points: [...current.points, point] } : current));
    };
    map.on("click", add);
    map.doubleClickZoom.disable();
    map.getCanvas().style.cursor = "crosshair";
    return () => {
      map.off("click", add);
      map.doubleClickZoom.enable();
      map.getCanvas().style.cursor = "";
    };
  }, [map, picking]);

  // A new search frames its matches. A new area alone leaves the view where you drew it.
  useEffect(() => {
    if (!map) return;
    const others = new URLSearchParams(filters);
    others.delete("area");
    const rest = others.toString();
    if (framed.current?.map === map && framed.current.rest === rest) return;
    framed.current = { map, rest };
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
    <section aria-label="Map" className={picking ? `${styles.mapSection} ${styles.drawing}` : styles.mapSection}>
      <div ref={container} className={styles.map} />
      <div className={styles.areaBar}>
        {tool ? (
          <>
            {draft ? (
              <button disabled={draft.length < 3} onClick={() => {
                onAreaChange(draft.map((p) => p.join()).join(";"));
                setTool(null);
              }}>Finish area</button>
            ) : (
              <button onClick={() => setTool(null)}>Done</button>
            )}
            <button className={styles.secondary} disabled={!tool.points.length}
              onClick={() => setTool({ ...tool, points: tool.points.slice(0, -1) })}>Undo point</button>
            {draft && <button className={styles.secondary} onClick={() => setTool(null)}>Cancel</button>}
          </>
        ) : (
          <>
            <button className={styles.secondary} disabled={!map} onClick={() => setTool({ kind: "area", points: [] })}>
              {area ? "Redraw area" : "Draw area"}
            </button>
            {area && <button className={styles.secondary} onClick={() => onAreaChange(null)}>Clear area</button>}
            <button className={styles.secondary} disabled={!map} onClick={() => setTool({ kind: "measure", points: [] })}>
              Measure distance
            </button>
          </>
        )}
        <p className={styles.note} role="status">
          {draft ? `Click the map to outline an area, 3 points or more. ${draft.length} added.`
            : path ? (path.length < 2 ? "Click the map to measure, 2 points or more."
              : `Total ${formatDistance(pathFeet(path))}${path.length > 2 ? `, last leg ${formatDistance(pathFeet(path.slice(-2)))}` : ""}.`)
            : area ? `Showing the drawn area. ${note}` : note}
        </p>
      </div>
    </section>
  );
}
