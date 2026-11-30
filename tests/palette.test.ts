import test from "node:test";
import assert from "node:assert/strict";
import { PALETTES, isPalette, paletteAttribute } from "../src/portal/theme.ts";

test("exposes exactly four named palettes", () => {
  assert.deepEqual(PALETTES, ["navy", "slate", "forest", "plum"]);
});

test("validates palette names", () => {
  assert.equal(isPalette("navy"), true);
  assert.equal(isPalette("<script>"), false);
});

test("renders the palette attribute", () => {
  assert.equal(paletteAttribute("forest"), 'data-palette="forest"');
});
