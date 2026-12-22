/**
 * @fileoverview Sole isolation boundary importing `@minecraft/server` (stable v2.12.0).
 * @module adapters/minecraftAdapter
 *
 * Version survival strategy:
 * - NO other file in the add-on may import `@minecraft/server`.
 * - If a future Bedrock major version alters a signature, update ONLY this file.
 * - Uses exclusively stable APIs: `world.afterEvents.worldLoad`, `dimension.runCommand`,
 *   `player.spawnParticle`, `MolangVariableMap`, `dimension.isChunkLoaded`,
 *   `player.playerPermissionLevel`, `PlayerPermissionLevel.Operator`, and Dynamic Properties.
 */

import {
  EntityComponentTypes,
  ItemStack,
  MolangVariableMap,
  PlayerPermissionLevel,
  system,
  world
} from "@minecraft/server";

/**
 * Clamps RGB channels into `[0, 1]`.
 * @param {number} value
 * @returns {number}
 */
function clamp01(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1, num));
}

/**
 * Normalizes a dimension identifier (`overworld` -> `minecraft:overworld`).
 * @param {string} dimId
 * @returns {string}
 */
function normalizeDimensionId(dimId) {
  const raw = String(dimId ?? "minecraft:overworld");
  return raw.includes(":") ? raw : `minecraft:${raw}`;
}

/**
 * Creates the production adapter around `@minecraft/server` 2.12.0.
 */
