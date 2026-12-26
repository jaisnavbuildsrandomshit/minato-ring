// Circuits, districts and weather. Pure data. Corners are [x, z, radius]; the start line sits on the last edge, 60 m after the last corner.
// Every circuit fits inside world.js BOUNDS and keeps its streets at least 50 m apart; test/maps.test.js checks that both ways round.

// fog: colour and density; amb: sky light on surfaces; sky: base, horizon and city glow colours; wet: puddles; damp: road sheen; rain: drops in the air
const MOOD = {
  rain: { name: 'Night rain' },
  storm: { name: 'Storm', fog: [.010, .014, .024], fogD: 1.5, amb: [.8, .85, .9], glow: [.7, .75, .9], wet: 1.12, rain: 1.9, exposure: 1.6 },
  clear: { name: 'Clear night', fog: [.006, .009, .018], fogD: .5, amb: [1.1, 1.2, 1.3], glow: [.8, .85, 1.1], wet: .25, damp: .62, rain: 0 },
  dusk: { name: 'Blue hour', fog: [.08, .12, .22], fogD: .8, amb: [34, 46, 56], sky: [.22, .40, .95], horizon: [2.2, 1.1, .8], glow: [1, .9, 1], wet: .8, damp: .9, rain: 0, exposure: .9 },
  dawn: { name: 'Dawn haze', fog: [.36, .23, .17], fogD: 1.1, amb: [62, 52, 40], sky: [.6, .52, .75], horizon: [4.2, 1.9, .85], glow: [.9, .7, .7], wet: .6, damp: .8, rain: 0, exposure: .8 },
  fog: { name: 'Harbour fog', fog: [.022, .030, .040], fogD: 2.6, amb: [1.6, 1.8, 1.9], sky: [.012, .016, .022], glow: [.8, .9, 1], wet: .9, rain: .25, exposure: 1.45 },
  smog: { name: 'Neon smog', fog: [.034, .010, .036], fogD: 1.6, amb: [1.9, 1.1, 2.1], sky: [.018, .004, .022], glow: [1.5, .8, 1.7], wet: .8, rain: 0 },
  drizzle: { name: 'Amber drizzle', fog: [.026, .015, .008], fogD: 1.15, amb: [1.7, 1.2, .8], glow: [1.6, 1, .6], wet: .9, rain: .5 },
};
// tall: share of towers; low and high: height ranges; styles: facades of the low blocks; cool: lamp colour split (-1 all white, 1 all sodium); ads: neon density; flags: lantern strings
const DISTRICT = {
  mixed: { tall: .38, high: [55, 150], low: [13, 34], styles: [0, 0, 2, 2, 3, 4], cool: .1, ads: 1, flags: 110 },
  towers: { tall: .78, high: [80, 210], low: [20, 40], styles: [4, 4, 3, 0], cool: -.6, ads: 1.1, flags: 30 },
  old: { tall: .05, high: [45, 70], low: [8, 21], styles: [2, 2, 2, 0], cool: .97, ads: 1.35, flags: 210 },
  docks: { tall: .10, high: [45, 90], low: [9, 17], styles: [3, 3, 3, 2], cool: -1.1, ads: .45, flags: 20 },
};
const map = (id, name, district, mood, corners, via) => ({ id, name, city: DISTRICT[district], mood: MOOD[mood], corners, via });   // via: share of the lap under the expressway

