"use client";

import { Map as MapLibreMap, NavigationControl, setWorkerUrl, type GeoJSONSource, type MapMouseEvent, type PointLike } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { Driver, FleetStore } from "@/lib/fleet-store";
import { STALE_COLOR, STATUS } from "@/lib/status";

setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());

const TAP_RADIUS = 16;

interface Props {
  store: FleetStore;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const toGeoJson = (drivers: readonly Driver[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: drivers.map((d) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [d.lng, d.lat] },
    properties: { id: d.id, color: d.stale ? STALE_COLOR : STATUS[d.status].color },
  })),
});

/**
 * React creates the map once and never renders a marker. All drivers are one GeoJSON source drawn
 * by WebGL, and the store pushes new data straight into it.
 */
export function FleetMap({ store, selectedId, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);

  useEffect(() => {
    const instance = new MapLibreMap({
      container: container.current!,
      style: "https://tiles.openfreemap.org/styles/positron",
      center: [31.3, 30.05],
      zoom: 10.5,
      fadeDuration: 0, // cluster circles and their numbers move together
    });
    instance.addControl(new NavigationControl({ showCompass: false }), "top-right");

    let unsubscribe = () => {};
    instance.on("load", () => {
      const push = () => void instance.getSource<GeoJSONSource>("drivers")?.setData(toGeoJson(store.getView()));
      instance.addSource("drivers", {
        type: "geojson", data: toGeoJson(store.getView()), cluster: true, clusterMaxZoom: 12, clusterRadius: 45,
      });
      instance.addLayer({
        id: "clusters", type: "circle", source: "drivers", filter: ["has", "point_count"],
        paint: {
          "circle-color": "#14213a",
          "circle-radius": ["step", ["get", "point_count"], 15, 10, 20, 40, 27],
          "circle-stroke-width": 3, "circle-stroke-color": "#ffffff",
        },
      });
      instance.addLayer({
        id: "cluster-count", type: "symbol", source: "drivers", filter: ["has", "point_count"],
        layout: {
          "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Regular"],
          "text-size": 13, "text-allow-overlap": true,
        },
        paint: { "text-color": "#ffffff" },
      });
      instance.addLayer({
        id: "drivers", type: "circle", source: "drivers", filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["get", "color"], "circle-radius": 7,
          "circle-stroke-width": 2, "circle-stroke-color": "#ffffff",
        },
      });
      // A separate, unclustered source keeps the selected driver visible at every zoom.
      instance.addSource("selected", { type: "geojson", data: toGeoJson([]) });
      instance.addLayer({
        id: "selected", type: "circle", source: "selected",
        paint: {
          "circle-color": ["get", "color"], "circle-radius": 11,
          "circle-stroke-width": 4, "circle-stroke-color": "#14213a",
        },
      });
      unsubscribe = store.subscribe(push);
      setMap(instance);
    });

    instance.on("click", "clusters", async (event) => {
      const feature = event.features?.[0];
      if (feature?.geometry.type !== "Point") return;
      const [lng, lat] = feature.geometry.coordinates as [number, number];
      // The cluster may be gone by now, because positions change every second.
      const zoom = await instance
        .getSource<GeoJSONSource>("drivers")!
        .getClusterExpansionZoom(feature.properties.cluster_id)
        .catch(() => instance.getZoom() + 2);
      instance.easeTo({ center: [lng, lat], zoom });
    });
    for (const layer of ["clusters", "drivers"]) {
      instance.on("mouseenter", layer, () => void (instance.getCanvas().style.cursor = "pointer"));
      instance.on("mouseleave", layer, () => void (instance.getCanvas().style.cursor = ""));
    }

    return () => {
      unsubscribe();
      setMap(null);
      instance.remove();
    };
  }, [store]);

  useEffect(() => {
    if (!map) return;
    // Markers are small and moving, so a click within TAP_RADIUS pixels counts.
    const select = ({ point: { x, y } }: MapMouseEvent) => {
      const area: [PointLike, PointLike] = [[x - TAP_RADIUS, y - TAP_RADIUS], [x + TAP_RADIUS, y + TAP_RADIUS]];
      const id = map.queryRenderedFeatures(area, { layers: ["drivers"] })[0]?.properties.id;
      if (typeof id === "string") onSelect(id);
    };
    map.on("click", select);
    return () => void map.off("click", select);
  }, [map, onSelect]);

  useEffect(() => {
    if (!map) return;
    const find = () => store.getView().find((d) => d.id === selectedId);
    const push = () => {
      const driver = find();
      void map.getSource<GeoJSONSource>("selected")?.setData(toGeoJson(driver ? [driver] : []));
    };
    push();
    const driver = find();
    // Move the camera once, on selection. After that the user is free to pan.
    if (driver) map.easeTo({ center: [driver.lng, driver.lat], zoom: Math.max(map.getZoom(), 13) });
    return store.subscribe(push);
  }, [map, store, selectedId]);

  return <div ref={container} data-ready={map !== null} data-testid="map" className="h-full w-full" />;
}
