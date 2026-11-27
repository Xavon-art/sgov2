type FontOptions = Record<string, unknown>;

/** Fonts are self-hosted in `src/styles/globals.css`; this keeps old imports type-safe. */
function font() {
  return { className: "", variable: "", style: {} };
}

export const Fraunces = (_options: FontOptions) => font();
export const Inter = (_options: FontOptions) => font();
