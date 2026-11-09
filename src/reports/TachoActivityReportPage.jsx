import { useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { useSelector } from 'react-redux';
import { useTheme } from '@mui/material/styles';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  Chip,
  IconButton,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { makeStyles } from 'tss-react/mui';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import GpsFixedIcon from '@mui/icons-material/GpsFixed';
import LocationSearchingIcon from '@mui/icons-material/LocationSearching';
import ReportFilter from './components/ReportFilter';
import ReportsMenu from './components/ReportsMenu';
import ResizeHandle from './components/ResizeHandle';
import SegmentAddress, { knownAddress } from './components/SegmentAddress';
import MapStatePoints from './components/MapStatePoints';
import PageLayout from '../common/components/PageLayout';
import TableShimmer from '../common/components/TableShimmer';
import useReportStyles from './common/useReportStyles';
import {
  MAIN_STATES,
  TACHO_STATES,
  buildSegments,
  formatDuration,
  formatMoment,
  summarizeSegments,
} from './common/tachoActivity';
import { useCatch, useCatchCallback } from '../reactHelper';
import fetchOrThrow from '../common/util/fetchOrThrow';
import exportExcel from '../common/util/exportExcel';
import { formatAddress } from '../common/util/formatter';
import { usePreference } from '../common/util/preferences';
import { deviceEquality } from '../common/util/deviceEquality';
import MapView from '../map/core/MapView';
import MapGeofence from '../map/MapGeofence';
import MapRoutePath from '../map/MapRoutePath';
import MapCamera from '../map/MapCamera';
import MapScale from '../map/MapScale';

const useStyles = makeStyles()((theme) => ({
  devices: {
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(2),
    padding: theme.spacing(0, 2, 2),
  },
  device: {
    overflow: 'hidden',
  },
  deviceHeader: {
    display: 'flex',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: theme.spacing(1, 2),
    padding: theme.spacing(2, 2, 1),
  },
  tiles: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
    gap: theme.spacing(1.5),
    padding: theme.spacing(1, 2, 2),
  },
  tile: {
    borderRadius: theme.shape.borderRadius * 1.5,
    border: `1px solid ${theme.palette.divider}`,
    borderLeftWidth: 5,
    padding: theme.spacing(1.25, 1.5),
  },
  tileValue: {
    fontSize: '1.35rem',
    fontWeight: 700,
    lineHeight: 1.3,
  },
  bar: {
    display: 'flex',
    height: 10,
    borderRadius: 5,
    overflow: 'hidden',
    margin: theme.spacing(0, 2, 2),
    backgroundColor: theme.palette.action.hover,
  },
  accordion: {
    '&.MuiAccordion-root': {
      boxShadow: 'none',
      borderTop: `1px solid ${theme.palette.divider}`,
      borderRadius: 0,
      margin: 0,
    },
    '&::before': { display: 'none' },
  },
  summaryContent: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    flexWrap: 'wrap',
  },
  swatch: {
    width: 12,
    height: 12,
    borderRadius: 3,
    flexShrink: 0,
  },
  details: {
    padding: 0,
    overflowX: 'auto',
  },
  row: {
    cursor: 'pointer',
  },
  empty: {
    padding: theme.spacing(2),
  },
  mapToolbar: {
    position: 'absolute',
    top: theme.spacing(1),
    left: theme.spacing(1),
    right: theme.spacing(6),
    zIndex: 2,
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(1),
    pointerEvents: 'none',
    '& > *': { pointerEvents: 'auto' },
  },
  mapHint: {
    fontSize: 12,
    padding: theme.spacing(0.5, 1),
    borderRadius: theme.shape.borderRadius,
    backgroundColor: 'rgba(255,255,255,0.88)',
    color: '#334155',
    boxShadow: '0 1px 4px rgba(0,0,0,0.2)',
    [theme.breakpoints.down('sm')]: { display: 'none' },
  },
}));

