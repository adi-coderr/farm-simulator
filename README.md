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

The first one starts in the north-west corner of the field. To move the chosen one, press **Fertobot** in the **Map** section, then tap or drag on the map. It is dug in between two rows of plants, at least 1.1 m from the edge, and always looks across the field (in the middle it looks south). Two Fertobots stand at least 2.2 m apart. Everything follows it: the sensor, the camera, shelter from the wind, the light on the panel, and how the animals avoid it.

The panel faces the same way as the camera. On the south side of the field both look north, so the panel makes much less power in winter.

Animals walk in beside the first Fertobot until you choose an entry point yourself.

## Plant size

Press one of the six buttons under **Plant size** to plant the whole field with plants of that size. The neighbours' fields stay as they are.

| Size | Height | About as high as | Fertobot spots a cow up to | a goat up to |
| --- | --- | --- | --- | --- |
| Seedlings | 12 cm | most crops after a few weeks | 7 m | 4.5 m |
| Small | 25 cm | spinach | 7 m | 4.5 m |
| **Medium**, at first | 45 cm | groundnut | 7 m | 4.5 m |
| Large | 80 cm | brinjal | 6 m | 2.5 m |
| Tall | 1.2 m | cotton | 2 m | 1.5 m |
| Very tall | 1.8 m | sunflower | 2 m | 2 m |

The distances are for the OV2640 on a clear day, while no plants are eaten. The camera sits 1.29 m above the ground, so in crops of 1.2 m and more it looks into the leaves. For such crops it would have to be mounted higher.

What else changes with the size:

- **Wind:** the higher the crop, the less wind reaches the panel. In the 1.8 m crop a gust pushes the post only a third as hard as in the medium one.
- **Sunlight:** only the 1.8 m crop is higher than the panel. On a clear winter day the panel makes 6 to 8% less, most of that lost in the morning and evening. Plants that have been eaten shade nothing.
- **Soil:** between small plants the sun dries the bare ground quickly, and only its top. Large plants drink more, and from deeper down.
- **Animals:** a small animal disappears in a high crop. Animals eat high plants at the height of their mouth. An elephant takes several small plants at once, or tears a piece off a big one.

Plants of 80 cm and more are taken out close to a Fertobot, as you would do to dig it in.

