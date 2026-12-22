/**
 * @fileoverview Item interaction trigger service routing controller items to TopicBus.
 * @module services/itemControllerService
 *
 * Guarantees:
 * - `O(1)` fast-path exit for unrelated items.
 * - Per-player 8-tick debounce preventing double-triggered forms on mobile touchscreens.
 * - Cleans player debounce entries on `player.left` (zero memory leaks).
 */

import { ITEM_IDS, TOPICS } from "../core/config.js";

const DEBOUNCE_TICKS = 8;

/**
 * Creates the item controller service.
 * @param {Object} deps
 * @param {ReturnType<import("../core/topicBus.js").createTopicBus>} deps.topicBus
 * @param {Object} deps.minecraftAdapter
 */
export function createItemControllerService({ topicBus, minecraftAdapter }) {
  /** @type {Map<string, number>} */
  const lastUseTick = new Map();

  const itemUnsub = minecraftAdapter.onItemUse((ev) => {
    const typeId = ev.itemTypeId;
    if (typeId !== ITEM_IDS.controller && typeId !== ITEM_IDS.adminController) return;

    const currentTick = minecraftAdapter.getCurrentTick();
    const prevTick = lastUseTick.get(ev.playerId) ?? -999;
    if (currentTick - prevTick < DEBOUNCE_TICKS) return;
    lastUseTick.set(ev.playerId, currentTick);

    const payload = {
      playerId: ev.playerId,
      playerName: ev.playerName,
      dimensionId: ev.dimensionId,
      location: ev.location
    };

    if (typeId === ITEM_IDS.adminController) {
      topicBus.publish(TOPICS.ITEM_ADMIN_CONTROLLER_USED, payload, {
        source: "itemControllerService"
      });
    } else {
      topicBus.publish(TOPICS.ITEM_CONTROLLER_USED, payload, {
        source: "itemControllerService"
      });
    }
  });

  const leaveUnsub = topicBus.subscribe(
    TOPICS.PLAYER_LEFT,
    (payload) => {
      if (payload?.playerId) {
        lastUseTick.delete(payload.playerId);
      }
    },
    "itemControllerService:player.left"
  );

  function dispose() {
    if (typeof itemUnsub === "function") itemUnsub();
    leaveUnsub();
    lastUseTick.clear();
  }

  return Object.freeze({
    dispose
  });
}
