// Every number describing the real product and site lives here.
// Values marked (est.) are estimates: replace them with measurements.

export const PRODUCT = {
  pipe: { outerDiameter: 0.11, wall: 0.0032, length: 0.98, density: 1400, stiffness: 3.0e9 }, // PVC, 110 mm pipe (est.)
  collar: { diameter: 0.124, topHeight: 0.05, bottomHeight: 0.064 },        // (est.)
  stand: { height: 0.3, width: 0.17, legWidth: 0.03, mass: 4.0 },           // four steel legs (est.)
  panel: { width: 0.64, depth: 0.42, thickness: 0.025, mass: 3.0, tiltDeg: 20, mountGap: 0.1 }, // (est.)
  arm: { height: 0.72, reach: 0.2, mass: 0.35 },                            // side arm, height on pipe (est.)
  electronicsMass: 1.2,   // battery and boards, low in the pipe (est.)
};

export const POWER = {
  moduleEfficiency: 0.19,    // panel at 1000 W/m2, 25 C (est.)
  tempCoefficient: -0.004,   // per degree C, crystalline silicon
  wiringEfficiency: 0.88,    // charger and cable losses (est.)
  batteryWh: 37,             // 10 Ah at 3.7 V (est.)
  maxChargeC: 0.5,           // lithium cells are normally charged in 2 hours or slower
  chargeEfficiency: 0.95,
  restart: 0.05,             // once empty, everything stays off until the battery is this full again (est.)
  sleepW: 0.03,              // ESP32 asleep, PIR sensor awake (est.)
  boardW: 0.6,               // ESP32 awake on Wi-Fi without its camera, about 120 mA at 5 V (est.)
  buzzerW: 0.15,             // 30 mA at 5 V (est.)
};

// How the board guards the field. The timings are the ones in esp32_wifi_cam.ino.
export const GUARD = {
  pirRange: 7, pirAngleDeg: 110,           // HC-SR501 data sheet
  wakeS: 2.5, cameraOnS: 1, settleS: 0.5,  // wake from sleep and join Wi-Fi; camera start if already awake
  photoEveryS: 0.25, motionHoldS: 5,       // CHECK_EVERY_MS, MOTION_HOLD_MS
  minConfidence: 0.5, photosToRing: 2,     // ANIMAL_MIN_CONF, ANIMAL_PHOTOS_TO_RING
  ringS: 5, pauseS: 10, beepOnS: 0.4, beepOffS: 0.2, // ALARM_*_MS, BUZZER_BEEP_*_MS
  aiWidth: 640,                            // serve.py makes every photo this wide for the AI (--imgsz)
  noisy: 0.5, clean: 5, greySkill: 0.85,   // signal to noise in that photo at which the AI sees nothing, and everything; its skill on night vision pictures (est.)
  buzzerDb: 85,                            // loudness 10 cm from a small active buzzer on 5 V (est.)
};

/**
 * The cameras you can fit. OV2640: OmniVision's data sheet and Espressif's esp32-camera driver. 4 MP: the data sheet of a
 * Dahua IPC-HFW1430DS1-SAW, a Wi-Fi bullet camera.
 * lens: a point t radians off the middle lands f t (1 + a t^2 + b t^4) picture widths from it; F is the f-number.
 * sense: electrons one pixel collects from 1 lux in 1 second. well: electrons it can hold. read: noise added when it is read.
 * join: pixels that work as one in smaller pictures, which makes them less noisy.
 * lights: infrared lights of 850 nm. Each sends `each` W/sr to the middle at a current of `amps`, half of that `half` degrees beside it, and takes `watts` from the
 * battery. They come on below nightLux and go off above dayLux, once it has been so for holdS seconds.
 */
