/**
 * @fileoverview Exclusive executor of Minecraft Bedrock `/tickingarea` commands.
 * @module services/tickingareaService
 *
 * Guarantees:
 * - NO other module executes `/tickingarea`.
 * - Uses deterministic chunk-aligned rectangular bounds:
 *   `tickingarea add <minX> 0 <minZ> <maxX> 0 <maxZ> <cmdName> <preload>`
 * - Separates sanitized ASCII `commandName` (`tm_xxxxxx`) from human-readable `displayName`.
 * - Atomic state updates: if `/tickingarea add` fails, NO ghost record is committed to GlobalStore.
 * - Economy Mode (`when_any_player_online`, `owner_online_only`) batches command transitions at
 *   1 command per tick to avoid CPU/RAM spikes on Galaxy A03s servers.
 */

import { DIMENSIONS, TOPICS } from "../core/config.js";
import { chunkBoundsToBlockBounds, sanitizeCommandName, validateDisplayName } from "../core/chunkMath.js";

/**
 * Builds the exact `/tickingarea add` command string (without leading slash).
 * @param {{ minCx: number, minCz: number, maxCx: number, maxCz: number }} bounds
 * @param {string} commandName
 * @param {boolean} preload
 * @returns {string}
 */
export function buildAddCommand(bounds, commandName, preload = false) {
  const blocks = chunkBoundsToBlockBounds(bounds.minCx, bounds.minCz, bounds.maxCx, bounds.maxCz);
  return `tickingarea add ${blocks.minBlockX} 0 ${blocks.minBlockZ} ${blocks.maxBlockX} 0 ${blocks.maxBlockZ} ${commandName} ${preload ? "true" : "false"}`;
}

/**
 * Builds the exact `/tickingarea remove` command string (without leading slash).
 * @param {string} commandName
 * @returns {string}
 */
export function buildRemoveCommand(commandName) {
  return `tickingarea remove ${commandName}`;
}

/**
 * Builds the exact `/tickingarea preload` command string (without leading slash).
 * @param {string} commandName
 * @param {boolean} preload
 * @returns {string}
 */
export function buildPreloadCommand(commandName, preload) {
  return `tickingarea preload ${commandName} ${preload ? "true" : "false"}`;
}

/**
 * Builds the exact `/tickingarea remove_all` command string (without leading slash).
 * @returns {string}
 */
export function buildRemoveAllCommand() {
  return "tickingarea remove_all";
}

/**
 * Generates a unique sanitized `tm_xxxxxx` command name not currently in GlobalStore.
 * @param {ReturnType<import("../core/globalStore.js").createGlobalStore>} store
 * @returns {{ id: string, commandName: string }}
 */
function generateUniqueIds(store) {
  let attempt = 0;
  while (attempt < 50) {
    const raw = `${Date.now().toString(36)}${Math.floor(Math.random() * 1679616).toString(36)}${attempt}`;
    const commandName = sanitizeCommandName(raw);
    if (!store.getAreaByCommandName(commandName)) {
      return { id: `area_${raw}`, commandName };
    }
    attempt++;
  }
  const fallback = `${Date.now().toString(36)}x${Math.floor(Math.random() * 9999)}`;
  return { id: `area_${fallback}`, commandName: sanitizeCommandName(fallback) };
}

/**
 * Creates the TickingArea execution service.
 * @param {Object} deps
 * @param {ReturnType<import("../core/topicBus.js").createTopicBus>} deps.topicBus
 * @param {ReturnType<import("../core/globalStore.js").createGlobalStore>} deps.store
 * @param {Object} deps.minecraftAdapter
 * @param {ReturnType<import("./authService.js").createAuthService>} deps.authService
 */
