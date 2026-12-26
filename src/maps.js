// Circuits, districts and weather. Pure data. Corners are [x, z, radius]; the start line sits on the last edge, up to 100 m after the last corner.
// Every circuit fits inside world.js BOUNDS and keeps the pavements of two streets at least 8 m apart; test/maps.test.js checks that both ways round.

// sun: compass angle, height (radians), colour and strength; at night it is the moon. fog: colour and density; amb: sky light on surfaces; sky: base, horizon and city glow colours; cloud: cloud colour; wet: puddles; damp: road sheen; rain: drops in the air
export const MOOD = {
  rain: { id: 'rain', name: 'Night rain', sun: [2.4, .75, [.30, .42, .95]], fog: [.012, .018, .042], amb: [2.2, 2.2, 3], sky: [.012, .012, .045], glow: [1.5, .8, 1.8], cloud: [.05, .05, .11], wet: 1, rain: 1 },
  storm: { id: 'storm', name: 'Storm', sun: [4.2, .8, [.22, .34, .55]], fog: [.012, .018, .030], fogD: 1.5, amb: [2, 2.2, 2.4], sky: [.010, .014, .028], glow: [.7, .9, 1.2], cloud: [.035, .045, .07], wet: 1.12, rain: 1.9, bolts: 1, exposure: 1.6 },
  clear: { id: 'clear', name: 'Clear night', sun: [.7, .7, [.55, .75, 1.5]], fog: [.008, .012, .030], fogD: .5, amb: [3, 3.2, 4], sky: [.010, .016, .055], glow: [.8, .8, 1.5], cloud: [.06, .08, .16], wet: .3, damp: .6, rain: 0 },
  dusk: { id: 'dusk', name: 'Neon dusk', sun: [6.12, .46, [8.5, 3.3, 1.9]], fog: [.07, .035, .075], fogD: .7, amb: [21, 15, 29], sky: [.30, .15, .62], horizon: [2.6, .85, .62], glow: [.6, .4, .7], cloud: [2.3, .95, 1.05], wet: .85, damp: .9, rain: 0, lamps: .85, open: .6, exposure: .98 },
  dawn: { id: 'dawn', name: 'Golden morning', sun: [.14, .62, [6.6, 4.3, 2.5]], fog: [.12, .09, .07], fogD: .7, amb: [44, 37, 30], sky: [.22, .50, 1.15], horizon: [1.35, .95, .7], glow: [.2, .2, .2], cloud: [2.7, 2.2, 1.9], wet: .55, damp: .6, rain: 0, lamps: .35, open: .5, exposure: .86 },
  day: { id: 'day', name: 'Blue sky', sun: [3.32, 1.05, [4.7, 4.2, 3.5]], fog: [.07, .10, .14], fogD: .4, amb: [46, 40, 30], sky: [.08, .42, 1.5], horizon: [.62, .86, 1.05], glow: [0, 0, 0], cloud: [2.4, 2.5, 2.6], wet: .3, damp: .3, rain: 0, lamps: .16, open: .5, exposure: .8 },
  fog: { id: 'fog', name: 'Harbour fog', sun: [1.2, .5, [.5, .7, .9]], fog: [.022, .034, .046], fogD: 2.4, amb: [3, 3.4, 3.6], sky: [.014, .022, .032], glow: [.8, .9, 1.1], cloud: [.06, .08, .1], wet: .9, rain: .25, exposure: 1.45 },
  smog: { id: 'smog', name: 'Neon smog', sun: [5.6, .5, [.8, .25, .9]], fog: [.036, .012, .044], fogD: 1.5, amb: [3, 1.9, 3.6], sky: [.030, .006, .045], glow: [1.8, .8, 2.2], cloud: [.12, .04, .15], wet: .8, rain: 0 },
};
/** How much grip the road of a map has: 1 dry, .8 in rain, less in a storm. */
export const gripOf = m => 1 - .2 * Math.min(1.3, m.mood.rain);
// tall: share of towers; low and high: height ranges; styles: facades of the low blocks; cool: lamp colour split (-1 all white, 1 all sodium); ads: neon density; flags: lantern strings; trees: share of planting spots with a tree
const DISTRICT = {
  mixed: { tall: .38, high: [55, 150], low: [13, 34], styles: [0, 0, 2, 2, 3, 4], cool: .1, ads: 1, flags: 110, trees: .42 },
  towers: { tall: .78, high: [80, 210], low: [20, 40], styles: [4, 4, 3, 0], cool: -.6, ads: 1.1, flags: 30, trees: .34 },
  old: { tall: .05, high: [45, 70], low: [8, 21], styles: [2, 2, 2, 0], cool: .97, ads: 1.35, flags: 210, trees: .5 },
  coast: { tall: .12, high: [45, 80], low: [9, 26], styles: [0, 0, 4, 4, 2], cool: .3, ads: .9, flags: 40, trees: .55, hues: [2, 4, 6, 8, 1, 3], sea: true },      // hues: which house paints; sea: water beyond the easternmost street
  docks: { tall: .10, high: [45, 90], low: [9, 17], styles: [3, 3, 3, 2], cool: -1.1, ads: .45, flags: 20, trees: .12 },
};
// Race tracks: no city around them but open land, stands, a pit building and floodlights. land: ground colour; hill: colour of the slopes around it
const OPEN = { circuit: true, tall: 0, high: [45, 60], low: [8, 11], styles: [4, 1, 3], cool: -2, ads: .4, flags: 0, trees: .2 };
Object.assign(DISTRICT, {
  park: { ...OPEN, land: [.105, .185, .060], hill: [.19, .36, .14] },
  desert: { ...OPEN, land: [.36, .235, .145], hill: [.62, .35, .22], rocks: true },
  snow: { ...OPEN, land: [.30, .36, .46], hill: [.50, .58, .72] },
  bay: { ...OPEN, land: [.115, .195, .065], hill: [.21, .38, .16], sea: true },
});
const map = (id, name, district, mood, leaf, corners, via) => ({ id, name, city: DISTRICT[district], mood: MOOD[mood], leaf, corners, via });   // via: share of the lap under the expressway

