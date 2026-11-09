import { useEffect, useId, useRef } from 'react';
import { useTheme } from '@mui/material/styles';
import { useMediaQuery } from '@mui/material';
import maplibregl from 'maplibre-gl';
import { map } from '../../map/core/MapView';
import { useAttributePreference } from '../../common/util/preferences';
import { toMapCoordinates } from '../../map/core/mapUtil';

// Puntos de estado del tacógrafo en el mapa del informe de actividad.
//  - Ratón encima: ficha con el estado y la hora.
//  - Click: la ficha se queda fija hasta hacer click en otro punto o en el mapa.
//  - Ctrl (o Cmd) + click: añade o quita fichas fijas, para comparar varios puntos.
//
// markers: [{ key, latitude, longitude, image, color, title, lines: [string] }]

const buildContent = (marker, theme) => {
  const root = document.createElement('div');
  root.style.cssText = `font: 13px ${theme.typography.fontFamily}; color: #1a1d27; min-width: 150px;`;

  const head = document.createElement('div');
  head.style.cssText = 'display:flex;align-items:center;gap:6px;font-weight:700;margin-bottom:3px;';
  const dot = document.createElement('span');
  dot.style.cssText = `width:10px;height:10px;border-radius:3px;flex-shrink:0;background:${marker.color};`;
  const title = document.createElement('span');
  title.textContent = marker.title;
  head.append(dot, title);
  root.append(head);

  marker.lines.forEach((text, index) => {
    const line = document.createElement('div');
    line.textContent = text;
    line.style.cssText = index === 0 ? 'font-weight:600;' : 'color:#64748b;font-size:12px;';
    root.append(line);
  });
  return root;
};

const MapStatePoints = ({ markers }) => {
  const id = useId();
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up('md'));
  const iconScale = useAttributePreference('iconScale', desktop ? 0.75 : 1);

  const markersRef = useRef(new Map());
  const dataRef = useRef({ type: 'FeatureCollection', features: [] });
  const pinnedRef = useRef(new Map());
  const hoverRef = useRef(null);

  useEffect(() => {
    const pinned = pinnedRef.current;

    const makePopup = (marker, fixed) =>
      new maplibregl.Popup({
        closeButton: fixed,
        closeOnClick: false,
        offset: 16,
        maxWidth: '280px',
      })
        .setLngLat(toMapCoordinates(marker.longitude, marker.latitude))
        .setDOMContent(buildContent(marker, theme));

    const hideHover = () => {
      hoverRef.current?.remove();
      hoverRef.current = null;
    };

    const unpin = (key) => {
      const popup = pinned.get(key);
      pinned.delete(key);
      popup?.remove();
    };

    const pin = (key) => {
      const marker = markersRef.current.get(key);
      if (!marker || pinned.has(key)) {
        return;
      }
      const popup = makePopup(marker, true).addTo(map);
      popup.on('close', () => {
        if (pinned.get(key) === popup) {
          pinned.delete(key);
        }
      });
      pinned.set(key, popup);
    };

    map.addSource(id, { type: 'geojson', data: dataRef.current });
    map.addLayer({
      id,
      type: 'symbol',
      source: id,
      layout: {
        'icon-image': '{image}',
        'icon-size': iconScale,
        'icon-allow-overlap': true,
      },
    });

    const onMove = (event) => {
      const key = event.features?.[0]?.properties?.key;
      map.getCanvas().style.cursor = 'pointer';
      const marker = markersRef.current.get(key);
      if (!marker || pinned.has(key)) {
        hideHover();
        return;
      }
      if (hoverRef.current?.markerKey === key) {
        return;
      }
      hideHover();
      hoverRef.current = makePopup(marker, false).addTo(map);
      hoverRef.current.markerKey = key;
    };

    const onLeave = () => {
      map.getCanvas().style.cursor = '';
      hideHover();
    };

    const onClick = (event) => {
      const multi = event.originalEvent.ctrlKey || event.originalEvent.metaKey;
      const feature = map.getLayer(id)
        ? map.queryRenderedFeatures(event.point, { layers: [id] })[0]
        : null;
      const key = feature?.properties?.key;
      hideHover();
      if (!key) {
        if (!multi) {
          [...pinned.keys()].forEach(unpin);
        }
        return;
      }
      if (multi) {
        if (pinned.has(key)) {
          unpin(key);
        } else {
          pin(key);
        }
      } else {
        [...pinned.keys()].filter((other) => other !== key).forEach(unpin);
        pin(key);
      }
    };

    map.on('mousemove', id, onMove);
    map.on('mouseleave', id, onLeave);
    map.on('click', onClick);

    return () => {
      map.off('mousemove', id, onMove);
      map.off('mouseleave', id, onLeave);
      map.off('click', onClick);
      hideHover();
      [...pinned.keys()].forEach(unpin);
      map.getCanvas().style.cursor = '';
      if (map.getLayer(id)) {
        map.removeLayer(id);
      }
      if (map.getSource(id)) {
        map.removeSource(id);
      }
    };
  }, [id, iconScale, theme]);

  useEffect(() => {
    markersRef.current = new Map(markers.map((marker) => [marker.key, marker]));
    // Las fichas de puntos que ya no están en el mapa se quitan
    [...pinnedRef.current.entries()].forEach(([key, popup]) => {
      if (!markersRef.current.has(key)) {
        pinnedRef.current.delete(key);
        popup.remove();
      }
    });
    hoverRef.current?.remove();
    hoverRef.current = null;
    dataRef.current = {
      type: 'FeatureCollection',
      features: markers.map(({ key, latitude, longitude, image }) => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: toMapCoordinates(longitude, latitude),
        },
        properties: { key, image },
      })),
    };
    map.getSource(id)?.setData(dataRef.current);
  }, [markers, id]);

  return null;
};

export default MapStatePoints;
