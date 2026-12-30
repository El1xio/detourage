// Retire la couleur du fond qui déteint sur les contours (cheveux, bords doux).
// Adapté de PyMatting, estimate_foreground_ml (licence MIT, https://github.com/pymatting/pymatting).

const REGULARIZATION = 1e-5, SMALL = 32, SMALL_ITERATIONS = 10, BIG_ITERATIONS = 2;
const clamp = v => (v < 0 ? 0 : v > 1 ? 1 : v);

function enlarge(from, w0, h0, w, h) {
  const to = new Float32Array(3 * w * h);
  for (let y = 0, i = 0; y < h; y++) {
    const row = Math.floor(y * h0 / h) * w0;
    for (let x = 0; x < w; x++) {
      const j = 3 * (row + Math.floor(x * w0 / w));
      to[i++] = from[j]; to[i++] = from[j + 1]; to[i++] = from[j + 2];
    }
  }
  return to;
}

// pixels : RVBA 0-255, modifié sur place (l'alpha n'est pas touché). alpha : 0-1.
export function estimateForeground(pixels, alpha, width, height) {
  const mean = test => {
    const sum = [0, 0, 0];
    let n = 1e-5;
    for (let i = 0; i < alpha.length; i++) if (test(alpha[i])) {
      n++;
      for (let c = 0; c < 3; c++) sum[c] += pixels[4 * i + c] / 255;
    }
    return Float32Array.from(sum, v => v / n);
  };
  let F = mean(a => a > 0.9), B = mean(a => a < 0.1), w0 = 1, h0 = 1;
  const levels = Math.max(1, Math.ceil(Math.log2(Math.max(width, height))));

  for (let level = 0; level <= levels; level++) {
    const w = Math.round(width ** (level / levels)), h = Math.round(height ** (level / levels));
    F = enlarge(F, w0, h0, w, h);
    B = enlarge(B, w0, h0, w, h);
    const source = new Uint32Array(w * h), a = new Float32Array(w * h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      source[i] = Math.floor(y * height / h) * width + Math.floor(x * width / w);
      a[i] = alpha[source[i]];
    }
    for (let n = w <= SMALL && h <= SMALL ? SMALL_ITERATIONS : BIG_ITERATIONS; n > 0; n--) {
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
        const a0 = a[i], a1 = 1 - a0;
        const i1 = x > 0 ? i - 1 : i, i2 = x < w - 1 ? i + 1 : i, i3 = y > 0 ? i - w : i, i4 = y < h - 1 ? i + w : i;
        const d1 = REGULARIZATION + Math.abs(a0 - a[i1]), d2 = REGULARIZATION + Math.abs(a0 - a[i2]);
        const d3 = REGULARIZATION + Math.abs(a0 - a[i3]), d4 = REGULARIZATION + Math.abs(a0 - a[i4]);
        const sum = d1 + d2 + d3 + d4, a00 = a0 * a0 + sum, a01 = a0 * a1, a11 = a1 * a1 + sum;
        const inverse = 1 / (a00 * a11 - a01 * a01);
        for (let c = 0; c < 3; c++) {
          const color = pixels[4 * source[i] + c] / 255;
          const f = a0 * color + d1 * F[3 * i1 + c] + d2 * F[3 * i2 + c] + d3 * F[3 * i3 + c] + d4 * F[3 * i4 + c];
          const b = a1 * color + d1 * B[3 * i1 + c] + d2 * B[3 * i2 + c] + d3 * B[3 * i3 + c] + d4 * B[3 * i4 + c];
          F[3 * i + c] = clamp(inverse * (a11 * f - a01 * b));
          B[3 * i + c] = clamp(inverse * (a00 * b - a01 * f));
        }
      }
    }
    w0 = w; h0 = h;
  }
  for (let i = 0; i < alpha.length; i++) for (let c = 0; c < 3; c++) pixels[4 * i + c] = F[3 * i + c] * 255;
}
