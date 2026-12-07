// Mulberry32 — small, fast, seedable PRNG.
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalSample(mu: number, sigma: number, rng: () => number = Math.random): number {
  // Box–Muller
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return mu + sigma * z;
}

// Dirichlet(α,...,α) sample via Gamma(α,1) → normalize. For α=1 we use Exp(1).
export function dirichletSample(k: number, alpha: number, rng: () => number = Math.random): number[] {
  const out = new Array<number>(k);
  let sum = 0;
  if (alpha === 1) {
    for (let i = 0; i < k; i++) {
      let u = rng();
      if (u === 0) u = 1e-12;
      out[i] = -Math.log(u);
      sum += out[i];
    }
  } else {
    for (let i = 0; i < k; i++) {
      out[i] = gammaSample(alpha, rng);
      sum += out[i];
    }
  }
  for (let i = 0; i < k; i++) out[i] /= sum;
  return out;
}

// Marsaglia & Tsang for Gamma(shape, 1). Handles shape < 1 via the boost trick.
export function gammaSample(shape: number, rng: () => number = Math.random): number {
  if (shape < 1) {
    const g = gammaSample(shape + 1, rng);
    const u = rng() || 1e-12;
    return g * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  while (true) {
    let x: number, v: number;
    do {
      x = normalSample(0, 1, rng);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

export function quantile(sortedAsc: number[], q: number): number {
  if (sortedAsc.length === 0) return NaN;
  const pos = (sortedAsc.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sortedAsc[lo];
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * (pos - lo);
}
