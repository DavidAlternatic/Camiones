import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { IconButton, Paper, Slider, Toolbar, Typography } from '@mui/material';
import { makeStyles } from 'tss-react/mui';
import TuneIcon from '@mui/icons-material/Tune';
import DownloadIcon from '@mui/icons-material/Download';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import FastForwardIcon from '@mui/icons-material/FastForward';
import FastRewindIcon from '@mui/icons-material/FastRewind';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import MapView from '../map/core/MapView';
import MapRoutePath from '../map/MapRoutePath';
import MapRoutePoints from '../map/MapRoutePoints';
import MapPositions from '../map/MapPositions';
import { formatTime } from '../common/util/formatter';
import ReportFilter from '../reports/components/ReportFilter';
import { useTranslation } from '../common/components/LocalizationProvider';
import { useCatchCallback } from '../reactHelper';
import MapCamera from '../map/MapCamera';
import MapGeofence from '../map/MapGeofence';
import StatusCard from '../common/components/StatusCard';
import MapScale from '../map/MapScale';
import BackIcon from '../common/components/BackIcon';
import fetchOrThrow from '../common/util/fetchOrThrow';
import MapOverlay from '../map/overlay/MapOverlay';
import MapStatePoints from '../reports/components/MapStatePoints';
import {
  TACHO_STATES,
  buildSegments,
  formatDuration,
  formatMoment,
} from '../reports/common/tachoActivity';
import {
  RISK_TYPES,
  attachRisks,
  buildRisks,
  fetchRiskEvents,
  formatRiskMoment,
  riskMarker,
} from '../reports/common/riskEvents';
import ReplayStates, { segmentLabel } from './ReplayStates';

