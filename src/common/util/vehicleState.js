// ── Estado de los vehículos sin tacógrafo (furgonetas con FMC003) ──
// OJO: index.html tiene una copia de esta regla (vehicleState) porque su
// script no pasa por los módulos. Si cambias una, cambia la otra.
//
//   driving = contacto puesto y circulando
//   idle    = parado con el contacto puesto
//   parked  = parado con el contacto quitado
//
// El movimiento se decide con la velocidad GPS. NO se usa "motion": salta
// con la vibración del motor aunque el vehículo esté parado.
const MOVING_KMH = 5;
const KNOTS_TO_KMH = 1.852;

// Los camiones (FMC650) siempre envían io71, aunque les falten los datos
// del tacógrafo. A esos no se les deduce ningún estado: su contacto y su
// movimiento salen siempre activos.
const TRUCK_KEYS = ['io184', 'io187', 'io71'];

// Devuelve null si es un camión o si no hay datos para saberlo
export const vehicleState = (position) => {
  const attributes = position?.attributes || {};
  if (attributes.ignition == null || TRUCK_KEYS.some((key) => attributes[key] != null)) {
    return null;
  }
  if (!attributes.ignition) {
    return 'parked';
  }
  return position.speed * KNOTS_TO_KMH >= MOVING_KMH ? 'driving' : 'idle';
};
