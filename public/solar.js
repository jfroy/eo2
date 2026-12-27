// Solar direction at Balboa Park. UTC plus longitude gives local mean solar
// time, independent of the visitor's time zone or daylight saving settings.
const { sin, cos } = Math;
const rad = Math.PI / 180;
const lat = 37.726 * rad,
  lon = -122.444;
function smooth(low, high, value) {
  const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
}
export function sunlight(date, mode) {
  const day =
    (date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86400000;
  const year = (2 * Math.PI * (day - 0.5)) / 365.2422;
  const correction =
    229.18 *
    (0.000075 +
      0.001868 * cos(year) -
      0.032077 * sin(year) -
      0.014615 * cos(2 * year) -
      0.040849 * sin(2 * year));
  const declination =
    0.006918 -
    0.399912 * cos(year) +
    0.070257 * sin(year) -
    0.006758 * cos(2 * year) +
    0.000907 * sin(2 * year) -
    0.002697 * cos(3 * year) +
    0.00148 * sin(3 * year);
  // Manual presets use a fixed midsummer sky at local solar noon or midnight.
  const decl = mode === "auto" ? declination : 20 * rad;
  const hour =
    mode === "light"
      ? 0
      : mode === "dark"
        ? Math.PI
        : ((day % 1) * 360 + lon + correction / 4 - 180) * rad;
  return skyAt(hour, decl);
}

function skyAt(hour, decl) {
  const up = sin(lat) * sin(decl) + cos(lat) * cos(decl) * cos(hour);
  const altitude = Math.asin(up) / rad;
  const east = -cos(decl) * sin(hour);
  const south = sin(lat) * cos(decl) * cos(hour) - cos(lat) * sin(decl);
  const night = 1 - smooth(-10, 4, altitude);
  const sun = smooth(0, 9, altitude);
  const warmth = smooth(-11, 0, altitude) * (1 - smooth(1, 21, altitude));
  const lamps = 1 - smooth(-5, 6, altitude);
  return { hour, decl, altitude, east, up, south, night, sun, warmth, lamps };
}

// Take the short way around the solar clock. At exactly twelve hours,
// always move forward so Light → Dark gets sunset and Dark → Light gets dawn.
export function timeLapse(from, to) {
  const turn = 2 * Math.PI;
  const delta = (((to.hour - from.hour) % turn) + turn) % turn;
  const arc = delta > Math.PI ? delta - turn : delta;
  const at = (t) =>
    skyAt(from.hour + arc * t, from.decl + (to.decl - from.decl) * t);
  // Spend more of the transition near the horizon, where colors change fastest.
  const times = [0];
  const steps = 64;
  for (let i = 0; i < steps; i++) {
    const { warmth, night } = at((i + 0.5) / steps);
    times.push(
      times[i] + (1 - 0.78 * night) + 5 * warmth + 16 * night * (1 - night),
    );
  }
  return (progress) => {
    if (progress <= 0) return from;
    if (progress >= 1) return to;
    const time = smooth(0, 1, progress) * times[steps];
    const i = times.findIndex((end) => end >= time) - 1;
    return at((i + (time - times[i]) / (times[i + 1] - times[i])) / steps);
  };
}
