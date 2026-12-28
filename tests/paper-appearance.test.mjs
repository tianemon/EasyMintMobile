import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assets, reconcile } from "../src/mibo/paper/model.ts";

test("the phone follows the host instead of loading an old appearance override", () => {
  for (const file of ["src/screens/MiBoPaper.tsx", "assets/mibo-pages.html"]) {
    const source = readFileSync(new URL("../"+file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /mibo\.paper\.appearance|life-swatches|paperAppearanceKey/);
  }
});

test("stationery belongs to its own note and merges with concurrent text edits", () => {
  const note = {kind:"note",title:"A",body:{type:"doc",content:[]}};
  const stationery = {id:"picture",size:4,name:"photo.png",mime:"image/png"};
  const updated = {...note,stationery};
  assert.deepEqual(assets(note), []);
  assert.deepEqual(assets(updated), [stationery]);
  assert.deepEqual(reconcile(note,updated,{...note,title:"B"}), {...updated,title:"B"});
});
