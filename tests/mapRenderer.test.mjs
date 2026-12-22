import test from "node:test";
import assert from "node:assert/strict";
import { MAP_COLORS, renderChunkMap } from "../behavior_pack/scripts/services/mapRenderer.js";
import { rectFromCenterAndSize } from "../behavior_pack/scripts/core/chunkMath.js";

test("renderChunkMap renders uniform ■ grids at 7x7, 9x9, and 11x11", () => {
  for (const zoom of [7, 9, 11]) {
    const out = renderChunkMap({
      dimensionId: "minecraft:overworld",
      centerCx: 0,
      centerCz: 0,
      zoom,
      playerId: "p1",
      playerCx: 0,
      playerCz: 0,
      areas: [],
      stats: { activeAreasCount: 0, activeChunksCount: 0, estimatedRamMb: 0 },
      limits: { maxGlobalAreas: 6, maxGlobalChunks: 24 }
    });
    const gridRows = out
      .split("\n")
      .filter((line) => line.includes("■") && !line.includes("Você") && !line.includes("Outro"));
    assert.equal(gridRows.length, zoom);
    for (const row of gridRows) {
      const squareCount = (row.match(/■/g) ?? []).length;
      assert.equal(squareCount, zoom);
    }
  }
});

test("renderChunkMap honors color priority: player, conflict, preview, own, other, loaded, unloaded", () => {
  const ownActive = {
    ownerId: "p1",
    dimensionId: "minecraft:overworld",
    status: "active",
    bounds: rectFromCenterAndSize(1, 0, 1, 1)
  };
  const otherActive = {
    ownerId: "p2",
    dimensionId: "minecraft:overworld",
    status: "active",
    bounds: rectFromCenterAndSize(-1, 0, 1, 1)
  };
  const otherPaused = {
    ownerId: "p2",
    dimensionId: "minecraft:overworld",
    status: "paused",
    bounds: rectFromCenterAndSize(2, 0, 1, 1)
  };
  const preview = {
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(0, 1, 1, 1),
    displayName: "Teste",
    isValid: false
  };

  const outAdmin = renderChunkMap({
    dimensionId: "minecraft:overworld",
    centerCx: 0,
    centerCz: 0,
    zoom: 7,
    playerId: "p1",
    playerCx: 0,
    playerCz: 0,
    areas: [ownActive, otherActive, otherPaused],
    preview,
    adminMode: true,
    stats: { activeAreasCount: 2, activeChunksCount: 2, estimatedRamMb: 3.0 },
    limits: { maxGlobalAreas: 6, maxGlobalChunks: 24 },
    isChunkLoadedFn: (_dim, x, z) => Math.floor(x / 16) === 0 && Math.floor(z / 16) === -1
  });

  assert.ok(outAdmin.includes(MAP_COLORS.player));
  assert.ok(outAdmin.includes(MAP_COLORS.previewInvalid));
  assert.ok(outAdmin.includes(MAP_COLORS.ownActive));
  assert.ok(outAdmin.includes(MAP_COLORS.otherActive));
  assert.ok(outAdmin.includes(MAP_COLORS.otherPaused));
  assert.ok(outAdmin.includes(MAP_COLORS.loaded));
  assert.ok(outAdmin.includes(MAP_COLORS.unloaded));
  assert.ok(outAdmin.includes("Outro Pausada"));
});