const timeRange = (segment) => {
  const sameDay = dayjs(segment.start).isSame(segment.end, 'day');
  const endText = sameDay ? dayjs(segment.end).format('HH:mm') : formatMoment(segment.end);
  return `${formatMoment(segment.start)} – ${segment.open ? 'ahora' : endText}`;
};

const segmentMarkers = (segment, selected, showDevice) => {
  const state = TACHO_STATES[segment.key];
  const title = state.label + (segment.noCard ? ' · sin tarjeta' : '');
  const extra = [
    `${segment.open ? 'En curso · ' : ''}${formatDuration(segment.duration)}`,
    ...(showDevice ? [segment.deviceName] : []),
  ];
  const point = (where, image, markerTitle, lines) => ({
    key: `${segment.id}:${where}`,
    latitude: segment[`${where}Point`].latitude,
    longitude: segment[`${where}Point`].longitude,
    image,
    color: state.color,
    title: markerTitle,
    lines,
  });
  if (segment.key === 'driving' && selected) {
    return [
      point('start', 'start-success', 'Inicio de conducción', [
        formatMoment(segment.start),
        ...extra,
      ]),
      point('end', 'finish-error', segment.open ? 'Conduciendo ahora' : 'Fin de conducción', [
        segment.open ? 'En curso' : formatMoment(segment.end),
        ...extra,
      ]),
    ];
  }
  return [point('start', state.marker, title, [timeRange(segment), ...extra])];
};

