import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { formatAddress } from '../../common/util/formatter';
import { usePreference } from '../../common/util/preferences';

// Geocodificación inversa automática para las filas del informe de
// actividad. Caché por coordenadas redondeadas (~10 m) y como mucho 3
// peticiones a la vez, para no saturar el geocodificador del servidor.
const cache = new Map();
const resolved = new Map();
const queue = [];
let active = 0;

const coordinatesKey = (latitude, longitude) => `${latitude.toFixed(4)},${longitude.toFixed(4)}`;

const pump = () => {
  while (active < 3 && queue.length) {
    const { latitude, longitude, key, resolve } = queue.shift();
    active += 1;
    const query = new URLSearchParams({ latitude, longitude });
    fetch(`/api/server/geocode?${query.toString()}`)
      .then((response) => (response.ok ? response.text() : ''))
      .catch(() => '')
      .then((text) => {
        const address = text.trim();
        if (address) {
          resolved.set(key, address);
        } else {
          cache.delete(key); // se reintentará en la próxima carga
        }
        resolve(address);
        active -= 1;
        pump();
      });
  }
};

const geocode = (latitude, longitude) => {
  const key = coordinatesKey(latitude, longitude);
  if (!cache.has(key)) {
    cache.set(
      key,
      new Promise((resolve) => {
        queue.push({ latitude, longitude, key, resolve });
        pump();
      }),
    );
  }
  return cache.get(key);
};

// Dirección ya conocida (para exportar a Excel) o null
export const knownAddress = (point) => {
  if (!point) {
    return null;
  }
  if (point.address) {
    return point.address;
  }
  return resolved.get(coordinatesKey(point.latitude, point.longitude)) ?? null;
};

const SegmentAddress = ({ point }) => {
  const geocoderEnabled = useSelector((state) => state.session.server.geocoderEnabled);
  const coordinateFormat = usePreference('coordinateFormat');

  const initial = knownAddress(point);
  const [fetched, setFetched] = useState({ point: null, address: null });

  const needsLookup = Boolean(point && !initial && geocoderEnabled);

  useEffect(() => {
    if (!needsLookup) {
      return undefined;
    }
    let alive = true;
    geocode(point.latitude, point.longitude).then((address) => {
      if (alive) {
        setFetched({ point, address });
      }
    });
    return () => {
      alive = false;
    };
  }, [point, needsLookup]);

  if (!point) {
    return '—';
  }
  if (initial) {
    return initial;
  }
  if (fetched.point === point && fetched.address) {
    return fetched.address;
  }
  const coordinates = formatAddress(
    { latitude: point.latitude, longitude: point.longitude },
    coordinateFormat,
  );
  if (needsLookup && fetched.point !== point) {
    return <span style={{ opacity: 0.6 }}>{coordinates}</span>;
  }
  return coordinates;
};

export default SegmentAddress;
