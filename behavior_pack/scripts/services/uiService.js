/**
 * @fileoverview Interactive Player & Admin UI service driven purely by `uiAdapter` and TopicBus.
 * @module services/uiService
 *
 * Design guarantees:
 * - Zero direct imports of `@minecraft/server` or `@minecraft/server-ui`.
 * - Every mutating action publishes an asynchronous command topic on `topicBus` rather than
 *   directly executing `/tickingarea` or writing raw state.
 * - Defense in depth: Admin Dashboard and admin actions verify `authService.isAdmin(player)`
 *   before rendering AND domain services verify again on execution.
 */

import {
  AREA_CATEGORIES,
  DIMENSION_LABELS,
  ECONOMY_MODES,
  MAP_ZOOM_SIZES,
  PARTICLE_PROFILES,
  TOPICS
} from "../core/config.js";
import {
  blockToChunk,
  chunkBoundsToBlockBounds,
  rectFromCenterAndSize,
  rectFromTwoBlockPoints,
  validateDisplayName
} from "../core/chunkMath.js";
import { renderChunkMap } from "./mapRenderer.js";
import { formatBudgetBar, getHealthBadge } from "./healthMonitor.js";

const PAN_STEP_CHUNKS = 3;

const SIZE_PRESETS = [
  { label: "1x1 chunk (16x16 blocos — super leve)", width: 1, depth: 1 },
  { label: "2x2 chunks (32x32 blocos — farm média)", width: 2, depth: 2 },
  { label: "3x3 chunks (48x48 blocos — farm/base)", width: 3, depth: 3 },
  { label: "Usar Âncora A → B (2 pontos)", width: 0, depth: 0 },
  { label: "Personalizado (Largura x Profundidade)", width: -1, depth: -1 }
];

function formatCategoryLabel(categoryId) {
  return AREA_CATEGORIES.find((c) => c.id === categoryId)?.label ?? categoryId;
}

function formatCategoryShort(categoryId) {
  return AREA_CATEGORIES.find((c) => c.id === categoryId)?.short ?? categoryId;
}

function formatEconomyLabel(modeId) {
  return ECONOMY_MODES.find((m) => m.id === modeId)?.label ?? modeId;
}

function formatPauseReason(reason) {
  if (reason === "admin") return "Admin";
  if (reason === "economy") return "Economia";
  return "Manual";
}

function formatAreaLine(area) {
  const statusIcon = area.status === "active" ? "§a●" : "§7○";
  const dim = DIMENSION_LABELS[area.dimensionId] ?? area.dimensionId;
  const preload = area.preload ? " §b[P]" : "";
  return `${statusIcon} §f${area.displayName}${preload}\n§7${dim} | ${area.bounds.width}x${area.bounds.depth} (${area.bounds.chunkCount}c) | ${formatCategoryShort(area.category)}`;
}

/**
 * Creates the interactive UI service.
 * @param {Object} deps
 * @param {ReturnType<import("../core/topicBus.js").createTopicBus>} deps.topicBus
 * @param {ReturnType<import("../core/globalStore.js").createGlobalStore>} deps.store
 * @param {Object} deps.minecraftAdapter
 * @param {Object} deps.uiAdapter
 * @param {ReturnType<import("./authService.js").createAuthService>} deps.authService
 * @param {ReturnType<import("./persistenceService.js").createPersistenceService>} [deps.persistenceService]
 */
