/**
 * @fileoverview Single source of truth for persistent and transient global state.
 * @module core/globalStore
 *
 * Architecture:
 * - Persistent state (saved by persistenceService): `schemaVersion`, `limits`, `areas`,
 *   `admins`, `auditLog`.
 * - Transient state (RAM-only, never persisted): `previews`, `pointAnchors`, `viewports`,
 *   `health`.
 * - Never stores native Minecraft `Player` or `Dimension` instances — only primitive IDs.
 * - Every persistent mutation increments `revision` and emits `state.changed` via TopicBus.
 */

import {
  DEFAULT_LIMITS,
  DIMENSIONS,
  ECONOMY_MODES,
  MAX_AUDIT_ENTRIES,
  PARTICLE_PROFILES,
  SCHEMA_VERSION,
  TOPICS,
  VANILLA_HARD_LIMITS
} from "./config.js";
import { chunkRectsOverlap, normalizeRectChunks } from "./chunkMath.js";

/**
 * @typedef {Object} AreaRecord
 * @property {string} id
 * @property {string} commandName
 * @property {string} displayName
 * @property {string} ownerId
 * @property {string} ownerName
 * @property {string} dimensionId
 * @property {{ minCx: number, minCz: number, maxCx: number, maxCz: number, width: number, depth: number, chunkCount: number }} bounds
 * @property {string} category
 * @property {boolean} preload
 * @property {"active" | "paused"} status
 * @property {null | "manual" | "admin" | "economy"} pauseReason
 * @property {number} createdAt
 * @property {number} updatedAt
 */

const VALID_ECONOMY_IDS = new Set(ECONOMY_MODES.map((m) => m.id));
const VALID_PARTICLE_IDS = new Set(Object.keys(PARTICLE_PROFILES));
const VALID_DIMENSIONS = new Set(DIMENSIONS);

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

function clampFloat(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function cloneArea(area) {
  return {
    ...area,
    bounds: { ...area.bounds }
  };
}

function normalizeLimits(raw, base = DEFAULT_LIMITS) {
  const src = raw && typeof raw === "object" ? raw : {};
  const maxGlobalAreas = clampInt(
    src.maxGlobalAreas,
    1,
    VANILLA_HARD_LIMITS.maxAreas,
    base.maxGlobalAreas
  );
  const maxChunksPerArea = clampInt(
    src.maxChunksPerArea,
    1,
    VANILLA_HARD_LIMITS.maxChunksPerArea,
    base.maxChunksPerArea
  );
  const maxGlobalChunks = clampInt(
    src.maxGlobalChunks,
    1,
    VANILLA_HARD_LIMITS.maxAreas * VANILLA_HARD_LIMITS.maxChunksPerArea,
    base.maxGlobalChunks
  );
  const maxAreasPerPlayer = clampInt(
    src.maxAreasPerPlayer,
    1,
    maxGlobalAreas,
    Math.min(base.maxAreasPerPlayer, maxGlobalAreas)
  );
  const maxChunksPerPlayer = clampInt(
    src.maxChunksPerPlayer,
    1,
    maxGlobalChunks,
    Math.min(base.maxChunksPerPlayer, maxGlobalChunks)
  );

  return {
    maxGlobalAreas,
    maxGlobalChunks,
    maxAreasPerPlayer,
    maxChunksPerArea,
    maxChunksPerPlayer,
    allowPreloadForPlayers:
      typeof src.allowPreloadForPlayers === "boolean"
        ? src.allowPreloadForPlayers
        : base.allowPreloadForPlayers,
    allowOverlap: typeof src.allowOverlap === "boolean" ? src.allowOverlap : base.allowOverlap,
    economyMode: VALID_ECONOMY_IDS.has(src.economyMode) ? src.economyMode : base.economyMode,
    particleProfile: VALID_PARTICLE_IDS.has(src.particleProfile)
      ? src.particleProfile
      : base.particleProfile,
    particleId: typeof src.particleId === "string" && src.particleId.length > 0
      ? src.particleId
      : base.particleId,
    previewDurationSeconds: clampInt(
      src.previewDurationSeconds,
      10,
      180,
      base.previewDurationSeconds
    ),
    maxActivePreviews: clampInt(src.maxActivePreviews, 1, 16, base.maxActivePreviews),
    estimatedMbPerChunk: clampFloat(src.estimatedMbPerChunk, 0.5, 16, base.estimatedMbPerChunk)
  };
}

function normalizeAreaRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (!raw.id || !raw.commandName || !raw.bounds) return null;
  if (!VALID_DIMENSIONS.has(raw.dimensionId)) return null;

  const bounds = normalizeRectChunks(
    raw.bounds.minCx,
    raw.bounds.minCz,
    raw.bounds.maxCx,
    raw.bounds.maxCz
  );
  const status = raw.status === "paused" ? "paused" : "active";
  const validPause =
    raw.pauseReason === "manual" || raw.pauseReason === "admin" || raw.pauseReason === "economy"
      ? raw.pauseReason
      : null;

  return {
    id: String(raw.id),
    commandName: String(raw.commandName),
    displayName: String(raw.displayName ?? raw.commandName),
    ownerId: String(raw.ownerId ?? "unknown"),
    ownerName: String(raw.ownerName ?? "Desconhecido"),
    dimensionId: String(raw.dimensionId),
    bounds,
    category: String(raw.category ?? "other"),
    preload: Boolean(raw.preload),
    status,
    pauseReason: status === "paused" ? (validPause ?? "manual") : null,
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : Date.now()
  };
}

