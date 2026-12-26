// Sun position, light through cloud and fog, and light landing on a tilted panel.
const D = Math.PI / 180;
export const SOLAR_CONSTANT = 1361;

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
 * Ground-level light in W/m2: ghi (all, flat ground), dni (straight from the sun), dhi (from the sky).
 * cloud 0..1, rain mm/h, fogBeta = extinction per metre, fogDepth = layer thickness in metres.
 */
export function irradiance({ dir, e0 }, { cloud = 0, rain = 0, fogBeta = 0, fogDepth = 150 }) {
  const s = dir.y;
  if (s <= 0.005) return { ghi: 0, dni: 0, dhi: 0 };
  const clear = 1098 * s * Math.exp(-0.057 / s) * e0;             // Haurwitz clear sky
  let ghi = clear * (1 - 0.75 * Math.pow(cloud, 3.4));            // Kasten and Czeplak cloud cover
  ghi *= 1 / (1 + 0.02 * rain * cloud);                           // rain-bearing cloud is thicker
  const kt = Math.min(1, ghi / (SOLAR_CONSTANT * e0 * s));
  // Erbs split of total light into diffuse and direct
  const fd = kt <= 0.22 ? 1 - 0.09 * kt
    : kt <= 0.8 ? 0.9511 - 0.1604 * kt + 4.388 * kt ** 2 - 16.638 * kt ** 3 + 12.336 * kt ** 4 : 0.165;
  let beam = ghi * (1 - fd);
  // Fog droplets scatter, they barely absorb: direct light dies off by Beer-Lambert,
  // most of it returns as diffuse light (two-stream approximation, asymmetry 0.85).
  const tau = fogBeta * fogDepth;
  const total = ghi / (1 + 0.75 * (1 - 0.85) * tau);
  beam = Math.min(beam * Math.exp(-tau / s), total);
  return { ghi: total, dni: Math.min(beam / s, SOLAR_CONSTANT), dhi: total - beam };
}

/** Light on a tilted plane with unit normal n (isotropic sky model). */
export function planeOfArray({ ghi, dni, dhi }, sunDir, n, albedo) {
  const cos = Math.max(0, sunDir.x * n.x + sunDir.y * n.y + sunDir.z * n.z);
  return dni * cos + dhi * (1 + n.y) / 2 + ghi * albedo * (1 - n.y) / 2;
}
