// Every number describing the real product and site lives here.
// Values marked (est.) are estimates: replace them with measurements.

export const PRODUCT = {
  pipe: { outerDiameter: 0.11, wall: 0.0032, length: 0.98, density: 1400, stiffness: 3.0e9 }, // PVC, 110 mm pipe (est.)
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
  maxChargeC: 0.5,           // lithium cells are normally charged in 2 hours or slower
  chargeEfficiency: 0.95,
  sleepW: 0.03,              // ESP32 asleep, PIR sensor awake (est.)
  cameraW: 1.3,              // camera and Wi-Fi running, about 260 mA at 5 V (est.)
  buzzerW: 0.15,             // 30 mA at 5 V (est.)
};

// How the board guards the field. The timings are the ones in esp32_wifi_cam.ino.
export const GUARD = {
  pirRange: 7, pirAngleDeg: 110,           // HC-SR501 data sheet
  wakeS: 2.5, cameraOnS: 1, settleS: 0.5,  // wake from sleep and join Wi-Fi; camera start if already awake
  photoEveryS: 0.25, motionHoldS: 5,       // CHECK_EVERY_MS, MOTION_HOLD_MS
  minConfidence: 0.5, photosToRing: 2,     // ANIMAL_MIN_CONF, ANIMAL_PHOTOS_TO_RING
  ringS: 5, pauseS: 10, beepOnS: 0.4, beepOffS: 0.2, // ALARM_*_MS, BUZZER_BEEP_*_MS
  cameraDiagonalDeg: 66, pictureHeight: 480, // OV2640 lens, 640 x 480 photos; a GC2145 camera sends 320 x 240 (set 240)
  darkLux: 0.5, brightLux: 15,             // no usable picture below, clean picture above (est.)
  buzzerDb: 85,                            // loudness 10 cm from a small active buzzer on 5 V (est.)
};

export const SITE = {
  latitudeDeg: 23, longitudeDeg: 78, altitudeM: 450, // central India (est.)
  // Monthly climate, January to December: mean air temperature, half the day-night swing, dew point (est.)
  meanC: [18, 21, 26, 31, 34, 31, 27, 25.5, 26, 25, 21, 18],
  swingC: [7.5, 8, 8.5, 8.5, 7.5, 5, 3, 2.7, 4, 6.5, 7.5, 7.5],
  dewC: [9, 8, 8, 9, 13, 21, 24, 24, 22, 16, 11, 9],
  cropHeight: 0.45,
  albedo: 0.2,
};
