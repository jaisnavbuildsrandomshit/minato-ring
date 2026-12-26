# Minato Ring

A voxel street racing game set in a block-built neon city, running in the browser with WebGL.

**[Play it](https://jaisnavbuildsrandomshit.github.io/minato-ring/)** (about 1 MB, best in Chrome or Edge on a computer)

![Racing through the voxel city at dusk](screenshot.jpg)

- 25 maps, each playable in reverse: 19 city circuits and 6 race tracks, from rainy neon streets to a beach, a desert and a snowfield
- Day turns to night while you race, with rain, storms, fog and changing light
- Light you can see in the air: sun shafts, moonbeams, street lamps, floodlights and headlights
- Wet roads and pavements that mirror the street live
- Six cars with engine, tyre, weight and nitro upgrades
- Four difficulty levels, Easy to Insane: faster rivals in better tuned cars, and bigger prizes for beating them
- Realistic speed and grip: acceleration, braking distances and cornering match road tests of real cars, braking and power take grip away from the bend, and rain makes the road slippery
- Drifts from the throttle, brake or drift key, linked slides, slipstream and nitro you earn by drifting
- Everything you see is drawn by code at start-up: no model or image files
- Online rooms for up to six players

## Controls

| Action | Keys |
|---|---|
| Drive | Arrow keys or WASD |
| Drift | While turning, tap the throttle off and on, tap the brake, or press Space |
| Link drifts | Hold the other way |
| Nitro | Hold Shift. Drifts and slipstream fill it |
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
