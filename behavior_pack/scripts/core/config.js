/**
 * @fileoverview Centralized frozen configuration, constants, defaults, and topic registry.
 * @module core/config
 *
 * Invariants:
 * - Zero dependencies on `@minecraft/server` or `@minecraft/server-ui`.
 * - Every exported object/array is deeply frozen to prevent accidental global mutations.
 * - Default limits are specifically tuned for a Bedrock Dedicated Server running on a
 *   Samsung Galaxy A03s (4 GB total RAM, ~1.5 GB Android, ~0.5 GB BDS, <2 GB free).
 */

/**
 * Recursively freezes an object graph.
 * @template T
 * @param {T} obj
 * @returns {Readonly<T>}
 */
function deepFreeze(obj) {
  if (obj && typeof obj === "object" && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const key of Object.keys(obj)) {
      deepFreeze(obj[key]);
    }
  }
  return obj;
}

/** Semantic version of the add-on. */
export const ADDON_VERSION = "1.0.0";

/** Persistent state schema version used for future migrations. */
export const SCHEMA_VERSION = 1;

/** Add-on namespace prefix for identifiers and Dynamic Properties. */
export const NAMESPACE = "tickmap";

/** Custom item identifiers registered in the Behavior Pack. */
export const ITEM_IDS = deepFreeze({
  controller: "tickmap:controller",
  adminController: "tickmap:admin_controller"
});

/** Tag granting admin privileges without requiring world cheats. */
export const ADMIN_TAG = "tickmap_admin";

/** Sanitized ASCII prefix used in `/tickingarea` command names. */
export const COMMAND_PREFIX = "tm_";

/** Supported vanilla Bedrock dimensions. */
export const DIMENSIONS = deepFreeze([
  "minecraft:overworld",
  "minecraft:nether",
  "minecraft:the_end"
]);

/** Human-readable Portuguese labels for dimensions. */
export const DIMENSION_LABELS = deepFreeze({
  "minecraft:overworld": "Overworld",
  "minecraft:nether": "Nether",
  "minecraft:the_end": "The End"
});

/** Functional categories for player ticking areas. */
export const AREA_CATEGORIES = deepFreeze([
  { id: "farm", label: "Farm / Plantação", short: "Farm" },
  { id: "redstone", label: "Redstone / Máquina", short: "Redstone" },
  { id: "work", label: "Área de Trabalho", short: "Trabalho" },
  { id: "reset", label: "Reset / Interações", short: "Reset" },
  { id: "other", label: "Outro", short: "Outro" }
]);

/** Server economy modes controlling automatic pause/resume. */
export const ECONOMY_MODES = deepFreeze([
  { id: "always_on", label: "Sempre Ativo (24/7)" },
  { id: "when_any_player_online", label: "Ativo com Qualquer Jogador Online" },
  { id: "owner_online_only", label: "Apenas Quando o Dono Estiver Online" }
]);

/**
 * Lightweight particle density profiles for in-world preview/inspection.
 * Higher `step` reduces vertex count to minimize client/network load on mobile devices.
 */
export const PARTICLE_PROFILES = deepFreeze({
  off: { id: "off", label: "Desligado", step: 0, maxPoints: 0, maxDistance: 0 },
  eco: { id: "eco", label: "Eco (24 pts)", step: 8, maxPoints: 24, maxDistance: 48 },
  normal: { id: "normal", label: "Normal (48 pts)", step: 4, maxPoints: 48, maxDistance: 64 },
  high: { id: "high", label: "Alto (72 pts)", step: 2, maxPoints: 72, maxDistance: 80 }
});

/** RGB (0..1) colors passed to `MolangVariableMap.setColorRGB("variable.color", ...)`. */
export const PARTICLE_COLORS = deepFreeze({
  previewValid: { red: 1.0, green: 0.78, blue: 0.16 },
  previewInvalid: { red: 1.0, green: 0.25, blue: 0.22 },
  inspectOwn: { red: 0.18, green: 0.9, blue: 0.45 },
  inspectAdmin: { red: 0.85, green: 0.35, blue: 0.95 }
});

