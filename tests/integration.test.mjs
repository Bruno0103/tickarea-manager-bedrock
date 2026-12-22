import test from "node:test";
import assert from "node:assert/strict";
import { createTopicBus } from "../behavior_pack/scripts/core/topicBus.js";
import { createGlobalStore } from "../behavior_pack/scripts/core/globalStore.js";
import { createPersistenceService } from "../behavior_pack/scripts/services/persistenceService.js";
import { createAuthService } from "../behavior_pack/scripts/services/authService.js";
import { createTickingAreaService } from "../behavior_pack/scripts/services/tickingAreaService.js";
import { createPreviewService } from "../behavior_pack/scripts/services/previewService.js";
import { createHealthMonitor } from "../behavior_pack/scripts/services/healthMonitor.js";
import { createItemControllerService } from "../behavior_pack/scripts/services/itemControllerService.js";
import { ITEM_IDS, PERSISTENCE_KEYS, TOPICS } from "../behavior_pack/scripts/core/config.js";
import { rectFromCenterAndSize } from "../behavior_pack/scripts/core/chunkMath.js";
import { createMockMinecraftAdapter } from "./mocks/mockMinecraft.js";

test("End-to-end Pub/Sub flow: load -> item use -> preview -> confirm -> persist -> admin pause_all", () => {
  const mock = createMockMinecraftAdapter();
  const topicBus = createTopicBus({ scheduler: mock.scheduler });
  const store = createGlobalStore({ topicBus });

  const persistence = createPersistenceService({ topicBus, store, minecraftAdapter: mock.adapter });
  const auth = createAuthService({ topicBus, store, minecraftAdapter: mock.adapter });
  const ta = createTickingAreaService({ topicBus, store, minecraftAdapter: mock.adapter, authService: auth });
  const preview = createPreviewService({ topicBus, store, minecraftAdapter: mock.adapter });
  const health = createHealthMonitor({ topicBus, store, minecraftAdapter: mock.adapter });
  const items = createItemControllerService({ topicBus, minecraftAdapter: mock.adapter });

  const uiEvents = [];
  topicBus.subscribe(TOPICS.ITEM_CONTROLLER_USED, (p) => uiEvents.push({ type: "player", p }));
  topicBus.subscribe(TOPICS.ITEM_ADMIN_CONTROLLER_USED, (p) => uiEvents.push({ type: "admin", p }));

  // 1. World load
  topicBus.publish(TOPICS.SYSTEM_LOADED, { startedAt: Date.now() });
  mock.flushNextTicks();

  // 2. Players join
  mock.addPlayer({ id: "p1", name: "Alice", location: { x: 20, y: 64, z: 20 } });
  mock.addPlayer({ id: "op1", name: "Owner", isOperator: true, location: { x: 0, y: 64, z: 0 } });

  // 3. Alice uses controller item (double tap debounced!)
  mock.triggerItemUse("p1", ITEM_IDS.controller);
  mock.triggerItemUse("p1", ITEM_IDS.controller); // debounced
  mock.flushNextTicks();
  assert.equal(uiEvents.length, 1);
  assert.equal(uiEvents[0].type, "player");

  // 4. Preview starts -> particle burst + loop active
  const bounds = rectFromCenterAndSize(1, 1, 2, 2);
  topicBus.publish(TOPICS.PREVIEW_START_REQUESTED, {
    playerId: "p1",
    dimensionId: "minecraft:overworld",
    bounds,
    displayName: "Farm Bambu",
    category: "farm",
    preload: false,
    isValid: true
  });
  mock.flushNextTicks();
  assert.equal(preview.isLoopActive(), true);
  assert.ok(mock.particles.length > 0);

  // 5. Alice confirms -> /tickingarea add executed, preview auto-canceled, loop idle
  topicBus.publish(TOPICS.AREA_CREATE_REQUESTED, {
    ownerId: "p1",
    ownerName: "Alice",
    dimensionId: "minecraft:overworld",
    bounds,
    displayName: "Farm Bambu",
    category: "farm",
    preload: false
  });
  mock.flushNextTicks();
  assert.equal(store.listAreas().length, 1);
  assert.equal(preview.isLoopActive(), false);
  assert.equal(mock.commands.length, 1);
  assert.match(mock.commands[0].command, /^tickingarea add 16 0 16 47 0 47 tm_[a-z0-9]{6} false$/);

  // 6. Advance debounce -> persisted to Dynamic Properties
  mock.advanceTicks(PERSISTENCE_KEYS.saveDebounceTicks);
  assert.ok(mock.dynamicProps.has(PERSISTENCE_KEYS.meta));

  // 7. Operator claims admin item without cheats
  topicBus.publish(TOPICS.ADMIN_ITEM_GRANT_REQUESTED, { playerId: "op1" });
  mock.flushNextTicks();
  assert.equal(mock.inventoryItems.get("op1")[0].itemTypeId, ITEM_IDS.adminController);

  // 8. Non-operator denied admin item
  topicBus.publish(TOPICS.ADMIN_ITEM_GRANT_REQUESTED, { playerId: "p1" });
  mock.flushNextTicks();
  assert.equal(mock.inventoryItems.get("p1").length, 0);

  // 9. Operator uses admin item & triggers emergency pause_all
  mock.triggerItemUse("op1", ITEM_IDS.adminController);
  topicBus.publish(TOPICS.ADMIN_EMERGENCY_PAUSE_ALL_REQUESTED, { actorId: "op1" });
  mock.flushNextTicks();
  assert.equal(uiEvents.length, 2);
  assert.equal(uiEvents[1].type, "admin");
  assert.equal(store.listAreas({ status: "active" }).length, 0);
  assert.equal(store.listAreas({ status: "paused" }).length, 1);

  persistence.dispose();
  auth.dispose();
  ta.dispose();
  preview.dispose();
  health.dispose();
  items.dispose();
});
