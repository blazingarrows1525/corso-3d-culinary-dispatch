/** Real Lower Manhattan: coordinates, street routing and sun position. Pure functions, no DOM. */

export interface StreetGraph {
  origin: [number, number];
  kx: number;
  ky: number;
  names: string[];
  /** x, y pairs in decimetres east / north of the origin. */
  nodes: number[];
  /** from, to, rank (1-4), one-way flag, name index. */
  edges: number[];
}

export interface Point {
  x: number;
  y: number;
}

export interface CityRoute {
  /** Metres east / north of the origin. */
  points: Point[];
  /** Cumulative metres at each point. */
  along: number[];
  lengthM: number;
  /** Turn-by-turn street names with the distance ridden on each. */
  streets: Array<{ name: string; metres: number }>;
}

export const CITY_ORIGIN: [number, number] = [40.735, -73.9965];
const KY = 111_132;
const KX = 111_320 * Math.cos((CITY_ORIGIN[0] * Math.PI) / 180);

export function toLocal(lat: number, lng: number): Point {
  return { x: (lng - CITY_ORIGIN[1]) * KX, y: (lat - CITY_ORIGIN[0]) * KY };
}

/** Riding cost in metres-equivalent: avenues flow better than side streets. */
const RANK_COST = [1.15, 1.15, 1.02, 0.97, 1];

export class StreetRouter {
  private adj: Array<Array<{ to: number; len: number; cost: number; name: number }>>;
  readonly count: number;

  constructor(readonly graph: StreetGraph) {
    this.count = graph.nodes.length / 2;
    this.adj = Array.from({ length: this.count }, () => []);
    const e = graph.edges;
    for (let i = 0; i < e.length; i += 5) {
      const [a, b, rank, oneway, name] = [e[i], e[i + 1], e[i + 2], e[i + 3], e[i + 4]];
      const p = this.node(a);
      const q = this.node(b);
      const len = Math.hypot(p.x - q.x, p.y - q.y);
      const cost = len * (RANK_COST[rank] ?? 1);
      this.adj[a].push({ to: b, len, cost, name });
      // Couriers may walk a bike the short way round; make it possible but unattractive.
      this.adj[b].push({ to: a, len, cost: oneway ? cost * 6 : cost, name });
    }
  }

  node(i: number): Point {
    return { x: this.graph.nodes[i * 2] / 10, y: this.graph.nodes[i * 2 + 1] / 10 };
  }

  neighbours(i: number) {
    return this.adj[i];
  }

  /** The closest spot on any street. A rider stops at the kerb, not inside the building. */
  private kerb(p: Point) {
    const e = this.graph.edges;
    let best = { x: p.x, y: p.y, a: 0, b: 0, name: 0 };
    let nearest = Infinity;
    for (let i = 0; i < e.length; i += 5) {
      const a = this.node(e[i]);
      const b = this.node(e[i + 1]);
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const f = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      const [x, y] = [a.x + dx * f, a.y + dy * f];
      const d = Math.hypot(x - p.x, y - p.y);
      if (d < nearest) {
        nearest = d;
        best = { x, y, a: e[i], b: e[i + 1], name: e[i + 4] };
      }
    }
    return best;
  }