/** Hard engine limits imposed by Minecraft Bedrock `/tickingarea`. */
export const VANILLA_HARD_LIMITS = deepFreeze({
  maxAreas: 10,
  maxChunksPerArea: 100
});

/**
 * Default A03s-tuned operational limits.
 * Conservatively caps global chunks at 24 (~36 MB extra chunk RAM estimate)
 * and limits each player to 2 areas / 9 chunks (e.g., 3x3 or two 2x2 farms).
 */
export const DEFAULT_LIMITS = deepFreeze({
  maxGlobalAreas: 6,
  maxGlobalChunks: 24,
  maxAreasPerPlayer: 2,
  maxChunksPerArea: 9,
  maxChunksPerPlayer: 9,
  allowPreloadForPlayers: false,
  allowOverlap: false,
  economyMode: "always_on",
  particleProfile: "normal",
  particleId: "tickmap:boundary_marker",
  previewDurationSeconds: 45,
  maxActivePreviews: 4,
  estimatedMbPerChunk: 1.5
});

/** World Dynamic Property keys for sharded persistence. */
export const PERSISTENCE_KEYS = deepFreeze({
  meta: "tickmap:state_meta",
  shardPrefix: "tickmap:state_",
  maxShardLength: 16000,
  saveDebounceTicks: 10
});

/** Exhaustive ring-buffer cap for audit logs stored in Dynamic Properties. */
export const MAX_AUDIT_ENTRIES = 30;

/**
 * Canonical Pub/Sub topic dictionary.
 * All asynchronous cross-module communication MUST use these topic names.
 */
export const TOPICS = deepFreeze({
  // Lifecycle
  SYSTEM_LOADED: "system.loaded",
  STATE_HYDRATED: "state.hydrated",
  STATE_CHANGED: "state.changed",
  PLAYER_JOINED: "player.joined",
  PLAYER_LEFT: "player.left",

  // Item triggers
  ITEM_CONTROLLER_USED: "item.controller.used",
  ITEM_ADMIN_CONTROLLER_USED: "item.admin_controller.used",

  // Preview & particle demarcation
  PREVIEW_START_REQUESTED: "preview.start.requested",
  PREVIEW_INSPECT_REQUESTED: "preview.inspect.requested",
  PREVIEW_CANCEL_REQUESTED: "preview.cancel.requested",

  // Area lifecycle commands (handled exclusively by tickingAreaService)
  AREA_CREATE_REQUESTED: "area.create.requested",
  AREA_REMOVE_REQUESTED: "area.remove.requested",
  AREA_TOGGLE_REQUESTED: "area.toggle.requested",
  AREA_PRELOAD_REQUESTED: "area.preload.requested",
  AREA_RENAME_REQUESTED: "area.rename.requested",
  AREA_CREATED: "area.created",
  AREA_REMOVED: "area.removed",
  AREA_UPDATED: "area.updated",

  // Admin & governance
  ADMIN_ITEM_GRANT_REQUESTED: "admin.item.grant.requested",
  ADMIN_ROLE_UPDATE_REQUESTED: "admin.role.update.requested",
  ADMIN_EMERGENCY_PAUSE_ALL_REQUESTED: "admin.emergency.pause_all.requested",
  ADMIN_SYNC_REQUESTED: "admin.sync.requested",

  // Telemetry & UI feedback
  HEALTH_METRICS_UPDATED: "health.metrics.updated",
  UI_FEEDBACK: "ui.feedback",
  AUDIT_EVENT: "audit.event"
});

/**
 * Allowed preset zoom window sizes (width/depth in chunks) for the UI map.
 * @type {readonly number[]}
 */
export const MAP_ZOOM_SIZES = deepFreeze([7, 9, 11]);
