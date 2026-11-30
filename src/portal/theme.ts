/** Named, safe dashboard palettes. Never accept arbitrary CSS from a client. */
export const PALETTES = ["navy", "slate", "forest", "plum"] as const;

export type Palette = (typeof PALETTES)[number];

export function isPalette(value: unknown): value is Palette {
  return typeof value === "string" && (PALETTES as readonly string[]).includes(value);
}

export function paletteAttribute(value: Palette): string {
  return `data-palette="${value}"`;
}

export function normalizePalette(value: unknown): Palette {
  return isPalette(value) ? value : "navy";
}