export function createMinecraftAdapter() {
  /**
   * Resolves a live Player by ID, returning undefined if offline or invalid.
   * @param {string} playerId
   * @returns {import("@minecraft/server").Player | undefined}
   */
  function getPlayerById(playerId) {
    for (const player of world.getAllPlayers()) {
      try {
        if (player.id === playerId && player.isValid) return player;
      } catch {
        // Ignore stale player references
      }
    }
    return undefined;
  }

  /**
   * Resolves a Dimension by identifier.
   * @param {string} dimensionId
   * @returns {import("@minecraft/server").Dimension}
   */
  function getDimension(dimensionId) {
    return world.getDimension(normalizeDimensionId(dimensionId));
  }

  /**
   * Extracts a lightweight, immutable snapshot of player metadata (safe to pass over TopicBus).
   * @param {import("@minecraft/server").Player} player
   */
  function serializePlayer(player) {
    const loc = player.location;
    return {
      id: player.id,
      name: player.name,
      dimensionId: normalizeDimensionId(player.dimension.id),
      location: { x: loc.x, y: loc.y, z: loc.z },
      isOperator: isPlayerOperator(player)
    };
  }

  function onWorldLoad(handler) {
    return world.afterEvents.worldLoad.subscribe(() => handler());
  }

  function onItemUse(handler) {
    return world.afterEvents.itemUse.subscribe((ev) => {
      const player = ev.source;
      const itemStack = ev.itemStack;
      if (!player || !itemStack) return;
      handler({
        playerId: player.id,
        playerName: player.name,
        itemTypeId: itemStack.typeId,
        dimensionId: normalizeDimensionId(player.dimension.id),
        location: { x: player.location.x, y: player.location.y, z: player.location.z }
      });
    });
  }

  function onPlayerSpawn(handler) {
    return world.afterEvents.playerSpawn.subscribe((ev) => {
      if (!ev.player) return;
      handler({
        player: serializePlayer(ev.player),
        initialSpawn: Boolean(ev.initialSpawn)
      });
    });
  }

  function onPlayerLeave(handler) {
    return world.afterEvents.playerLeave.subscribe((ev) => {
      handler({
        playerId: ev.playerId,
        playerName: ev.playerName
      });
    });
  }

  function scheduleNextTick(callback) {
    return system.run(callback);
  }

  function runTimeout(callback, delayTicks) {
    return system.runTimeout(callback, Math.max(0, Math.floor(delayTicks)));
  }

  function runInterval(callback, intervalTicks) {
    return system.runInterval(callback, Math.max(1, Math.floor(intervalTicks)));
  }

  function clearRun(runId) {
    if (runId !== undefined && runId !== null) {
      system.clearRun(runId);
    }
  }

  function getCurrentTick() {
    return system.currentTick;
  }

  function getAllPlayers() {
    const out = [];
    for (const player of world.getAllPlayers()) {
      try {
        if (player.isValid) out.push(player);
      } catch {
        // Skip invalid player reference
      }
    }
    return out;
  }

  /**
   * Executes a command synchronously on the specified dimension without a leading slash.
   * Always returns a structured `{ ok, successCount, error }` result instead of throwing.
   * @param {string} dimensionId
   * @param {string} commandString
   * @returns {{ ok: boolean, successCount: number, error?: string }}
   */
  function runDimensionCommand(dimensionId, commandString) {
    try {
      const dim = getDimension(dimensionId);
      const cleanCmd = String(commandString ?? "").replace(/^\/+/, "");
      const result = dim.runCommand(cleanCmd);
      const count = typeof result?.successCount === "number" ? result.successCount : 0;
      return { ok: count > 0, successCount: count };
    } catch (err) {
      return { ok: false, successCount: 0, error: String(err?.message ?? err) };
    }
  }

  /**
   * Checks safely if a chunk containing `(x, z)` is currently loaded in `dimensionId`.
   * Uses `@minecraft/server` `Dimension.isChunkLoaded` (stable since 2.3.0).
   * @param {string} dimensionId
   * @param {number} x
   * @param {number} z
   * @returns {boolean}
   */
  function isChunkLoaded(dimensionId, x, z) {
    try {
      const dim = getDimension(dimensionId);
      return Boolean(dim.isChunkLoaded({ x: Math.floor(x), y: 64, z: Math.floor(z) }));
    } catch {
      return false;
    }
  }

  function getDimensionHeightRange(dimensionId) {
    try {
      const dim = getDimension(dimensionId);
      const range = dim.heightRange;
      return { min: range.min, max: range.max };
    } catch {
      return { min: -64, max: 320 };
    }
  }

  /**
   * Spawns a color-tinted particle visible strictly to a single player (zero broadcast load).
   * @param {string} playerId
   * @param {string} effectId
   * @param {{ x: number, y: number, z: number }} location
   * @param {{ red: number, green: number, blue: number }} [colorRgb]
   * @returns {boolean}
   */
  function spawnParticleForPlayer(playerId, effectId, location, colorRgb) {
    try {
      const player = getPlayerById(playerId);
      if (!player) return false;
      const range = getDimensionHeightRange(player.dimension.id);
      const clampedY = Math.max(range.min + 1, Math.min(range.max - 2, location.y));
      const pos = { x: location.x, y: clampedY, z: location.z };
      if (!isChunkLoaded(player.dimension.id, pos.x, pos.z)) return false;

      if (colorRgb) {
        const molang = new MolangVariableMap();
        molang.setColorRGB("variable.color", {
          red: clamp01(colorRgb.red),
          green: clamp01(colorRgb.green),
          blue: clamp01(colorRgb.blue)
        });
        player.spawnParticle(effectId, pos, molang);
      } else {
        player.spawnParticle(effectId, pos);
      }
      return true;
    } catch {
      return false;
    }
  }

  function setActionBar(playerId, text) {
    try {
      const player = getPlayerById(playerId);
      if (!player) return false;
      player.onScreenDisplay.setActionBar(String(text));
      return true;
    } catch {
      return false;
    }
  }

  function sendMessage(playerId, text) {
    try {
      const player = getPlayerById(playerId);
      if (!player) return false;
      player.sendMessage(String(text));
      return true;
    } catch {
      return false;
    }
  }

  function playSound(playerId, soundId, options = undefined) {
    try {
      const player = getPlayerById(playerId);
      if (!player) return false;
      player.playSound(soundId, options);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Checks Operator status via stable `PlayerPermissionLevel.Operator` enum (value 2).
   * @param {import("@minecraft/server").Player} player
   * @returns {boolean}
   */
  function isPlayerOperator(player) {
    try {
      if (!player) return false;
      return player.playerPermissionLevel === PlayerPermissionLevel.Operator;
    } catch {
      return false;
    }
  }

  function hasPlayerTag(player, tag) {
    try {
      if (!player || !tag) return false;
      return player.hasTag(tag);
    } catch {
      return false;
    }
  }

  /**
   * Grants an item directly to a player's inventory without requiring cheats or `/give`.
   * @param {string} playerId
   * @param {string} itemTypeId
   * @param {number} [amount=1]
   * @returns {{ ok: boolean, error?: string }}
   */
  function giveItemToPlayer(playerId, itemTypeId, amount = 1) {
    try {
      const player = getPlayerById(playerId);
      if (!player) return { ok: false, error: "Jogador offline." };
      const inventoryComp = player.getComponent(EntityComponentTypes.Inventory);
      const container = inventoryComp?.container;
      if (!container) return { ok: false, error: "Inventário indisponível." };

      const stack = new ItemStack(itemTypeId, Math.max(1, Math.floor(amount)));
      const leftover = container.addItem(stack);
      if (leftover && leftover.amount > 0) {
        return { ok: false, error: "Inventário cheio. Libere um slot e tente novamente." };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err?.message ?? err) };
    }
  }

  function getWorldDynamicProperty(key) {
    try {
      return world.getDynamicProperty(key);
    } catch {
      return undefined;
    }
  }

  function setWorldDynamicProperty(key, value) {
    world.setDynamicProperty(key, value);
  }

  function getWorldDynamicPropertyIds() {
    try {
      return world.getDynamicPropertyIds();
    } catch {
      return [];
    }
  }

  function getWorldDynamicPropertyBytes() {
    try {
      return world.getDynamicPropertyTotalByteCount();
    } catch {
      return 0;
    }
  }

  return Object.freeze({
    onWorldLoad,
    onItemUse,
    onPlayerSpawn,
    onPlayerLeave,
    scheduleNextTick,
    runTimeout,
    runInterval,
    clearRun,
    getCurrentTick,
    getAllPlayers,
    getPlayerById,
    getDimension,
    serializePlayer,
    runDimensionCommand,
    isChunkLoaded,
    getDimensionHeightRange,
    spawnParticleForPlayer,
    setActionBar,
    sendMessage,
    playSound,
    isPlayerOperator,
    hasPlayerTag,
    giveItemToPlayer,
    getWorldDynamicProperty,
    setWorldDynamicProperty,
    getWorldDynamicPropertyIds,
    getWorldDynamicPropertyBytes
  });
}

/**
 * Adapts a `minecraftAdapter` into the minimal scheduler interface required by `topicBus`.
 * @param {ReturnType<createMinecraftAdapter>} adapter
 */
export function createSchedulerFromAdapter(adapter) {
  return {
    scheduleNextTick: (cb) => adapter.scheduleNextTick(cb)
  };
}