const useStyles = makeStyles()((theme) => ({
  root: {
    height: '100%',
  },
  sidebar: {
    display: 'flex',
    flexDirection: 'column',
    position: 'fixed',
    zIndex: 3,
    left: 0,
    top: 0,
    margin: theme.spacing(1.5),
    width: theme.dimensions.drawerWidthDesktop,
    [theme.breakpoints.down('md')]: {
      width: '100%',
      margin: 0,
    },
  },
  title: {
    flexGrow: 1,
  },
  slider: {
    width: '100%',
  },
  controls: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  formControlLabel: {
    height: '100%',
    width: '100%',
    paddingRight: theme.spacing(1),
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  content: {
    display: 'flex',
    flexDirection: 'column',
    padding: theme.spacing(2),
    [theme.breakpoints.down('md')]: {
      margin: theme.spacing(1),
    },
    [theme.breakpoints.up('md')]: {
      marginTop: theme.spacing(1),
    },
  },
}));

const ReplayPage = () => {
  const t = useTranslation();
  const { classes } = useStyles();
  const navigate = useNavigate();
  const timerRef = useRef();

  const [searchParams] = useSearchParams();

  const defaultDeviceId = useSelector((state) => state.devices.selectedId);

  const [positions, setPositions] = useState([]);
  const [events, setEvents] = useState([]);
  const [hiddenRisks, setHiddenRisks] = useState(() => new Set());
  const [index, setIndex] = useState(0);
  const [selectedDeviceId, setSelectedDeviceId] = useState(defaultDeviceId);
  const [showCard, setShowCard] = useState(false);
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);

  const loaded = Boolean(from && to && !loading && positions.length);

  const deviceName = useSelector((state) => {
    if (selectedDeviceId) {
      const device = state.devices.items[selectedDeviceId];
      if (device) {
        return device.name;
      }
    }
    return null;
  });

  useEffect(() => {
    if (!from && !to) {
      setPositions([]);
      setEvents([]);
    }
  }, [from, to, setPositions]);

  useEffect(() => {
    if (playing && positions.length > 0) {
      timerRef.current = setInterval(() => {
        setIndex((index) => index + 1);
      }, 500);
    } else {
      clearInterval(timerRef.current);
    }

    return () => clearInterval(timerRef.current);
  }, [playing, positions]);

  useEffect(() => {
    if (index >= positions.length - 1) {
      clearInterval(timerRef.current);
      setPlaying(false);
    }
  }, [index, positions]);

  // Tramos de estado del tacógrafo (io184) a lo largo del trayecto, con los
  // avisos de riesgo (frenadas, giros, exceso de velocidad...) de cada tramo
  const { segments, risks } = useMemo(
    () =>
      loaded
        ? attachRisks(buildSegments(positions, to), buildRisks(events, positions))
        : { segments: [], risks: [] },
    [loaded, positions, events, to],
  );

  const positionIndex = useMemo(
    () => new Map(positions.map((position, i) => [position, i])),
    [positions],
  );
  const indexOf = useCallback((position) => positionIndex.get(position) ?? 0, [positionIndex]);

  // Posición del aviso en la repetición; si no está entre las posiciones
  // cargadas, la más cercana en el tiempo
  const riskIndexOf = useCallback(
    (risk) => {
      if (risk.position && positionIndex.has(risk.position)) {
        return positionIndex.get(risk.position);
      }
      const next = positions.findIndex((position) => Date.parse(position.fixTime) >= risk.time);
      return next < 0 ? positions.length - 1 : next;
    },
    [positions, positionIndex],
  );

  const toggleRiskKind = useCallback(
    (kind) =>
      setHiddenRisks((current) => {
        const next = new Set(current);
        if (next.has(kind)) {
          next.delete(kind);
        } else {
          next.add(kind);
        }
        return next;
      }),
    [],
  );

  // Marcadores en el mapa: inicio, fin y cada cambio de estado
  const stateMarkers = useMemo(() => {
    if (!loaded) {
      return [];
    }
    const first = positions[0];
    const last = positions[positions.length - 1];
    const stateAt = (time) =>
      segments.filter((segment) => segment.start <= time).pop() || segments[0];
    const stateLine = (segment) => (segment ? [`Estado: ${segmentLabel(segment)}`] : []);
    const startState = stateAt(Date.parse(first.fixTime));
    const endState = stateAt(Date.parse(last.fixTime));
    const result = segments.slice(1).map((segment) => ({
      key: segment.id,
      latitude: segment.startPoint.latitude,
      longitude: segment.startPoint.longitude,
      image: TACHO_STATES[segment.key].marker,
      color: TACHO_STATES[segment.key].color,
      title: segmentLabel(segment),
      lines: [
        `${formatMoment(segment.start)} – ${segment.open ? 'ahora' : formatMoment(segment.end)}`,
        `${segment.open ? 'En curso · ' : ''}${formatDuration(segment.duration)}`,
      ],
    }));
    result.push({
      key: 'replay-start',
      latitude: first.latitude,
      longitude: first.longitude,
      image: 'start-success',
      color: '#2e7d32',
      title: 'Inicio del trayecto',
      lines: [formatMoment(Date.parse(first.fixTime)), ...stateLine(startState)],
    });
    result.push({
      key: 'replay-end',
      latitude: last.latitude,
      longitude: last.longitude,
      image: 'finish-error',
      color: '#c62828',
      title: 'Fin del trayecto',
      lines: [formatMoment(Date.parse(last.fixTime)), ...stateLine(endState)],
    });
    risks
      .filter((risk) => risk.position && !hiddenRisks.has(risk.kind))
      .forEach((risk) => {
        result.push({
          key: `risk-${risk.id}`,
          latitude: risk.position.latitude,
          longitude: risk.position.longitude,
          image: riskMarker(risk.kind),
          color: RISK_TYPES[risk.kind].color,
          title: RISK_TYPES[risk.kind].label,
          lines: [
            formatRiskMoment(risk.time),
            ...(risk.detail ? [risk.detail] : []),
            ...(risk.segment ? [`Estado: ${segmentLabel(risk.segment)}`] : []),
          ],
        });
      });
    return result;
  }, [loaded, positions, segments, risks, hiddenRisks]);

  const onPointClick = useCallback(
    (_, index) => {
      setIndex(index);
    },
    [setIndex],
  );

  const onMarkerClick = useCallback(
    (positionId) => {
      setShowCard(!!positionId);
    },
    [setShowCard],
  );

  const onShow = useCatchCallback(
    async ({ deviceIds, from, to }) => {
      const deviceId = deviceIds.find(() => true);
      setLoading(true);
      setSelectedDeviceId(deviceId);
      const query = new URLSearchParams({ deviceId, from, to });
      try {
        const [response, events] = await Promise.all([
          fetchOrThrow(`/api/positions?${query.toString()}`),
          // Si fallan los avisos, la repetición se muestra igual
          fetchRiskEvents(deviceId, from, to).catch(() => []),
        ]);
        setIndex(0);
        // Las posiciones en 0,0 (equipo arrancando sin GPS) no se pueden borrar
        // del histórico (bloqueo CAE), así que se ocultan aquí para que la ruta
        // no salte al golfo de Guinea.
        const positions = (await response.json()).filter(
          (position) => position.latitude !== 0 || position.longitude !== 0,
        );
        setEvents(events);
        setPositions(positions);
        if (!positions.length) {
          throw Error(t('sharedNoData'));
        }
        setFilterOpen(false);
      } finally {
        setLoading(false);
      }
    },
    [t],
  );

  const handleDownload = () => {
    const query = new URLSearchParams({ deviceId: selectedDeviceId, from, to });
    window.location.assign(`/api/positions/kml?${query.toString()}`);
  };

  return (
    <div className={classes.root}>
      <MapView>
        <MapOverlay />
        <MapGeofence />
        <MapRoutePath positions={positions} />
        <MapRoutePoints positions={positions} onClick={onPointClick} showSpeedControl />
        <MapStatePoints markers={stateMarkers} />
        {index < positions.length && (
          <MapPositions
            positions={[positions[index]]}
            onMarkerClick={onMarkerClick}
            titleField="fixTime"
          />
        )}
      </MapView>
      <MapScale />
      <MapCamera positions={positions} />
      <div className={classes.sidebar}>
        <Paper elevation={3} square>
          <Toolbar>
            <IconButton edge="start" sx={{ mr: 2 }} onClick={() => navigate(-1)}>
              <BackIcon />
            </IconButton>
            <Typography variant="h6" className={classes.title}>
              {t('reportReplay')}
            </Typography>
            {loaded && (
              <>
                <IconButton onClick={handleDownload}>
                  <DownloadIcon />
                </IconButton>
                <IconButton edge="end" onClick={() => setFilterOpen((open) => !open)}>
                  <TuneIcon />
                </IconButton>
              </>
            )}
          </Toolbar>
        </Paper>
        <Paper className={classes.content} square>
          {loaded && !filterOpen && (
            <>
              <Typography variant="subtitle1" align="center">
                {deviceName}
              </Typography>
              <Slider
                className={classes.slider}
                max={positions.length - 1}
                step={null}
                marks={positions.map((_, index) => ({ value: index }))}
                value={index}
                onChange={(_, index) => setIndex(index)}
              />
              <div className={classes.controls}>
                <Typography variant="caption">{`${index + 1}/${positions.length}`}</Typography>
                <IconButton
                  onClick={() => setIndex((index) => index - 1)}
                  disabled={playing || index <= 0}
                >
                  <FastRewindIcon />
                </IconButton>
                <IconButton
                  onClick={() => setPlaying(!playing)}
                  disabled={index >= positions.length - 1}
                >
                  {playing ? <PauseIcon /> : <PlayArrowIcon />}
                </IconButton>
                <IconButton
                  onClick={() => setIndex((index) => index + 1)}
                  disabled={playing || index >= positions.length - 1}
                >
                  <FastForwardIcon />
                </IconButton>
                <Typography variant="caption">
                  {formatTime(positions[index].fixTime, 'seconds')}
                </Typography>
              </div>
              <ReplayStates
                positions={positions}
                segments={segments}
                risks={risks}
                hiddenRisks={hiddenRisks}
                onToggleRisk={toggleRiskKind}
                riskIndexOf={riskIndexOf}
                index={index}
                indexOf={indexOf}
                onSeek={(i) => {
                  setPlaying(false);
                  setIndex(i);
                }}
              />
            </>
          )}
          <div style={{ display: loaded && !filterOpen ? 'none' : 'block' }}>
            <ReportFilter onShow={onShow} deviceType="single" loading={loading} />
          </div>
        </Paper>
      </div>
      {showCard && index < positions.length && (
        <StatusCard
          deviceId={selectedDeviceId}
          position={positions[index]}
          onClose={() => setShowCard(false)}
          disableActions
        />
      )}
    </div>
  );
};

export default ReplayPage;