const SegmentTable = ({ stateKey, segments, selected, onSelect }) => {
  const { classes } = useStyles();
  const { classes: reportClasses } = useReportStyles();
  const driving = stateKey === 'driving';

  return (
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell className={reportClasses.columnAction} />
          <TableCell>Inicio</TableCell>
          <TableCell>Fin</TableCell>
          <TableCell>Duración</TableCell>
          {driving ? (
            <>
              <TableCell>Ubicación inicio</TableCell>
              <TableCell>Ubicación fin</TableCell>
            </>
          ) : (
            <TableCell>Ubicación</TableCell>
          )}
        </TableRow>
      </TableHead>
      <TableBody>
        {segments.map((segment) => {
          const isSelected = selected?.id === segment.id;
          return (
            <TableRow
              key={segment.id}
              hover
              selected={isSelected}
              className={classes.row}
              onClick={() => onSelect(isSelected ? null : segment)}
            >
              <TableCell className={reportClasses.columnAction} padding="none">
                <IconButton size="small" title="Ver en el mapa">
                  {isSelected ? (
                    <GpsFixedIcon fontSize="small" />
                  ) : (
                    <LocationSearchingIcon fontSize="small" />
                  )}
                </IconButton>
              </TableCell>
              <TableCell>{formatMoment(segment.start)}</TableCell>
              <TableCell>
                {segment.open ? (
                  <Chip size="small" color="primary" variant="outlined" label="En curso" />
                ) : (
                  formatMoment(segment.end)
                )}
              </TableCell>
              <TableCell>
                {formatDuration(segment.duration)}
                {segment.noCard && (
                  <Typography variant="caption" color="textSecondary" display="block">
                    Sin tarjeta
                  </Typography>
                )}
              </TableCell>
              <TableCell>
                <SegmentAddress point={segment.startPoint} />
              </TableCell>
              {driving && (
                <TableCell>
                  <SegmentAddress point={segment.endPoint} />
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
};

const DeviceSummary = ({ report, selected, onSelect }) => {
  const { classes } = useStyles();
  const { device, segments, from, until } = report;
  const { totals, total } = useMemo(() => summarizeSegments(segments), [segments]);

  const states = MAIN_STATES.concat(totals.available.count ? ['available'] : []);
  const [expanded, setExpanded] = useState(() => new Set(['driving']));
  const toggle = (key) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });

  return (
    <Paper variant="outlined" className={classes.device}>
      <div className={classes.deviceHeader}>
        <Typography variant="h6">{device.name}</Typography>
        <Typography variant="body2" color="textSecondary">
          {formatMoment(from)} – {formatMoment(until)}
          {total > 0 && ` · ${formatDuration(total)} registradas`}
        </Typography>
      </div>
      {!segments.length ? (
        <Typography className={classes.empty} color="textSecondary">
          Sin datos del tacógrafo en este periodo.
        </Typography>
      ) : (
        <>
          <div className={classes.tiles}>
            {states.map((key) => {
              const state = TACHO_STATES[key];
              const { duration, count } = totals[key];
              const percent = total ? Math.round((duration / total) * 100) : 0;
              return (
                <div key={key} className={classes.tile} style={{ borderLeftColor: state.color }}>
                  <Typography variant="body2" color="textSecondary">
                    {state.label}
                  </Typography>
                  <div className={classes.tileValue} style={{ color: state.color }}>
                    {formatDuration(duration)}
                  </div>
                  <Typography variant="caption" color="textSecondary">
                    {percent}% · {count} {count === 1 ? 'tramo' : 'tramos'}
                  </Typography>
                </div>
              );
            })}
          </div>
          <div className={classes.bar} title="Reparto del tiempo registrado">
            {states.map((key) =>
              totals[key].duration > 0 ? (
                <div
                  key={key}
                  style={{
                    flexGrow: totals[key].duration,
                    backgroundColor: TACHO_STATES[key].color,
                  }}
                />
              ) : null,
            )}
          </div>
          {states.map((key) => {
            const state = TACHO_STATES[key];
            const list = segments.filter((segment) => segment.key === key);
            return (
              <Accordion
                key={key}
                className={classes.accordion}
                expanded={expanded.has(key)}
                onChange={() => toggle(key)}
                disableGutters
                slotProps={{ transition: { unmountOnExit: true } }}
              >
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <div className={classes.summaryContent}>
                    <span className={classes.swatch} style={{ backgroundColor: state.color }} />
                    <Typography fontWeight={600}>{state.label}</Typography>
                    <Typography color="textSecondary">
                      {formatDuration(totals[key].duration)} · {list.length}{' '}
                      {list.length === 1 ? 'tramo' : 'tramos'}
                    </Typography>
                  </div>
                </AccordionSummary>
                <AccordionDetails className={classes.details}>
                  {list.length ? (
                    <SegmentTable
                      stateKey={key}
                      segments={list}
                      selected={selected}
                      onSelect={onSelect}
                    />
                  ) : (
                    <Typography className={classes.empty} color="textSecondary">
                      Ningún tramo en este periodo.
                    </Typography>
                  )}
                </AccordionDetails>
              </Accordion>
            );
          })}
        </>
      )}
    </Paper>
  );
};

const TachoActivityReportPage = () => {
  const { classes } = useStyles();
  const { classes: reportClasses } = useReportStyles();
  const theme = useTheme();
  const coordinateFormat = usePreference('coordinateFormat');

  const devices = useSelector(
    (state) => state.devices.items,
    deviceEquality(['id', 'name', 'groupId']),
  );

  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(null);

  const onShow = useCatchCallback(
    async ({ deviceIds, groupIds, from, to }) => {
      const ids = new Set(deviceIds);
      Object.values(devices).forEach((device) => {
        if (groupIds.includes(device.groupId)) {
          ids.add(device.id);
        }
      });
      setLoading(true);
      setSelected(null);
      try {
        const results = await Promise.all(
          [...ids]
            .filter((id) => devices[id])
            .map(async (id) => {
              const query = new URLSearchParams({ deviceId: id, from, to });
              const response = await fetchOrThrow(`/api/positions?${query.toString()}`, {
                headers: { Accept: 'application/json' },
              });
              const positions = await response.json();
              return {
                device: devices[id],
                from,
                until: Math.min(Date.parse(to), Date.now()),
                segments: buildSegments(positions, to).map((segment) => ({
                  ...segment,
                  deviceName: devices[id].name,
                })),
              };
            }),
        );
        results.sort((a, b) => a.device.name.localeCompare(b.device.name));
        setReports(results);
      } finally {
        setLoading(false);
      }
    },
    [devices],
  );

  const onExport = useCatch(async () => {
    const address = (point) =>
      point ? knownAddress(point) || formatAddress(point, coordinateFormat) : '';
    const sheets = new Map();
    reports.forEach(({ device, segments }) => {
      if (!segments.length) {
        return;
      }
      sheets.set(
        device.name.slice(0, 31),
        segments.map((segment) => ({
          Estado: TACHO_STATES[segment.key].label + (segment.noCard ? ' (sin tarjeta)' : ''),
          Inicio: formatMoment(segment.start),
          Fin: segment.open ? 'En curso' : formatMoment(segment.end),
          Duración: formatDuration(segment.duration),
          Minutos: Math.round(segment.duration / 60000),
          'Ubicación inicio': address(segment.startPoint),
          'Ubicación fin': segment.key === 'driving' ? address(segment.endPoint) : '',
        })),
      );
    });
    await exportExcel('Actividad del tacógrafo', 'actividad-tacografo.xlsx', sheets, theme);
  });

  const allSegments = useMemo(() => reports.flatMap((report) => report.segments), [reports]);

  const markers = useMemo(() => {
    const showDevice = reports.length > 1;
    return selected
      ? segmentMarkers(selected, true, showDevice)
      : allSegments.flatMap((segment) => segmentMarkers(segment, false, showDevice));
  }, [selected, allSegments, reports.length]);

  const route = useMemo(
    () =>
      selected?.key === 'driving'
        ? [...selected.points, selected.endPoint].filter(
            (point, index, list) => index === 0 || point !== list[index - 1],
          )
        : null,
    [selected],
  );

  const cameraPoints = useMemo(() => {
    if (route) {
      return route;
    }
    return markers.length ? markers : null;
  }, [route, markers]);

  const showMap = !loading && allSegments.length > 0;

  return (
    <PageLayout menu={<ReportsMenu />} breadcrumbs={['reportTitle', 'reportTachoActivity']}>
      <div className={reportClasses.container}>
        {showMap && (
          <>
            <div className={reportClasses.containerMap} style={{ position: 'relative' }}>
              <MapView>
                <MapGeofence />
                {route && <MapRoutePath positions={route} />}
                <MapStatePoints markers={markers} />
                {cameraPoints && <MapCamera positions={cameraPoints} />}
              </MapView>
              <MapScale />
              <div className={classes.mapToolbar}>
                {selected && (
                  <Button
                    size="small"
                    variant="contained"
                    color="inherit"
                    onClick={() => setSelected(null)}
                  >
                    Ver todos los puntos
                  </Button>
                )}
                <span className={classes.mapHint}>
                  Click en un punto para fijar su ficha · Ctrl + click para comparar varios
                </span>
              </div>
            </div>
            <ResizeHandle />
          </>
        )}
        <div className={reportClasses.containerMain}>
          <div className={reportClasses.header}>
            <ReportFilter
              onShow={onShow}
              onExport={onExport}
              deviceType="multiple"
              loading={loading}
              formats={['xlsx']}
            />
          </div>
          {loading ? (
            <Box sx={{ px: 2 }}>
              <Table>
                <TableBody>
                  <TableShimmer columns={5} />
                </TableBody>
              </Table>
            </Box>
          ) : (
            <div className={classes.devices}>
              {reports.map((report) => (
                <DeviceSummary
                  key={report.device.id}
                  report={report}
                  selected={selected}
                  onSelect={setSelected}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </PageLayout>
  );
};

export default TachoActivityReportPage;
