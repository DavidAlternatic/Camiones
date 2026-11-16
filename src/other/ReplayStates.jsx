import { useMemo } from 'react';
import dayjs from 'dayjs';
import { Tooltip, Typography } from '@mui/material';
import { makeStyles } from 'tss-react/mui';
import SegmentAddress from '../reports/components/SegmentAddress';
import {
  TACHO_STATES,
  formatDuration,
  formatMoment,
  summarizeSegments,
} from '../reports/common/tachoActivity';

// Resumen del trayecto en la repetición de ruta: inicio y fin (hora y
// dirección), barra con los estados del tacógrafo a lo largo del día y la
// lista de tramos. Click en cualquier elemento lleva la repetición a ese punto.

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
  list: {
    maxHeight: '32vh',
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

const ReplayStates = ({ positions, segments, index, indexOf, onSeek }) => {
  const { classes, cx } = useStyles();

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
    </div>
  );
};

export default ReplayStates;
