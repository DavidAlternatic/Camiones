import { useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { Collapse, Tooltip, Typography } from '@mui/material';
import { makeStyles } from 'tss-react/mui';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import SegmentAddress from '../reports/components/SegmentAddress';
import {
  TACHO_STATES,
  formatDuration,
  formatMoment,
  summarizeSegments,
} from '../reports/common/tachoActivity';
import {
  RISK_KINDS,
  RISK_TYPES,
  countRisks,
  describeRiskCounts,
  formatRiskMoment,
} from '../reports/common/riskEvents';

// Resumen del trayecto en la repetición de ruta: inicio y fin (hora y
// dirección), barra con los estados del tacógrafo a lo largo del día y la
// lista de tramos. Debajo, los avisos de riesgo (frenadas, giros, exceso
// de velocidad, ralentí) con su hora y tipo. Click en cualquier elemento
// lleva la repetición a ese punto.

const useStyles = makeStyles()((theme) => ({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1),
    marginTop: theme.spacing(1),
    paddingTop: theme.spacing(1),
    borderTop: `1px solid ${theme.palette.divider}`,
  },
  ends: {
    display: 'grid',
    gridTemplateColumns: 'auto 1fr',
    columnGap: theme.spacing(1),
    rowGap: theme.spacing(0.75),
  },
  endRow: {
    display: 'contents',
    cursor: 'pointer',
    '& > *:hover': { color: theme.palette.primary.main },
  },
  endLabel: {
    fontWeight: 700,
    fontSize: 12,
    lineHeight: '18px',
    whiteSpace: 'nowrap',
  },
  endText: {
    fontSize: 12,
    lineHeight: '18px',
    minWidth: 0,
  },
  bar: {
    position: 'relative',
    height: 14,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: theme.palette.action.hover,
  },
  barPiece: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    minWidth: 1,
    cursor: 'pointer',
    '&:hover': { filter: 'brightness(1.15)' },
  },
  cursor: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    marginLeft: -1,
    backgroundColor: theme.palette.text.primary,
    pointerEvents: 'none',
  },
  totals: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(0.5, 1.5),
  },
  total: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    fontSize: 12,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
    flexShrink: 0,
  },
  riskTrack: {
    position: 'relative',
    height: 10,
    marginTop: -4,
  },
  riskTick: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 3,
    marginLeft: -1.5,
    borderRadius: 1,
    cursor: 'pointer',
    '&:hover': { transform: 'scaleX(1.8)' },
  },
  riskHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.75),
    cursor: 'pointer',
    userSelect: 'none',
    fontSize: 13,
    fontWeight: 600,
  },
  riskChevron: {
    marginLeft: 'auto',
    transition: 'transform 150ms',
  },
  riskChips: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(0.5),
    margin: theme.spacing(0.75, 0),
  },
  riskChip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    padding: '1px 8px',
    borderRadius: 10,
    border: '1px solid',
    fontSize: 12,
    cursor: 'pointer',
    userSelect: 'none',
  },
  riskList: {
    maxHeight: '24vh',
    overflowY: 'auto',
    margin: theme.spacing(0, -2),
    borderTop: `1px solid ${theme.palette.divider}`,
  },
  riskItem: {
    display: 'grid',
    gridTemplateColumns: '10px auto 1fr',
    columnGap: theme.spacing(1),
    alignItems: 'baseline',
    padding: theme.spacing(0.5, 2),
    cursor: 'pointer',
    borderLeft: '3px solid transparent',
    '&:hover': { backgroundColor: theme.palette.action.hover },
  },
  riskTime: {
    fontSize: 12,
    fontWeight: 600,
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
  riskText: {
    fontSize: 12,
    minWidth: 0,
  },
  riskSub: {
    gridColumn: '3 / 4',
    fontSize: 12,
    color: theme.palette.text.secondary,
  },
  riskBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 2,
    marginLeft: 6,
    fontSize: 11,
    fontWeight: 600,
    color: RISK_TYPES.hardBraking.color,
  },
  list: {
    maxHeight: '28vh',
    overflowY: 'auto',
    margin: theme.spacing(0, -2),
    borderTop: `1px solid ${theme.palette.divider}`,
  },
  item: {
    display: 'grid',
    gridTemplateColumns: '10px 1fr auto',
    columnGap: theme.spacing(1),
    alignItems: 'baseline',
    padding: theme.spacing(0.75, 2),
    cursor: 'pointer',
    borderLeft: '3px solid transparent',
    '&:hover': { backgroundColor: theme.palette.action.hover },
  },
  itemActive: {
    backgroundColor: theme.palette.action.selected,
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: 600,
  },
  itemTime: {
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: theme.palette.text.secondary,
  },
  itemAddress: {
    gridColumn: '2 / 4',
    fontSize: 12,
    color: theme.palette.text.secondary,
  },
  empty: {
    fontSize: 12,
  },
}));

