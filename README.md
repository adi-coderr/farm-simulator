# Fertobot simulator

A 3D web page showing the Fertobot dug in at the corner of a farm, under sunlight, rain and fog. Movement, power and soil come from physics equations, not from pre-made animation.

```bash
npm install
npm run dev     # opens the page in your browser
npm test        # checks the physics
npm run build   # makes a website in dist/ to put online
```

## Use your real measurements

The sizes, weights, battery and panel values were estimated from product pictures. Each is marked `(est.)` in `src/config.js`. Replace them with real numbers: the model and the physics both use that file. Treat the wind and soil limits as a guide until you have done that and tested a real post in your soil.

## What is simulated

| Part | Method | File in `src/physics` |
| --- | --- | --- |
| Sun position | Spencer declination, latitude, date and time | `sun.js` |
| Light through cloud | Haurwitz clear sky, Kasten–Czeplak cloud, Erbs direct/diffuse split | `sun.js` |
| Fog | Koschmieder visibility, Beer–Lambert fading, light scattered through a 150 m layer | `air.js`, `sun.js` |
| Rain | Marshall–Palmer drop sizes, Atlas fall speeds, gravity against air drag, carried by wind | `air.js`, `scene/rainfall.js` |
| Wind | Logarithmic height profile, Kaimal gusts that travel across the crop | `wind.js` |
| Wind force | Rayleigh flat-plate force on the panel, drag on the pipe | `post.js` |
| Standing or falling | Rigid body on yielding soil: it sways, stays bent if overloaded, works loose and falls | `post.js` |
| Soil water | Richards equation for loam, puddles, run-off, FAO-56 evaporation | `soil.js` |
| Soil strength | Falls as the soil gets wetter (engineering estimate) | `soil.js` |
| Solar and battery | Light on the tilted (or leaning) panel, cell heating, energy balance | `world.js` |

## Simplifications

- The pipe does not bend; only the soil gives way.
- One soil type (loam) and one site latitude (23° N), both changeable in the code.
- Only a sample of the raindrops is drawn. Their sizes and speeds are realistic, but the soil gets the full rainfall.
- Fog and wind are set separately, so you can choose pairs that rarely happen outdoors, such as dense fog in a gale.
- Wind and falling stay in real time when the clock is sped up.