/**
 * Creates the centralized GlobalStore instance.
 * @param {Object} options
 * @param {ReturnType<import("./topicBus.js").createTopicBus>} options.topicBus
 */
export function createGlobalStore({ topicBus }) {
  if (!topicBus) {
    throw new Error("createGlobalStore requires a topicBus instance.");
  }

  let schemaVersion = SCHEMA_VERSION;
  let revision = 0;
  let limits = normalizeLimits(DEFAULT_LIMITS, DEFAULT_LIMITS);
  /** @type {Map<string, AreaRecord>} */
  const areas = new Map();
  /** @type {Set<string>} */
  const admins = new Set();
  /** @type {Array<{ ts: number, actor: string, action: string, detail: string }>} */
  let auditLog = [];

  // Transient RAM-only structures
  /** @type {Map<string, Object>} */
  const previews = new Map();
  /** @type {Map<string, { dimensionId: string, x: number, y: number, z: number, cx: number, cz: number, createdAt: number }>} */
  const pointAnchors = new Map();
  /** @type {Map<string, { dimensionId: string, centerCx: number, centerCz: number, zoom: number }>} */
  const viewports = new Map();
  let health = {
    estimatedTps: 20,
    tickMsAvg: 50,
    sampleCount: 0,
    updatedAt: Date.now()
  };

  function emitStateChanged(reason) {
    revision++;
    topicBus.publish(
      TOPICS.STATE_CHANGED,
      { revision, reason },
      { source: "globalStore" }
    );
  }

  function appendAuditInternal(actor, action, detail) {
    auditLog.push({
      ts: Date.now(),
      actor: String(actor ?? "system"),
      action: String(action ?? "event"),
      detail: String(detail ?? "").slice(0, 120)
    });
    if (auditLog.length > MAX_AUDIT_ENTRIES) {
      auditLog = auditLog.slice(auditLog.length - MAX_AUDIT_ENTRIES);
    }
  }

  /**
   * Hydrates persistent state from storage without emitting `state.changed`.
   * @param {Object | null | undefined} data
   */
  function hydrate(data) {
    areas.clear();
    admins.clear();
    auditLog = [];

    if (!data || typeof data !== "object") {
      schemaVersion = SCHEMA_VERSION;
      limits = normalizeLimits(DEFAULT_LIMITS, DEFAULT_LIMITS);
      return;
    }

    schemaVersion = clampInt(data.schemaVersion, 1, 999, SCHEMA_VERSION);
    limits = normalizeLimits(data.limits, DEFAULT_LIMITS);

    if (Array.isArray(data.areas)) {
      for (const rawArea of data.areas) {
        const normalized = normalizeAreaRecord(rawArea);
        if (normalized) {
          areas.set(normalized.id, normalized);
        }
      }
    }

    if (Array.isArray(data.admins)) {
      for (const name of data.admins) {
        const cleaned = String(name ?? "").trim().toLowerCase();
        if (cleaned.length > 0) admins.add(cleaned);
      }
    }

    if (Array.isArray(data.auditLog)) {
      auditLog = data.auditLog
        .filter((e) => e && typeof e === "object")
        .slice(-MAX_AUDIT_ENTRIES)
        .map((e) => ({
          ts: Number(e.ts) || Date.now(),
          actor: String(e.actor ?? "system"),
          action: String(e.action ?? "event"),
          detail: String(e.detail ?? "").slice(0, 120)
        }));
    }
  }

  /**
   * Exports a clean JSON-serializable snapshot of persistent state only.
   */
  function exportPersistentState() {
    return {
      schemaVersion,
      limits: { ...limits },
      areas: Array.from(areas.values()).map(cloneArea),
      admins: Array.from(admins.values()),
      auditLog: auditLog.map((e) => ({ ...e }))
    };
  }

  /**
   * Returns a read-only snapshot combining persistent data and live computed usage metrics.
   */
  function getSnapshot() {
    const areaList = Array.from(areas.values()).map(cloneArea);
    let activeAreasCount = 0;
    let pausedAreasCount = 0;
    let activeChunksCount = 0;
    const byPlayerMap = new Map();

    for (const area of areaList) {
      let entry = byPlayerMap.get(area.ownerId);
      if (!entry) {
        entry = {
          ownerId: area.ownerId,
          ownerName: area.ownerName,
          totalAreas: 0,
          activeAreas: 0,
          pausedAreas: 0,
          activeChunks: 0,
          totalChunks: 0
        };
        byPlayerMap.set(area.ownerId, entry);
      }
      entry.totalAreas++;
      entry.totalChunks += area.bounds.chunkCount;
      if (area.status === "active") {
        activeAreasCount++;
        activeChunksCount += area.bounds.chunkCount;
        entry.activeAreas++;
        entry.activeChunks += area.bounds.chunkCount;
      } else {
        pausedAreasCount++;
        entry.pausedAreas++;
      }
    }

    const byPlayerSummary = Array.from(byPlayerMap.values()).sort(
      (a, b) => b.activeChunks - a.activeChunks || b.totalAreas - a.totalAreas
    );

    return {
      schemaVersion,
      revision,
      limits: { ...limits },
      areas: areaList,
      admins: Array.from(admins.values()),
      auditLog: auditLog.map((e) => ({ ...e })),
      stats: {
        totalAreasCount: areaList.length,
        activeAreasCount,
        pausedAreasCount,
        activeChunksCount,
        estimatedRamMb: Number((activeChunksCount * limits.estimatedMbPerChunk).toFixed(1)),
        byPlayerSummary
      }
    };
  }

  function getLimits() {
    return { ...limits };
  }

  function updateLimits(partial, actor = "system") {
    limits = normalizeLimits({ ...limits, ...(partial ?? {}) }, limits);
    appendAuditInternal(
      actor,
      "limits.updated",
      `areas=${limits.maxGlobalAreas} chunks=${limits.maxGlobalChunks} econ=${limits.economyMode}`
    );
    emitStateChanged("limits.updated");
    return getLimits();
  }

  function getArea(areaId) {
    const found = areas.get(areaId);
    return found ? cloneArea(found) : undefined;
  }

  function getAreaByCommandName(commandName) {
    for (const area of areas.values()) {
      if (area.commandName === commandName) return cloneArea(area);
    }
    return undefined;
  }

  function listAreas(filter = undefined) {
    const results = [];
    for (const area of areas.values()) {
      if (filter) {
        if (filter.ownerId !== undefined && area.ownerId !== filter.ownerId) continue;
        if (filter.dimensionId !== undefined && area.dimensionId !== filter.dimensionId) continue;
        if (filter.status !== undefined && area.status !== filter.status) continue;
      }
      results.push(cloneArea(area));
    }
    return results;
  }

  function getAreasInDimension(dimensionId) {
    return listAreas({ dimensionId });
  }

  /**
   * Validates a candidate area against vanilla hard limits, A03s server limits,
   * player quotas, preload permissions, and overlap rules.
   *
   * Note: Counts only `active` areas against live server chunk/area quotas.
   *
   * @param {Object} params
   * @param {string} params.ownerId
   * @param {string} params.dimensionId
   * @param {{ minCx: number, minCz: number, maxCx: number, maxCz: number, width: number, depth: number, chunkCount: number }} params.bounds
   * @param {boolean} [params.preload=false]
   * @param {boolean} [params.isAdmin=false]
   * @param {string} [params.excludeAreaId]
   */
  function validateCandidateArea({
    ownerId,
    dimensionId,
    bounds,
    preload = false,
    isAdmin = false,
    excludeAreaId = undefined
  }) {
    const errors = [];
    const warnings = [];
    const overlappingAreaIds = [];

    if (!VALID_DIMENSIONS.has(dimensionId)) {
      errors.push(`Dimensão inválida: ${dimensionId}.`);
    }

    const rect = normalizeRectChunks(bounds.minCx, bounds.minCz, bounds.maxCx, bounds.maxCz);
    let currentGlobalAreas = 0;
    let currentGlobalChunks = 0;
    let currentPlayerAreas = 0;
    let currentPlayerChunks = 0;

    for (const existing of areas.values()) {
      if (existing.id === excludeAreaId) continue;
      if (existing.dimensionId === dimensionId && chunkRectsOverlap(existing.bounds, rect)) {
        overlappingAreaIds.push(existing.id);
      }
      if (existing.status === "active") {
        currentGlobalAreas++;
        currentGlobalChunks += existing.bounds.chunkCount;
        if (existing.ownerId === ownerId) {
          currentPlayerAreas++;
          currentPlayerChunks += existing.bounds.chunkCount;
        }
      }
    }

    const projectedGlobalAreas = currentGlobalAreas + 1;
    const projectedGlobalChunks = currentGlobalChunks + rect.chunkCount;
    const projectedPlayerAreas = currentPlayerAreas + 1;
    const projectedPlayerChunks = currentPlayerChunks + rect.chunkCount;

    if (rect.chunkCount > VANILLA_HARD_LIMITS.maxChunksPerArea) {
      errors.push(
        `Excede o limite nativo do Bedrock (${VANILLA_HARD_LIMITS.maxChunksPerArea} chunks por área).`
      );
    }
    if (projectedGlobalAreas > VANILLA_HARD_LIMITS.maxAreas) {
      errors.push(
        `Excede o limite nativo do Bedrock (${VANILLA_HARD_LIMITS.maxAreas} ticking areas globais).`
      );
    }
    if (projectedGlobalAreas > limits.maxGlobalAreas) {
      errors.push(
        `Limite global de áreas atingido (${projectedGlobalAreas}/${limits.maxGlobalAreas}).`
      );
    }
    if (projectedGlobalChunks > limits.maxGlobalChunks) {
      errors.push(
        `Limite global de chunks atingido (${projectedGlobalChunks}/${limits.maxGlobalChunks}).`
      );
    }

    if (!isAdmin) {
      if (rect.chunkCount > limits.maxChunksPerArea) {
        errors.push(
          `Área muito grande (${rect.chunkCount}/${limits.maxChunksPerArea} chunks por área).`
        );
      }
      if (projectedPlayerAreas > limits.maxAreasPerPlayer) {
        errors.push(
          `Você atingiu seu limite de áreas ativas (${projectedPlayerAreas}/${limits.maxAreasPerPlayer}).`
        );
      }
      if (projectedPlayerChunks > limits.maxChunksPerPlayer) {
        errors.push(
          `Excede sua cota de chunks (${projectedPlayerChunks}/${limits.maxChunksPerPlayer}).`
        );
      }
      if (preload && !limits.allowPreloadForPlayers) {
        errors.push("Preload no boot está reservado para administradores.");
      }
    }

    if (overlappingAreaIds.length > 0) {
      if (!limits.allowOverlap && !isAdmin) {
        errors.push("A seleção sobrepõe outra área já registrada nesta dimensão.");
      } else {
        warnings.push(`Sobrepõe ${overlappingAreaIds.length} área(s) existente(s).`);
      }
    }

    const projectedRamMb = Number((projectedGlobalChunks * limits.estimatedMbPerChunk).toFixed(1));
    if (projectedGlobalChunks >= Math.ceil(limits.maxGlobalChunks * 0.85)) {
      warnings.push(
        `Uso alto de memória estimado (~${projectedRamMb} MB) para o servidor.`
      );
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      overlappingAreaIds,
      projectedGlobalAreas,
      projectedGlobalChunks,
      projectedPlayerAreas,
      projectedPlayerChunks
    };
  }

  function addArea(record, actor = undefined) {
    const normalized = normalizeAreaRecord(record);
    if (!normalized) {
      throw new Error("Invalid AreaRecord passed to globalStore.addArea().");
    }
    areas.set(normalized.id, normalized);
    appendAuditInternal(
      actor ?? normalized.ownerName,
      "area.created",
      `${normalized.displayName} (${normalized.commandName}, ${normalized.bounds.chunkCount}c)`
    );
    emitStateChanged("area.created");
    return cloneArea(normalized);
  }

  function updateArea(areaId, patch, actor = "system", skipAudit = false) {
    const existing = areas.get(areaId);
    if (!existing) return undefined;
    const merged = normalizeAreaRecord({
      ...existing,
      ...(patch ?? {}),
      id: existing.id,
      commandName: existing.commandName,
      updatedAt: Date.now()
    });
    if (!merged) return undefined;
    areas.set(areaId, merged);
    if (!skipAudit) {
      appendAuditInternal(
        actor,
        "area.updated",
        `${merged.displayName} (${merged.status}${merged.pauseReason ? ":" + merged.pauseReason : ""})`
      );
    }
    emitStateChanged("area.updated");
    return cloneArea(merged);
  }

  function removeArea(areaId, actor = "system") {
    const existing = areas.get(areaId);
    if (!existing) return undefined;
    areas.delete(areaId);
    appendAuditInternal(
      actor,
      "area.removed",
      `${existing.displayName} (${existing.commandName})`
    );
    emitStateChanged("area.removed");
    return cloneArea(existing);
  }

  // --- Transient State Accessors ---

  function setPreview(playerId, preview) {
    previews.set(playerId, { ...preview, bounds: { ...preview.bounds } });
  }

  function getPreview(playerId) {
    const p = previews.get(playerId);
    return p ? { ...p, bounds: { ...p.bounds } } : undefined;
  }

  function clearPreview(playerId) {
    return previews.delete(playerId);
  }

  function listPreviews() {
    return Array.from(previews.values()).map((p) => ({ ...p, bounds: { ...p.bounds } }));
  }

  function setPointAnchor(playerId, anchor) {
    pointAnchors.set(playerId, { ...anchor });
  }

  function getPointAnchor(playerId) {
    const a = pointAnchors.get(playerId);
    return a ? { ...a } : undefined;
  }

  function clearPointAnchor(playerId) {
    return pointAnchors.delete(playerId);
  }

  function getViewport(playerId, fallback) {
    const vp = viewports.get(playerId);
    if (vp) return { ...vp };
    return fallback ? { ...fallback } : undefined;
  }

  function setViewport(playerId, viewport) {
    viewports.set(playerId, {
      dimensionId: viewport.dimensionId,
      centerCx: Math.floor(viewport.centerCx),
      centerCz: Math.floor(viewport.centerCz),
      zoom: viewport.zoom
    });
  }

  function clearPlayerTransient(playerId) {
    previews.delete(playerId);
    pointAnchors.delete(playerId);
    viewports.delete(playerId);
  }

  // --- Admin Roles ---

  function addAdminName(name, actor = "system") {
    const cleaned = String(name ?? "").trim().toLowerCase();
    if (!cleaned) return false;
    const added = !admins.has(cleaned);
    admins.add(cleaned);
    if (added) {
      appendAuditInternal(actor, "admin.added", cleaned);
      emitStateChanged("admin.added");
    }
    return added;
  }

  function removeAdminName(name, actor = "system") {
    const cleaned = String(name ?? "").trim().toLowerCase();
    const removed = admins.delete(cleaned);
    if (removed) {
      appendAuditInternal(actor, "admin.removed", cleaned);
      emitStateChanged("admin.removed");
    }
    return removed;
  }

  function getAdminNames() {
    return Array.from(admins.values());
  }

  // --- Health & Audit ---

  function setHealthMetrics(metrics) {
    health = {
      estimatedTps: clampFloat(metrics?.estimatedTps, 0, 20, health.estimatedTps),
      tickMsAvg: clampFloat(metrics?.tickMsAvg, 1, 5000, health.tickMsAvg),
      sampleCount: clampInt(metrics?.sampleCount, 0, Number.MAX_SAFE_INTEGER, health.sampleCount),
      updatedAt: Number(metrics?.updatedAt) || Date.now()
    };
  }

  function getHealthMetrics() {
    return { ...health };
  }

  function appendAudit(actor, action, detail) {
    appendAuditInternal(actor, action, detail);
    emitStateChanged("audit.appended");
  }

  function getAuditLog() {
    return auditLog.map((e) => ({ ...e }));
  }

  return Object.freeze({
    hydrate,
    exportPersistentState,
    getSnapshot,
    getLimits,
    updateLimits,
    getArea,
    getAreaByCommandName,
    listAreas,
    getAreasInDimension,
    validateCandidateArea,
    addArea,
    updateArea,
    removeArea,
    setPreview,
    getPreview,
    clearPreview,
    listPreviews,
    setPointAnchor,
    getPointAnchor,
    clearPointAnchor,
    getViewport,
    setViewport,
    clearPlayerTransient,
    addAdminName,
    removeAdminName,
    getAdminNames,
    setHealthMetrics,
    getHealthMetrics,
    appendAudit,
    getAuditLog
  });
}
