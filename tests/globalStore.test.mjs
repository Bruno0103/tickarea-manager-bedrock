import test from "node:test";
import assert from "node:assert/strict";
import { createTopicBus } from "../behavior_pack/scripts/core/topicBus.js";
import { createGlobalStore } from "../behavior_pack/scripts/core/globalStore.js";
import { DEFAULT_LIMITS, MAX_AUDIT_ENTRIES, TOPICS } from "../behavior_pack/scripts/core/config.js";
import { rectFromCenterAndSize } from "../behavior_pack/scripts/core/chunkMath.js";

function setup() {
  const queue = [];
  const topicBus = createTopicBus({ scheduler: { scheduleNextTick: (cb) => queue.push(cb) } });
  const store = createGlobalStore({ topicBus });
  const flush = () => {
    while (queue.length > 0) queue.shift()();
  };
  return { topicBus, store, flush };
}

test("GlobalStore initializes with A03s conservative defaults", () => {
  const { store } = setup();
  const limits = store.getLimits();
  assert.equal(limits.maxGlobalAreas, 6);
  assert.equal(limits.maxGlobalChunks, 24);
  assert.equal(limits.maxAreasPerPlayer, 2);
  assert.equal(limits.maxChunksPerArea, 9);
  assert.equal(limits.maxChunksPerPlayer, 9);
  assert.equal(limits.allowPreloadForPlayers, false);
  assert.equal(limits.allowOverlap, false);
  assert.deepEqual(limits, DEFAULT_LIMITS);
});

test("GlobalStore enforces quotas, preload restriction, and overlap blocking", () => {
  const { store } = setup();

  // Too big for player (4x4 = 16 > 9)
  const tooBig = store.validateCandidateArea({
    ownerId: "p1",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(0, 0, 4, 4),
    isAdmin: false
  });
  assert.equal(tooBig.valid, false);

  // Preload blocked for player, allowed for admin
  const preloadPlayer = store.validateCandidateArea({
    ownerId: "p1",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(0, 0, 1, 1),
    preload: true,
    isAdmin: false
  });
  assert.equal(preloadPlayer.valid, false);

  const preloadAdmin = store.validateCandidateArea({
    ownerId: "p1",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(0, 0, 1, 1),
    preload: true,
    isAdmin: true
  });
  assert.equal(preloadAdmin.valid, true);

  // Add area then test overlap
  store.addArea({
    id: "a1",
    commandName: "tm_000001",
    displayName: "Base",
    ownerId: "p1",
    ownerName: "Alice",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(0, 0, 2, 2),
    category: "farm",
    preload: false,
    status: "active"
  });

  const overlapCheck = store.validateCandidateArea({
    ownerId: "p2",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(1, 1, 2, 2),
    isAdmin: false
  });
  assert.equal(overlapCheck.valid, false);
  assert.deepEqual(overlapCheck.overlappingAreaIds, ["a1"]);

  // Admin can overlap with warning
  const overlapAdmin = store.validateCandidateArea({
    ownerId: "admin",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(1, 1, 2, 2),
    isAdmin: true
  });
  assert.equal(overlapAdmin.valid, true);
  assert.ok(overlapAdmin.warnings.length > 0);
});

test("GlobalStore clamps updateLimits strictly within vanilla hard caps", () => {
  const { store, topicBus, flush } = setup();
  const events = [];
  topicBus.subscribe(TOPICS.STATE_CHANGED, (p) => events.push(p));

  const updated = store.updateLimits({ maxGlobalAreas: 99, maxGlobalChunks: 5000 }, "Admin");
  assert.equal(updated.maxGlobalAreas, 10);
  assert.equal(updated.maxGlobalChunks, 1000);
  flush();
  assert.ok(events.some((e) => e.reason === "limits.updated"));
});

test("GlobalStore caps auditLog ring buffer and returns defensive snapshot copies", () => {
  const { store } = setup();
  for (let i = 0; i < MAX_AUDIT_ENTRIES + 15; i++) {
    store.appendAudit("bot", "test", `entry ${i}`);
  }
  const log = store.getAuditLog();
  assert.equal(log.length, MAX_AUDIT_ENTRIES);
  assert.equal(log[0].detail, "entry 15");

  store.addAdminName("Steve", "Owner");
  const snap = store.getSnapshot();
  snap.admins.push("hacker");
  assert.deepEqual(store.getAdminNames(), ["steve"]);
});
