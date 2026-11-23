import dayjs from 'dayjs';
import fetchOrThrow from '../../common/util/fetchOrThrow';

// ── Avisos de riesgo de conducción (CAE TRA020) ─────────────────────
// Traccar ya los guarda en tc_events:
//   - type "alarm" con attributes.alarm = hardBraking / hardAcceleration /
//     hardCornering (green driving del FMC650, io253 + intensidad io254)
//     o idle (ralentí, atributo calculado desde io243)
//   - type "deviceOverspeed" (speedLimit del dispositivo, velocidad en nudos)
// Cada evento apunta a su posición (positionId), que es la que da la hora
// exacta, el lugar y el estado del tacógrafo en ese momento.

const KNOTS_TO_KMH = 1.852;

export const RISK_TYPES = {
  hardBraking: { label: 'Frenada brusca', color: '#dc2626' },
  hardAcceleration: { label: 'Aceleración brusca', color: '#db2777' },
  hardCornering: { label: 'Giro brusco', color: '#7c3aed' },
  overspeed: { label: 'Exceso de velocidad', color: '#0e7490' },
  idle: { label: 'Ralentí', color: '#57534e' },
};

export const RISK_KINDS = Object.keys(RISK_TYPES);

export const riskMarker = (kind) => `marker-alert-${kind}`;

const ALARMS = ['hardBraking', 'hardAcceleration', 'hardCornering', 'idle'];

export const fetchRiskEvents = async (deviceId, from, to) => {
  const query = new URLSearchParams({ deviceId, from, to });
  query.append('type', 'alarm');
  query.append('type', 'deviceOverspeed');
  ALARMS.forEach((alarm) => query.append('alarm', alarm));
  const response = await fetchOrThrow(`/api/reports/events?${query.toString()}`, {
    headers: { Accept: 'application/json' },
  });
  return response.json();
};

const decimal = (value, digits) => value.toFixed(digits).replace('.', ',');

const riskDetail = (kind, event, position) => {
  if (kind === 'overspeed') {
    const speed = Number(event.attributes?.speed ?? position?.speed);
    const limit = Number(event.attributes?.speedLimit);
    if (!Number.isFinite(speed)) {
      return '';
    }
    const kmh = Math.round(speed * KNOTS_TO_KMH);
    return Number.isFinite(limit)
      ? `${kmh} km/h (límite ${Math.round(limit * KNOTS_TO_KMH)})`
      : `${kmh} km/h`;
  }
  if (kind === 'idle') {
    return 'Motor en ralentí';
  }
  const intensity = Number(position?.attributes?.io254);
  return Number.isFinite(intensity) && intensity > 0
    ? `Intensidad ${decimal(intensity / 100, 2)} g`
    : '';
};

// Convierte los eventos de Traccar en avisos ordenados por hora.
// positions: las posiciones del mismo periodo (para hora, lugar y detalle).
export const buildRisks = (events, positions) => {
  const byId = new Map(positions.map((position) => [position.id, position]));
  const result = [];
  events.forEach((event) => {
    const kinds =
      event.type === 'deviceOverspeed'
        ? ['overspeed']
        : String(event.attributes?.alarm ?? '')
            .split(',')
            .filter((kind) => kind && kind !== 'overspeed' && RISK_TYPES[kind]);
    const position = byId.get(event.positionId) || null;
    kinds.forEach((kind) => {
      result.push({
        id: `${event.id}-${kind}`,
        eventId: event.id,
        kind,
        deviceId: event.deviceId,
        time: dayjs(position?.fixTime ?? event.eventTime).valueOf(),
        position,
        detail: riskDetail(kind, event, position),
      });
    });
  });
  return result.sort((a, b) => a.time - b.time);
};

// Reparte los avisos entre los tramos del tacógrafo: cada tramo recibe
// `risks` y cada aviso, `segment` (el tramo en el que ocurrió, o null si
// cayó fuera de cualquier tramo con datos del tacógrafo).
export const attachRisks = (segments, risks) => {
  const withRisks = segments.map((segment) => ({ ...segment, risks: [] }));
  const assigned = risks.map((risk) => {
    let segment = null;
    for (let i = withRisks.length - 1; i >= 0; i -= 1) {
      if (withRisks[i].start <= risk.time) {
        segment = risk.time <= withRisks[i].end ? withRisks[i] : null;
        break;
      }
    }
    const result = { ...risk, segment };
    segment?.risks.push(result);
    return result;
  });
  return { segments: withRisks, risks: assigned };
};

export const countRisks = (risks) => {
  const counts = {};
  risks.forEach((risk) => {
    counts[risk.kind] = (counts[risk.kind] || 0) + 1;
  });
  return counts;
};

// "2 Frenada brusca, 1 Giro brusco"
export const describeRiskCounts = (risks) => {
  const counts = countRisks(risks);
  return RISK_KINDS.filter((kind) => counts[kind])
    .map((kind) => `${counts[kind]} ${RISK_TYPES[kind].label}`)
    .join(', ');
};

export const formatRiskMoment = (ms) => dayjs(ms).format('DD/MM/YYYY HH:mm:ss');