The heights of the real crops come from [FAO-56, table 12](https://www.fao.org/4/x0490e/x0490e0b.htm). To change a size, change its numbers in `CROPS` in `src/config.js` and how it is drawn in `BUILD` in `src/scene/plants.js`. `npm test` checks that the two agree.

## The camera

Click the camera on a Fertobot, or **Camera** beside it, to see its live picture and to choose which camera is fitted. Each Fertobot keeps its own.

| | OV2640 | 4 MP IP camera |
| --- | --- | --- |
| What it is | The camera of the ESP32-CAM board | A Wi-Fi bullet camera, like the Dahua IPC-HFW1430DS1-SAW |
| Picture | 640 × 480 as in the sketch, up to 1600 × 1200 | 2560 × 1440, or smaller |
| Sees | 54° wide | 90° wide |
| Sends | Single JPEG pictures, about 10 a second (30 at 320 × 240, 2 at 1600 × 1200) | H.264 video, 20 pictures a second, up to 4 Mbit/s |
| At night | Black and white with 6 infrared lights beside it, clear to about 10 m. Without them black pictures; with its flash light about 1 m | Black and white by its own infrared light, clear to about 17 m, outlines to 30 m and more |
| Power | 1.3 W while the board is awake, 9.1 W with 6 infrared lights on | 2.2 W all the time, 4.7 W with infrared |

You see the simulated farm through that camera; it does not connect to a real one. The picture is made step by step as in the camera: the lens bends lines, each pixel counts light and adds noise, exposure and colours need a moment to settle, animals that move and leaves in the wind are blurred in the dark, and JPEG or H.264 compression takes away fine detail. Rain leaves drops on the glass, insects fly through the infrared light on warm nights, wind shakes the post, and weak Wi-Fi slows the pictures down.

Measured on real pictures and on pictures from the simulator:

| | Real | Simulated |
| --- | --- | --- |
| OV2640, width of a sharp edge at 1600 × 1200 | 1.8–2.2 pixels | 1.9–2.0 pixels |
| OV2640 with infrared filter (0 lights), red lost towards the corners | 18–35% | 27% |
| IP camera, width of a sharp edge by day | 1.1–1.5 pixels | 1.4 pixels |
| IP camera, the same at night | 1.2–2.1 pixels | 1.7–1.8 pixels |
| IP camera, noise in dark places at night (of 255 levels) | 0.3–1.8 | 0.2–1.1 |
| IP camera, share of the picture sent anew each time where nothing moves, at night | 4% | 5% |
| IP camera, whole picture every 2 seconds by day | 655 KB | 340–740 KB, less in wind |
| IP camera, data by day | 3.3 Mbit/s | 3.6–4.0 Mbit/s |
| IP camera, data on a still night | 1.4 Mbit/s (a lit barn) | 2.4 Mbit/s (a field of leaves) |

The real pictures come from OV2640 modules ([Random Nerd Tutorials](https://randomnerdtutorials.com/esp32-cam-ov2640-camera-settings/), [raphaelbs](https://github.com/raphaelbs/esp32-cam-ai-thinker), [Arducam](https://www.arducam.com/blog/ov2640-vs-ov7670-detailed-comparisons-and-resources/)) and from Hikvision cameras with 4 and 5 MP ([frames](https://zenodo.org/records/15016853), [video](https://zenodo.org/records/6792640)), not from your own two cameras.

Scroll or pinch to zoom in, drag to move. **Save a photo** saves the picture in its real size.

What the camera means for the Fertobot:

- Without infrared lights the OV2640 may only double its gain, because Espressif's driver starts with that limit and the sketch does not change it. So its pictures turn dark at dusk instead of noisy. With the lights the simulator uses a limit of 32×, which `set_gainceiling` sets in the sketch.
- With 6 infrared lights on, a full battery lasts 4 hours. They are on only while the board is awake in the dark, and one minute of light takes 0.4% of the battery.
- The IP camera takes more than the battery holds for a whole night: a full battery is empty between 1 and 3 at night, and the Fertobot stays off until the sun has charged it again.
- The AI gets every photo 640 pixels wide (`--imgsz` in `serve.py`). The IP camera sees more of the field, but animals are smaller in that photo.
- While you watch the OV2640, the board stays awake, as with `CAMERA_ONLY_ON_MOTION 0` in the sketch. With the sketch's own setting, new pictures come only after the motion sensor feels something.

### Infrared lights for the OV2640

Press **+** or **−** next to **Infrared lights** to put 0 to 8 of them beside the lens, in pairs. When the board is awake in the dark they come on by themselves, and the picture changes to black and white. **Night vision** switches them on or off by hand.

Each one is a Vishay VSMA1085250, an 850 nm LED with a narrow beam (±28°), at 0.35 A:

| Lights | Clear in the middle of the picture | Clear at its edges | Power with the camera |
| --- | --- | --- | --- |
| 2 | 6 m | 4 m | 3.9 W |
| 4 | 8 m | 6 m | 6.5 W |
| **6** | **10 m** | **7 m** | **9.1 W** |
| 8 | 11 m | 8 m | 11.7 W |

6 is the best number for the Fertobot: the fewest that show an animal clearly in the whole picture as far as the motion sensor reaches (7 m). Clear means that the light is 10 times as strong as its noise, in clean air. Fog and rain shorten the distance.

These distances are calculated, not measured. The light of the LED comes from its data sheet. How well the OV2640 sees infrared is an estimate from another sensor with pixels of the same size (MT9P031). So test one Fertobot with these parts before you buy many:

- **Camera:** the OV2640 without infrared filter, sold as "850 nm", "NoIR" or "night vision". The normal OV2640 blocks this light. By day the colours of the unfiltered one turn pinkish, in the simulator too.
- **Lights:** 3 LEDs on each side of the lens, level with its front, on aluminium circuit boards that carry their heat away.
- **Current:** 0.35 A for each LED from its own constant-current driver (such as the AMC7135, for 2.7 to 6 V), taken straight from the 3.7 V battery. All 6 take 2.1 A.
- **Switch:** a pin of the ESP32 cannot carry that current, so let it switch a MOSFET. GPIO15 is free if you use no SD card. A 10 kΩ resistor from the gate to ground keeps the lights off while the board starts; the board's start-up messages then do not appear.
- **Sketch:** `set_gainceiling(s, GAINCEILING_32X)` and, at night, `set_special_effect(s, 2)` for black and white. Hold GPIO15 low in deep sleep, as the sketch does with the flash light on GPIO4.
- **Eyes:** do not look into the lights from less than 20 cm. You see only a faint red glow, but they are strong.

LEDs of 940 nm have no red glow, but the sensor sees only about 40% as much of their light, so you would need more than twice as many.

## Animals

Cow, goat, wild boar, nilgai, spotted deer and elephant. One click sends one animal, up to eight at a time. They eat at the real rate for their weight, tread plants down and leave hoofprints. To choose where on the edge of the field they walk in, press **Entry point** in the **Map** section and tap the map.

### Tell an animal where to go

Press **Animals** in the **Map** section. The red dot is the animal you lead: the last one that came in, until you choose another one by its dot, by its button under **Map**, or by clicking it in the picture.

- **Move it:** tap a place on the map. The animal walks there. After you have clicked an animal in the picture, you can also click a place in the field. Press Escape or click the sky to let go of it.
- **Put it there at once:** drag its dot, or press **Put it there now** while it is on its way.
- **Keyboard:** the arrow keys on the map move the place.

It then stays round that place and eats there. It goes back to choosing for itself when you press **Let it roam**, or when nothing is left to eat there. If the place is taken by a Fertobot or another animal, or lies outside the field, it goes to the nearest free one. It is still an animal: it looks up, may take fright, and runs from the buzzer.

No two visits are the same. Each animal has its own character (bold or careful, restless or slow) and decides for itself, at random moments:

- It stops at the edge to look before it steps in.
- It takes a few bites from one plant and many from the next, then moves on to another part of the field.
- It looks up and round: at the Fertobot, at another animal, or at nothing special. Its own kind often look up with it.
- It licks itself, rests, or takes fright and runs a few metres. A wild boar digs with its snout, and an elephant smells the air with its trunk.
- Now and then one walks over to look at the Fertobot, but does not touch it.
- In heavy rain it stands with its back to the wind.

How often each kind does this is in `ways` in `src/animals/species.js`. How often a nilgai and a cow look up comes from field studies (Bayani and Watve 2016, Kluever et al. 2008). The values marked est. are estimates.

The Fertobot reacts as `esp32_wifi_cam.ino` does: it sleeps, wakes when the motion sensor feels warmth moving, checks 4 photos a second, and needs two photos in a row with an animal before the buzzer rings for 5 seconds. The buzzer is switched off at first, so that the animals can eat. The motion sensor reaches about 7 m, and less in high plants, so animals that enter further away are not noticed until they come near.

These parts are estimates, to be replaced when you have tests on the real product:

- How sure the AI is of each animal, and what it calls it (`known`, `swing` and `seenAs` in `src/animals/species.js`). These match what the default model (YOLOv9-c) said about 720 pictures from the simulated OV2640 with its infrared filter, all with plants of medium size. For other sizes the simulator works out how much of the animal shows past the leaves. Real animals may give other numbers. The default model has no goat, boar, nilgai or deer.
- How loud the buzzer is (`buzzerDb` in `src/config.js`) and how loud a sound must be to frighten each animal (`startle` in `src/animals/species.js`).
- How heavy a plant of each size is, how easily it is trodden down, how far the wind bends it and how deep it drinks (`CROPS` in `src/config.js`).
- How quickly the wind recovers behind the tall maize (`RECOVERY` in `src/physics/wind.js`).
- How much noise in a photo makes the AI miss animals (`noisy`, `clean` and `greySkill` in `src/config.js`).
- The camera values marked `(est.)` in `CAMERAS` in `src/config.js`, and how each camera treats colours and sharpness (`LOOK` in `src/scene/footage.js`).

## What is simulated

| Part | Method | File |
| --- | --- | --- |
| Sun position | Spencer declination, latitude, date and Indian Standard Time | `physics/sun.js` |
| Moon position and phase | Astronomical Almanac series for the real date, Krisciunas and Schaefer brightness | `physics/sun.js` |
| Light through cloud | Haurwitz clear sky, Kasten and Czeplak cloud, Erbs split into direct and diffuse | `physics/sun.js` |
| Colour of the sky and light on the farm | Sunlight scattered by air, haze and clouds, scaled to the figure above | `scene/sky.js` |
| Fog | Koschmieder visibility, Beer-Lambert fading, light scattered through a 150 m layer | `physics/air.js`, `physics/sun.js` |
| Rain | Marshall-Palmer drop sizes, Atlas fall speeds, carried by the wind, stopped by leaves, animals and the panel | `physics/air.js`, `scene/rainfall.js` |
| Plants | Six sizes of one crop. Its leaves hide animals, body heat and sunlight (Beer-Lambert), by how much leaf is in the way and still uneaten | `physics/crop.js`, `scene/plants.js` |
| Wind | Logarithmic height profile over the crop and slower air inside it, shelter behind the neighbours' tall maize, Kaimal gusts in which fast air comes down and slow air rises | `physics/wind.js` |
| Wind force | Flat-plate force on the panel, drag on its frame and on the pipe; gusts smaller than the panel push it less (Vickery) | `physics/post.js` |
| Standing, bending or falling | Bending pipe on yielding soil: it sways, stays bent if overloaded, works loose and falls | `physics/post.js` |
| Soil water and strength | Richards equation for loam, rain water standing in the furrows, Manning run-off, FAO-56 water use of the plants and drying of the bare ground between them; wet soil holds less | `physics/soil.js` |
| Solar and battery | Light on the tilted (or leaning) panel, shade from plants that are higher, cell heating, limits on charging | `physics/fertobot.js` |
| Animals | Stride from the Froude number, appetite from body weight, hoof pressure on the soil, grip on wet ground | `physics/animals.js`, `physics/herd.js` |
| Behaviour | Random choices round measured or estimated averages for each kind of animal | `physics/behaviour.js` |
| Motion sensor, AI and buzzer | Body heat against air temperature, size in the photo, what the leaves hide, contrast left by fog and rain, loudness against wind and rain noise | `physics/guard.js` |
| Camera | Electrons collected in each pixel, their noise, shutter time and gain, infrared light fading with distance and beside the middle of its beam, fog lit up by it, Wi-Fi signal | `physics/cameras.js` |
| Camera picture | Lens, motion blur, coloured pixels, infrared daylight where there is no filter, colour filling (simple averages in the OV2640, Malvar in the IP camera), white balance, tone curve, noise reduction, sharpening, JPEG or H.264 with the rule by which the x264 encoder skips what has hardly changed | `scene/footage.js` |

## Simplifications

- The soil has one moisture for each depth, the same under ridges and furrows. The slope and roughness of the furrows, and how much water the clods hold back, are estimates in `src/physics/soil.js`.
- All Fertobots stand in the same soil with the same moisture. A gust reaches them one after the other, but it is equally strong everywhere across the wind, apart from shelter.
- The Fertobots do not talk to each other. Each one only knows what its own sensor and camera notice.
- One soil type (loam) and one site (23° N, 78° E), both changeable in the code.
- About one raindrop in 60 is drawn (fewer on phones). Sizes and speeds are realistic, and the soil gets the full rainfall.
- All six sizes are the same broad-leaved plant at the same distances. A real crop of that height hides more or less, depending on its leaves and how close it is planted.
- Rain that stays on the leaves, and Wi-Fi made weaker by high plants, are left out.
- Only the crops slow the wind, not the trees and the farmhouse.
- Fog and wind are set separately, so you can choose pairs that rarely happen outdoors, such as dense fog in a gale.
- The normal views are brightened at night, as your eyes would do. The Fertobot's camera gets only the real light.
- A camera you have just fitted is ready at once. After an empty battery it needs its real starting time, 35 seconds for the IP camera.
- Animals do not notice the infrared lights. Real ones may see their faint red glow.
- A camera's picture is lit only by its own lights, not by those of another Fertobot.
- How often insects fly past the camera at night is an estimate. Dust and spider webs on the lens are left out.
- Wind, rain, animals and falling stay in real time when the clock is sped up. The power that the board takes while an animal is there, or while you watch, counts in real time too, so a visit takes the same from the battery at every clock speed. The IP camera, and an OV2640 with **Keep the camera running** ticked, follow the clock.
