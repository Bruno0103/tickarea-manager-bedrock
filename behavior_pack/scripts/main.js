/**
 * @fileoverview Thin composition root wiring adapters, core bus/store, and independent services.
 * @module main
 *
 * Strictly zero business logic here — only dependency wiring and lifecycle event forwarding.
 */

import { createMinecraftAdapter, createSchedulerFromAdapter } from "./adapters/minecraftAdapter.js";
import { createUiAdapter } from "./adapters/uiAdapter.js";
import { TOPICS } from "./core/config.js";
import { createTopicBus } from "./core/topicBus.js";
import { createGlobalStore } from "./core/globalStore.js";
import { createPersistenceService } from "./services/persistenceService.js";
import { createAuthService } from "./services/authService.js";
import { createTickingAreaService } from "./services/tickingAreaService.js";
import { createPreviewService } from "./services/previewService.js";
import { createHealthMonitor } from "./services/healthMonitor.js";
import { createItemControllerService } from "./services/itemControllerService.js";
import { createUiService } from "./services/uiService.js";

const minecraftAdapter = createMinecraftAdapter();
const uiAdapter = createUiAdapter();
const topicBus = createTopicBus({
  scheduler: createSchedulerFromAdapter(minecraftAdapter),
  maxQueueSize: 256,
  maxEventsPerTick: 24
});
const store = createGlobalStore({ topicBus });

// Initialize independent domain services (communicate exclusively via topicBus)
const persistenceService = createPersistenceService({ topicBus, store, minecraftAdapter });
const authService = createAuthService({ topicBus, store, minecraftAdapter });
createTickingAreaService({ topicBus, store, minecraftAdapter, authService });
createPreviewService({ topicBus, store, minecraftAdapter });
createHealthMonitor({ topicBus, store, minecraftAdapter });
createItemControllerService({ topicBus, minecraftAdapter });
createUiService({
  topicBus,
  store,
  minecraftAdapter,
  uiAdapter,
  authService,
  persistenceService
});

// Forward Bedrock engine lifecycle events to the asynchronous TopicBus
minecraftAdapter.onWorldLoad(() => {
  topicBus.publish(TOPICS.SYSTEM_LOADED, { startedAt: Date.now() }, { source: "main" });
});

minecraftAdapter.onPlayerSpawn(({ player, initialSpawn }) => {
  if (!initialSpawn) return;
  topicBus.publish(TOPICS.PLAYER_JOINED, { player }, { source: "main" });
});

minecraftAdapter.onPlayerLeave(({ playerId, playerName }) => {
  topicBus.publish(TOPICS.PLAYER_LEFT, { playerId, playerName }, { source: "main" });
});
