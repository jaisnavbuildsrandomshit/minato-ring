# Minato Ring

A street racing game set in a neon megacity, running in the browser with WebGL.

**[Play it](https://jaisnavbuildsrandomshit.github.io/minato-ring/)** (about 14 MB, best in Chrome or Edge on a computer)

![Racing through the neon city at night](screenshot.jpg)

- 14 circuits, each playable in reverse, with eight kinds of weather and light
- Six cars with engine, tyre, weight and boost upgrades
- Tyre physics with brake-tap drifts and staged boost
- Online rooms for up to six players

## Controls

| Action | Keys |
|---|---|
| Drive | Arrow keys or WASD |
| Drift | Tap brake while turning on the throttle, or hold Space |
| Boost | Tap Shift, then tap again when the bar turns white |
| Full boost | Double-tap Shift with a full bar |
| Other | C camera, R back on track, Esc pause |

Phones get on-screen controls.

## Online play

Players connect directly to each other over WebRTC, so people in a room can see each other's network address. The public [PeerJS](https://peerjs.com) server introduces them.

## Run it yourself

Needs Node 22 or later.

```
npm ci
npm run dev     # http://localhost:5178
npm run build   # writes dist/index.html, one self-contained file
npm test
```

Every push to `main` is tested, built and published to the link above.

## Credits

- Cars modified from [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) © 2024 Eric Chadwick, Darmstadt Graphics Group, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Surface textures from [Poly Haven](https://polyhaven.com), CC0
- [Archivo](https://github.com/Omnibus-Type/Archivo) and [Barlow Condensed](https://github.com/jpt/barlow) fonts, SIL Open Font License
- [three.js](https://threejs.org) and [PeerJS](https://peerjs.com), MIT
