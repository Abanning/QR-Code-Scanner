// Colors used across the app; VERDICT_COLOR gives each verdict its own color.
export const C = {
  bg: '#0f1419', card: '#1a222b', raised: '#222c37', text: '#e8edf2', dim: '#8b98a5', faint: '#5f6b77', border: '#2a3540',
  safe: '#2ea043', warn: '#d29922', block: '#da3633', info: '#388bfd', hidden: '#768390', accent: '#388bfd',
};

export const VERDICT_COLOR: Record<string, string> = { safe: C.safe, warn: C.warn, block: C.block, info: C.info, hidden: C.hidden };
