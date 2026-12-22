/**
 * @fileoverview Sharded Dynamic Property persistence service with debounced writes.
 * @module services/persistenceService
 *
 * Limits & guarantees:
 * - Bedrock Dynamic Properties cap string values at 32,767 bytes; this service splits serialized
 *   JSON into `<= 16,000`-character shards (`tickmap:state_0..N`) tracked by `tickmap:state_meta`.
 * - Cleans stale excess shards when the serialized state shrinks.
 * - Debounces saves by `PERSISTENCE_KEYS.saveDebounceTicks` (default 10 ticks = 0.5s) to prevent
 *   excessive flash/storage I/O on Android servers (Galaxy A03s).
 * - Resilient against corrupted/partial JSON: falls back cleanly to default state without crashing.
 */

import { PERSISTENCE_KEYS, SCHEMA_VERSION, TOPICS } from "../core/config.js";

/**
 * Splits a string into fixed-length chunks.
 * @param {string} text
 * @param {number} maxLen
 * @returns {string[]}
 */
function splitIntoShards(text, maxLen) {
  if (text.length === 0) return [""];
  const out = [];
  for (let i = 0; i < text.length; i += maxLen) {
    out.push(text.slice(i, i + maxLen));
  }
  return out;
}

/**
 * Migrates older serialized schemas forward to the current `SCHEMA_VERSION`.
 * @param {Object} parsed
 * @returns {Object}
 */
function migrateState(parsed) {
  if (!parsed || typeof parsed !== "object") {
    return { schemaVersion: SCHEMA_VERSION, areas: [], admins: [], auditLog: [] };
  }
  const version = Number(parsed.schemaVersion) || 1;
  if (version < SCHEMA_VERSION) {
    // Future migration hooks live here
    return { ...parsed, schemaVersion: SCHEMA_VERSION };
  }
  return parsed;
}

/**
 * Creates the persistence service.
 * @param {Object} deps
 * @param {ReturnType<import("../core/topicBus.js").createTopicBus>} deps.topicBus
 * @param {ReturnType<import("../core/globalStore.js").createGlobalStore>} deps.store
 * @param {Object} deps.minecraftAdapter
 */
export function createPersistenceService({ topicBus, store, minecraftAdapter }) {
  let pendingSaveRunId = undefined;
  let lastSavedBytes = 0;
  let lastShardCount = 0;
  let lastSavedAt = 0;

  function loadNow() {
    const metaRaw = minecraftAdapter.getWorldDynamicProperty(PERSISTENCE_KEYS.meta);
    if (typeof metaRaw !== "string" || metaRaw.length === 0) {
      store.hydrate(null);
      lastShardCount = 0;
      lastSavedBytes = 0;
      return { ok: true, empty: true, shards: 0 };
    }

    let meta;
    try {
      meta = JSON.parse(metaRaw);
    } catch {
      console.warn("[TickArea:Persistence] Metadata corrompida; iniciando com estado padrão.");
      store.hydrate(null);
      return { ok: false, empty: true, error: "corrupted_meta" };
    }

    const shardCount = Math.max(0, Math.floor(Number(meta?.shards) || 0));
    const parts = [];
    for (let i = 0; i < shardCount; i++) {
      const chunk = minecraftAdapter.getWorldDynamicProperty(`${PERSISTENCE_KEYS.shardPrefix}${i}`);
      if (typeof chunk !== "string") {
        console.warn(`[TickArea:Persistence] Shard ausente (${i}/${shardCount}); usando padrão.`);
        store.hydrate(null);
        return { ok: false, empty: true, error: "missing_shard" };
      }
      parts.push(chunk);
    }

    const json = parts.join("");
    try {
      const parsed = migrateState(JSON.parse(json));
      store.hydrate(parsed);
      lastShardCount = shardCount;
      lastSavedBytes = json.length;
      return { ok: true, empty: false, shards: shardCount, bytes: json.length };
    } catch {
      console.warn("[TickArea:Persistence] JSON corrompido; iniciando com estado padrão.");
      store.hydrate(null);
      return { ok: false, empty: true, error: "corrupted_json" };
    }
  }

  function saveNow() {
    if (pendingSaveRunId !== undefined) {
      minecraftAdapter.clearRun(pendingSaveRunId);
      pendingSaveRunId = undefined;
    }

    const payload = store.exportPersistentState();
    const json = JSON.stringify(payload);
    const shards = splitIntoShards(json, PERSISTENCE_KEYS.maxShardLength);

    // Determine previous shard count to remove stale shards cleanly
    const prevMetaRaw = minecraftAdapter.getWorldDynamicProperty(PERSISTENCE_KEYS.meta);
    let prevShards = lastShardCount;
    if (typeof prevMetaRaw === "string") {
      try {
        const parsedMeta = JSON.parse(prevMetaRaw);
        prevShards = Math.max(prevShards, Math.floor(Number(parsedMeta?.shards) || 0));
      } catch {
        // Ignore broken previous metadata
      }
    }

    for (let i = 0; i < shards.length; i++) {
      minecraftAdapter.setWorldDynamicProperty(`${PERSISTENCE_KEYS.shardPrefix}${i}`, shards[i]);
    }

    for (let i = shards.length; i < prevShards; i++) {
      minecraftAdapter.setWorldDynamicProperty(`${PERSISTENCE_KEYS.shardPrefix}${i}`, undefined);
    }

    const meta = JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      shards: shards.length,
      bytes: json.length,
      savedAt: Date.now()
    });
    minecraftAdapter.setWorldDynamicProperty(PERSISTENCE_KEYS.meta, meta);

    lastShardCount = shards.length;
    lastSavedBytes = json.length;
    lastSavedAt = Date.now();
    return { ok: true, shards: shards.length, bytes: json.length };
  }

  function scheduleSave() {
    if (pendingSaveRunId !== undefined) return;
    pendingSaveRunId = minecraftAdapter.runTimeout(() => {
      pendingSaveRunId = undefined;
      try {
        saveNow();
      } catch (err) {
        console.warn(`[TickArea:Persistence] Falha ao salvar estado: ${err}`);
      }
    }, PERSISTENCE_KEYS.saveDebounceTicks);
  }

  function getStorageStats() {
    return {
      shards: lastShardCount,
      lastSavedBytes,
      totalWorldBytes: minecraftAdapter.getWorldDynamicPropertyBytes(),
      lastSavedAt,
      pendingSave: pendingSaveRunId !== undefined
    };
  }

  const unsubs = [
    topicBus.subscribe(
      TOPICS.SYSTEM_LOADED,
      () => {
        const result = loadNow();
        topicBus.publish(
          TOPICS.STATE_HYDRATED,
          { ...result, areaCount: store.listAreas().length },
          { source: "persistenceService" }
        );
      },
      "persistenceService:system.loaded"
    ),
    topicBus.subscribe(
      TOPICS.STATE_CHANGED,
      () => {
        scheduleSave();
      },
      "persistenceService:state.changed"
    )
  ];

  function dispose() {
    if (pendingSaveRunId !== undefined) {
      minecraftAdapter.clearRun(pendingSaveRunId);
      pendingSaveRunId = undefined;
    }
    for (const u of unsubs) u();
  }

  return Object.freeze({
    loadNow,
    saveNow,
    getStorageStats,
    dispose
  });
}
