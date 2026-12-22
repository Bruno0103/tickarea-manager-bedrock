import test from "node:test";
import assert from "node:assert/strict";
import { createTopicBus } from "../behavior_pack/scripts/core/topicBus.js";
import { createGlobalStore } from "../behavior_pack/scripts/core/globalStore.js";
import { createPersistenceService } from "../behavior_pack/scripts/services/persistenceService.js";
import { PERSISTENCE_KEYS, TOPICS } from "../behavior_pack/scripts/core/config.js";
import { rectFromCenterAndSize } from "../behavior_pack/scripts/core/chunkMath.js";
import { createMockMinecraftAdapter } from "./mocks/mockMinecraft.js";

test("PersistenceService roundtrips state, shards >16KB, and cleans stale shards", () => {
  const mock = createMockMinecraftAdapter();
  const topicBus = createTopicBus({ scheduler: mock.scheduler });
  const store = createGlobalStore({ topicBus });
  const persistence = createPersistenceService({
    topicBus,
    store,
    minecraftAdapter: mock.adapter
  });

  // Add enough large audit/area entries to exceed 16KB across shards
  for (let i = 0; i < 6; i++) {
    store.addArea({
      id: `area_${i}`,
      commandName: `tm_00000${i}`,
      displayName: `Farm Muito Grande Numero ${i}`,
      ownerId: `p${i}`,
      ownerName: `Jogador${i}`,
      dimensionId: "minecraft:overworld",
      bounds: rectFromCenterAndSize(i * 10, 0, 1, 1),
      category: "farm",
      preload: false,
      status: "active"
    });
  }
  // Force > 16KB by hydrating a large valid payload with padded owner names
  const hugeAreas = [];
  for (let i = 0; i < 120; i++) {
    hugeAreas.push({
      id: `big_${i}`,
      commandName: `tm_b${String(i).padStart(5, "0")}`,
      displayName: `Area_${i}_` + "X".repeat(120),
      ownerId: "p1",
      ownerName: "Owner_" + "Y".repeat(100),
      dimensionId: "minecraft:overworld",
      bounds: rectFromCenterAndSize(i * 2, 0, 1, 1),
      category: "farm",
      preload: false,
      status: "active"
    });
  }
  store.hydrate({ schemaVersion: 1, areas: hugeAreas, admins: ["alex"], auditLog: [] });
  const savedLarge = persistence.saveNow();
  assert.ok(savedLarge.shards >= 2, `Expected >=2 shards, got ${savedLarge.shards}`);
  assert.ok(mock.dynamicProps.has(`${PERSISTENCE_KEYS.shardPrefix}1`));

  // Load into fresh store and verify roundtrip
  const store2 = createGlobalStore({ topicBus });
  const persistence2 = createPersistenceService({
    topicBus,
    store: store2,
    minecraftAdapter: mock.adapter
  });
  const loaded = persistence2.loadNow();
  assert.equal(loaded.ok, true);
  assert.equal(store2.listAreas().length, 120);
  assert.deepEqual(store2.getAdminNames(), ["alex"]);

  // Shrink state and ensure stale shard_1 is removed
  store2.hydrate({ schemaVersion: 1, areas: [], admins: [], auditLog: [] });
  const savedSmall = persistence2.saveNow();
  assert.equal(savedSmall.shards, 1);
  assert.equal(mock.dynamicProps.has(`${PERSISTENCE_KEYS.shardPrefix}1`), false);

  persistence.dispose();
  persistence2.dispose();
});

test("PersistenceService debounces multiple rapid state changes into one save", () => {
  const mock = createMockMinecraftAdapter();
  const topicBus = createTopicBus({ scheduler: mock.scheduler });
  const store = createGlobalStore({ topicBus });
  const persistence = createPersistenceService({
    topicBus,
    store,
    minecraftAdapter: mock.adapter
  });

  store.addAdminName("One", "sys");
  store.addAdminName("Two", "sys");
  store.addAdminName("Three", "sys");
  mock.flushNextTicks();

  // Not yet written before debounce finishes
  assert.equal(mock.dynamicProps.has(PERSISTENCE_KEYS.meta), false);

  mock.advanceTicks(PERSISTENCE_KEYS.saveDebounceTicks);
  assert.equal(mock.dynamicProps.has(PERSISTENCE_KEYS.meta), true);

  persistence.dispose();
});

test("PersistenceService handles corrupted JSON gracefully without crashing", () => {
  const mock = createMockMinecraftAdapter();
  mock.dynamicProps.set(PERSISTENCE_KEYS.meta, "{not valid json");

  const topicBus = createTopicBus({ scheduler: mock.scheduler });
  const store = createGlobalStore({ topicBus });
  const persistence = createPersistenceService({
    topicBus,
    store,
    minecraftAdapter: mock.adapter
  });

  let hydratedEvent = null;
  topicBus.subscribe(TOPICS.STATE_HYDRATED, (p) => { hydratedEvent = p; });
  topicBus.publish(TOPICS.SYSTEM_LOADED, {});
  mock.flushNextTicks();

  assert.equal(hydratedEvent.ok, false);
  assert.equal(store.listAreas().length, 0);
  persistence.dispose();
});
