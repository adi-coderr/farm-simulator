// Every number describing the real product and site lives here.
// Values marked (est.) were estimated from the product pictures: replace them with measurements.

export const PRODUCT = {
  pipe: { outerDiameter: 0.11, wall: 0.0032, length: 0.98, density: 1400 }, // PVC, 110 mm pipe (est.)
  collar: { diameter: 0.124, topHeight: 0.05, bottomHeight: 0.064 },        // (est.)
  stand: { height: 0.3, width: 0.17, legWidth: 0.03, mass: 4.0 },           // four steel legs (est.)
  panel: { width: 0.64, depth: 0.42, thickness: 0.025, mass: 3.0, tiltDeg: 20, mountGap: 0.1 }, // (est.)
  arm: { height: 0.72, reach: 0.2, mass: 0.35 },                            // side arm, height on pipe (est.)
  electronicsMass: 1.2,   // battery and boards, low in the pipe (est.)
  facingDeg: 135,         // compass direction the camera and panel face: south-east, across the field
};

export const POWER = {
  moduleEfficiency: 0.19,    // panel at 1000 W/m2, 25 C (est.)
  tempCoefficient: -0.004,   // per degree C, crystalline silicon
  wiringEfficiency: 0.88,    // charger and cable losses (est.)
  batteryWh: 37,             // 10 Ah at 3.7 V (est.)
  sleepW: 0.03,              // ESP32 asleep, PIR sensor awake (est.)
  cameraW: 1.3,              // camera and Wi-Fi running, about 260 mA at 5 V (est.)
};

export const SITE = {
  latitudeDeg: 23,           // central India (est.)
  meanTempC: 27,
  dewPointC: 14,
  cropHeight: 0.45,
  albedo: 0.2,
};
