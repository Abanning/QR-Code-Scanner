// Forward pass of the exported MLP (models/mlp.keras -> src/model/model.json).
import modelJson from '../model/model.json';

interface Layer { weights: number[][]; bias: number[]; activation: string; }
const M = modelJson as unknown as { features: string[]; log1p: string[]; mean: number[]; scale: number[]; layers: Layer[]; threshold: number; version: string };
const LOG1P = new Set(M.log1p);
// Scores above THRESHOLD are flagged (chosen on validation data at a 5% false-alarm rate).
export const THRESHOLD = M.threshold;
export const MODEL_VERSION = M.version;

// The model's phishing score (0 to 1) for one feature vector, as the Keras model computes it.
export function score(features: number[]): number {
  let h = features.map((x, j) => ((LOG1P.has(M.features[j]) ? Math.log1p(x) : x) - M.mean[j]) / M.scale[j]);
  for (const L of M.layers) {
    const out = L.bias.slice();
    for (let i = 0; i < h.length; i++) {
      const hi = h[i]; if (hi === 0) continue;
      const row = L.weights[i];
      for (let k = 0; k < out.length; k++) out[k] += hi * row[k];
    }
    h = L.activation === 'relu' ? out.map(v => Math.max(0, v)) : out.map(v => 1 / (1 + Math.exp(-v)));
  }
  return h[0];
}