export function createTickingAreaService({ topicBus, store, minecraftAdapter, authService }) {
  /** @type {Array<() => void>} */
  const commandQueue = [];
  let queueDrainRunId = undefined;

  function enqueueTickCommand(task) {
    commandQueue.push(task);
    if (queueDrainRunId !== undefined) return;
    const drain = () => {
      queueDrainRunId = undefined;
      const next = commandQueue.shift();
      if (next) {
        try {
          next();
        } catch (err) {
          console.warn(`[TickArea:TickingAreaService] Erro na fila de comandos: ${err}`);
        }
      }
      if (commandQueue.length > 0) {
        queueDrainRunId = minecraftAdapter.runTimeout(drain, 1);
      }
    };
    queueDrainRunId = minecraftAdapter.runTimeout(drain, 1);
  }

  function feedback(playerId, level, message) {
    if (!playerId) return;
    topicBus.publish(TOPICS.UI_FEEDBACK, { playerId, level, message }, { source: "tickingAreaService" });
  }

  function canManageArea(actorId, area) {
    if (!actorId || !area) return false;
    if (area.ownerId === actorId) return true;
    return authService.isAdminById(actorId);
  }

  function resolveActorName(actorId, fallback = "Sistema") {
    if (!actorId) return fallback;
    const p = minecraftAdapter.getPlayerById(actorId);
    return p?.name ?? fallback;
  }

  function getOnlinePlayerIds(excludePlayerId = undefined) {
    const ids = new Set();
    for (const p of minecraftAdapter.getAllPlayers()) {
      if (excludePlayerId && p.id === excludePlayerId) continue;
      ids.add(p.id);
    }
    return ids;
  }

  /**
   * Reconciles active/paused state against the configured Economy Mode.
   * Executes at most 1 `/tickingarea` command per tick to protect A03s frame time.
   */
  function enforceEconomyMode(excludedPlayerId = undefined) {
    const limits = store.getLimits();
    const mode = limits.economyMode;
    if (mode === "always_on") {
      // Wake areas previously paused strictly by economy mode
      const ecoPaused = store.listAreas({ status: "paused" }).filter((a) => a.pauseReason === "economy");
      for (const area of ecoPaused) {
        enqueueTickCommand(() => {
          const current = store.getArea(area.id);
          if (!current || current.status !== "paused" || current.pauseReason !== "economy") return;
          const cmd = buildAddCommand(current.bounds, current.commandName, current.preload);
          const res = minecraftAdapter.runDimensionCommand(current.dimensionId, cmd);
          if (res.ok) {
            store.updateArea(current.id, { status: "active", pauseReason: null }, "economy", true);
          }
        });
      }
      return;
    }

    const onlineIds = getOnlinePlayerIds(excludedPlayerId);
    const allAreas = store.listAreas();

    for (const area of allAreas) {
      const shouldRun =
        mode === "when_any_player_online"
          ? onlineIds.size > 0
          : onlineIds.has(area.ownerId);

      if (!shouldRun && area.status === "active") {
        enqueueTickCommand(() => {
          const current = store.getArea(area.id);
          if (!current || current.status !== "active") return;
          const cmd = buildRemoveCommand(current.commandName);
          minecraftAdapter.runDimensionCommand(current.dimensionId, cmd);
          store.updateArea(current.id, { status: "paused", pauseReason: "economy" }, "economy", true);
        });
      } else if (shouldRun && area.status === "paused" && area.pauseReason === "economy") {
        enqueueTickCommand(() => {
          const current = store.getArea(area.id);
          if (!current || current.status !== "paused" || current.pauseReason !== "economy") return;
          const check = store.validateCandidateArea({
            ownerId: current.ownerId,
            dimensionId: current.dimensionId,
            bounds: current.bounds,
            preload: current.preload,
            isAdmin: true,
            excludeAreaId: current.id
          });
          if (!check.valid) return;
          const cmd = buildAddCommand(current.bounds, current.commandName, current.preload);
          const res = minecraftAdapter.runDimensionCommand(current.dimensionId, cmd);
          if (res.ok) {
            store.updateArea(current.id, { status: "active", pauseReason: null }, "economy", true);
          }
        });
      }
    }
  }

  function handleCreateArea(payload) {
    const ownerId = payload?.ownerId;
    const ownerName = payload?.ownerName ?? resolveActorName(ownerId, "Jogador");
    const dimensionId = payload?.dimensionId;
    const bounds = payload?.bounds;
    const category = String(payload?.category ?? "farm");
    const preloadRequested = Boolean(payload?.preload);
    const isAdmin = ownerId ? authService.isAdminById(ownerId) : false;

    const nameCheck = validateDisplayName(payload?.displayName);
    if (!nameCheck.valid) {
      feedback(ownerId, "error", nameCheck.error);
      return;
    }

    const limits = store.getLimits();
    const preload = isAdmin || limits.allowPreloadForPlayers ? preloadRequested : false;

    const validation = store.validateCandidateArea({
      ownerId,
      dimensionId,
      bounds,
      preload,
      isAdmin
    });
    if (!validation.valid) {
      feedback(ownerId, "error", validation.errors.join(" "));
      return;
    }

    const { id, commandName } = generateUniqueIds(store);
    const cmd = buildAddCommand(bounds, commandName, preload);
    const res = minecraftAdapter.runDimensionCommand(dimensionId, cmd);

    if (!res.ok) {
      feedback(
        ownerId,
        "error",
        `Falha ao executar /tickingarea add (${res.error ?? "comando rejeitado"}). Nenhum registro salvo.`
      );
      return;
    }

    const now = Date.now();
    const created = store.addArea(
      {
        id,
        commandName,
        displayName: nameCheck.value,
        ownerId,
        ownerName,
        dimensionId,
        bounds,
        category,
        preload,
        status: "active",
        pauseReason: null,
        createdAt: now,
        updatedAt: now
      },
      ownerName
    );

    topicBus.publish(TOPICS.PREVIEW_CANCEL_REQUESTED, { playerId: ownerId, silent: true }, { source: "tickingAreaService" });
    topicBus.publish(TOPICS.AREA_CREATED, { area: created }, { source: "tickingAreaService" });
    feedback(
      ownerId,
      "success",
      `Área §e"${created.displayName}"§a criada (${created.bounds.chunkCount} chunks, id §7${created.commandName}§a).`
    );
  }

  function handleRemoveArea(payload) {
    const actorId = payload?.actorId;
    const areaId = payload?.areaId;
    const area = store.getArea(areaId);
    if (!area) {
      feedback(actorId, "error", "Área não encontrada.");
      return;
    }
    if (!canManageArea(actorId, area)) {
      feedback(actorId, "error", "Você não tem permissão para remover esta área.");
      return;
    }

    if (area.status === "active") {
      const cmd = buildRemoveCommand(area.commandName);
      minecraftAdapter.runDimensionCommand(area.dimensionId, cmd);
    }

    const actorName = resolveActorName(actorId);
    const removed = store.removeArea(area.id, actorName);
    topicBus.publish(TOPICS.AREA_REMOVED, { area: removed, actorId }, { source: "tickingAreaService" });
    feedback(actorId, "success", `Área §e"${area.displayName}"§a removida.`);
  }

  function handleToggleArea(payload) {
    const actorId = payload?.actorId;
    const areaId = payload?.areaId;
    const area = store.getArea(areaId);
    if (!area) {
      feedback(actorId, "error", "Área não encontrada.");
      return;
    }
    if (!canManageArea(actorId, area)) {
      feedback(actorId, "error", "Você não tem permissão para alterar esta área.");
      return;
    }

    const actorName = resolveActorName(actorId);
    const isAdmin = authService.isAdminById(actorId);

    const desiredStatus = payload?.status ?? (area.status === "active" ? "paused" : "active");

    if (desiredStatus === "paused") {
      if (area.status === "paused") {
        feedback(actorId, "info", `A área §e"${area.displayName}"§7 já está pausada.`);
        return;
      }
      const cmd = buildRemoveCommand(area.commandName);
      minecraftAdapter.runDimensionCommand(area.dimensionId, cmd);
      const reason = isAdmin && area.ownerId !== actorId ? "admin" : "manual";
      const updated = store.updateArea(area.id, { status: "paused", pauseReason: reason }, actorName);
      topicBus.publish(TOPICS.AREA_UPDATED, { area: updated }, { source: "tickingAreaService" });
      feedback(actorId, "success", `Área §e"${area.displayName}"§a pausada (chunks liberados).`);
    } else {
      if (area.status === "active") {
        feedback(actorId, "info", `A área §e"${area.displayName}"§7 já está ativa.`);
        return;
      }
      const validation = store.validateCandidateArea({
        ownerId: area.ownerId,
        dimensionId: area.dimensionId,
        bounds: area.bounds,
        preload: area.preload,
        isAdmin,
        excludeAreaId: area.id
      });
      if (!validation.valid) {
        feedback(actorId, "error", `Não foi possível reativar: ${validation.errors.join(" ")}`);
        return;
      }
      const cmd = buildAddCommand(area.bounds, area.commandName, area.preload);
      const res = minecraftAdapter.runDimensionCommand(area.dimensionId, cmd);
      if (!res.ok) {
        feedback(
          actorId,
          "error",
          `Falha ao reativar /tickingarea (${res.error ?? "comando rejeitado"}).`
        );
        return;
      }
      const updated = store.updateArea(area.id, { status: "active", pauseReason: null }, actorName);
      topicBus.publish(TOPICS.AREA_UPDATED, { area: updated }, { source: "tickingAreaService" });
      feedback(actorId, "success", `Área §e"${area.displayName}"§a reativada!`);
    }
  }

  function handlePreloadToggle(payload) {
    const actorId = payload?.actorId;
    const areaId = payload?.areaId;
    const area = store.getArea(areaId);
    if (!area) {
      feedback(actorId, "error", "Área não encontrada.");
      return;
    }
    const isAdmin = authService.isAdminById(actorId);
    const limits = store.getLimits();
    if (!isAdmin && !(area.ownerId === actorId && limits.allowPreloadForPlayers)) {
      feedback(actorId, "error", "Preload no boot é restrito a administradores.");
      return;
    }

    const nextPreload = typeof payload?.preload === "boolean" ? payload.preload : !area.preload;
    if (area.status === "active") {
      const cmd = buildPreloadCommand(area.commandName, nextPreload);
      const res = minecraftAdapter.runDimensionCommand(area.dimensionId, cmd);
      if (!res.ok) {
        feedback(actorId, "error", `Falha ao alterar preload (${res.error ?? "erro"}).`);
        return;
      }
    }
    const updated = store.updateArea(
      area.id,
      { preload: nextPreload },
      resolveActorName(actorId)
    );
    topicBus.publish(TOPICS.AREA_UPDATED, { area: updated }, { source: "tickingAreaService" });
    feedback(
      actorId,
      "success",
      `Preload de §e"${area.displayName}"§a definido para §b${nextPreload ? "SIM" : "NÃO"}§a.`
    );
  }

  function handleRenameArea(payload) {
    const actorId = payload?.actorId;
    const areaId = payload?.areaId;
    const area = store.getArea(areaId);
    if (!area) {
      feedback(actorId, "error", "Área não encontrada.");
      return;
    }
    if (!canManageArea(actorId, area)) {
      feedback(actorId, "error", "Você não tem permissão para renomear esta área.");
      return;
    }
    const check = validateDisplayName(payload?.displayName);
    if (!check.valid) {
      feedback(actorId, "error", check.error);
      return;
    }
    const updated = store.updateArea(
      area.id,
      { displayName: check.value },
      resolveActorName(actorId)
    );
    topicBus.publish(TOPICS.AREA_UPDATED, { area: updated }, { source: "tickingAreaService" });
    feedback(actorId, "success", `Área renomeada para §e"${updated.displayName}"§a.`);
  }

  function handleEmergencyPauseAll(payload) {
    const actorId = payload?.actorId;
    if (!authService.isAdminById(actorId)) {
      feedback(actorId, "error", "Apenas administradores podem acionar a pausa de emergência.");
      return;
    }

    const actorName = resolveActorName(actorId, "Admin");
    const cmd = buildRemoveAllCommand();
    for (const dimId of DIMENSIONS) {
      minecraftAdapter.runDimensionCommand(dimId, cmd);
    }

    const activeAreas = store.listAreas({ status: "active" });
    for (const area of activeAreas) {
      store.updateArea(area.id, { status: "paused", pauseReason: "admin" }, actorName, true);
    }
    store.appendAudit(actorName, "admin.emergency_pause_all", `${activeAreas.length} área(s) pausadas`);
    feedback(
      actorId,
      "success",
      `§6Pausa de Emergência concluída!§a /tickingarea remove_all executado (${activeAreas.length} área(s) pausadas).`
    );
  }

  function handleAdminSync(payload) {
    const actorId = payload?.actorId;
    if (!authService.isAdminById(actorId)) {
      feedback(actorId, "error", "Apenas administradores podem sincronizar o motor.");
      return;
    }

    const activeAreas = store.listAreas({ status: "active" });
    if (activeAreas.length === 0) {
      feedback(actorId, "info", "Nenhuma área ativa para sincronizar.");
      return;
    }

    let okCount = 0;
    let processed = 0;
    const total = activeAreas.length;
    const actorName = resolveActorName(actorId, "Admin");

    for (const area of activeAreas) {
      enqueueTickCommand(() => {
        minecraftAdapter.runDimensionCommand(area.dimensionId, buildRemoveCommand(area.commandName));
        const res = minecraftAdapter.runDimensionCommand(
          area.dimensionId,
          buildAddCommand(area.bounds, area.commandName, area.preload)
        );
        if (res.ok) okCount++;
        processed++;
        if (processed === total) {
          store.appendAudit(actorName, "admin.sync", `${okCount}/${total} áreas sincronizadas`);
          feedback(actorId, "success", `Sincronização concluída: §b${okCount}/${total}§a área(s) ativas.`);
        }
      });
    }
  }

  const unsubs = [
    topicBus.subscribe(
      TOPICS.STATE_HYDRATED,
      () => enforceEconomyMode(),
      "tickingAreaService:state.hydrated"
    ),
    topicBus.subscribe(
      TOPICS.STATE_CHANGED,
      (payload) => {
        if (payload?.reason === "limits.updated") enforceEconomyMode();
      },
      "tickingAreaService:state.changed"
    ),
    topicBus.subscribe(
      TOPICS.PLAYER_JOINED,
      () => enforceEconomyMode(),
      "tickingAreaService:player.joined"
    ),
    topicBus.subscribe(
      TOPICS.PLAYER_LEFT,
      (payload) => enforceEconomyMode(payload?.playerId),
      "tickingAreaService:player.left"
    ),
    topicBus.subscribe(
      TOPICS.AREA_CREATE_REQUESTED,
      handleCreateArea,
      "tickingAreaService:area.create.requested"
    ),
    topicBus.subscribe(
      TOPICS.AREA_REMOVE_REQUESTED,
      handleRemoveArea,
      "tickingAreaService:area.remove.requested"
    ),
    topicBus.subscribe(
      TOPICS.AREA_TOGGLE_REQUESTED,
      handleToggleArea,
      "tickingAreaService:area.toggle.requested"
    ),
    topicBus.subscribe(
      TOPICS.AREA_PRELOAD_REQUESTED,
      handlePreloadToggle,
      "tickingAreaService:area.preload.requested"
    ),
    topicBus.subscribe(
      TOPICS.AREA_RENAME_REQUESTED,
      handleRenameArea,
      "tickingAreaService:area.rename.requested"
    ),
    topicBus.subscribe(
      TOPICS.ADMIN_EMERGENCY_PAUSE_ALL_REQUESTED,
      handleEmergencyPauseAll,
      "tickingAreaService:admin.emergency.pause_all"
    ),
    topicBus.subscribe(
      TOPICS.ADMIN_SYNC_REQUESTED,
      handleAdminSync,
      "tickingAreaService:admin.sync"
    )
  ];

  function dispose() {
    if (queueDrainRunId !== undefined) {
      minecraftAdapter.clearRun(queueDrainRunId);
      queueDrainRunId = undefined;
    }
    commandQueue.length = 0;
    for (const u of unsubs) u();
  }

  return Object.freeze({
    enforceEconomyMode,
    dispose
  });
}