export const CAMERAS = {
  ov2640: {
    name: 'OV2640', aspect: 4 / 3, lens: { f: 1.013, a: 0.2147, b: 0.0147, F: 2.4 },   // 66 degrees corner to corner, bends lines outward by 5 % (est.)
    sizes: [{ w: 320, h: 240, fps: 50, kb: 15, join: 4 }, { w: 640, h: 480, fps: 25, kb: 50, join: 4 }, { w: 800, h: 600, fps: 25, kb: 75, join: 4 }, { w: 1600, h: 1200, fps: 8, kb: 230, join: 1 }], first: 1, // at the sketch's 20 MHz clock; kb: size of one JPEG of the field
    sense: 8000, well: 12000, read: 5, adc: 37.6, shortest: 1 / 16800, gain: 2, aim: 0.23, coarse: 0.0028, // noise of a pixel (est.) and of the converter behind it, in electrons; the gain limit (esp_camera.c) and brightness that the driver sets; differences that JPEG rounds away in the dark, as a share of full brightness
    watts: 1.3, always: false, bootS: 2.5,             // board, camera and Wi-Fi, about 260 mA at 5 V (est.)
    lampCd: 20, lampW: 0.65, mbps: 6.5,    // flash light on the board: 0.13 A at 5 V, its brightness (est.; a user measured 25,600 lux at 3 cm, which is 23 cd); best Wi-Fi speed of an ESP32 (est.)
    // Lights to put beside it, in pairs: typical values of the LED's data sheet at 0.35 A, which comes straight from the 3.7 V battery. They need the OV2640 without
    // infrared filter, and set_gainceiling in the sketch for the higher gain limit: 16 leaves an animal 7 m away dark, 64 burns out what is near. When they come on and go off (est.)
    lights: { name: 'Vishay VSMA1085250', first: 6, most: 8, amps: 0.35, each: 0.5, half: 28, watts: 1.3, nightLux: 10, dayLux: 25, holdS: 1, gain: 32 },
  },
  ip4mp: {
    name: '4 MP IP camera', aspect: 16 / 9, lens: { f: 0.6361, a: 0.0997, b: -0.159, F: 2 }, // 2.8 mm: 90 degrees across, 50 tall, 107 corner to corner
    sizes: [{ w: 2560, h: 1440, fps: 20, kbps: 4096, join: 1 }, { w: 1920, h: 1080, fps: 20, kbps: 3072, join: 1.78 }, { w: 1280, h: 720, fps: 20, kbps: 2048, join: 4 }], first: 0,
    sense: 12000, well: 8000, read: 2, shortest: 1e-5, slowest: 1 / 25, gain: 64, aim: 0.2, coarse: 0.0005,
    watts: 2.2, always: true,              // 2 W at 12 V, plus what is lost in making 12 V from the battery
    bootS: 35, mbps: 40,                   // seconds to start (est.)
    lights: { first: 1, most: 1, each: 1, half: 43, watts: 2.5, nightLux: 2.5, dayLux: 6, holdS: 5 }, // built in, enough for the 30 m it promises (est.)
  },
};

/**
 * How big the plants in your field can be: one broad-leaved crop from seedling to taller than the Fertobot, always 46 cm apart
 * in rows of 75 cm. The neighbours' fields stay as they are.
 * height: metres. like: a real crop that gets about as high (FAO-56, table 12). lai: square metres of leaf over each square
 * metre of ground, measured on the plants as drawn (BUILD in scene/plants.js; tests/crop.test.js compares them).
 * kg: leaves and soft stem of one plant (est.). soft: how easily a foot flattens one, next to the medium size (est.).
 * give: how far the wind bends it, as a share of its height for each (m/s)^2 (est.). roots: metres down to which most of its
 * water comes from (est.). clear: plants this near a Fertobot, in metres, were taken out to dig it in (est.).
 */
export const CROPS = {
  seedling: { name: 'Seedlings', height: 0.12, like: '', lai: 0.03, kg: 0.004, soft: 1.6, give: 0.008, roots: 0.05, clear: 0 },
  small: { name: 'Small', height: 0.25, like: 'spinach', lai: 0.33, kg: 0.035, soft: 1.25, give: 0.009, roots: 0.1, clear: 0 },
  medium: { name: 'Medium', height: 0.45, like: 'groundnut', lai: 1.55, kg: 0.22, soft: 1, give: 0.009, roots: 0.15, clear: 0 },
  large: { name: 'Large', height: 0.8, like: 'brinjal', lai: 2.05, kg: 0.45, soft: 0.7, give: 0.007, roots: 0.2, clear: 0.45 },
  tall: { name: 'Tall', height: 1.2, like: 'cotton', lai: 3, kg: 0.8, soft: 0.5, give: 0.0055, roots: 0.25, clear: 0.6 },
  giant: { name: 'Very tall', height: 1.8, like: 'sunflower', lai: 3.8, kg: 1.5, soft: 0.4, give: 0.0045, roots: 0.3, clear: 0.8 },
};

export const SITE = {
  latitudeDeg: 23, longitudeDeg: 78, altitudeM: 450, // central India (est.)
  clockDeg: 82.5, // Indian Standard Time follows the sun at this longitude
  // Monthly climate, January to December: mean air temperature, half the day-night swing, dew point (est.)
  meanC: [18, 21, 26, 31, 34, 31, 27, 25.5, 26, 25, 21, 18],
  swingC: [7.5, 8, 8.5, 8.5, 7.5, 5, 3, 2.7, 4, 6.5, 7.5, 7.5],
  dewC: [9, 8, 8, 9, 13, 21, 24, 24, 22, 16, 11, 9],
  crop: 'medium', // size of the plants when the page opens: one of CROPS
  albedo: 0.2,
};