export function createUiService({
  topicBus,
  store,
  minecraftAdapter,
  uiAdapter,
  authService,
  persistenceService
}) {
  /** @type {Set<string>} */
  const openForms = new Set();

  function getOrInitViewport(player) {
    const dimId = player.dimension.id;
    const pCx = blockToChunk(player.location.x);
    const pCz = blockToChunk(player.location.z);
    const existing = store.getViewport(player.id);
    if (existing && existing.dimensionId === dimId) {
      return existing;
    }
    const next = { dimensionId: dimId, centerCx: pCx, centerCz: pCz, zoom: 9 };
    store.setViewport(player.id, next);
    return next;
  }

  function deliverFeedback({ playerId, level, message }) {
    const prefix =
      level === "error"
        ? "§c[Radar] §c"
        : level === "success"
          ? "§a[Radar] §a"
          : "§b[Radar] §7";
    minecraftAdapter.sendMessage(playerId, `${prefix}${message}`);
    const sound = level === "error" ? "note.bass" : "note.pling";
    minecraftAdapter.playSound(playerId, sound, { volume: 0.45, pitch: level === "error" ? 0.7 : 1.3 });
  }

  /**
   * Guards against overlapping form opens on mobile double-taps.
   */
  async function withFormGuard(playerId, fn) {
    if (openForms.has(playerId)) return;
    openForms.add(playerId);
    try {
      await fn();
    } catch (err) {
      console.warn(`[TickArea:UI] Erro ao exibir interface: ${err}`);
    } finally {
      openForms.delete(playerId);
    }
  }

  // --- Player Screens ---

  async function showMapScreen(player, options = {}) {
    const adminMode = Boolean(options.adminMode) && authService.isAdmin(player);
    const vp = getOrInitViewport(player);
    const pCx = blockToChunk(player.location.x);
    const pCz = blockToChunk(player.location.z);
    const snapshot = store.getSnapshot();
    const preview = store.getPreview(player.id);
    const anchor = store.getPointAnchor(player.id);
    const isAdmin = authService.isAdmin(player);

    const body = renderChunkMap({
      dimensionId: vp.dimensionId,
      centerCx: vp.centerCx,
      centerCz: vp.centerCz,
      zoom: vp.zoom,
      playerId: player.id,
      playerCx: pCx,
      playerCz: pCz,
      areas: snapshot.areas,
      preview,
      adminMode,
      stats: snapshot.stats,
      limits: snapshot.limits,
      isChunkLoadedFn: (dim, x, z) => minecraftAdapter.isChunkLoaded(dim, x, z)
    });

    const buttons = [];

    if (preview && preview.mode === "create") {
      if (preview.isValid) {
        buttons.push({ id: "confirm_preview", text: `§a✔ Confirmar "${preview.displayName}"` });
      }
      buttons.push({ id: "cancel_preview", text: "§c✖ Cancelar Prévia" });
    } else if (preview) {
      buttons.push({ id: "cancel_preview", text: "§e✖ Encerrar Inspeção" });
    }

    buttons.push({ id: "new_preview", text: "§e+ Marcar Nova Área (Prévia)" });
    buttons.push({
      id: "set_anchor",
      text: anchor
        ? `§bPonto A ativo (${anchor.cx}, ${anchor.cz}) — Fechar A→B`
        : "§bDefinir Ponto A (Aqui)"
    });
    if (anchor) {
      buttons.push({ id: "clear_anchor", text: "§7Limpar Ponto A" });
    }

    buttons.push({ id: "pan_n", text: "↑ Norte (-Z)" });
    buttons.push({ id: "pan_s", text: "↓ Sul (+Z)" });
    buttons.push({ id: "pan_w", text: "← Oeste (-X)" });
    buttons.push({ id: "pan_e", text: "→ Leste (+X)" });
    buttons.push({ id: "center_me", text: "◎ Centralizar em Mim" });
    buttons.push({ id: "cycle_zoom", text: `Zoom: ${vp.zoom}x${vp.zoom}` });
    buttons.push({ id: "my_areas", text: "§aMinhas Áreas" });
    buttons.push({ id: "help", text: "§7Ajuda / Guia AFK" });

    if (adminMode) {
      buttons.push({ id: "back_admin", text: "§6← Voltar ao Console Admin" });
    } else if (isAdmin) {
      buttons.push({ id: "open_admin", text: "§6★ Console Admin" });
      buttons.push({ id: "grant_admin_item", text: "§6+ Obter Item Admin" });
    }

    const title = adminMode ? "§6Mapa Global (Admin)" : "§aRadar de Chunks";
    const res = await uiAdapter.showActionForm(player, { title, body, buttons });
    if (res.canceled) return;

    switch (res.buttonId) {
      case "confirm_preview":
        topicBus.publish(
          TOPICS.AREA_CREATE_REQUESTED,
          {
            ownerId: player.id,
            ownerName: player.name,
            dimensionId: preview.dimensionId,
            bounds: preview.bounds,
            displayName: preview.displayName,
            category: preview.category,
            preload: preview.preload
          },
          { source: "uiService" }
        );
        return;

      case "cancel_preview":
        topicBus.publish(
          TOPICS.PREVIEW_CANCEL_REQUESTED,
          { playerId: player.id },
          { source: "uiService" }
        );
        return;

      case "new_preview":
        await showCreatePreviewModal(player, { centerCx: vp.centerCx, centerCz: vp.centerCz, adminMode });
        return;

      case "set_anchor":
        if (!anchor || anchor.dimensionId !== player.dimension.id) {
          const newAnchor = {
            dimensionId: player.dimension.id,
            x: Math.floor(player.location.x),
            y: Math.floor(player.location.y),
            z: Math.floor(player.location.z),
            cx: pCx,
            cz: pCz,
            createdAt: Date.now()
          };
          store.setPointAnchor(player.id, newAnchor);
          deliverFeedback({
            playerId: player.id,
            level: "info",
            message: `Ponto A definido no chunk §b(${pCx}, ${pCz})§7. Caminhe até o outro canto e abra o Radar novamente!`
          });
          return;
        }
        await showCreatePreviewModal(player, {
          centerCx: pCx,
          centerCz: pCz,
          fromAnchor: anchor,
          adminMode
        });
        return;

      case "clear_anchor":
        store.clearPointAnchor(player.id);
        await showMapScreen(player, { adminMode });
        return;

      case "pan_n":
        store.setViewport(player.id, { ...vp, centerCz: vp.centerCz - PAN_STEP_CHUNKS });
        await showMapScreen(player, { adminMode });
        return;
      case "pan_s":
        store.setViewport(player.id, { ...vp, centerCz: vp.centerCz + PAN_STEP_CHUNKS });
        await showMapScreen(player, { adminMode });
        return;
      case "pan_w":
        store.setViewport(player.id, { ...vp, centerCx: vp.centerCx - PAN_STEP_CHUNKS });
        await showMapScreen(player, { adminMode });
        return;
      case "pan_e":
        store.setViewport(player.id, { ...vp, centerCx: vp.centerCx + PAN_STEP_CHUNKS });
        await showMapScreen(player, { adminMode });
        return;
      case "center_me":
        store.setViewport(player.id, { ...vp, centerCx: pCx, centerCz: pCz });
        await showMapScreen(player, { adminMode });
        return;
      case "cycle_zoom": {
        const curIdx = MAP_ZOOM_SIZES.indexOf(vp.zoom);
        const nextZoom = MAP_ZOOM_SIZES[(curIdx + 1) % MAP_ZOOM_SIZES.length];
        store.setViewport(player.id, { ...vp, zoom: nextZoom });
        await showMapScreen(player, { adminMode });
        return;
      }
      case "my_areas":
        await showMyAreasScreen(player);
        return;
      case "help":
        await showHelpScreen(player);
        return;
      case "open_admin":
      case "back_admin":
        await showAdminDashboard(player);
        return;
      case "grant_admin_item":
        topicBus.publish(
          TOPICS.ADMIN_ITEM_GRANT_REQUESTED,
          { playerId: player.id },
          { source: "uiService" }
        );
        return;
      default:
        return;
    }
  }

  async function showCreatePreviewModal(player, opts = {}) {
    const isAdmin = authService.isAdmin(player);
    const limits = store.getLimits();
    const anchor = opts.fromAnchor ?? store.getPointAnchor(player.id);
    const defaultSizeIdx = anchor && anchor.dimensionId === player.dimension.id ? 3 : 0;
    const categoryLabels = AREA_CATEGORIES.map((c) => c.label);

    const fields = [
      { type: "header", text: "Nova Área / Prévia com Partículas" },
      {
        type: "label",
        text: `§7Sua cota: até §f${limits.maxAreasPerPlayer} áreas §7/ §f${limits.maxChunksPerPlayer} chunks §7(máx §f${limits.maxChunksPerArea}c §7por área).`
      },
      {
        key: "displayName",
        type: "textField",
        label: "Nome da área",
        placeholder: "Ex: Farm de Cana",
        defaultValue: "Farm 1",
        tooltip: "Nome amigável (1 a 32 caracteres). O comando usa um ID seguro automático."
      },
      {
        key: "categoryIdx",
        type: "dropdown",
        label: "Categoria",
        items: categoryLabels,
        defaultValueIndex: 0
      },
      {
        key: "sizeIdx",
        type: "dropdown",
        label: "Tamanho da seleção",
        items: SIZE_PRESETS.map((s) => s.label),
        defaultValueIndex: defaultSizeIdx
      },
      {
        key: "customW",
        type: "slider",
        label: "Largura X (chunks — se Personalizado)",
        min: 1,
        max: Math.min(10, isAdmin ? 10 : limits.maxChunksPerArea),
        valueStep: 1,
        defaultValue: 2
      },
      {
        key: "customD",
        type: "slider",
        label: "Profundidade Z (chunks — se Personalizado)",
        min: 1,
        max: Math.min(10, isAdmin ? 10 : limits.maxChunksPerArea),
        valueStep: 1,
        defaultValue: 2
      }
    ];

    if (isAdmin || limits.allowPreloadForPlayers) {
      fields.push({
        key: "preload",
        type: "toggle",
        label: "Preload no boot do servidor",
        defaultValue: false,
        tooltip: "Carrega antes de outros chunks ao ligar o servidor. Use com moderação no A03s!"
      });
    }

    const res = await uiAdapter.showModalForm(player, {
      title: "§eMarcar Ticking Area",
      submitButton: "Visualizar Prévia",
      fields
    });
    if (res.canceled) return;

    const v = res.values;
    const nameCheck = validateDisplayName(v.displayName);
    if (!nameCheck.valid) {
      deliverFeedback({ playerId: player.id, level: "error", message: nameCheck.error });
      return;
    }

    const pDim = player.dimension.id;
    const pCx = blockToChunk(player.location.x);
    const pCz = blockToChunk(player.location.z);
    const sizeIdx = Number(v.sizeIdx ?? 0);
    const preset = SIZE_PRESETS[sizeIdx] ?? SIZE_PRESETS[0];

    let bounds;
    if (preset.width === 0) {
      if (!anchor || anchor.dimensionId !== pDim) {
        deliverFeedback({
          playerId: player.id,
          level: "error",
          message: "Defina o Ponto A nesta mesma dimensão antes de usar A → B."
        });
        return;
      }
      bounds = rectFromTwoBlockPoints(anchor, player.location);
      store.clearPointAnchor(player.id);
    } else if (preset.width === -1) {
      bounds = rectFromCenterAndSize(pCx, pCz, Number(v.customW ?? 2), Number(v.customD ?? 2));
    } else {
      bounds = rectFromCenterAndSize(pCx, pCz, preset.width, preset.depth);
    }

    const category = AREA_CATEGORIES[Number(v.categoryIdx ?? 0)]?.id ?? "farm";
    const preload = Boolean(v.preload ?? false);

    const validation = store.validateCandidateArea({
      ownerId: player.id,
      dimensionId: pDim,
      bounds,
      preload,
      isAdmin
    });

    topicBus.publish(
      TOPICS.PREVIEW_START_REQUESTED,
      {
        playerId: player.id,
        dimensionId: pDim,
        bounds,
        displayName: nameCheck.value,
        category,
        preload,
        isValid: validation.valid
      },
      { source: "uiService" }
    );

    if (validation.valid) {
      const warnSuffix =
        validation.warnings.length > 0 ? ` §e(${validation.warnings.join(" ")})` : "";
      deliverFeedback({
        playerId: player.id,
        level: "info",
        message: `Prévia ativa para §e"${nameCheck.value}"§7 (${bounds.width}x${bounds.depth} = ${bounds.chunkCount}c). Confira as partículas e confirme no Radar!${warnSuffix}`
      });
    } else {
      deliverFeedback({
        playerId: player.id,
        level: "error",
        message: `Prévia com bloqueio: ${validation.errors.join(" ")}`
      });
    }
  }

  async function showMyAreasScreen(player) {
    const mine = store.listAreas({ ownerId: player.id });
    const limits = store.getLimits();
    const myActiveChunks = mine
      .filter((a) => a.status === "active")
      .reduce((acc, a) => acc + a.bounds.chunkCount, 0);

    const body =
      mine.length === 0
        ? "§7Você ainda não possui áreas registradas.\nUse §e+ Marcar Nova Área§7 no Radar para começar!"
        : `§7Áreas: §f${mine.length} §7| Chunks ativos: §f${myActiveChunks}/${limits.maxChunksPerPlayer}`;

    const buttons = mine.map((area) => ({ id: area.id, text: formatAreaLine(area) }));
    buttons.push({ id: "__back", text: "§7← Voltar ao Radar" });

    const res = await uiAdapter.showActionForm(player, {
      title: "§aMinhas Áreas",
      body,
      buttons
    });
    if (res.canceled) return;
    if (res.buttonId === "__back") {
      await showMapScreen(player);
      return;
    }
    await showAreaDetailScreen(player, res.buttonId, { fromAdmin: false });
  }

  async function showAreaDetailScreen(player, areaId, { fromAdmin = false } = {}) {
    const area = store.getArea(areaId);
    if (!area) {
      deliverFeedback({ playerId: player.id, level: "error", message: "Área não encontrada." });
      return;
    }
    const isAdmin = authService.isAdmin(player);
    const isOwner = area.ownerId === player.id;
    if (!isOwner && !isAdmin) {
      deliverFeedback({ playerId: player.id, level: "error", message: "Sem permissão." });
      return;
    }

    const limits = store.getLimits();
    const blocks = chunkBoundsToBlockBounds(
      area.bounds.minCx,
      area.bounds.minCz,
      area.bounds.maxCx,
      area.bounds.maxCz
    );
    const dim = DIMENSION_LABELS[area.dimensionId] ?? area.dimensionId;
    const statusText =
      area.status === "active"
        ? "§aAtiva"
        : `§7Pausada (${formatPauseReason(area.pauseReason)})`;

    const body = [
      `§l§f${area.displayName}§r`,
      `§7Dono: §f${area.ownerName}`,
      `§7Status: ${statusText}`,
      `§7ID /tickingarea: §f${area.commandName}`,
      `§7Dimensão: §f${dim}`,
      `§7Categoria: §f${formatCategoryLabel(area.category)}`,
      `§7Chunks: §b${area.bounds.width}x${area.bounds.depth} (${area.bounds.chunkCount} chunks)`,
      `§7Blocos X: §f${blocks.minBlockX}..${blocks.maxBlockX} §7| Z: §f${blocks.minBlockZ}..${blocks.maxBlockZ}`,
      `§7Preload no boot: ${area.preload ? "§bSIM" : "§7NÃO"}`
    ].join("\n");

    const buttons = [
      { id: "inspect", text: "§eVisualizar Partículas (20s)" },
      {
        id: "toggle",
        text: area.status === "active" ? "§6Pausar (Liberar Chunks)" : "§aReativar Área"
      },
      { id: "rename", text: "§fRenomear" }
    ];

    if (isAdmin || limits.allowPreloadForPlayers) {
      buttons.push({
        id: "toggle_preload",
        text: area.preload ? "§7Desativar Preload" : "§bAtivar Preload"
      });
    }

    buttons.push({ id: "center_map", text: "§bMostrar no Mapa" });
    buttons.push({ id: "delete", text: "§cRemover Área" });
    buttons.push({ id: "back", text: "§7← Voltar" });

    const res = await uiAdapter.showActionForm(player, {
      title: fromAdmin ? "§6Detalhes da Área (Admin)" : "§aDetalhes da Área",
      body,
      buttons
    });
    if (res.canceled) return;

    switch (res.buttonId) {
      case "inspect":
        topicBus.publish(
          TOPICS.PREVIEW_INSPECT_REQUESTED,
          { playerId: player.id, areaId: area.id, isAdmin, durationSeconds: 20 },
          { source: "uiService" }
        );
        deliverFeedback({
          playerId: player.id,
          level: "info",
          message: `Inspecionando §e"${area.displayName}"§7 por 20s com partículas.`
        });
        return;

      case "toggle":
        topicBus.publish(
          TOPICS.AREA_TOGGLE_REQUESTED,
          { actorId: player.id, areaId: area.id },
          { source: "uiService" }
        );
        return;

      case "rename": {
        const modal = await uiAdapter.showModalForm(player, {
          title: "Renomear Área",
          submitButton: "Salvar Nome",
          fields: [
            {
              key: "displayName",
              type: "textField",
              label: "Novo nome",
              placeholder: "Ex: Farm de Ferro",
              defaultValue: area.displayName
            }
          ]
        });
        if (!modal.canceled) {
          topicBus.publish(
            TOPICS.AREA_RENAME_REQUESTED,
            { actorId: player.id, areaId: area.id, displayName: modal.values.displayName },
            { source: "uiService" }
          );
        }
        return;
      }

      case "toggle_preload":
        topicBus.publish(
          TOPICS.AREA_PRELOAD_REQUESTED,
          { actorId: player.id, areaId: area.id, preload: !area.preload },
          { source: "uiService" }
        );
        return;

      case "center_map": {
        const centerCx = Math.floor((area.bounds.minCx + area.bounds.maxCx) / 2);
        const centerCz = Math.floor((area.bounds.minCz + area.bounds.maxCz) / 2);
        store.setViewport(player.id, {
          dimensionId: area.dimensionId,
          centerCx,
          centerCz,
          zoom: 9
        });
        await showMapScreen(player, { adminMode: fromAdmin });
        return;
      }

      case "delete": {
        const confirm = await uiAdapter.showMessageForm(player, {
          title: "Confirmar Remoção",
          body: `Deseja remover permanentemente a área §e"${area.displayName}"§r (${area.bounds.chunkCount} chunks)?`,
          button1: "§cRemover",
          button2: "Cancelar"
        });
        if (confirm.confirmed) {
          topicBus.publish(
            TOPICS.AREA_REMOVE_REQUESTED,
            { actorId: player.id, areaId: area.id },
            { source: "uiService" }
          );
        }
        return;
      }

      case "back":
        if (fromAdmin) await showAdminAllAreasScreen(player);
        else await showMyAreasScreen(player);
        return;
      default:
        return;
    }
  }

  async function showHelpScreen(player) {
    const body = [
      "§l§bComo funciona o /tickingarea no Bedrock§r",
      "",
      "§a✓ FUNCIONA AFK (sem jogador perto):§r",
      "• Plantações (trigo, cana, bambu, cacto, melancia, abóbora, kelp, fungo)",
      "• Circuitos de redstone, funis, fornalhas, pistões e carrinhos",
      "• Crescimento de ametista, oxidação de cobre e estalactites",
      "• Mobs já existentes na área e sistemas de reset/armazenamento",
      "",
      "§c✖ NÃO gera spawns naturais sozinho:§r",
      "• Mob farms hostis e Iron Farms precisam de jogador próximo (24–128 blocos) na dimensão.",
      "• Exceção: portais do Nether ainda geram piglins zumbificados via random tick.",
      "",
      "§eDica para o servidor (A03s 4 GB):§r",
      "• Use áreas §f1x1§7 ou §f2x2§7 sempre que possível e pause farms que não estiver usando!"
    ].join("\n");

    const res = await uiAdapter.showActionForm(player, {
      title: "§bAjuda / Guia AFK",
      body,
      buttons: [{ id: "back", text: "← Voltar ao Radar" }]
    });
    if (!res.canceled) {
      await showMapScreen(player);
    }
  }

  // --- Admin Screens ---

  async function showAdminDashboard(player) {
    if (!authService.isAdmin(player)) {
      deliverFeedback({
        playerId: player.id,
        level: "error",
        message: "Acesso restrito a administradores (Operador ou tag tickmap_admin)."
      });
      return;
    }

    const snapshot = store.getSnapshot();
    const health = store.getHealthMetrics();
    const busMetrics = topicBus.getMetrics();
    const storageStats = persistenceService?.getStorageStats() ?? { shards: 0, lastSavedBytes: 0 };
    const badge = getHealthBadge(
      health.estimatedTps,
      snapshot.stats.activeChunksCount,
      snapshot.limits.maxGlobalChunks
    );
    const bar = formatBudgetBar(snapshot.stats.activeChunksCount, snapshot.limits.maxGlobalChunks, 10);

    const body = [
      `§l§6Console Admin — Galaxy A03s BDS§r`,
      `§7Saúde: ${badge} §7| TPS est.: §f${health.estimatedTps} §7(${health.tickMsAvg} ms/tick)`,
      `§7Chunks: ${bar} §f${snapshot.stats.activeChunksCount}/${snapshot.limits.maxGlobalChunks}`,
      `§7Áreas: §a${snapshot.stats.activeAreasCount} ativas §7/ §e${snapshot.stats.pausedAreasCount} pausadas §7(lim: ${snapshot.limits.maxGlobalAreas})`,
      `§7RAM est. extra: §f~${snapshot.stats.estimatedRamMb} MB`,
      `§7Economia: §b${formatEconomyLabel(snapshot.limits.economyMode)}`,
      `§7Partículas: §f${snapshot.limits.particleProfile} §7| Fila Pub/Sub: §f${busMetrics.queueDepth} §7(err: ${busMetrics.errors})`,
      `§7Storage: §f${storageStats.lastSavedBytes} bytes (${storageStats.shards} shard(s))`
    ].join("\n");

    const buttons = [
      { id: "global_map", text: "§bMapa Global (Admin)" },
      { id: "all_areas", text: `§fTodas as Áreas (${snapshot.stats.totalAreasCount})` },
      { id: "by_player", text: `§fUso por Jogador (${snapshot.stats.byPlayerSummary.length})` },
      { id: "config", text: "§eLimites, Economia & Partículas" },
      { id: "admins", text: "§dGerenciar Admins" },
      { id: "sync", text: "§bSincronizar Motor (/tickingarea)" },
      { id: "audit", text: `§7Log de Auditoria (${snapshot.auditLog.length})` },
      { id: "emergency", text: "§c⚠ Pausa de Emergência (Remover Todas)" },
      { id: "player_view", text: "§7Abrir Radar Comum" }
    ];

    const res = await uiAdapter.showActionForm(player, {
      title: "§6Console Admin de Chunks",
      body,
      buttons
    });
    if (res.canceled) return;

    switch (res.buttonId) {
      case "global_map":
        await showMapScreen(player, { adminMode: true });
        return;
      case "all_areas":
        await showAdminAllAreasScreen(player);
        return;
      case "by_player":
        await showAdminPlayersScreen(player);
        return;
      case "config":
        await showAdminConfigModal(player);
        return;
      case "admins":
        await showAdminRolesScreen(player);
        return;
      case "sync":
        topicBus.publish(
          TOPICS.ADMIN_SYNC_REQUESTED,
          { actorId: player.id },
          { source: "uiService" }
        );
        return;
      case "audit":
        await showAdminAuditScreen(player);
        return;
      case "emergency":
        await showEmergencyConfirmScreen(player);
        return;
      case "player_view":
        await showMapScreen(player, { adminMode: false });
        return;
      default:
        return;
    }
  }

  async function showAdminAllAreasScreen(player) {
    const areas = store.listAreas().sort((a, b) => {
      if (a.status !== b.status) return a.status === "active" ? -1 : 1;
      return b.bounds.chunkCount - a.bounds.chunkCount;
    });

    const body =
      areas.length === 0
        ? "§7Nenhuma área registrada no servidor."
        : `§7Clique em uma área para inspecionar, pausar, reativar ou remover.`;

    const buttons = areas.map((area) => ({
      id: area.id,
      text: `${area.status === "active" ? "§a●" : "§7○"} §f${area.displayName} §7(${area.ownerName})\n§7${DIMENSION_LABELS[area.dimensionId] ?? area.dimensionId} | ${area.bounds.chunkCount}c | ${area.commandName}`
    }));
    buttons.push({ id: "__back", text: "§7← Voltar ao Console Admin" });

    const res = await uiAdapter.showActionForm(player, {
      title: "§6Todas as Áreas",
      body,
      buttons
    });
    if (res.canceled) return;
    if (res.buttonId === "__back") {
      await showAdminDashboard(player);
      return;
    }
    await showAreaDetailScreen(player, res.buttonId, { fromAdmin: true });
  }

  async function showAdminPlayersScreen(player) {
    const summary = store.getSnapshot().stats.byPlayerSummary;
    const body =
      summary.length === 0
        ? "§7Nenhum jogador possui áreas registradas."
        : "§7Ranking ordenado por chunks ativos. Selecione para pausar todas as áreas de um jogador.";

    const buttons = summary.map((entry) => ({
      id: entry.ownerId,
      text: `§f${entry.ownerName}\n§a${entry.activeAreas} ativas §7(${entry.activeChunks}c) | §7${entry.pausedAreas} pausadas`
    }));
    buttons.push({ id: "__back", text: "§7← Voltar ao Console Admin" });

    const res = await uiAdapter.showActionForm(player, {
      title: "§6Uso por Jogador",
      body,
      buttons
    });
    if (res.canceled) return;
    if (res.buttonId === "__back") {
      await showAdminDashboard(player);
      return;
    }

    const chosen = summary.find((e) => e.ownerId === res.buttonId);
    if (!chosen) return;
    const confirm = await uiAdapter.showMessageForm(player, {
      title: `Pausar Áreas: ${chosen.ownerName}`,
      body: `Deseja pausar todas as §e${chosen.activeAreas}§r área(s) ativa(s) de §f${chosen.ownerName}§r (${chosen.activeChunks} chunks)?`,
      button1: "§6Pausar Todas",
      button2: "Cancelar"
    });
    if (confirm.confirmed) {
      const targets = store.listAreas({ ownerId: chosen.ownerId, status: "active" });
      for (const area of targets) {
        topicBus.publish(
          TOPICS.AREA_TOGGLE_REQUESTED,
          { actorId: player.id, areaId: area.id, status: "paused" },
          { source: "uiService" }
        );
      }
    }
  }

  async function showAdminConfigModal(player) {
    const limits = store.getLimits();
    const econIdx = Math.max(0, ECONOMY_MODES.findIndex((m) => m.id === limits.economyMode));
    const profileIds = Object.keys(PARTICLE_PROFILES);
    const profileIdx = Math.max(0, profileIds.indexOf(limits.particleProfile));

    const res = await uiAdapter.showModalForm(player, {
      title: "§6Configuração A03s",
      submitButton: "Salvar Limites",
      fields: [
        { type: "header", text: "Orçamento de Desempenho" },
        {
          key: "maxGlobalAreas",
          type: "slider",
          label: "Máx. Áreas Globais (Bedrock máx. 10)",
          min: 1,
          max: 10,
          valueStep: 1,
          defaultValue: limits.maxGlobalAreas
        },
        {
          key: "maxGlobalChunks",
          type: "slider",
          label: "Máx. Chunks Globais",
          min: 1,
          max: 100,
          valueStep: 1,
          defaultValue: limits.maxGlobalChunks
        },
        {
          key: "maxAreasPerPlayer",
          type: "slider",
          label: "Máx. Áreas Ativas por Jogador",
          min: 1,
          max: 10,
          valueStep: 1,
          defaultValue: limits.maxAreasPerPlayer
        },
        {
          key: "maxChunksPerArea",
          type: "slider",
          label: "Máx. Chunks por Área",
          min: 1,
          max: 25,
          valueStep: 1,
          defaultValue: Math.min(25, limits.maxChunksPerArea)
        },
        {
          key: "maxChunksPerPlayer",
          type: "slider",
          label: "Máx. Chunks por Jogador",
          min: 1,
          max: 50,
          valueStep: 1,
          defaultValue: Math.min(50, limits.maxChunksPerPlayer)
        },
        { type: "divider" },
        {
          key: "economyIdx",
          type: "dropdown",
          label: "Modo de Economia",
          items: ECONOMY_MODES.map((m) => m.label),
          defaultValueIndex: econIdx
        },
        {
          key: "particleIdx",
          type: "dropdown",
          label: "Perfil de Partículas",
          items: profileIds.map((id) => PARTICLE_PROFILES[id].label),
          defaultValueIndex: profileIdx
        },
        {
          key: "allowPreloadForPlayers",
          type: "toggle",
          label: "Permitir Preload para jogadores",
          defaultValue: limits.allowPreloadForPlayers
        },
        {
          key: "allowOverlap",
          type: "toggle",
          label: "Permitir sobreposição de áreas",
          defaultValue: limits.allowOverlap
        }
      ]
    });
    if (res.canceled) return;

    const v = res.values;
    const nextEconomy = ECONOMY_MODES[Number(v.economyIdx ?? econIdx)]?.id ?? limits.economyMode;
    const nextProfile = profileIds[Number(v.particleIdx ?? profileIdx)] ?? limits.particleProfile;

    store.updateLimits(
      {
        maxGlobalAreas: Number(v.maxGlobalAreas),
        maxGlobalChunks: Number(v.maxGlobalChunks),
        maxAreasPerPlayer: Number(v.maxAreasPerPlayer),
        maxChunksPerArea: Number(v.maxChunksPerArea),
        maxChunksPerPlayer: Number(v.maxChunksPerPlayer),
        economyMode: nextEconomy,
        particleProfile: nextProfile,
        allowPreloadForPlayers: Boolean(v.allowPreloadForPlayers),
        allowOverlap: Boolean(v.allowOverlap)
      },
      player.name
    );

    deliverFeedback({
      playerId: player.id,
      level: "success",
      message: `Limites atualizados! (Chunks globais: ${v.maxGlobalChunks}, Economia: ${nextEconomy})`
    });
  }

  async function showAdminRolesScreen(player) {
    const adminNames = store.getAdminNames();
    const res = await uiAdapter.showModalForm(player, {
      title: "§6Gerenciar Admins",
      submitButton: "Aplicar",
      fields: [
        {
          type: "label",
          text:
            adminNames.length === 0
              ? "§7Admins extras salvos: nenhum (Operadores e tag §etickmap_admin§7 sempre têm acesso)."
              : `§7Admins extras salvos:\n§f${adminNames.join(", ")}`
        },
        {
          key: "operation",
          type: "dropdown",
          label: "Ação",
          items: ["Adicionar Admin", "Remover Admin"],
          defaultValueIndex: 0
        },
        {
          key: "targetName",
          type: "textField",
          label: "Gamertag / Nome do Jogador",
          placeholder: "Ex: Steve"
        }
      ]
    });
    if (res.canceled) return;

    topicBus.publish(
      TOPICS.ADMIN_ROLE_UPDATE_REQUESTED,
      {
        actorId: player.id,
        operation: Number(res.values.operation) === 1 ? "remove" : "add",
        targetName: String(res.values.targetName ?? "")
      },
      { source: "uiService" }
    );
  }

  async function showAdminAuditScreen(player) {
    const entries = store.getAuditLog().slice().reverse().slice(0, 20);
    const body =
      entries.length === 0
        ? "§7Sem eventos registrados."
        : entries
            .map((e) => `§7[${e.actor}] §f${e.action}\n  §8${e.detail}`)
            .join("\n");

    const res = await uiAdapter.showActionForm(player, {
      title: "§6Log de Auditoria",
      body,
      buttons: [{ id: "back", text: "← Voltar ao Console Admin" }]
    });
    if (!res.canceled) await showAdminDashboard(player);
  }

  async function showEmergencyConfirmScreen(player) {
    const first = await uiAdapter.showMessageForm(player, {
      title: "§c⚠ Pausa de Emergência",
      body: "Isso executará §e/tickingarea remove_all§r nas 3 dimensões e marcará todas as áreas ativas como pausadas (seus registros serão preservados para reativação depois).\n\nDeseja continuar?",
      button1: "§cContinuar",
      button2: "Cancelar"
    });
    if (!first.confirmed) return;

    const second = await uiAdapter.showMessageForm(player, {
      title: "§cConfirmação Final",
      body: "Confirma liberar imediatamente TODOS os chunks do servidor?",
      button1: "§cSIM, PAUSAR TUDO",
      button2: "Voltar"
    });
    if (!second.confirmed) return;

    topicBus.publish(
      TOPICS.ADMIN_EMERGENCY_PAUSE_ALL_REQUESTED,
      { actorId: player.id },
      { source: "uiService" }
    );
  }

  const unsubs = [
    topicBus.subscribe(
      TOPICS.ITEM_CONTROLLER_USED,
      (payload) => {
        const player = minecraftAdapter.getPlayerById(payload?.playerId);
        if (!player) return;
        withFormGuard(player.id, () => showMapScreen(player, { adminMode: false }));
      },
      "uiService:item.controller.used"
    ),
    topicBus.subscribe(
      TOPICS.ITEM_ADMIN_CONTROLLER_USED,
      (payload) => {
        const player = minecraftAdapter.getPlayerById(payload?.playerId);
        if (!player) return;
        withFormGuard(player.id, () => showAdminDashboard(player));
      },
      "uiService:item.admin_controller.used"
    ),
    topicBus.subscribe(
      TOPICS.UI_FEEDBACK,
      (payload) => {
        if (payload?.playerId && payload?.message) {
          deliverFeedback(payload);
        }
      },
      "uiService:ui.feedback"
    ),
    topicBus.subscribe(
      TOPICS.PLAYER_LEFT,
      (payload) => {
        if (payload?.playerId) {
          openForms.delete(payload.playerId);
          store.clearPlayerTransient(payload.playerId);
        }
      },
      "uiService:player.left"
    )
  ];

  function dispose() {
    for (const u of unsubs) u();
    openForms.clear();
  }

  return Object.freeze({
    showMapScreen,
    showAdminDashboard,
    dispose
  });
}
