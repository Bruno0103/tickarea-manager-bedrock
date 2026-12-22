/**
 * @fileoverview Deterministic mock Minecraft adapter for unit and integration testing.
 */
export function createMockMinecraftAdapter() {
  let currentTick = 0;
  let nextRunId = 1;

  const players = new Map();
  const dynamicProps = new Map();
  const commands = [];
  const particles = [];
  const actionBars = [];
  const messages = [];
  const sounds = [];
  const scheduledNextTicks = [];
  const timeouts = new Map();
  const intervals = new Map();
  const loadedChunks = new Set();
  const inventoryItems = new Map();

  let commandHandler = () => ({ ok: true, successCount: 1 });
  let itemUseListener = null;

  function addPlayer({
    id,
    name,
    dimensionId = "minecraft:overworld",
    location = { x: 8, y: 64, z: 8 },
    isOperator = false,
    tags = []
  }) {
    const player = {
      id,
      name,
      isValid: true,
      dimension: { id: dimensionId },
      location: { ...location },
      isOperator,
      tags: new Set(tags)
    };
    players.set(id, player);
    inventoryItems.set(id, []);
    return player;
  }

  function removePlayer(id) {
    players.delete(id);
  }

  function setCommandHandler(fn) {
    commandHandler = fn;
  }

  function markChunkLoaded(dimensionId, cx, cz, loaded = true) {
    const key = `${dimensionId}:${cx}:${cz}`;
    if (loaded) loadedChunks.add(key);
    else loadedChunks.delete(key);
  }

  function triggerItemUse(playerId, itemTypeId) {
    const p = players.get(playerId);
    if (!p || !itemUseListener) return;
    itemUseListener({
      playerId: p.id,
      playerName: p.name,
      itemTypeId,
      dimensionId: p.dimension.id,
      location: { ...p.location }
    });
  }

  function flushNextTicks(maxRounds = 10) {
    let rounds = 0;
    while (scheduledNextTicks.length > 0 && rounds < maxRounds) {
      const batch = scheduledNextTicks.splice(0, scheduledNextTicks.length);
      for (const cb of batch) cb();
      rounds++;
    }
  }

  function advanceTicks(count = 1) {
    for (let i = 0; i < count; i++) {
      currentTick++;
      // Next-tick queue
      if (scheduledNextTicks.length > 0) {
        const batch = scheduledNextTicks.splice(0, scheduledNextTicks.length);
        for (const cb of batch) cb();
      }
      // Timeouts
      for (const [id, entry] of Array.from(timeouts.entries())) {
        if (currentTick >= entry.dueTick) {
          timeouts.delete(id);
          entry.cb();
        }
      }
      // Intervals
      for (const [, entry] of Array.from(intervals.entries())) {
        if (currentTick >= entry.nextTick) {
          entry.nextTick = currentTick + entry.period;
          entry.cb();
        }
      }
    }
  }

  const adapter = {
    // Lifecycle hooks (no-op in mock unless triggered directly)
    onWorldLoad: () => () => {},
    onItemUse: (fn) => {
      itemUseListener = fn;
      return () => {
        itemUseListener = null;
      };
    },
    onPlayerSpawn: () => () => {},
    onPlayerLeave: () => () => {},

    // Scheduling
    scheduleNextTick: (cb) => {
      scheduledNextTicks.push(cb);
      return scheduledNextTicks.length;
    },
    runTimeout: (cb, delayTicks) => {
      const id = nextRunId++;
      timeouts.set(id, { cb, dueTick: currentTick + Math.max(0, Math.floor(delayTicks)) });
      return id;
    },
    runInterval: (cb, period) => {
      const id = nextRunId++;
      const safe = Math.max(1, Math.floor(period));
      intervals.set(id, { cb, period: safe, nextTick: currentTick + safe });
      return id;
    },
    clearRun: (id) => {
      timeouts.delete(id);
      intervals.delete(id);
    },
    getCurrentTick: () => currentTick,

    // World & players
    getAllPlayers: () => Array.from(players.values()),
    getPlayerById: (id) => players.get(id),
    getDimension: (id) => ({ id }),
    serializePlayer: (p) => ({
      id: p.id,
      name: p.name,
      dimensionId: p.dimension.id,
      location: { ...p.location },
      isOperator: p.isOperator
    }),
    runDimensionCommand: (dimensionId, commandString) => {
      const clean = String(commandString).replace(/^\/+/, "");
      commands.push({ dimensionId, command: clean, tick: currentTick });
      return commandHandler(dimensionId, clean);
    },
    isChunkLoaded: (dimensionId, x, z) => {
      const cx = Math.floor(x / 16);
      const cz = Math.floor(z / 16);
      return loadedChunks.has(`${dimensionId}:${cx}:${cz}`);
    },
    getDimensionHeightRange: () => ({ min: -64, max: 320 }),

    // Visuals & audio
    spawnParticleForPlayer: (playerId, effectId, location, colorRgb) => {
      if (!players.has(playerId)) return false;
      particles.push({ playerId, effectId, location: { ...location }, colorRgb, tick: currentTick });
      return true;
    },
    setActionBar: (playerId, text) => {
      actionBars.push({ playerId, text, tick: currentTick });
      return true;
    },
    sendMessage: (playerId, text) => {
      messages.push({ playerId, text, tick: currentTick });
      return true;
    },
    playSound: (playerId, soundId) => {
      sounds.push({ playerId, soundId, tick: currentTick });
      return true;
    },

    // Auth & items
    isPlayerOperator: (player) => Boolean(player?.isOperator),
    hasPlayerTag: (player, tag) => Boolean(player?.tags?.has(tag)),
    giveItemToPlayer: (playerId, itemTypeId, amount = 1) => {
      if (!players.has(playerId)) return { ok: false, error: "offline" };
      const inv = inventoryItems.get(playerId) ?? [];
      inv.push({ itemTypeId, amount });
      inventoryItems.set(playerId, inv);
      return { ok: true };
    },

    // Dynamic properties
    getWorldDynamicProperty: (key) => dynamicProps.get(key),
    setWorldDynamicProperty: (key, value) => {
      if (value === undefined) dynamicProps.delete(key);
      else dynamicProps.set(key, value);
    },
    getWorldDynamicPropertyIds: () => Array.from(dynamicProps.keys()),
    getWorldDynamicPropertyBytes: () => {
      let total = 0;
      for (const [k, v] of dynamicProps.entries()) {
        total += k.length + String(v).length;
      }
      return total;
    }
  };

  return {
    adapter,
    scheduler: { scheduleNextTick: adapter.scheduleNextTick },
    addPlayer,
    removePlayer,
    setCommandHandler,
    markChunkLoaded,
    triggerItemUse,
    flushNextTicks,
    advanceTicks,
    commands,
    particles,
    actionBars,
    messages,
    sounds,
    dynamicProps,
    inventoryItems,
    activeIntervalCount: () => intervals.size,
    activeTimeoutCount: () => timeouts.size
  };
}
