# Fertobot simulator

A 3D web page showing the Fertobot dug in on a farm, under sunlight, rain, fog and moonlight. Click an animal and it walks into the field to eat the crop. Movement, power, light and soil come from physics equations, not from pre-made animation.

```bash
npm install
npm run dev     # opens the page in your browser
npm test        # checks the physics
npm run build   # makes a website in dist/ to put online
```

## Use your real measurements

The sizes, weights, battery and panel values were estimated from product pictures. Each is marked `(est.)` in `src/config.js`. Replace them with real numbers: the model and the physics both use that file. Treat the wind and soil limits as a guide until you have done that and tested a real post in your soil.

## How many Fertobots

Press **+** or **−** next to **Fertobots** to have 1 to 12 in the field. A new one goes to the free place furthest from the others, and you can move it from there. **−** takes away the one you added last.

Each works by itself, with its own hold in the soil, wind, panel, battery, sensor, camera and buzzer. The numbered buttons show what each is doing. Press a number, or click a Fertobot in the picture, to choose it: the readings, the views, the depth and tilt sliders, **Push it** and **Set upright again** are then about that one. The buzzer switch is for all of them.

## Where a Fertobot stands

The first one starts in the north-west corner of the field. To move the chosen one, press **Fertobot’s place** above the small map, then tap or drag on the map. It is dug in between two rows of plants, at least 1.1 m from the edge, and always looks across the field (in the middle it looks south). Two Fertobots stand at least 2.2 m apart. Everything follows it: the sensor, the camera, shelter from the wind, the light on the panel, and how the animals avoid it.

The panel faces the same way as the camera. On the south side of the field both look north, so the panel makes much less power in winter.

Animals walk in beside the first Fertobot until you choose an entry point yourself.

## Animals

Cow, goat, wild boar, nilgai, spotted deer and elephant. Press **Entry point** and tap the small map to choose where on the edge of the field they walk in. One click sends one animal, up to eight at a time. They eat at the real rate for their weight, tread plants down and leave hoofprints.

No two visits are the same. Each animal has its own character (bold or careful, restless or slow) and decides for itself, at random moments:

- It stops at the edge to look before it steps in.
- It takes a few bites from one plant and many from the next, then moves on to another part of the field.
- It looks up and round: at the Fertobot, at another animal, or at nothing special. Its own kind often look up with it.
- It licks itself, rests, or takes fright and runs a few metres. A wild boar digs with its snout, and an elephant smells the air with its trunk.
- Now and then one walks over to look at the Fertobot, but does not touch it.
- In heavy rain it stands with its back to the wind.

How often each kind does this is in `ways` in `src/animals/species.js`. How often a nilgai and a cow look up comes from field studies (Bayani and Watve 2016, Kluever et al. 2008). The values marked est. are estimates.

The Fertobot reacts as `esp32_wifi_cam.ino` does: it sleeps, wakes when the motion sensor feels warmth moving, checks 4 photos a second, and needs two photos in a row with an animal before the buzzer rings for 5 seconds. The buzzer is switched off at first, so that the animals can eat. The motion sensor reaches about 7 m, so animals that enter further away are not noticed until they come near.

These parts are estimates, to be replaced when you have tests on the real product:

- How sure the AI is of each animal, and what it calls it (`known`, `swing` and `seenAs` in `src/animals/species.js`). These match what the default model (YOLOv9-c) said about 720 pictures from the simulated camera. Real animals may give other numbers. The default model has no goat, boar, nilgai or deer.
- How loud the buzzer is (`buzzerDb` in `src/config.js`) and how loud a sound must be to frighten each animal (`startle` in `src/animals/species.js`).
- How quickly the wind recovers behind the tall maize (`RECOVERY` in `src/physics/wind.js`).
- How much light the camera needs (`darkLux` and `brightLux` in `src/config.js`).

## What is simulated

| Part | Method | File |
| --- | --- | --- |
| Sun position | Spencer declination, latitude, date and time | `physics/sun.js` |
| Moon position and phase | Astronomical Almanac series for the real date, Krisciunas and Schaefer brightness | `physics/sun.js` |
| Light through cloud | Haurwitz clear sky, Kasten and Czeplak cloud, Erbs split into direct and diffuse | `physics/sun.js` |
| Colour of the sky and light on the farm | Sunlight scattered by air, haze and clouds, scaled to the figure above | `scene/sky.js` |
| Fog | Koschmieder visibility, Beer-Lambert fading, light scattered through a 150 m layer | `physics/air.js`, `physics/sun.js` |
| Rain | Marshall-Palmer drop sizes, Atlas fall speeds, carried by the wind, stopped by leaves, animals and the panel | `physics/air.js`, `scene/rainfall.js` |
| Wind | Logarithmic height profile, shelter behind the neighbours' tall maize, Kaimal gusts in which fast air comes down and slow air rises | `physics/wind.js` |
| Wind force | Flat-plate force on the panel, drag on its frame and on the pipe; gusts smaller than the panel push it less (Vickery) | `physics/post.js` |
| Standing, bending or falling | Bending pipe on yielding soil: it sways, stays bent if overloaded, works loose and falls | `physics/post.js` |
| Soil water and strength | Richards equation for loam, rain water standing in the furrows, Manning run-off, FAO-56 evaporation and drying; wet soil holds less | `physics/soil.js` |
| Solar and battery | Light on the tilted (or leaning) panel, cell heating, limits on charging | `physics/world.js` |
| Animals | Stride from the Froude number, appetite from body weight, hoof pressure on the soil, grip on wet ground | `physics/animals.js`, `physics/herd.js` |
| Behaviour | Random choices round measured or estimated averages for each kind of animal | `physics/behaviour.js` |
| Motion sensor, camera and buzzer | Body heat against air temperature, size in the photo, contrast left by fog and rain, loudness against wind and rain noise | `physics/guard.js` |

## Simplifications

- The soil has one moisture for each depth, the same under ridges and furrows. The slope and roughness of the furrows, and how much water the clods hold back, are estimates in `src/physics/soil.js`.
- All Fertobots stand in the same soil with the same moisture. A gust reaches them one after the other, but it is equally strong everywhere across the wind, apart from shelter.
- The Fertobots do not talk to each other. Each one only knows what its own sensor and camera notice.
- One soil type (loam) and one site (23° N, 78° E), both changeable in the code.
- About one raindrop in 60 is drawn (fewer on phones). Sizes and speeds are realistic, and the soil gets the full rainfall.
- Only the maize shelters the Fertobot. The trees and the farmhouse do not slow the wind.
- Fog and wind are set separately, so you can choose pairs that rarely happen outdoors, such as dense fog in a gale.
- The picture is brightened at night, as your eyes would do. The Fertobot's camera is judged by the real light level.
- Wind, rain, animals and falling stay in real time when the clock is sped up.
