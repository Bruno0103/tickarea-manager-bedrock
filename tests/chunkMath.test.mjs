import test from "node:test";
import assert from "node:assert/strict";
import {
  blockToChunk,
  chunkBoundsToBlockBounds,
  chunkRectContains,
  chunkRectsOverlap,
  computePerimeterPoints,
  countOverlapChunks,
  normalizeRectChunks,
  rectFromCenterAndSize,
  rectFromTwoBlockPoints,
  sanitizeCommandName,
  validateDisplayName
} from "../behavior_pack/scripts/core/chunkMath.js";

test("blockToChunk handles positive, zero, and negative coordinates accurately", () => {
  assert.equal(blockToChunk(0), 0);
  assert.equal(blockToChunk(15.9), 0);
  assert.equal(blockToChunk(16), 1);
  assert.equal(blockToChunk(-1), -1);
  assert.equal(blockToChunk(-16), -1);
  assert.equal(blockToChunk(-17), -2);
});

test("chunkBoundsToBlockBounds aligns inclusive chunk borders", () => {
  assert.deepEqual(chunkBoundsToBlockBounds(0, -1, 1, 0), {
    minBlockX: 0,
    minBlockZ: -16,
    maxBlockX: 31,
    maxBlockZ: 15
  });
});

test("rectFromCenterAndSize builds 1x1, 2x2, and 3x3 rectangles", () => {
  assert.deepEqual(rectFromCenterAndSize(5, 5, 1, 1), {
    minCx: 5, minCz: 5, maxCx: 5, maxCz: 5, width: 1, depth: 1, chunkCount: 1
  });
  assert.deepEqual(rectFromCenterAndSize(5, 5, 2, 2), {
    minCx: 5, minCz: 5, maxCx: 6, maxCz: 6, width: 2, depth: 2, chunkCount: 4
  });
  assert.deepEqual(rectFromCenterAndSize(5, 5, 3, 3), {
    minCx: 4, minCz: 4, maxCx: 6, maxCz: 6, width: 3, depth: 3, chunkCount: 9
  });
});

test("rectFromTwoBlockPoints covers both block corners regardless of order", () => {
  const rect = rectFromTwoBlockPoints({ x: 35, z: -20 }, { x: -5, z: 10 });
  assert.deepEqual(rect, normalizeRectChunks(-1, -2, 2, 0));
  assert.equal(rect.chunkCount, 12);
});

test("overlap and containment checks", () => {
  const a = rectFromCenterAndSize(0, 0, 3, 3); // -1..1
  const b = rectFromCenterAndSize(2, 0, 3, 3); // 1..3
  const c = rectFromCenterAndSize(10, 10, 1, 1);

  assert.equal(chunkRectContains(a, 0, 0), true);
  assert.equal(chunkRectContains(a, 2, 0), false);
  assert.equal(chunkRectsOverlap(a, b), true);
  assert.equal(countOverlapChunks(a, b), 3);
  assert.equal(chunkRectsOverlap(a, c), false);
  assert.equal(countOverlapChunks(a, c), 0);
});

test("computePerimeterPoints enforces maxPoints cap and distance culling", () => {
  const rect = rectFromCenterAndSize(0, 0, 3, 3); // 48x48 blocks
  const pts = computePerimeterPoints(rect, 65, 2, 24, { x: 8, y: 64, z: 8 }, 64);
  assert.equal(pts.length, 24);
  assert.ok(pts.some((p) => p.isCorner));

  const farPts = computePerimeterPoints(rect, 65, 4, 48, { x: 500, y: 64, z: 500 }, 64);
  assert.equal(farPts.length, 0);

  const offPts = computePerimeterPoints(rect, 65, 4, 0);
  assert.equal(offPts.length, 0);
});

test("sanitizeCommandName guarantees safe tm_[a-z0-9]{6}", () => {
  const a = sanitizeCommandName("Área Com Acento! 123");
  const b = sanitizeCommandName("x");
  assert.match(a, /^tm_[a-z0-9]{6}$/);
  assert.match(b, /^tm_[a-z0-9]{6}$/);
});

test("validateDisplayName strips formatting codes and enforces length", () => {
  assert.deepEqual(validateDisplayName("  §aFarm   de Cana  "), {
    valid: true,
    value: "Farm de Cana"
  });
  assert.equal(validateDisplayName("   ").valid, false);
  assert.equal(validateDisplayName("a".repeat(33)).valid, false);
});
