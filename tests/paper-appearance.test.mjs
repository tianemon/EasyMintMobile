import { test } from "node:test";
import assert from "node:assert/strict";
import { readPaperAppearance, paperLooks, paperModes } from "../src/mibo/paper/appearance.ts";

test("only the local appearance preference survives a paper editor switch", () => {
  for (const look of paperLooks) {
    for (const mode of paperModes) {
      const saved = JSON.stringify(readPaperAppearance({look,mode, unrelated:"ignored", text:"not a preference"}));
      assert.deepEqual(JSON.parse(saved),{look,mode});
      assert.deepEqual(readPaperAppearance(saved),{look,mode});
    }
  }
});

test("an empty or invalid theme preference opens in everyday mode with app brightness", () => {
  for (const value of [undefined,null,"","not JSON",[],{look:"removed",mode:"dark"},{look:"air",mode:"invalid"}]) {
    assert.deepEqual(readPaperAppearance(value),{look:"classic",mode:"auto"});
  }
});
