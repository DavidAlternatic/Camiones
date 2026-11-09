import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { formatAddress } from '../../common/util/formatter';
import { usePreference } from '../../common/util/preferences';

// Direcciones del informe de actividad.
//
// La dirección que da Traccar (/api/server/geocode) descarta el polígono
// industrial, así que aquí se consulta Nominatim directamente (el mismo
// servicio que usa el servidor) y se arma la dirección a mano:
//   - Calle precisa:     "Calle Hernán Cortés 13, Polígono Industrial X, Zaragoza"
//   - Calle no precisa:  "Polígono Industrial X, Fuenlabrada (Madrid) · cerca de Camino Y"
// Si Nominatim no responde, se usa la dirección de Traccar.
//
// Nominatim pide como máximo 1 petición por segundo: las consultas van en
// cola de una en una y el resultado se guarda en el navegador.

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/reverse';
const MIN_INTERVAL_MS = 1100;
// Más lejos que esto de la calle encontrada, la calle no se considera fiable
const PRECISE_DISTANCE_M = 75;
const STORAGE_KEY = 'tacho-address-v1';
const STORAGE_LIMIT = 3000;

const memory = new Map();
const pending = new Map();
const queue = [];
let busy = false;
let lastRequest = 0;

const coordinatesKey = (latitude, longitude) => `${latitude.toFixed(4)},${longitude.toFixed(4)}`;

const loadStorage = () => {
  try {
    Object.entries(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')).forEach(([key, value]) =>
      memory.set(key, value),
    );
  } catch {
    // sin almacenamiento local: solo caché en memoria
  }
};
loadStorage();

let saveTimer = null;
const saveStorage = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const entries = [...memory.entries()].slice(-STORAGE_LIMIT);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch {
      // almacenamiento lleno o bloqueado
    }
  }, 1000);
};

const distanceMeters = (lat1, lon1, lat2, lon2) => {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const STREET_FIELDS = ['road', 'pedestrian', 'footway', 'path', 'cycleway', 'square'];
const STREET_TYPES = new Set(['road', ...STREET_FIELDS]);

export const formatNominatim = (result, latitude, longitude) => {
  const address = result?.address;
  if (!address) {
    return null;
  }
  const streetField = STREET_FIELDS.find((field) => address[field]);
  let street = streetField ? address[streetField] : null;
  if (!street && STREET_TYPES.has(result.addresstype) && result.name) {
    street = result.name;
  }
  const area = address.industrial || address.commercial || address.retail || null;
  const town =
    address.city || address.town || address.village || address.municipality || address.hamlet;
  const province = address.province || address.county || address.state;

  const distance =
    result.lat != null
      ? distanceMeters(latitude, longitude, Number(result.lat), Number(result.lon))
      : 0;
  const precise = street && distance <= PRECISE_DISTANCE_M;

  if (precise) {
    const streetText = address.house_number ? `${street} ${address.house_number}` : street;
    return [streetText, area, town].filter(Boolean).join(', ');
  }

  const locality = area || address.suburb || address.neighbourhood || address.quarter;
  const townText = town && province && province !== town ? `${town} (${province})` : town;
  const text = [locality, townText].filter(Boolean).join(', ');
  if (!text) {
    return street || null;
  }
  return street ? `${text} · cerca de ${street}` : text;
};

const lookup = async ({ latitude, longitude }) => {
  try {
    const query = new URLSearchParams({
      format: 'jsonv2',
      lat: latitude,
      lon: longitude,
      zoom: 18,
      addressdetails: 1,
      'accept-language': 'es',
    });
    const response = await fetch(`${NOMINATIM_URL}?${query.toString()}`);
    if (response.ok) {
      const text = formatNominatim(await response.json(), latitude, longitude);
      if (text) {
        return text;
      }
    }
  } catch {
    // se usa la dirección de Traccar
  }
  try {
    const query = new URLSearchParams({ latitude, longitude });
    const response = await fetch(`/api/server/geocode?${query.toString()}`);
    return response.ok ? (await response.text()).trim() : '';
  } catch {
    return '';
  }
};

const pump = async () => {
  if (busy) {
    return;
  }
  busy = true;
  while (queue.length) {
    const job = queue.shift();
    const wait = lastRequest + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    lastRequest = Date.now();
    const address = await lookup(job);
    if (address) {
      memory.set(job.key, address);
      saveStorage();
    }
    pending.delete(job.key);
    job.resolve(address);
  }
  busy = false;
};

const geocode = (latitude, longitude) => {
  const key = coordinatesKey(latitude, longitude);
  if (memory.has(key)) {
    return Promise.resolve(memory.get(key));
  }
  if (!pending.has(key)) {
    pending.set(
      key,
      new Promise((resolve) => {
        queue.push({ latitude, longitude, key, resolve });
        pump();
      }),
    );
  }
  return pending.get(key);
};

// Dirección ya conocida (para exportar a Excel) o null
export const knownAddress = (point) => {
  if (!point) {
    return null;
  }
  return memory.get(coordinatesKey(point.latitude, point.longitude)) ?? point.address ?? null;
};

const SegmentAddress = ({ point }) => {
  const geocoderEnabled = useSelector((state) => state.session.server.geocoderEnabled);
  const coordinateFormat = usePreference('coordinateFormat');

  const cached = point ? memory.get(coordinatesKey(point.latitude, point.longitude)) : null;
  const [fetched, setFetched] = useState({ point: null, address: null });

  const needsLookup = Boolean(point && !cached && geocoderEnabled);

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
  if (cached) {
    return cached;
  }
  if (fetched.point === point && fetched.address) {
    return fetched.address;
  }
  const fallback = point.address || formatAddress(point, coordinateFormat);
  if (needsLookup && fetched.point !== point) {
    return <span style={{ opacity: 0.6 }}>{fallback}</span>;
  }
  return fallback;
};

export default SegmentAddress;
