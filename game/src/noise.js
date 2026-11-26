// Small, seedable noise for the Salt Coast: value noise with smooth interpolation, a fractal sum,
// a ridged variant for mountain spines, and a fast PRNG for scattering trees, houses and clouds.
// Every number here is deterministic, so a seed always builds the same coast and the same frame.

export function makeRng(seed) {
  let s = seed >>> 0;
  return function rng() {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function hash2(ix, iz, seed) {
  let h = ix * 374761393 + iz * 668265263 + seed * 1442695041;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function smooth(t) { return t * t * (3 - 2 * t); }

/** Value noise in [0,1]. */
export function noise2(x, z, seed = 7) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = smooth(x - ix), fz = smooth(z - iz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}

/** Fractal value noise in [0,1], octaves of doubling frequency. */
export function fbm(x, z, octaves = 5, seed = 7, lacunarity = 2.03, gain = 0.5) {
  let sum = 0, amp = 0.5, norm = 0, fx = x, fz = z;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * noise2(fx, fz, seed + i * 101);
    norm += amp;
    amp *= gain;
    fx *= lacunarity; fz *= lacunarity;
  }
  return sum / norm;
}

/** Ridged noise in [0,1]: sharp crests where the fractal crosses its midline. */
export function ridge(x, z, octaves = 5, seed = 31) {
  let sum = 0, amp = 0.5, norm = 0, fx = x, fz = z;
  for (let i = 0; i < octaves; i += 1) {
    const n = 1 - Math.abs(noise2(fx, fz, seed + i * 57) * 2 - 1);
    sum += amp * n * n;
    norm += amp;
    amp *= 0.52;
    fx *= 2.07; fz *= 2.07;
  }
  return sum / norm;
}

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
/** Frame-rate independent exponential approach. */
export function damp(a, b, lambda, dt) { return b + (a - b) * Math.exp(-lambda * dt); }
