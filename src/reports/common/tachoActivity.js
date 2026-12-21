import dayjs from 'dayjs';

// ── Actividad del tacógrafo (Teltonika FMC650) ─────────────────────
// Mismos códigos IO que el popup y la línea temporal de index.html:
//   io184 = Driver 1 Working State (0=Descanso, 1=Disponible, 2=Trabajo, 3=Conduciendo)
//   io187 = Driver 1 Card Presence (0 = sin tarjeta)
const IO_STATE = 'io184';
const IO_CARD = 'io187';

const STATE_KEYS = ['rest', 'available', 'work', 'driving'];

export const TACHO_STATES = {
  driving: {
    label: 'Conduciendo',
    color: '#2563eb',
    marker: 'marker-arrow-driving',
  },
  rest: {
    label: 'Descansando',
    color: '#16a34a',
    marker: 'marker-square-resting',
  },
  work: {
    label: 'Trabajando',
    color: '#d97706',
    marker: 'marker-square-working',
  },
  available: {
    label: 'Disponible',
    color: '#64748b',
    marker: 'marker-square-neutral',
  },
  // Estados de vehículos sin tacógrafo (p. ej. furgonetas con FMC003): se
  // calculan con el contacto y el movimiento del GPS.
  idle: {
    label: 'Parado con motor encendido',
    color: '#ca8a04',
    marker: 'marker-square-warning',
  },
  parked: {
    label: 'Aparcado',
    color: '#64748b',
    marker: 'marker-square-neutral',
  },
};

// Los tres estados que se resumen siempre; "Disponible" solo aparece si hay tiempo en él
export const MAIN_STATES = ['driving', 'rest', 'work'];

// Estados que se resumen para un vehículo sin datos de tacógrafo
export const GPS_STATES = ['driving', 'idle', 'parked'];

// Un vehículo sin tacógrafo no envía ninguna posición con io184/io187
export const hasTachoData = (positions) =>
  positions.some((position) => {
    const attributes = position.attributes || {};
    return attributes[IO_STATE] != null || attributes[IO_CARD] != null;
  });

// Velocidad (en nudos, como la guarda Traccar) a partir de la que se
// considera que el vehículo se mueve si el equipo no envía "motion"
const MOVING_SPEED_KNOTS = 3;

// Igual que en la línea temporal: los tramos de menos de 1 minuto son
// ruido del CAN y se absorben en el tramo anterior.
const MIN_SEGMENT_MS = 60000;

const stateOf = (position) => {
  const attributes = position.attributes || {};
  const card = attributes[IO_CARD];
  if (card != null && Number(card) === 0) {
    return { key: 'rest', noCard: true };
  }
  const state = attributes[IO_STATE];
  if (state == null) {
    return null;
  }
  return { key: STATE_KEYS[Number(state)] ?? 'rest', noCard: false };
};

// Sin tacógrafo: contacto + movimiento. Las posiciones 0,0 (sin GPS) se
// descartan para que no aparezcan tramos en mitad del océano.
const gpsStateOf = (position) => {
  if (!position.latitude && !position.longitude) {
    return null;
  }
  const attributes = position.attributes || {};
  const { ignition, motion } = attributes;
  if (ignition == null) {
    return null;
  }
  if (!ignition) {
    return { key: 'parked', noCard: false };
  }
  const moving = motion != null ? Boolean(motion) : position.speed > MOVING_SPEED_KNOTS;
  return { key: moving ? 'driving' : 'idle', noCard: false };
};

// Agrupa las posiciones en tramos consecutivos del mismo estado. Cada
// tramo guarda la posición donde empezó y la posición donde cambió al
// siguiente estado (para conducción: origen y destino).
export const buildSegments = (positions, toTime) => {
  const now = Date.now();
  const limit = Math.min(dayjs(toTime).valueOf(), now);

  const stateFn = hasTachoData(positions) ? stateOf : gpsStateOf;

  const raw = [];
  positions.forEach((position) => {
    const state = stateFn(position);
    if (!state) {
      return;
    }
    const time = dayjs(position.fixTime).valueOf();
    const last = raw[raw.length - 1];
    if (last && last.key === state.key && last.noCard === state.noCard) {
      last.points.push(position);
      return;
    }
    if (last) {
      last.end = time;
      last.endPoint = position;
    }
    raw.push({
      key: state.key,
      noCard: state.noCard,
      start: time,
      end: null,
      startPoint: position,
      endPoint: position,
      points: [position],
      open: false,
    });
  });

  const current = raw[raw.length - 1];
  if (current) {
    current.end = Math.max(current.start, limit);
    current.endPoint = current.points[current.points.length - 1];
    current.open = dayjs(toTime).valueOf() >= now;
  }

  const result = [];
  raw.forEach((segment) => {
    const previous = result[result.length - 1];
    const short = !segment.open && segment.end - segment.start < MIN_SEGMENT_MS;
    const sameState =
      previous && previous.key === segment.key && previous.noCard === segment.noCard;
    if (previous && (short || sameState)) {
      previous.end = segment.end;
      previous.endPoint = segment.endPoint;
      previous.open = segment.open;
      previous.points.push(...segment.points);
      previous.shortChanges += short ? 1 : segment.shortChanges || 0;
    } else {
      result.push({ ...segment, shortChanges: 0 });
    }
  });

  return result.map((segment, index) => ({
    ...segment,
    id: `${segment.startPoint.deviceId}-${segment.start}-${index}`,
    duration: segment.end - segment.start,
  }));
};

export const summarizeSegments = (segments) => {
  const totals = {};
  Object.keys(TACHO_STATES).forEach((key) => {
    totals[key] = { duration: 0, count: 0 };
  });
  segments.forEach((segment) => {
    totals[segment.key].duration += segment.duration;
    totals[segment.key].count += 1;
  });
  const total = segments.reduce((sum, segment) => sum + segment.duration, 0);
  return { totals, total };
};

export const formatDuration = (ms) => {
  const totalMinutes = Math.max(0, Math.round(ms / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${String(minutes).padStart(2, '0')}min` : `${minutes}min`;
};

export const formatMoment = (ms) => dayjs(ms).format('DD/MM/YYYY HH:mm');
