import test from "node:test";
import assert from "node:assert/strict";
import { createTopicBus } from "../behavior_pack/scripts/core/topicBus.js";
import { createGlobalStore } from "../behavior_pack/scripts/core/globalStore.js";
import { createPreviewService } from "../behavior_pack/scripts/services/previewService.js";
import { rectFromCenterAndSize } from "../behavior_pack/scripts/core/chunkMath.js";
import { TOPICS } from "../behavior_pack/scripts/core/config.js";
import { createMockMinecraftAdapter } from "./mocks/mockMinecraft.js";

function setup() {
  const mock = createMockMinecraftAdapter();
  const topicBus = createTopicBus({ scheduler: mock.scheduler });
  const store = createGlobalStore({ topicBus });
  const previewService = createPreviewService({
    topicBus,
    store,
    minecraftAdapter: mock.adapter
  });
  return { mock, topicBus, store, previewService };
}

test("PreviewService uses unicast particles, respects cap, and destroys interval when idle", () => {
  const { mock, topicBus, previewService } = setup();
  mock.addPlayer({ id: "p1", name: "Alice", location: { x: 8, y: 64, z: 8 } });
  mock.addPlayer({ id: "p2", name: "Bob", location: { x: 8, y: 64, z: 8 } });

  assert.equal(previewService.isLoopActive(), false);
  assert.equal(mock.activeIntervalCount(), 0);

  topicBus.publish(TOPICS.PREVIEW_START_REQUESTED, {
    playerId: "p1",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(0, 0, 3, 3),
    displayName: "Farm Cana",
    isValid: true
  });
  mock.flushNextTicks();

  assert.equal(previewService.isLoopActive(), true);
  assert.equal(mock.activeIntervalCount(), 1);
  assert.ok(mock.particles.length > 0 && mock.particles.length <= 48);
  assert.ok(mock.particles.every((pt) => pt.playerId === "p1")); // strictly unicast

  // Cancel preview -> loop immediately torn down
  topicBus.publish(TOPICS.PREVIEW_CANCEL_REQUESTED, { playerId: "p1" });
  mock.flushNextTicks();

  assert.equal(previewService.isLoopActive(), false);
  assert.equal(mock.activeIntervalCount(), 0);
});

test("PreviewService cancels preview on dimension change and respects 'off' particle profile", () => {
  const { mock, topicBus, store, previewService } = setup();
  const p1 = mock.addPlayer({ id: "p1", name: "Alice", location: { x: 8, y: 64, z: 8 } });
  store.updateLimits({ particleProfile: "off" }, "Admin");

  topicBus.publish(TOPICS.PREVIEW_START_REQUESTED, {
    playerId: "p1",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(0, 0, 2, 2),
    displayName: "Silent",
    isValid: true
  });
  mock.flushNextTicks();

  assert.equal(mock.particles.length, 0);
  assert.ok(mock.actionBars.length >= 1);

  // Move player to Nether -> auto-cancel on next interval tick
  p1.dimension.id = "minecraft:nether";
  mock.advanceTicks(20);

  assert.equal(store.getPreview("p1"), undefined);
  assert.equal(previewService.isLoopActive(), false);
});
