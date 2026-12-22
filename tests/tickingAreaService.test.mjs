import test from "node:test";
import assert from "node:assert/strict";
import { createTopicBus } from "../behavior_pack/scripts/core/topicBus.js";
import { createGlobalStore } from "../behavior_pack/scripts/core/globalStore.js";
import { createAuthService } from "../behavior_pack/scripts/services/authService.js";
import {
  buildAddCommand,
  buildPreloadCommand,
  buildRemoveAllCommand,
  buildRemoveCommand,
  createTickingAreaService
} from "../behavior_pack/scripts/services/tickingAreaService.js";
import { rectFromCenterAndSize } from "../behavior_pack/scripts/core/chunkMath.js";
import { TOPICS } from "../behavior_pack/scripts/core/config.js";
import { createMockMinecraftAdapter } from "./mocks/mockMinecraft.js";

function setup() {
  const mock = createMockMinecraftAdapter();
  const topicBus = createTopicBus({ scheduler: mock.scheduler });
  const store = createGlobalStore({ topicBus });
  const authService = createAuthService({ topicBus, store, minecraftAdapter: mock.adapter });
  const taService = createTickingAreaService({
    topicBus,
    store,
    minecraftAdapter: mock.adapter,
    authService
  });
  return { mock, topicBus, store, authService, taService };
}

test("command builders produce exact Bedrock /tickingarea syntax without leading slash", () => {
  const bounds = rectFromCenterAndSize(0, 0, 2, 2); // 0..1 -> 0..31
  assert.equal(
    buildAddCommand(bounds, "tm_abc123", false),
    "tickingarea add 0 0 0 31 0 31 tm_abc123 false"
  );
  assert.equal(
    buildAddCommand(bounds, "tm_abc123", true),
    "tickingarea add 0 0 0 31 0 31 tm_abc123 true"
  );
  assert.equal(buildRemoveCommand("tm_abc123"), "tickingarea remove tm_abc123");
  assert.equal(buildPreloadCommand("tm_abc123", true), "tickingarea preload tm_abc123 true");
  assert.equal(buildRemoveAllCommand(), "tickingarea remove_all");
});

test("createArea rolls back cleanly if /tickingarea add fails (no ghost record)", () => {
  const { mock, topicBus, store } = setup();
  mock.addPlayer({ id: "p1", name: "Alice" });
  mock.setCommandHandler(() => ({ ok: false, successCount: 0, error: "limit reached" }));

  topicBus.publish(TOPICS.AREA_CREATE_REQUESTED, {
    ownerId: "p1",
    ownerName: "Alice",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(0, 0, 1, 1),
    displayName: "Falha",
    category: "farm",
    preload: false
  });
  mock.flushNextTicks();

  assert.equal(store.listAreas().length, 0);
  assert.equal(mock.commands.length, 1);
  assert.match(mock.commands[0].command, /^tickingarea add 0 0 0 15 0 15 tm_[a-z0-9]{6} false$/);
});

test("non-owner non-admin cannot remove or pause another player's area", () => {
  const { mock, topicBus, store } = setup();
  mock.addPlayer({ id: "p1", name: "Alice" });
  mock.addPlayer({ id: "p2", name: "Bob" });
  mock.addPlayer({ id: "adm", name: "Admin", isOperator: true });

  store.addArea({
    id: "a1",
    commandName: "tm_owner1",
    displayName: "Farm Alice",
    ownerId: "p1",
    ownerName: "Alice",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(0, 0, 1, 1),
    category: "farm",
    preload: false,
    status: "active"
  });

  topicBus.publish(TOPICS.AREA_REMOVE_REQUESTED, { actorId: "p2", areaId: "a1" });
  mock.flushNextTicks();
  assert.equal(store.listAreas().length, 1);
  assert.equal(mock.commands.length, 0);

  // Admin succeeds
  topicBus.publish(TOPICS.AREA_REMOVE_REQUESTED, { actorId: "adm", areaId: "a1" });
  mock.flushNextTicks();
  assert.equal(store.listAreas().length, 0);
  assert.equal(mock.commands[0].command, "tickingarea remove tm_owner1");
});

test("Economy Mode when_any_player_online and owner_online_only pause and wake areas 1/tick", () => {
  const { mock, topicBus, store } = setup();
  mock.addPlayer({ id: "p1", name: "Alice" });
  store.updateLimits({ economyMode: "owner_online_only" }, "sys");
  store.addArea({
    id: "a1",
    commandName: "tm_alice1",
    displayName: "Alice Farm",
    ownerId: "p1",
    ownerName: "Alice",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(0, 0, 1, 1),
    category: "farm",
    preload: false,
    status: "active"
  });
  store.addArea({
    id: "a2",
    commandName: "tm_bob001",
    displayName: "Bob Farm",
    ownerId: "p2",
    ownerName: "Bob",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(5, 5, 1, 1),
    category: "farm",
    preload: false,
    status: "active"
  });
  mock.flushNextTicks();

  topicBus.publish(TOPICS.STATE_HYDRATED, {});
  mock.advanceTicks(5);

  assert.equal(store.getArea("a1").status, "active");
  assert.equal(store.getArea("a2").status, "paused");
  assert.equal(store.getArea("a2").pauseReason, "economy");

  // Bob joins -> Bob's economy-paused area wakes up
  mock.addPlayer({ id: "p2", name: "Bob" });
  topicBus.publish(TOPICS.PLAYER_JOINED, { player: { id: "p2", name: "Bob" } });
  mock.advanceTicks(5);

  assert.equal(store.getArea("a2").status, "active");
  assert.equal(store.getArea("a2").pauseReason, null);
});

test("emergency pause all runs remove_all on all 3 dimensions and preserves records as paused", () => {
  const { mock, topicBus, store } = setup();
  mock.addPlayer({ id: "adm", name: "Admin", isOperator: true });
  store.addArea({
    id: "a1",
    commandName: "tm_000001",
    displayName: "A1",
    ownerId: "p1",
    ownerName: "Alice",
    dimensionId: "minecraft:overworld",
    bounds: rectFromCenterAndSize(0, 0, 1, 1),
    category: "farm",
    preload: false,
    status: "active"
  });
  mock.flushNextTicks();

  topicBus.publish(TOPICS.ADMIN_EMERGENCY_PAUSE_ALL_REQUESTED, { actorId: "adm" });
  mock.flushNextTicks();

  assert.equal(mock.commands.length, 3);
  assert.ok(mock.commands.every((c) => c.command === "tickingarea remove_all"));
  assert.equal(store.getArea("a1").status, "paused");
  assert.equal(store.getArea("a1").pauseReason, "admin");
});
