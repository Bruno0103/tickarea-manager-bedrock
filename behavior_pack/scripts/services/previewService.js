/**
 * @fileoverview Ultra-lightweight unicast particle preview & inspection service.
 * @module services/previewService
 *
 * Zero-idle guarantee:
 * - Spawns a single `20`-tick (1.0s) interval ONLY while at least one preview is active.
 * - Immediately clears the interval via `clearRun` when the last preview expires or cancels.
 * - Uses `minecraftAdapter.spawnParticleForPlayer()` so particles are strictly unicast (zero
 *   network broadcast to other players and zero persistent entities).
 */

import { PARTICLE_COLORS, PARTICLE_PROFILES, TOPICS } from "../core/config.js";
import { computePerimeterPoints } from "../core/chunkMath.js";

const PREVIEW_INTERVAL_TICKS = 20;

/**
 * Creates the preview and boundary demarcation service.
 * @param {Object} deps
 * @param {ReturnType<import("../core/topicBus.js").createTopicBus>} deps.topicBus
 * @param {ReturnType<import("../core/globalStore.js").createGlobalStore>} deps.store
 * @param {Object} deps.minecraftAdapter
 */
export function createPreviewService({ topicBus, store, minecraftAdapter }) {
  let intervalRunId = undefined;

  function ensureLoopRunning() {
    if (intervalRunId !== undefined) return;
    if (store.listPreviews().length === 0) return;
    intervalRunId = minecraftAdapter.runInterval(tickPreviews, PREVIEW_INTERVAL_TICKS);
  }

  function stopLoopIfIdle() {
    if (intervalRunId === undefined) return;
    if (store.listPreviews().length > 0) return;
    minecraftAdapter.clearRun(intervalRunId);
    intervalRunId = undefined;
  }

  function resolveColor(preview) {
    if (preview.mode === "inspect_admin") return PARTICLE_COLORS.inspectAdmin;
    if (preview.mode === "inspect_own") return PARTICLE_COLORS.inspectOwn;
    return preview.isValid ? PARTICLE_COLORS.previewValid : PARTICLE_COLORS.previewInvalid;
  }

  function renderSinglePreview(preview, now) {
    const player = minecraftAdapter.getPlayerById(preview.playerId);
    if (!player) {
      store.clearPreview(preview.playerId);
      return;
    }

    if (now >= preview.expiresAt) {
      store.clearPreview(preview.playerId);
      minecraftAdapter.setActionBar(preview.playerId, "§7Prévia expirada.");
      return;
    }

    if (player.dimension.id !== preview.dimensionId) {
      store.clearPreview(preview.playerId);
      minecraftAdapter.setActionBar(preview.playerId, "§7Prévia cancelada (mudança de dimensão).");
      return;
    }

    const limits = store.getLimits();
    const profile = PARTICLE_PROFILES[limits.particleProfile] ?? PARTICLE_PROFILES.normal;
    const remainingSec = Math.max(0, Math.ceil((preview.expiresAt - now) / 1000));

    if (profile.id !== "off" && profile.maxPoints > 0) {
      const y = Math.floor(player.location.y) + 1;
      const points = computePerimeterPoints(
        preview.bounds,
        y,
        profile.step,
        profile.maxPoints,
        player.location,
        profile.maxDistance
      );
      const color = resolveColor(preview);
      for (const pt of points) {
        minecraftAdapter.spawnParticleForPlayer(
          preview.playerId,
          limits.particleId,
          pt,
          color
        );
      }
    }

    const tag =
      preview.mode === "create"
        ? preview.isValid
          ? "§ePrévia"
          : "§cConflito"
        : "§aInspeção";
    const hud = `${tag}: §f${preview.displayName} §7| §b${preview.bounds.width}x${preview.bounds.depth} (${preview.bounds.chunkCount}c) §7| §f${remainingSec}s`;
    minecraftAdapter.setActionBar(preview.playerId, hud);
  }

  function tickPreviews() {
    const now = Date.now();
    const active = store.listPreviews();
    for (const preview of active) {
      renderSinglePreview(preview, now);
    }
    stopLoopIfIdle();
  }

  function startPreview(payload, mode = "create", durationOverrideSec = undefined) {
    const playerId = payload?.playerId;
    if (!playerId) return;

    const limits = store.getLimits();
    const existing = store.getPreview(playerId);
    const activeCount = store.listPreviews().length;
    if (!existing && activeCount >= limits.maxActivePreviews) {
      topicBus.publish(
        TOPICS.UI_FEEDBACK,
        {
          playerId,
          level: "error",
          message: `Limite simultâneo de prévias no servidor atingido (${limits.maxActivePreviews}). Tente em instantes.`
        },
        { source: "previewService" }
      );
      return;
    }

    const durationSec = durationOverrideSec ?? limits.previewDurationSeconds;
    const now = Date.now();
    const preview = {
      playerId,
      mode,
      dimensionId: payload.dimensionId,
      bounds: payload.bounds,
      displayName: String(payload.displayName ?? "Nova Área"),
      category: String(payload.category ?? "farm"),
      preload: Boolean(payload.preload),
      isValid: payload.isValid !== false,
      areaId: payload.areaId ?? null,
      createdAt: now,
      expiresAt: now + durationSec * 1000
    };

    store.setPreview(playerId, preview);
    renderSinglePreview(preview, now);
    ensureLoopRunning();
  }

  function isLoopActive() {
    return intervalRunId !== undefined;
  }

  const unsubs = [
    topicBus.subscribe(
      TOPICS.PREVIEW_START_REQUESTED,
      (payload) => startPreview(payload, "create"),
      "previewService:preview.start.requested"
    ),
    topicBus.subscribe(
      TOPICS.PREVIEW_INSPECT_REQUESTED,
      (payload) => {
        const area = store.getArea(payload?.areaId);
        if (!area) return;
        const mode = payload?.isAdmin && area.ownerId !== payload?.playerId
          ? "inspect_admin"
          : "inspect_own";
        startPreview(
          {
            playerId: payload.playerId,
            dimensionId: area.dimensionId,
            bounds: area.bounds,
            displayName: area.displayName,
            category: area.category,
            preload: area.preload,
            isValid: true,
            areaId: area.id
          },
          mode,
          payload?.durationSeconds ?? 20
        );
      },
      "previewService:preview.inspect.requested"
    ),
    topicBus.subscribe(
      TOPICS.PREVIEW_CANCEL_REQUESTED,
      (payload) => {
        const playerId = payload?.playerId;
        if (!playerId) return;
        const existed = store.clearPreview(playerId);
        stopLoopIfIdle();
        if (existed && !payload?.silent) {
          minecraftAdapter.setActionBar(playerId, "§7Prévia cancelada.");
        }
      },
      "previewService:preview.cancel.requested"
    ),
    topicBus.subscribe(
      TOPICS.PLAYER_LEFT,
      (payload) => {
        if (payload?.playerId) {
          store.clearPreview(payload.playerId);
          stopLoopIfIdle();
        }
      },
      "previewService:player.left"
    )
  ];

  function dispose() {
    if (intervalRunId !== undefined) {
      minecraftAdapter.clearRun(intervalRunId);
      intervalRunId = undefined;
    }
    for (const u of unsubs) u();
  }

  return Object.freeze({
    isLoopActive,
    tickPreviews,
    dispose
  });
}