export const MAPS = [
  { ...map('minato', 'Minato Ring', 'mixed', 'dusk', 'sakura', [[0, 420, 40], [160, 420, 30], [160, 250, 28], [330, 250, 45], [330, 470, 35], [520, 470, 60], [600, 330, 70], [600, 60, 50], [450, -20, 60], [450, -180, 30], [260, -180, 26], [260, -60, 26], [130, -60, 26], [130, -260, 35], [0, -260, 45]]), viaduct: [1087, 1384], garage: 1028, seed: 7 },
  map('halo', 'Halo Expressway', 'towers', 'clear', 'teal', [[480, 500, 110], [-20, 500, 110], [-20, -310, 110], [550, -310, 110]], [.30, .52]),
  map('lantern', 'Lantern Quarter', 'old', 'rain', 'sakura', [[120, -240, 23], [240, -160, 63], [400, -200, 97], [520, -80, 79], [440, 120, 52], [560, 240, 32], [320, 320, 110], [240, 320, 26], [240, 160, 26], [80, 200, 46], [40, 40, 110]]),
  map('piers', 'Cold Piers', 'docks', 'fog', 'teal', [[140, -330, 59], [300, -330, 49], [300, -90, 51], [520, -90, 69], [520, 200, 25], [650, 200, 38], [650, 480, 110], [320, 480, 79], [320, 80, 73], [140, 80, 35]], [.55, .66]),
  map('meridian', 'Meridian Loop', 'towers', 'day', 'green', [[640, 320, 58], [440, 320, 92], [360, 440, 110], [280, 480, 110], [120, 480, 107], [-40, 280, 110], [-40, 80, 110], [0, -40, 91], [120, -80, 75], [240, -280, 75], [400, -280, 110], [520, -240, 77]], [.36, .47]),
  map('foundry', 'Foundry Switchback', 'docks', 'smog', 'amber', [[380, -130, 29], [380, -210, 25], [640, -210, 45], [640, -100, 39], [460, -100, 61], [460, 230, 37], [330, 230, 34], [330, 500, 42], [190, 500, 34], [190, 160, 63], [-80, 160, 108], [-80, -130, 65]], [.25, .36]),
  map('daybreak', 'Daybreak Mile', 'mixed', 'dawn', 'sakura', [[-40, -190, 64], [180, -190, 110], [380, -130, 110], [510, -130, 44], [510, 70, 22], [620, 70, 38], [620, 530, 101], [270, 530, 110], [30, 350, 62], [-40, 350, 22]], [.44, .56]),
  map('crosswind', 'Crosswind Junction', 'mixed', 'storm', 'green', [[-80, 160, 28], [-40, 40, 48], [200, 0, 59], [240, -40, 86], [320, -200, 51], [440, -160, 42], [360, 40, 49], [640, 0, 45], [600, 160, 70], [400, 240, 110], [360, 440, 38], [280, 440, 73], [160, 360, 54], [240, 160, 49]]),
  map('teahouse', 'Teahouse Sprint', 'old', 'day', 'sakura', [[110, 130, 22], [190, 130, 22], [190, -190, 74], [420, -190, 62], [420, 130, 24], [490, 130, 22], [410, 360, 110], [410, 490, 37], [160, 490, 102]]),
  map('arrowhead', 'Arrowhead', 'towers', 'smog', 'teal', [[10, 390, 110], [-40, -50, 110], [250, -300, 65], [490, 90, 110], [520, 450, 110]], [.18, .34]),
  map('canal', 'Canal Weave', 'old', 'dusk', 'amber', [[400, 40, 24], [560, 40, 49], [520, 200, 52], [400, 240, 98], [320, 240, 62], [240, 320, 110], [80, 360, 67], [-40, 240, 110], [0, 40, 103], [120, -40, 94], [240, -40, 40], [320, -200, 54], [480, -160, 47]]),
  map('terminal', 'Terminal Nine', 'docks', 'clear', 'green', [[-70, 440, 58], [-70, 150, 40], [30, 150, 31], [30, -200, 103], [300, -210, 49], [300, 0, 76], [630, 0, 110], [630, 440, 110]], [.42, .60]),
  map('starfall', 'Starfall Circuit', 'towers', 'rain', 'teal', [[240, 560, 51], [120, 440, 110], [80, 280, 110], [-80, 160, 40], [40, 0, 91], [160, 0, 57], [240, -240, 32], [400, -160, 99], [520, -200, 34], [600, 0, 110], [680, 80, 38], [600, 280, 110], [480, 320, 110], [400, 320, 39]]),
  map('longhaul', 'Long Haul', 'mixed', 'dawn', 'amber', [[-60, -330, 60], [-60, 520, 60], [110, 520, 60], [110, -100, 70], [300, -100, 70], [300, 520, 60], [480, 520, 60], [480, 60, 70], [680, 60, 70], [680, -330, 60]], [.12, .24]),
  map('palmstrip', 'Palm Strip', 'coast', 'dusk', 'palm', [[680, -330, 50], [680, 520, 50], [520, 520, 40], [520, 300, 30], [380, 300, 30], [380, 480, 50], [120, 480, 60], [120, 200, 40], [300, 200, 40], [300, -60, 40], [60, -60, 50], [60, -330, 60]]),
  map('marina', 'Sunrise Marina', 'coast', 'dawn', 'palm', [[560, -360, 60], [690, -160, 70], [600, 60, 90], [690, 260, 80], [600, 480, 80], [400, 560, 80], [240, 420, 60], [330, 220, 70], [180, 60, 70], [-60, 100, 60], [-90, -140, 60], [120, -180, 50], [160, -360, 50]]),
  map('glasshouse', 'Glasshouse Mile', 'towers', 'rain', 'green', [[-70, -340, 50], [250, -340, 50], [250, -160, 40], [420, -160, 40], [420, -340, 50], [680, -340, 60], [680, 100, 80], [480, 100, 40], [480, 300, 40], [680, 300, 40], [680, 540, 60], [120, 540, 90], [120, 260, 60], [-70, 260, 50]], [.40, .50]),
  map('paper', 'Paper Alley', 'old', 'clear', 'amber', [[-40, -300, 35], [70, -300, 30], [70, -120, 30], [220, -120, 30], [220, -300, 30], [400, -300, 40], [400, 0, 40], [130, 0, 30], [130, 140, 30], [420, 140, 40], [420, 320, 40], [240, 320, 30], [240, 460, 30], [-40, 460, 50]]),
  map('rustyard', 'Rust Yard', 'docks', 'storm', 'green', [[660, -340, 70], [660, -150, 40], [460, -150, 35], [460, 20, 35], [660, 20, 35], [660, 420, 90], [420, 560, 90], [300, 360, 60], [360, 180, 60], [200, 80, 60], [60, 240, 60], [120, 480, 60], [-70, 480, 50], [-70, -340, 80]], [.62, .72]),
  map('greenvale', 'Greenvale Park', 'park', 'day', 'green', [[-60, -300, 70], [-60, 120, 60], [90, 200, 50], [90, 420, 60], [260, 520, 90], [420, 430, 60], [330, 270, 60], [440, 120, 70], [640, 160, 80], [660, -120, 90], [480, -180, 50], [430, -330, 60]]),
  map('highbank', 'Floodlight Oval', 'park', 'clear', 'green', [[600, -330, 150], [600, -20, 60], [500, 120, 60], [600, 260, 60], [600, 540, 150], [0, 540, 150], [0, -330, 150]]),
  map('redrock', 'Red Mesa Raceway', 'desert', 'dusk', 'amber', [[-70, 520, 60], [-70, 250, 30], [180, 250, 30], [180, 150, 30], [-70, 150, 30], [-70, -200, 80], [120, -330, 80], [330, -200, 60], [330, 60, 50], [500, 60, 40], [500, -260, 60], [680, -260, 60], [680, 300, 110], [480, 520, 90]]),
  map('frostline', 'Frostline Ring', 'snow', 'dawn', 'snow', [[-60, -100, 90], [60, -330, 70], [260, -250, 60], [300, -60, 60], [480, -60, 50], [520, -300, 60], [690, -300, 45], [690, 60, 80], [540, 200, 70], [640, 360, 60], [560, 540, 70], [330, 540, 60], [280, 360, 60], [100, 330, 60], [-60, 440, 50]]),
  map('bayline', 'Bayline Circuit', 'bay', 'day', 'palm', [[690, -340, 70], [690, 540, 60], [520, 540, 50], [500, 330, 60], [330, 300, 60], [280, 520, 60], [60, 520, 60], [0, 260, 80], [180, 120, 60], [130, -80, 60], [-60, -150, 60], [-60, -340, 50]]),
  map('mapleridge', 'Maple Ridge', 'park', 'rain', 'amber', [[680, 520, 70], [680, 330, 50], [520, 250, 50], [680, 130, 50], [680, -60, 50], [480, -120, 60], [440, -340, 70], [220, -340, 70], [260, -130, 60], [60, -60, 60], [100, 110, 60], [-80, 190, 60], [-80, 520, 60]]),
];
// Every bend is opened up so a car can be drifted through it: 1.6 times the radius written above, at least 42 m, at most 130 m, as far as the edges next to it allow and never tighter than written.
// The last edge keeps room for the grid: see track.js.
function open(corners) {
  const n = corners.length, edge = corners.map(([x, z], i) => { const [u, v] = corners[(i + 1) % n]; return Math.hypot(u - x, v - z); });
  const per = corners.map(([x, z], i) => { const [px, pz] = corners[(i + n - 1) % n], [qx, qz] = corners[(i + 1) % n]; return 1 / Math.tan(Math.acos(((px - x) * (qx - x) + (pz - z) * (qz - z)) / Math.hypot(px - x, pz - z) / Math.hypot(qx - x, qz - z)) / 2); });      // metres of edge each metre of radius takes
  const r = corners.map(c => Math.max(c[2], Math.min(130, Math.max(42, 1.6 * c[2]))));
  const room = edge[n - 1] - corners[0][2] * per[0] - corners[n - 1][2] * per[n - 1] >= 150 ? 150 : 84;      // 84 where the written bends already leave the grid too little (Canal Weave)
  for (let again = true; again;) { again = false; for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, over = r[i] * per[i] + r[j] * per[j] + (i === n - 1 ? room : 4) - edge[i],a = (r[i] - corners[i][2]) * per[i], b = (r[j] - corners[j][2]) * per[j];
    if (over > .01 && a + b > .01) { const t = Math.min(1, over / (a + b)); r[i] -= t * a / per[i]; r[j] -= t * b / per[j]; again = true; }
  } }
  return corners.map(([x, z], i) => [x, z, Math.round(r[i] * 10) / 10]);
}
for (const m of MAPS) m.corners = open(m.corners);
export const mapById = id => MAPS.find(m => m.id === id) ?? MAPS[0];