  /** A* over the street graph, from the kerb outside one address to the kerb outside the other. */
  route(fromLatLng: [number, number], toLatLng: [number, number]): CityRoute {
    const from = this.kerb(toLocal(...fromLatLng));
    const to = this.kerb(toLocal(...toLatLng));
    const gap = (i: number, p: Point) => {
      const n = this.node(i);
      return Math.hypot(n.x - p.x, n.y - p.y);
    };
    const g = new Float64Array(this.count).fill(Infinity);
    const prev = new Int32Array(this.count).fill(-1);
    const via = new Int32Array(this.count);
    const done = new Uint8Array(this.count);
    const heap: Array<[number, number]> = [];
    const push = (item: [number, number]) => {
      heap.push(item);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const end = heap.pop()!;
      if (heap.length) {
        heap[0] = end;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    for (const i of [from.a, from.b]) {
      g[i] = gap(i, from);
      push([g[i] + gap(i, to) * 0.97, i]);
    }
    while (heap.length) {
      const [, u] = pop();
      if (done[u]) continue;
      done[u] = 1;
      if (done[to.a] && done[to.b]) break;
      for (const e of this.adj[u]) {
        const c = g[u] + e.cost;
        if (c < g[e.to]) {
          g[e.to] = c;
          prev[e.to] = u;
          via[e.to] = e.name;
          push([c + gap(e.to, to) * 0.97, e.to]);
        }
      }
    }

    const last = g[to.a] + gap(to.a, to) <= g[to.b] + gap(to.b, to) ? to.a : to.b;
    const sameBlock = from.a === to.a && from.b === to.b;
    const path: number[] = [];
    if (!sameBlock && g[last] < Infinity) for (let i = last; i !== -1; i = prev[i]) path.unshift(i);

    const end: Point = { x: to.x, y: to.y };
    const points: Point[] = [{ x: from.x, y: from.y }];
    const streets: CityRoute["streets"] = [];
    const ride = (p: Point, nameIndex: number) => {
      const a = points[points.length - 1];
      const metres = Math.hypot(p.x - a.x, p.y - a.y);
      if (metres < 0.5 && p !== end) return; // the address is right on the corner
      points.push(p);
      const name = this.graph.names[nameIndex];
      const before = streets[streets.length - 1];
      if (before && (!name || before.name === name)) before.metres += metres;
      else if (name) streets.push({ name, metres });
    };
    path.forEach((i, k) => ride(this.node(i), k ? via[i] : from.name));
    ride(end, to.name);
    const along = [0];
    for (let i = 1; i < points.length; i++) {
      along.push(along[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
    }
    return { points, along, lengthM: Math.max(1, along[along.length - 1]), streets };
  }
}

/** Position and heading (radians, 0 = east) at a fraction of the route. */
export function sampleRoute(route: CityRoute, t: number): Point & { heading: number } {
  const d = Math.min(1, Math.max(0, t)) * route.lengthM;
  let i = 1;
  while (i < route.along.length - 1 && route.along[i] < d) i++;
  const a = route.points[i - 1];
  const b = route.points[i];
  const seg = route.along[i] - route.along[i - 1] || 1;
  const f = (d - route.along[i - 1]) / seg;
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    heading: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

/** Sun direction over Manhattan. Altitude and azimuth in radians, azimuth clockwise from north. */
export function sunPosition(date: Date): { altitude: number; azimuth: number } {
  const rad = Math.PI / 180;
  const d = date.getTime() / 86_400_000 - 10_957.5;
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const gmst = 18.697374558 + 24.06570982441908 * d;
  const ha = ((gmst * 15 + CITY_ORIGIN[1]) * rad - ra) % (2 * Math.PI);
  const lat = CITY_ORIGIN[0] * rad;
  const altitude = Math.asin(
    Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha)
  );
  const azimuth =
    Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)) + Math.PI;
  return { altitude, azimuth };
}

/** The instant today when New York clocks show the given hour (0-24, fractional). */
export function newYorkHourToDate(hour: number, base = new Date()): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hourCycle: "h23",
      hour: "numeric",
      minute: "numeric",
    })
      .formatToParts(base)
      .map((p) => [p.type, p.value])
  );
  const nowHour = Number(parts.hour) + Number(parts.minute) / 60;
  return new Date(base.getTime() + (hour - nowHour) * 3_600_000);
}

export function newYorkHour(base = new Date()): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(base)
    .split(":")
    .map(Number);
  return h + m / 60;
}

/** Journey scroll position (0-1) to fraction of the ride completed. */
export function rideFraction(t: number): number {
  return Math.min(1, Math.max(0, (t - 0.3) / 0.52));
}

/** The street being ridden at a fraction of the route. */
export function streetAt(route: CityRoute, t: number): string | null {
  let left = t * route.streets.reduce((s, x) => s + x.metres, 0);
  for (const s of route.streets) {
    left -= s.metres;
    if (left <= 0) return s.name;
  }
  return route.streets[route.streets.length - 1]?.name ?? null;
}
