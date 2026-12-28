// Measurements of each animal: body facts used by the physics, and joint positions used by both the physics and
// the 3D model. Joints are [height, forward] in metres, for an animal standing square; x is the distance of the
// feet from the middle line. Typical adult values from field guides; `startle` and `coat` are estimates (est.).
//   hoof: area of one foot, m2      side: area seen from the side, m2     run: flight speed, m/s
//   coat: share of the skin-to-air temperature difference that shows at the surface of the coat
//   startle: how far above the background a sound must be to make it run, dB
//   seenAs, known, swing: the name the product's YOLO model (v9-c) gives it, how sure it is compared with the rule in
//   physics/guard.js, and how much that changes between photos. Measured on 720 pictures from the simulated camera, not on
//   real animals. The model knows 10 animals; goat, boar, nilgai and deer are not among them. (It often took the drawn cow
//   for a horse; `cow` is kept, as it knows real cows well.)
//   shine: its eyes shine in a lamp at night. Animals that chew the cud have the mirror layer behind the eye that does this, pigs do not
//   ways: how it spends its time in the crop. Averages: physics/behaviour.js draws at random round them, and no two animals
//   are alike. Marked est. where there is no measurement; patches are kept short so that there is something to see.
//     looks, gaze: how often it lifts its head to look round, times a minute, and for how many seconds. Nilgai: as measured
//       on farmland (Bayani and Watve 2016). Cow: 4 percent of its time when alone (Kluever et al. 2008). Others est.
//     stay: seconds at one plant; 5 to 100 s is usual for large plant eaters (Bailey et al. 1996). An elephant takes a whole plant
//     patch, roam: seconds in one part of the field, and metres to the next (est.)
//     edge: seconds it stands and looks before it steps into the field (est.)     near: metres it likes to its own kind (est.)
//     groom, rest, root, jump: times a minute that it licks itself, stands still, digs with its snout, takes fright (est.)
//     curious: chance that it goes to look at the Fertobot when it moves on near it     sniff: ... that it walks with its nose down (est.)
export const SPECIES = {
  cow: {
    name: 'Cow', seenAs: 'cow', known: 0.84, swing: 0.11, mass: 380, hoof: 0.0095, side: 1.05, height: 1.36, run: 5, bites: 50, coat: 0.45, startle: 22, reach: 1.03, girth: 0.29, shine: true,
    ways: { looks: 0.55, gaze: 3, stay: 15, patch: 85, roam: 5, edge: 1.5, near: 6, groom: 0.35, rest: 0.15, root: 0, jump: 0.02, curious: 0.35, sniff: 0.4 },
    fore: { x: 0.145, j: [[1.02, 0.36], [0.74, 0.3], [0.385, 0.375], [0.125, 0.375], [0, 0.41]] },
    hind: { x: 0.15, j: [[1.04, -0.5], [0.76, -0.4], [0.49, -0.64], [0.135, -0.6], [0, -0.565]] },
    neck: [[1.08, 0.5], [1.2, 0.74], [1.3, 0.97]], muzzle: [0.99, 1.36], tail: [[1.165, -0.6], [1.03, -0.745], [0.81, -0.775], [0.58, -0.765], [0.4, -0.755]],
  },
  goat: {
    name: 'Goat', seenAs: 'cow', known: 0.85, swing: 0.15, mass: 35, hoof: 0.0015, side: 0.3, height: 0.86, run: 6, bites: 48, coat: 0.35, startle: 17, reach: 0.64, girth: 0.15, shine: true,
    ways: { looks: 1.2, gaze: 3, stay: 6, patch: 40, roam: 5, edge: 1, near: 5, groom: 0.4, rest: 0.05, root: 0, jump: 0.15, curious: 0.5, sniff: 0.3 },
    fore: { x: 0.08, j: [[0.55, 0.22], [0.42, 0.18], [0.225, 0.215], [0.075, 0.215], [0, 0.235]] },
    hind: { x: 0.085, j: [[0.57, -0.27], [0.43, -0.205], [0.28, -0.345], [0.08, -0.325], [0, -0.305]] },
    neck: [[0.6, 0.28], [0.72, 0.4], [0.845, 0.47]], muzzle: [0.73, 0.665], tail: [[0.625, -0.335], [0.655, -0.375], [0.685, -0.395], [0.71, -0.405], [0.73, -0.41]],
  },
  boar: {
    name: 'Wild boar', seenAs: 'dog', known: 0.86, swing: 0.14, mass: 80, hoof: 0.0022, side: 0.5, height: 0.86, run: 8, bites: 40, coat: 0.5, startle: 14, reach: 0.9, girth: 0.19,
    ways: { looks: 0.9, gaze: 3, stay: 9, patch: 50, roam: 6, edge: 2.5, near: 4, groom: 0, rest: 0, root: 1.1, jump: 0.06, curious: 0.25, sniff: 0.85 },
    fore: { x: 0.105, j: [[0.6, 0.3], [0.41, 0.255], [0.225, 0.285], [0.08, 0.285], [0, 0.31]] },
    hind: { x: 0.105, j: [[0.56, -0.36], [0.41, -0.29], [0.25, -0.44], [0.085, -0.41], [0, -0.39]] },
    neck: [[0.68, 0.34], [0.7, 0.46], [0.69, 0.56]], muzzle: [0.42, 0.98], tail: [[0.635, -0.44], [0.555, -0.525], [0.46, -0.54], [0.37, -0.54], [0.29, -0.535]],
  },
  nilgai: {
    name: 'Nilgai', seenAs: 'horse', known: 0.83, swing: 0.14, mass: 200, hoof: 0.0055, side: 0.95, height: 1.75, run: 10, bites: 46, coat: 0.42, startle: 12, reach: 0.97, girth: 0.23, shine: true,
    ways: { looks: 1.4, gaze: 6, stay: 11, patch: 70, roam: 7, edge: 3.5, near: 8, groom: 0.25, rest: 0.08, root: 0, jump: 0.1, curious: 0.12, sniff: 0.2 },
    fore: { x: 0.12, j: [[1.08, 0.4], [0.8, 0.34], [0.43, 0.4], [0.13, 0.4], [0, 0.43]] },
    hind: { x: 0.125, j: [[1.06, -0.48], [0.79, -0.38], [0.52, -0.625], [0.14, -0.585], [0, -0.55]] },
    neck: [[1.16, 0.5], [1.42, 0.66], [1.66, 0.79]], muzzle: [1.42, 1.16], tail: [[1.12, -0.56], [0.99, -0.685], [0.83, -0.71], [0.68, -0.705], [0.55, -0.695]],
  },
  chital: {
    name: 'Spotted deer', seenAs: 'giraffe', known: 0.61, swing: 0.2, mass: 60, hoof: 0.0018, side: 0.42, height: 1.2, run: 11, bites: 46, coat: 0.38, startle: 9, reach: 0.73, girth: 0.15, shine: true,
    ways: { looks: 1.7, gaze: 5, stay: 8, patch: 50, roam: 6, edge: 3, near: 4, groom: 0.3, rest: 0.05, root: 0, jump: 0.2, curious: 0.12, sniff: 0.25 },
    fore: { x: 0.08, j: [[0.72, 0.26], [0.535, 0.215], [0.285, 0.26], [0.085, 0.26], [0, 0.28]] },
    hind: { x: 0.085, j: [[0.72, -0.33], [0.545, -0.25], [0.36, -0.43], [0.09, -0.4], [0, -0.375]] },
    neck: [[0.78, 0.32], [0.97, 0.43], [1.14, 0.51]], muzzle: [1.0, 0.75], tail: [[0.775, -0.365], [0.715, -0.45], [0.665, -0.468], [0.62, -0.472], [0.58, -0.47]],
  },
  elephant: {
    name: 'Elephant', seenAs: 'elephant', known: 1.15, swing: 0.03, mass: 2700, hoof: 0.11, side: 4.6, height: 2.5, run: 5, bites: 0, coat: 0.7, startle: 28, reach: 2.3, girth: 0.72, trunk: true,
    ways: { looks: 0.5, gaze: 4, stay: 1, patch: 90, roam: 7, edge: 2, near: 7, groom: 0, rest: 0.15, root: 0, jump: 0, curious: 0.3, sniff: 0 },
    fore: { x: 0.36, j: [[1.75, 0.75], [1.25, 0.68], [0.62, 0.74], [0.2, 0.74], [0, 0.76]] },
    hind: { x: 0.36, j: [[1.65, -0.8], [1.05, -0.66], [0.5, -0.84], [0.18, -0.8], [0, -0.78]] },
    neck: [[1.98, 1.02], [2.08, 1.2], [2.12, 1.36]], muzzle: [1.62, 1.72], tail: [[1.86, -1.18], [1.55, -1.26], [1.25, -1.27], [0.95, -1.26], [0.7, -1.25]],
  },
};
for (const s of Object.values(SPECIES)) s.hip = (s.fore.j[0][0] + s.hind.j[0][0]) / 2;
