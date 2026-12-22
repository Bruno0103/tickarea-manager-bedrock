/**
 * @fileoverview Ultra-lightweight TPS estimator and resource budget formatter.
 * @module services/healthMonitor
 *
 * Samples once every `100` ticks (5 seconds nominal) using `Date.now()` delta with zero heavy
 * heap allocations, tuned specifically for low-RAM ARM devices (Samsung Galaxy A03s).
 */

import { TOPICS } from "../core/config.js";

const SAMPLE_INTERVAL_TICKS = 100;
const EXPECTED_INTERVAL_MS = SAMPLE_INTERVAL_TICKS * 50; // 5000ms at 20 TPS
const EMA_ALPHA = 0.3;

/**
 * Formats a compact visual resource budget bar using uniform Unicode blocks.
 * @param {number} used
 * @param {number} max
 * @param {number} [width=10]
 * @returns {string}
 */
export function formatBudgetBar(used, max, width = 10) {
  const safeMax = Math.max(1, Number(max) || 1);
  const ratio = Math.max(0, Math.min(1, Number(used) / safeMax));
  const filled = Math.round(ratio * width);
  const color = ratio >= 0.9 ? "§c" : ratio >= 0.7 ? "§e" : "§a";
  return `${color}${"█".repeat(filled)}§8${"█".repeat(Math.max(0, width - filled))}§r`;
}

/**
 * Computes a short Portuguese health badge combining TPS and chunk saturation.
 * @param {number} tps
 * @param {number} usedChunks
 * @param {number} maxChunks
 * @returns {string}
 */
export function getHealthBadge(tps, usedChunks, maxChunks) {
  const ratio = usedChunks / Math.max(1, maxChunks);
  if (tps < 14 || ratio >= 0.95) return "§cCrítico";
  if (tps < 17.5 || ratio >= 0.75) return "§eAtenção";
  return "§aEstável";
}

/**
 * Creates the health monitoring service.
 * @param {Object} deps
 * @param {ReturnType<import("../core/topicBus.js").createTopicBus>} deps.topicBus
 * @param {ReturnType<import("../core/globalStore.js").createGlobalStore>} deps.store
 * @param {Object} deps.minecraftAdapter
 */
export function createHealthMonitor({ topicBus, store, minecraftAdapter }) {
  let intervalRunId = undefined;
  let lastTimestamp = 0;
  let emaTps = 20;
  let emaTickMs = 50;
  let sampleCount = 0;

  function sampleNow() {
    const now = Date.now();
    if (lastTimestamp <= 0) {
      lastTimestamp = now;
      return;
    }
    const elapsedMs = Math.max(1, now - lastTimestamp);
    lastTimestamp = now;

    const rawTps = Math.max(0, Math.min(20, (EXPECTED_INTERVAL_MS / elapsedMs) * 20));
    const rawTickMs = Math.max(1, elapsedMs / SAMPLE_INTERVAL_TICKS);

    if (sampleCount === 0) {
      emaTps = rawTps;
      emaTickMs = rawTickMs;
    } else {
      emaTps = emaTps * (1 - EMA_ALPHA) + rawTps * EMA_ALPHA;
      emaTickMs = emaTickMs * (1 - EMA_ALPHA) + rawTickMs * EMA_ALPHA;
    }
    sampleCount++;

    const metrics = {
      estimatedTps: Number(emaTps.toFixed(1)),
      tickMsAvg: Number(emaTickMs.toFixed(1)),
      sampleCount,
      updatedAt: now
    };
    store.setHealthMetrics(metrics);
    topicBus.publish(TOPICS.HEALTH_METRICS_UPDATED, metrics, { source: "healthMonitor" });
  }

  function start() {
    if (intervalRunId !== undefined) return;
    lastTimestamp = Date.now();
    intervalRunId = minecraftAdapter.runInterval(sampleNow, SAMPLE_INTERVAL_TICKS);
  }

  const unsubs = [
    topicBus.subscribe(
      TOPICS.SYSTEM_LOADED,
      () => start(),
      "healthMonitor:system.loaded"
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
    start,
    sampleNow,
    dispose
  });
}
