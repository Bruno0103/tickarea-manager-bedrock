/**
 * @fileoverview Authorization service evaluating Operator, tag, and dynamic admin roles.
 * @module services/authService
 *
 * Defense in depth:
 * - Admin privileges are granted if ANY of the following holds:
 *   1. `minecraftAdapter.isPlayerOperator(player)` (`PlayerPermissionLevel.Operator`)
 *   2. `minecraftAdapter.hasPlayerTag(player, ADMIN_TAG)` (`"tickmap_admin"`)
 *   3. `player.name.toLowerCase()` is listed in `store.getAdminNames()`
 * - Also handles cheat-free granting of `tickmap:admin_controller` via inventory API.
 */

import { ADMIN_TAG, ITEM_IDS, TOPICS } from "../core/config.js";

/**
 * Creates the authorization service.
 * @param {Object} deps
 * @param {ReturnType<import("../core/topicBus.js").createTopicBus>} deps.topicBus
 * @param {ReturnType<import("../core/globalStore.js").createGlobalStore>} deps.store
 * @param {Object} deps.minecraftAdapter
 */
export function createAuthService({ topicBus, store, minecraftAdapter }) {
  /**
   * Checks whether a live Player object has admin privileges.
   * @param {Object | undefined} player
   * @returns {boolean}
   */
  function isAdmin(player) {
    if (!player) return false;
    if (minecraftAdapter.isPlayerOperator(player)) return true;
    if (minecraftAdapter.hasPlayerTag(player, ADMIN_TAG)) return true;
    const name = String(player.name ?? "").trim().toLowerCase();
    if (!name) return false;
    return store.getAdminNames().includes(name);
  }

  /**
   * Checks admin status using a player ID resolved live from the adapter.
   * @param {string} playerId
   * @returns {boolean}
   */
  function isAdminById(playerId) {
    const player = minecraftAdapter.getPlayerById(playerId);
    return isAdmin(player);
  }

  const unsubs = [
    topicBus.subscribe(
      TOPICS.ADMIN_ITEM_GRANT_REQUESTED,
      (payload) => {
        const playerId = payload?.playerId;
        const player = minecraftAdapter.getPlayerById(playerId);
        if (!player) return;

        if (!isAdmin(player)) {
          topicBus.publish(
            TOPICS.UI_FEEDBACK,
            {
              playerId,
              level: "error",
              message: "Acesso negado: você precisa ser Operador ou ter a tag §etickmap_admin§c."
            },
            { source: "authService" }
          );
          return;
        }

        const result = minecraftAdapter.giveItemToPlayer(playerId, ITEM_IDS.adminController, 1);
        if (result.ok) {
          store.appendAudit(player.name, "admin.item_granted", ITEM_IDS.adminController);
          topicBus.publish(
            TOPICS.UI_FEEDBACK,
            {
              playerId,
              level: "success",
              message: "Você recebeu o §6Console Admin de Chunks§a!"
            },
            { source: "authService" }
          );
        } else {
          topicBus.publish(
            TOPICS.UI_FEEDBACK,
            {
              playerId,
              level: "error",
              message: `Não foi possível entregar o item: ${result.error}`
            },
            { source: "authService" }
          );
        }
      },
      "authService:admin.item.grant.requested"
    ),
    topicBus.subscribe(
      TOPICS.ADMIN_ROLE_UPDATE_REQUESTED,
      (payload) => {
        const actorId = payload?.actorId;
        const actor = minecraftAdapter.getPlayerById(actorId);
        if (!actor || !isAdmin(actor)) {
          if (actorId) {
            topicBus.publish(
              TOPICS.UI_FEEDBACK,
              { playerId: actorId, level: "error", message: "Permissão administrativa necessária." },
              { source: "authService" }
            );
          }
          return;
        }

        const targetName = String(payload?.targetName ?? "").trim();
        const op = payload?.operation;
        if (!targetName) {
          topicBus.publish(
            TOPICS.UI_FEEDBACK,
            { playerId: actorId, level: "error", message: "Informe o nome do jogador." },
            { source: "authService" }
          );
          return;
        }

        if (op === "add") {
          const added = store.addAdminName(targetName, actor.name);
          topicBus.publish(
            TOPICS.UI_FEEDBACK,
            {
              playerId: actorId,
              level: added ? "success" : "info",
              message: added
                ? `§e${targetName}§a adicionado como Admin do TickArea Manager.`
                : `§e${targetName}§7 já está na lista de Admins.`
            },
            { source: "authService" }
          );
        } else if (op === "remove") {
          const removed = store.removeAdminName(targetName, actor.name);
          topicBus.publish(
            TOPICS.UI_FEEDBACK,
            {
              playerId: actorId,
              level: removed ? "success" : "info",
              message: removed
                ? `§e${targetName}§a removido da lista de Admins.`
                : `§e${targetName}§7 não foi encontrado na lista de Admins.`
            },
            { source: "authService" }
          );
        }
      },
      "authService:admin.role.update.requested"
    )
  ];

  function dispose() {
    for (const u of unsubs) u();
  }

  return Object.freeze({
    isAdmin,
    isAdminById,
    dispose
  });
}