export const MAPS = [
  { ...map('minato', 'Minato Ring', 'mixed', 'rain', [[0, 420, 40], [160, 420, 30], [160, 250, 28], [330, 250, 45], [330, 470, 35], [520, 470, 60], [600, 330, 70], [600, 60, 50], [450, -20, 60], [450, -180, 30], [260, -180, 26], [260, -60, 26], [130, -60, 26], [130, -260, 35], [0, -260, 45]]), viaduct: [1190, 1500], garage: 846, seed: 7 },
  map('halo', 'Halo Expressway', 'towers', 'clear', [[480, 500, 110], [-20, 500, 110], [-20, -310, 110], [550, -310, 110]], [.30, .52]),
  map('lantern', 'Lantern Quarter', 'old', 'drizzle', [[120, -240, 23], [240, -160, 63], [400, -200, 97], [520, -80, 79], [440, 120, 52], [560, 240, 32], [320, 320, 110], [240, 320, 26], [240, 160, 26], [80, 200, 46], [40, 40, 110]]),
  map('piers', 'Cold Piers', 'docks', 'fog', [[140, -330, 59], [300, -330, 49], [300, -90, 51], [520, -90, 69], [520, 200, 25], [650, 200, 38], [650, 480, 110], [320, 480, 79], [320, 80, 73], [140, 80, 35]], [.55, .66]),
  map('meridian', 'Meridian Loop', 'towers', 'dusk', [[640, 320, 58], [440, 320, 92], [360, 440, 110], [280, 480, 110], [120, 480, 107], [-40, 280, 110], [-40, 80, 110], [0, -40, 91], [120, -80, 75], [240, -280, 75], [400, -280, 110], [520, -240, 77]], [.36, .47]),
  map('foundry', 'Foundry Switchback', 'docks', 'smog', [[380, -130, 29], [380, -210, 25], [640, -210, 45], [640, -100, 39], [460, -100, 61], [460, 230, 37], [330, 230, 34], [330, 500, 42], [190, 500, 34], [190, 160, 63], [-80, 160, 108], [-80, -130, 65]], [.25, .36]),
  map('daybreak', 'Daybreak Mile', 'mixed', 'dawn', [[-40, -190, 64], [180, -190, 110], [380, -130, 110], [510, -130, 44], [510, 70, 22], [620, 70, 38], [620, 530, 101], [270, 530, 110], [30, 350, 62], [-40, 350, 22]], [.44, .56]),
  map('crosswind', 'Crosswind Junction', 'mixed', 'storm', [[-80, 160, 28], [-40, 40, 48], [200, 0, 59], [240, -40, 86], [320, -200, 51], [440, -160, 42], [360, 40, 49], [640, 0, 45], [600, 160, 70], [400, 240, 110], [360, 440, 38], [280, 440, 73], [160, 360, 54], [240, 160, 49]]),
  map('teahouse', 'Teahouse Sprint', 'old', 'dusk', [[110, 130, 22], [190, 130, 22], [190, -190, 74], [420, -190, 62], [420, 130, 24], [490, 130, 22], [410, 360, 110], [410, 490, 37], [160, 490, 102]]),
  map('arrowhead', 'Arrowhead', 'towers', 'smog', [[10, 390, 110], [-40, -50, 110], [250, -300, 65], [490, 90, 110], [520, 450, 110]], [.18, .34]),
  map('canal', 'Canal Weave', 'old', 'rain', [[400, 40, 24], [560, 40, 49], [520, 200, 52], [400, 240, 98], [320, 240, 62], [240, 320, 110], [80, 360, 67], [-40, 240, 110], [0, 40, 103], [120, -40, 94], [240, -40, 40], [320, -200, 54], [480, -160, 47]]),
  map('terminal', 'Terminal Nine', 'docks', 'clear', [[-70, 440, 58], [-70, 150, 40], [30, 150, 31], [30, -200, 103], [300, -210, 49], [300, 0, 76], [630, 0, 110], [630, 440, 110]], [.42, .60]),
  map('starfall', 'Starfall Circuit', 'towers', 'storm', [[240, 560, 51], [120, 440, 110], [80, 280, 110], [-80, 160, 40], [40, 0, 91], [160, 0, 57], [240, -240, 32], [400, -160, 99], [520, -200, 34], [600, 0, 110], [680, 80, 38], [600, 280, 110], [480, 320, 110], [400, 320, 39]]),
  map('longhaul', 'Long Haul', 'mixed', 'clear', [[-60, -330, 60], [-60, 520, 60], [110, 520, 60], [110, -100, 70], [300, -100, 70], [300, 520, 60], [480, 520, 60], [480, 60, 70], [680, 60, 70], [680, -330, 60]], [.12, .24]),
];
export const mapById = id => MAPS.find(m => m.id === id) ?? MAPS[0];
