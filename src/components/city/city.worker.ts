/// <reference lib="webworker" />
import { Earcut } from "three/src/extras/Earcut.js";

/**
 * Decodes the packed NYC footprints and extrudes them into one buffer off the main thread.
 * World units are 10 m; x east, y up, z south.
 */

export interface CityMeshMessage {
  position: Float32Array;
  normal: Int8Array;
  wall: Float32Array;
  info: Float32Array;
  index: Uint32Array;
  towers: Float32Array;
}

interface Request {
  url: string;
  centre: [number, number];
  /** Metres around the centre that get cornices, roof rooms and water towers. Beyond it a building is a plain block. */
  radius: number;
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

self.onmessage = async (event: MessageEvent<Request>) => {
  const { url, centre, radius } = event.data;
  try {
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`city data ${res.status}`);
    let bytes = new Uint8Array(await res.arrayBuffer());
    // Some hosts already undo gzip in transit; the magic bytes say which case this is.
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    const buf = bytes.buffer;
    const head = new DataView(buf);
    const nB = head.getUint32(4, true);
    const nV = head.getUint32(8, true);
    const pad = (n: number) => n + ((4 - (n % 4)) % 4);
    let o = 12;
    const counts = new Uint8Array(buf, o, nB);
    o += pad(nB);
    const heights = new Uint16Array(buf, o, nB);
    o += pad(nB * 2);
    const dx = new Int16Array(buf, o, nV);
    o += pad(nV * 2);
    const dy = new Int16Array(buf, o, nV);

    const pos: number[] = [];
    const nor: number[] = [];
    const wall: number[] = [];
    const info: number[] = [];
    const idx: number[] = [];
    const towers: number[] = [];
    let x = 0;
    let y = 0;
    let v = 0;
    const wrap = (n: number) => ((n + 32768) & 65535) - 32768;

    const prism = (ring: number[], z0: number, z1: number, seed: number, h: number) => {
      const n = ring.length / 2;
      let run = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = ring[i * 2];
        const ay = ring[i * 2 + 1];
        const bx = ring[j * 2];
        const by = ring[j * 2 + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 0.05) continue;
        const nx = Math.round(((by - ay) / len) * 127);
        const nz = Math.round(((bx - ax) / len) * 127);
        const b = pos.length / 3;
        pos.push(ax / 10, z0 / 10, -ay / 10, bx / 10, z0 / 10, -by / 10, bx / 10, z1 / 10, -by / 10, ax / 10, z1 / 10, -ay / 10);
        for (let k = 0; k < 4; k++) {
          nor.push(nx, 0, nz, 0);
          info.push(seed, h);
        }
        wall.push(run, z0, 0, run + len, z0, 0, run + len, z1, 0, run, z1, 0);
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
        run += len;
      }
      const base = pos.length / 3;
      for (let i = 0; i < n; i++) {
        pos.push(ring[i * 2] / 10, z1 / 10, -ring[i * 2 + 1] / 10);
        nor.push(0, 127, 0, 0);
        wall.push(ring[i * 2], ring[i * 2 + 1], 1);
        info.push(seed, h);
      }
      const tri = Earcut.triangulate(ring);
      for (let i = 0; i < tri.length; i += 3) {
        const [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]];
        const turn =
          (ring[b * 2] - ring[a * 2]) * (ring[c * 2 + 1] - ring[a * 2 + 1]) -
          (ring[c * 2] - ring[a * 2]) * (ring[b * 2 + 1] - ring[a * 2 + 1]);
        if (turn > 0) idx.push(base + a, base + b, base + c);
        else idx.push(base + a, base + c, base + b);
      }
    };

    for (let b = 0; b < nB; b++) {
      const n = counts[b];
      const ring: number[] = [];
      let cx = 0;
      let cy = 0;
      let area = 0;
      for (let i = 0; i < n; i++, v++) {
        x = wrap(x + dx[v]);
        y = wrap(y + dy[v]);
        ring.push(x / 8, y / 8);
        cx += x / 8;
        cy += y / 8;
      }
      cx /= n;
      cy /= n;
      const near = Math.hypot(cx - centre[0], cy - centre[1]) <= radius;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        area += ring[i * 2] * ring[j * 2 + 1] - ring[j * 2] * ring[i * 2 + 1];
      }
      area = Math.abs(area) / 2;
      const h = heights[b] / 10;
      const seed = hash(b + 1);
      const shrink = (k: number) => ring.map((c, i) => (i % 2 ? cy + (c - cy) * k : cx + (c - cx) * k));
      if (h > 105 && area > 1300) {
        // Footprints are measured at street level; tall pre-war blocks step back as they rise.
        prism(ring, 0, h * 0.26, seed, h);
        prism(shrink(0.74), h * 0.26, h * 0.78, seed, h);
        prism(shrink(0.5), h * 0.78, h * 0.94, seed, h);
        prism(shrink(0.22), h * 0.94, h, seed, h);
      } else {
        prism(ring, 0, h, seed, h);
        if (!near) continue;
        // Projecting cornice on low pre-war blocks.
        if (h > 9 && h < 45 && area < 1600 && hash(b + 31) < 0.7) {
          const k = 1 + 0.9 / Math.sqrt(area);
          prism(shrink(k), h - 1.1, h + 0.5, seed * 0.72, 0);
        }
        if (area > 420 && h > 16) prism(shrink(0.26), h, h + 3.6, seed * 0.5, h);
        if (area > 160 && h > 17 && h < 75 && hash(b + 77) < 0.16) {
          const a = hash(b + 5) * Math.PI * 2;
          const r = Math.sqrt(area) * 0.24;
          towers.push((cx + Math.cos(a) * r) / 10, h / 10, -(cy + Math.sin(a) * r) / 10, 0.8 + hash(b + 9) * 0.5);
        }
      }
    }

    const msg: CityMeshMessage = {
      position: new Float32Array(pos),
      normal: new Int8Array(nor),
      wall: new Float32Array(wall),
      info: new Float32Array(info),
      index: new Uint32Array(idx),
      towers: new Float32Array(towers),
    };
    self.postMessage(msg, [
      msg.position.buffer,
      msg.normal.buffer,
      msg.wall.buffer,
      msg.info.buffer,
      msg.index.buffer,
      msg.towers.buffer,
    ]);
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "city data failed" });
  }
};