export const segmentLabel = (segment) =>
  TACHO_STATES[segment.key].label + (segment.noCard ? ' · sin tarjeta' : '');

const ReplayStates = ({
  positions,
  segments,
  risks = [],
  hiddenRisks,
  onToggleRisk,
  riskIndexOf,
  index,
  indexOf,
  onSeek,
}) => {
  const { classes, cx } = useStyles();
  const [risksOpen, setRisksOpen] = useState(true);

  const first = positions[0];
  const last = positions[positions.length - 1];
  const startTime = dayjs(first.fixTime).valueOf();
  const endTime = dayjs(last.fixTime).valueOf();
  const multiDay = !dayjs(startTime).isSame(endTime, 'day');
  const clock = (ms) => dayjs(ms).format(multiDay ? 'DD/MM HH:mm' : 'HH:mm');

  const { totals } = useMemo(() => summarizeSegments(segments), [segments]);
  const states = Object.keys(TACHO_STATES).filter((key) => totals[key].count > 0);

  const barStart = segments.length ? Math.min(segments[0].start, startTime) : startTime;
  const barEnd = segments.length ? Math.max(segments[segments.length - 1].end, endTime) : endTime;
  const span = Math.max(1, barEnd - barStart);

  const riskCounts = useMemo(() => countRisks(risks), [risks]);
  const visibleRisks = risks.filter((risk) => !hiddenRisks?.has(risk.kind));
  const clockSeconds = (ms) => dayjs(ms).format(multiDay ? 'DD/MM HH:mm:ss' : 'HH:mm:ss');

  const currentTime = dayjs(positions[index].fixTime).valueOf();
  let current = -1;
  segments.forEach((segment, i) => {
    if (segment.start <= currentTime) {
      current = i;
    }
  });

  return (
    <div className={classes.root}>
      <div className={classes.ends}>
        <div className={classes.endRow} onClick={() => onSeek(0)}>
          <span className={classes.endLabel} style={{ color: '#2e7d32' }}>
            ▶ Inicio {clock(startTime)}
          </span>
          <span className={classes.endText}>
            <SegmentAddress point={first} />
          </span>
        </div>
        <div className={classes.endRow} onClick={() => onSeek(positions.length - 1)}>
          <span className={classes.endLabel} style={{ color: '#c62828' }}>
            ■ Fin {clock(endTime)}
          </span>
          <span className={classes.endText}>
            <SegmentAddress point={last} />
          </span>
        </div>
      </div>

      {!segments.length ? (
        <Typography className={classes.empty} color="textSecondary">
          Sin datos del tacógrafo en este trayecto.
        </Typography>
      ) : (
        <>
          <div className={classes.bar}>
            {segments.map((segment) => (
              <Tooltip
                key={segment.id}
                title={`${segmentLabel(segment)} · ${clock(segment.start)}–${clock(segment.end)} · ${formatDuration(segment.duration)}`}
              >
                <div
                  className={classes.barPiece}
                  style={{
                    left: `${((segment.start - barStart) / span) * 100}%`,
                    width: `${(segment.duration / span) * 100}%`,
                    backgroundColor: TACHO_STATES[segment.key].color,
                    opacity: segment.noCard ? 0.55 : 1,
                  }}
                  onClick={() => onSeek(indexOf(segment.startPoint))}
                />
              </Tooltip>
            ))}
            <div
              className={classes.cursor}
              style={{ left: `${((currentTime - barStart) / span) * 100}%` }}
            />
          </div>
          {visibleRisks.length > 0 && (
            <div className={classes.riskTrack}>
              {visibleRisks.map((risk) => (
                <Tooltip
                  key={risk.id}
                  title={`${RISK_TYPES[risk.kind].label} · ${clockSeconds(risk.time)}${risk.detail ? ` · ${risk.detail}` : ''}`}
                >
                  <div
                    className={classes.riskTick}
                    style={{
                      left: `${((risk.time - barStart) / span) * 100}%`,
                      backgroundColor: RISK_TYPES[risk.kind].color,
                    }}
                    onClick={() => onSeek(riskIndexOf(risk))}
                  />
                </Tooltip>
              ))}
            </div>
          )}

          <div className={classes.totals}>
            {states.map((key) => (
              <span key={key} className={classes.total}>
                <span
                  className={classes.swatch}
                  style={{ backgroundColor: TACHO_STATES[key].color }}
                />
                {TACHO_STATES[key].label} <b>{formatDuration(totals[key].duration)}</b>
              </span>
            ))}
          </div>

          <div className={classes.list}>
            {segments.map((segment, i) => (
              <div
                key={segment.id}
                className={cx(classes.item, i === current && classes.itemActive)}
                style={i === current ? { borderLeftColor: TACHO_STATES[segment.key].color } : null}
                onClick={() => onSeek(indexOf(segment.startPoint))}
                title={`${formatMoment(segment.start)} – ${formatMoment(segment.end)}`}
              >
                <span
                  className={classes.swatch}
                  style={{
                    backgroundColor: TACHO_STATES[segment.key].color,
                    opacity: segment.noCard ? 0.55 : 1,
                  }}
                />
                <span className={classes.itemTitle}>
                  {segmentLabel(segment)}{' '}
                  <span style={{ fontWeight: 400 }}>· {formatDuration(segment.duration)}</span>
                  {segment.risks?.length > 0 && (
                    <span className={classes.riskBadge} title={describeRiskCounts(segment.risks)}>
                      <WarningAmberIcon sx={{ fontSize: 13 }} />
                      {segment.risks.length}
                    </span>
                  )}
                </span>
                <span className={classes.itemTime}>
                  {clock(segment.start)}–{segment.open ? 'ahora' : clock(segment.end)}
                </span>
                <span className={classes.itemAddress}>
                  <SegmentAddress point={segment.startPoint} />
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className={classes.riskHeader} onClick={() => setRisksOpen((open) => !open)}>
        <WarningAmberIcon
          sx={{ fontSize: 18 }}
          style={{ color: risks.length ? RISK_TYPES.hardBraking.color : undefined }}
        />
        Avisos de riesgo
        <span style={{ fontWeight: 400 }}>· {risks.length}</span>
        {risks.length > 0 && (
          <ExpandMoreIcon
            fontSize="small"
            className={classes.riskChevron}
            style={{ transform: risksOpen ? 'rotate(180deg)' : 'none' }}
          />
        )}
      </div>
      {!risks.length ? (
        <Typography className={classes.empty} color="textSecondary">
          Sin avisos de riesgo en este trayecto.
        </Typography>
      ) : (
        <Collapse in={risksOpen} unmountOnExit>
          <div className={classes.riskChips}>
            {RISK_KINDS.filter((kind) => riskCounts[kind]).map((kind) => {
              const hidden = hiddenRisks?.has(kind);
              const { color, label } = RISK_TYPES[kind];
              return (
                <span
                  key={kind}
                  className={classes.riskChip}
                  style={{
                    borderColor: color,
                    color: hidden ? undefined : '#fff',
                    backgroundColor: hidden ? 'transparent' : color,
                    opacity: hidden ? 0.6 : 1,
                  }}
                  title={hidden ? 'Mostrar' : 'Ocultar'}
                  onClick={() => onToggleRisk?.(kind)}
                >
                  {label} <b>{riskCounts[kind]}</b>
                </span>
              );
            })}
          </div>
          <div className={classes.riskList}>
            {visibleRisks.map((risk) => {
              const active = riskIndexOf(risk) === index;
              const { color, label } = RISK_TYPES[risk.kind];
              return (
                <div
                  key={risk.id}
                  className={cx(classes.riskItem, active && classes.itemActive)}
                  style={active ? { borderLeftColor: color } : null}
                  onClick={() => onSeek(riskIndexOf(risk))}
                  title={formatRiskMoment(risk.time)}
                >
                  <span className={classes.swatch} style={{ backgroundColor: color }} />
                  <span className={classes.riskTime}>{clockSeconds(risk.time)}</span>
                  <span className={classes.riskText}>
                    <b>{label}</b>
                    {risk.detail && ` · ${risk.detail}`}
                  </span>
                  <span className={classes.riskSub}>
                    {risk.segment ? segmentLabel(risk.segment) : 'Fuera de tramo del tacógrafo'}
                    {active && risk.position && (
                      <>
                        {' · '}
                        <SegmentAddress point={risk.position} />
                      </>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </Collapse>
      )}
    </div>
  );
};

export default ReplayStates;
