# Minato Ring

A voxel street racing game set in a block-built neon city, running in the browser with WebGL.

**[Play it](https://jaisnavbuildsrandomshit.github.io/minato-ring/)** (about 1 MB, best in Chrome or Edge on a computer)

![Racing through the voxel city at dusk](screenshot.jpg)

- 14 circuits, each playable in reverse, with eight kinds of weather and light
- Six cars with engine, tyre, weight and boost upgrades
- Arcade handling with brake-tap drifts and staged boost
- Everything you see is drawn by code at start-up: no model or image files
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

- [Archivo](https://github.com/Omnibus-Type/Archivo) and [Barlow Condensed](https://github.com/jpt/barlow) fonts, SIL Open Font License
- [three.js](https://threejs.org) and [PeerJS](https://peerjs.com), MIT
