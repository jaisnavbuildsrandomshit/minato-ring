// Online rooms. Players connect straight to the host's browser (WebRTC through PeerJS); its public server only introduces them.
// The host runs the computer drivers and passes everyone's position on. Each player's own car is only ever moved by their own browser.
// Everything received is from a stranger's browser, so nothing is used before it has been through a clean function.
import { SEATS, seat, num, cleanCode, cleanPlayer, cleanRace, cleanState } from './wire.js';

const PREFIX = 'mr2-', LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const REASON = { 'peer-unavailable': 'No room with that code. Check it with the host.', 'browser-incompatible': 'This browser cannot make direct connections.' };
const why = e => REASON[e?.type] ?? 'Could not reach the room service. Check your connection and try again.';

/** on: { room(players, settings, busy), go(message), start(), state(seat, state), done(seat, time), end(), left(id), lost(reason) } */
export class Room {
  constructor(on, me, race) { this.on = on; this.me = cleanPlayer(me, 'me'); this.race = cleanRace(race); this.players = []; this.links = new Map(); this.busy = false; }

  async #open(id) {
    const { Peer } = await import('peerjs');      // loading it starts the browser's WebRTC, up to a second on a cold start, so only rooms pay for it
    return new Promise((ok, no) => {
      const p = this.peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 }), t = setTimeout(() => no(new Error(why())), 12000);
      p.on('open', v => { clearTimeout(t); ok(v); }); p.on('error', e => { clearTimeout(t); no(Object.assign(new Error(why(e)), { type: e.type })); this.failed?.(why(e)); });
      p.on('disconnected', () => { if (!p.destroyed && !this.closed) setTimeout(() => { if (!p.destroyed && p.disconnected) p.reconnect(); }, 3000); });   // only the introduction service; running races are not affected
    });
  }

  async host() {
    this.hosting = true;
    for (let i = 0; ; i++) { this.code = Array.from(crypto.getRandomValues(new Uint8Array(5)), v => LETTERS[v % LETTERS.length]).join(''); try { this.id = await this.#open(PREFIX + this.code); break; } catch (e) { this.peer.destroy(); if (e.type !== 'unavailable-id' || i > 3) throw e; } }
    this.players = [{ ...this.me, id: this.id }];
    this.peer.on('connection', c => {
      const quit = () => { if (this.links.get(c.peer) !== c) return; this.links.delete(c.peer); this.players = this.players.filter(p => p.id !== c.peer); this.on.left(c.peer); this.#tell(); };
      const patience = setTimeout(() => { if (!this.links.has(c.peer)) c.close(); }, 15000);
      c.on('data', m => {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'hi') {
          if (!this.links.has(c.peer)) { if (this.players.length >= SEATS) { c.send({ t: 'full' }); setTimeout(() => c.close(), 500); return; } clearTimeout(patience); this.links.set(c.peer, c); }
          const p = cleanPlayer(m, c.peer), i = this.players.findIndex(q => q.id === p.id); if (i < 0) this.players.push(p); else this.players[i] = p; this.#tell(); return;
        }
        if (!this.links.has(c.peer)) return;
        if (m.t === 's') { const s = cleanState(m.s); if (s) this.on.state(c.peer, s); }
        else if (m.t === 'ready') this.on.ready(c.peer);
        else if (m.t === 'quit') this.on.left(c.peer);
        else if (m.t === 'done') this.on.done(c.peer, num(m.time, 1e5));
      });
      c.on('close', quit); c.on('error', quit);
      c.on('iceStateChanged', s => { if (s === 'failed' || s === 'closed') quit(); });
    });
    this.#tell(); return this.code;
  }

  async join(code) {
    this.code = cleanCode(code); this.id = await this.#open();
    const c = this.link = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
    await new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('The room did not answer. A strict network on either side can block direct connections.')), 20000); this.failed = r => { clearTimeout(t); no(new Error(r)); };
      c.on('open', () => c.send({ ...this.me, t: 'hi' }));
      const lost = r => { clearTimeout(t); no(new Error(r)); if (!this.closed) { this.closed = true; this.on.lost(r); } };
      c.on('close', () => lost('The host left the room.')); c.on('error', () => lost('The connection to the host was lost.')); c.on('iceStateChanged', s => { if (s === 'failed') lost('The connection to the host was lost.'); });
      c.on('data', m => {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'full') lost('That room is full.');
        else if (m.t === 'room' && Array.isArray(m.players)) { clearTimeout(t); this.failed = null; this.players = m.players.slice(0, SEATS).map(p => cleanPlayer(p, p?.id)); this.race = cleanRace(m.race); this.busy = m.busy === true; ok(); this.on.room(); }
        else if (m.t === 'go' && Array.isArray(m.grid) && m.grid.length === SEATS) this.on.go({ ...cleanRace(m), grid: m.grid.map(p => ({ ...cleanPlayer(p, p?.id), ai: p?.ai === true })) });
        else if (m.t === 'start') this.on.start();
        else if (m.t === 'end') this.on.end();
        else if (m.t === 'w' && Array.isArray(m.c)) for (const r of m.c.slice(0, SEATS)) { const i = seat(r?.[0]), s = cleanState(r?.[1]); if (i >= 0 && s) this.on.state(i, s); }
        else if (m.t === 'done') { const i = seat(m.seat); if (i >= 0) this.on.done(i, num(m.time, 1e5)); }
      });
    });
  }

  #tell() { this.on.room(); this.all({ t: 'room', players: this.players, race: this.race, busy: this.busy }); }
  /** Host: change the race or the busy flag for everyone. */
  set(v) { Object.assign(this, v); this.race = cleanRace(this.race); this.#tell(); }
  /** My car, paint, parts or name changed in the garage. */
  update(me) { this.me = cleanPlayer(me, this.id); if (this.hosting) { this.players[0] = this.me; this.#tell(); } else this.link.send({ ...this.me, t: 'hi' }); }
  all(m) { for (const c of this.links.values()) if (c.open) c.send(m); }
  send(m) { if (this.hosting) this.all(m); else if (this.link?.open) this.link.send(m); }
  leave() { this.closed = true; this.peer?.destroy(); }
}
