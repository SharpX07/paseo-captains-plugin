// Run with: node --experimental-transform-types --import ./tests/resolve-ts.mjs --test server/stations.test.ts
// (from the repository root). The hook resolves the extensionless imports stations.ts shares with the bundler.
import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error TS5097: node runs this file directly and needs the extension.
import { stationCwd } from "./stations.ts";

test("the Capitán names the repo of a station Marinero", () => {
  // With the estación's root, owner/repo and a path both land in <root>/<repo folder name>.
  assert.equal(stationCwd("/srv/repos", "SharpX07/pagos"), "/srv/repos/pagos");
  assert.equal(stationCwd("/srv/repos", "/home/miguel/pagos/"), "/srv/repos/pagos");
  // Without it, only the clone's path on the estación says where to work.
  assert.equal(stationCwd(null, "/home/miguel/pagos"), "/home/miguel/pagos");
  assert.throws(() => stationCwd(null, "SharpX07/pagos"), /captains\.root/);
});
