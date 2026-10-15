# Indicador de estado FMC650

Bloque `fmc650-status.html` que añade la sección «Estado FMC650» al popup del camión (`#tacho-popup`).
Se inyecta en el `index.html` del contenedor `flota_traccar` entre `<!-- BEGIN FMC650-STATUS -->` y `<!-- END FMC650-STATUS -->`.

```bash
./deploy.sh                 # todos los camiones
ONLY_IDS=3 ./deploy.sh      # solo el dispositivo 3 (prueba)
./rollback.sh               # quita el bloque
./rollback.sh --restore /opt/flota/traccar/index.html.backup-AAAAMMDD-HHMM
```

- Los backups con fecha van a `/opt/flota/traccar/` y nunca se sobrescriben.
- `docker cp` **no sobrevive** a que se recree el contenedor desde la imagen: después de un rebuild hay que volver a lanzar `deploy.sh`, o integrar el bloque en `/opt/traccar-web/index.html`.
- Traccar sirve `index.html` con `Cache-Control: max-age=3600`: tras desplegar o hacer rollback, recarga el navegador con F5 o Ctrl+F5.
- La configuración (periodos, umbrales, polling, backoff) está en el objeto `CFG`, al principio del script.
- Para depurar desde la consola del navegador: `window.__fmc650.S`.
