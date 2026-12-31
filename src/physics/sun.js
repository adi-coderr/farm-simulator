// Sun and moon position, light through cloud and fog, and light landing on a tilted panel.
const D = Math.PI / 180;
export const SOLAR_CONSTANT = 1361;

/**
 * The time the sun keeps, from the time on the clock, both in hours. Clocks follow the sun at one longitude, `clockDeg`,
 * and the sun itself runs up to 16 minutes early or late over the year (Spencer 1971).
 */
export function sunTime(clock, dayOfYear, lonDeg, clockDeg) {
  const g = (2 * Math.PI * (dayOfYear - 1)) / 365;
  return clock + (lonDeg - clockDeg) / 15 + 3.8197 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
}

/** World axes: +x east, +y up, +z south. `hour` is local solar time. */
export function sunPosition(latDeg, dayOfYear, hour) {
  const g = (2 * Math.PI * (dayOfYear - 1 + (hour - 12) / 24)) / 365;
  // Spencer (1971) declination
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const h = (hour - 12) * 15 * D, lat = latDeg * D;
  const up = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(h);
  const east = -Math.cos(dec) * Math.sin(h);
  const south = Math.sin(lat) * Math.cos(dec) * Math.cos(h) - Math.cos(lat) * Math.sin(dec);
  const e0 = 1 + 0.033 * Math.cos((2 * Math.PI * dayOfYear) / 365);
  return { dir: { x: east, y: up, z: south }, elevation: Math.asin(Math.max(-1, Math.min(1, up))) / D, e0 };
}

/**
 * The moon for a real date: where it stands, how much of it is lit, and its light above the air in W/m2.
 * Low-precision series of the Astronomical Almanac, good to about 0.3 degrees. `hour` is local solar time.
 */
export function moonPosition(latDeg, lonDeg, year, dayOfYear, hour) {
  const d = Date.UTC(year, 0, 1) / 864e5 - 10957.5 + dayOfYear - 1 + (hour - lonDeg / 15) / 24, T = d / 36525, s = (deg) => Math.sin(deg * D);
  const lon = (218.32 + 481267.881 * T + 6.29 * s(135 + 477198.87 * T) - 1.27 * s(259.3 - 413335.36 * T) + 0.66 * s(235.7 + 890534.22 * T) + 0.21 * s(269.9 + 954397.74 * T) - 0.19 * s(357.5 + 35999.05 * T) - 0.11 * s(186.5 + 966404.03 * T)) * D;
  const lat = (5.13 * s(93.3 + 483202.02 * T) + 0.28 * s(228.2 + 960400.89 * T) - 0.28 * s(318.3 + 6003.15 * T) - 0.17 * s(217.6 - 407332.21 * T)) * D;
  const g = 357.528 + 0.9856003 * d, sun = (280.46 + 0.9856474 * d + 1.915 * s(g) + 0.02 * s(2 * g)) * D, tilt = 23.439 * D, si = Math.sin(tilt), co = Math.cos(tilt);
  const ra = Math.atan2(Math.sin(lon) * co - Math.tan(lat) * si, Math.cos(lon)), dec = Math.asin(Math.sin(lat) * co + Math.cos(lat) * si * Math.sin(lon)), h = (hour - 12) * 15 * D + Math.atan2(Math.sin(sun) * co, Math.cos(sun)) - ra, p = latDeg * D;
  const up = Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(h), away = Math.cos(lat) * Math.cos(lon - sun), phase = 180 - Math.acos(Math.max(-1, Math.min(1, away))) / D;
  return {
    dir: { x: -Math.cos(dec) * Math.sin(h), y: up, z: Math.sin(p) * Math.cos(dec) * Math.cos(h) - Math.cos(p) * Math.sin(dec) }, elevation: Math.asin(up) / D, lit: (1 - away) / 2,
    power: (0.267 / LUMENS_PER_WATT) * Math.pow(10, -0.4 * (0.026 * phase + 4e-9 * phase ** 4)), // 0.267 lux when full (Krisciunas and Schaefer 1991)
  };
}

/** Light left in the sky around sunrise and sunset, W/m2: 400 lux at the horizon, 3.4 lux at -6 degrees. */
export function twilight(sinElevation) {
  const el = (Math.asin(Math.max(-1, Math.min(1, sinElevation))) * 180) / Math.PI;
  return el < -18 ? 0 : Math.pow(10, 2.6 + 0.345 * Math.min(0, el)) / LUMENS_PER_WATT;
}
export const LUMENS_PER_WATT = 110; // daylight

/**
 * Ground-level light in W/m2: ghi (all, flat ground), dni (straight from the sun), dhi (from the sky).
 * cloud 0..1, rain mm/h, fogBeta = extinction per metre, fogDepth = layer thickness in metres.
 */
export function irradiance({ dir, e0 }, { cloud = 0, rain = 0, fogBeta = 0, fogDepth = 150 }, dusk = true) {
  const s = dir.y, clouds = 1 - 0.75 * Math.pow(cloud, 3.4);      // Kasten and Czeplak cloud cover
  const tau = fogBeta * fogDepth, murk = 1 / (1 + 0.75 * (1 - 0.85) * tau);
  const glow = dusk ? twilight(s) * clouds * murk : 0;
  if (s <= 0.005) return { ghi: glow, dni: 0, dhi: glow };
  const clear = 1098 * s * Math.exp(-0.057 / s) * e0;             // Haurwitz clear sky
  let ghi = clear * clouds;
  ghi *= 1 / (1 + 0.02 * rain * cloud);                           // rain-bearing cloud is thicker
  const kt = Math.min(1, ghi / (SOLAR_CONSTANT * e0 * s));
  // Erbs split of total light into diffuse and direct
  const fd = kt <= 0.22 ? 1 - 0.09 * kt
    : kt <= 0.8 ? 0.9511 - 0.1604 * kt + 4.388 * kt ** 2 - 16.638 * kt ** 3 + 12.336 * kt ** 4 : 0.165;
  let beam = ghi * (1 - fd);
  // Fog droplets scatter, they barely absorb: direct light dies off by Beer-Lambert,
  // most of it returns as diffuse light (two-stream approximation, asymmetry 0.85).
  const total = ghi * murk;
  beam = Math.min(beam * Math.exp(-tau / s), total);
  const dni = Math.min(beam / s, SOLAR_CONSTANT);
  return { ghi: total + glow, dni, dhi: total + glow - dni * s };
}

/** Moonlight on the ground: the same air and weather as for the sun, with a far weaker lamp. */
export function moonlight(moon, weather) {
  const { ghi, dni, dhi } = irradiance({ dir: moon.dir, e0: 1 }, weather, false), k = moon.power / SOLAR_CONSTANT; return { ghi: ghi * k, dni: dni * k, dhi: dhi * k };
}

/** Light on a tilted plane with unit normal n (isotropic sky model). `sunny`, `sky`: share of the sun's and of the sky's light that nothing keeps away from it. */
export function planeOfArray({ ghi, dni, dhi }, sunDir, n, albedo, sunny = 1, sky = 1) {
  const cos = Math.max(0, sunDir.x * n.x + sunDir.y * n.y + sunDir.z * n.z);
  return dni * cos * sunny + (dhi * (1 + n.y) / 2 + ghi * albedo * (1 - n.y) / 2) * sky;
}
