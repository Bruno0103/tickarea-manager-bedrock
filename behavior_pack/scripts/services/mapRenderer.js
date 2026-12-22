/**
 * @fileoverview Pure uniform-grid top-down chunk map renderer for Bedrock ActionFormData.
 * @module services/mapRenderer
 *
 * Cross-platform alignment guarantee:
 * - Every single map grid cell emits the exact same Unicode square character `■` differentiated
 *   strictly by Minecraft `§` color codes so rows stay aligned across Android, Console, PC,
 *   and OreUI.
 */

import { DIMENSION_LABELS } from "../core/config.js";
import { chunkBoundsToBlockBounds, chunkRectContains } from "../core/chunkMath.js";
import { formatBudgetBar } from "./healthMonitor.js";

/** Cell color palette (all rendered using uniform `■`). */
export const MAP_COLORS = Object.freeze({
  player: "§f■",
  playerInArea: "§b■",
  previewInvalid: "§c■",
  previewValid: "§e■",
  ownActive: "§a■",
  otherActive: "§d■",
  ownPaused: "§2■",
  otherPaused: "§5■",
  loaded: "§3■",
  unloaded: "§8■"
});

/**
 * Resolves the colorized uniform glyph for a single chunk cell `(cx, cz)`.
 * Priority order:
 * 1. Player current chunk (`§f■` or `§b■` if inside any area)
 * 2. Preview conflict (`§c■`)
 * 3. Valid preview (`§e■`)
 * 4. Own active area (`§a■`)
 * 5. Other player's active area (`§d■`)
 * 6. Own paused area (`§2■`)
 * 7. Other player's paused area (`§5■`, visible in admin view)
 * 8. Naturally loaded chunk (`§3■`)
 * 9. Unloaded chunk (`§8■`)
 */
function resolveCellSymbol({
  cx,
  cz,
  isPlayerCell,
  playerId,
  areasInDim,
  preview,
  adminMode,
  isLoaded
}) {
  let ownActive = false;
  let otherActive = false;
  let ownPaused = false;
  let otherPaused = false;

  for (const area of areasInDim) {
    if (!chunkRectContains(area.bounds, cx, cz)) continue;
    const isOwn = area.ownerId === playerId;
    if (area.status === "active") {
      if (isOwn) ownActive = true;
      else otherActive = true;
    } else if (isOwn) {
      ownPaused = true;
    } else if (adminMode) {
      otherPaused = true;
    }
  }

  const inAnyActive = ownActive || otherActive;
  if (isPlayerCell) {
    return inAnyActive ? MAP_COLORS.playerInArea : MAP_COLORS.player;
  }

  if (preview && chunkRectContains(preview.bounds, cx, cz)) {
    return preview.isValid ? MAP_COLORS.previewValid : MAP_COLORS.previewInvalid;
  }

  if (ownActive) return MAP_COLORS.ownActive;
  if (otherActive) return MAP_COLORS.otherActive;
  if (ownPaused) return MAP_COLORS.ownPaused;
  if (otherPaused) return MAP_COLORS.otherPaused;
  if (isLoaded) return MAP_COLORS.loaded;
  return MAP_COLORS.unloaded;
}

/**
 * Renders the formatted header, compass-framed chunk map, and compact legend string.
 * @param {Object} params
 * @param {string} params.dimensionId
 * @param {number} params.centerCx
 * @param {number} params.centerCz
 * @param {number} params.zoom - Odd grid dimension (7, 9, or 11).
 * @param {string} params.playerId
 * @param {number} params.playerCx
 * @param {number} params.playerCz
 * @param {Array<Object>} params.areas - Areas in the dimension (or all dimensions; filtered here).
 * @param {Object} [params.preview] - Active player preview for this dimension.
 * @param {boolean} [params.adminMode=false]
 * @param {{ activeAreasCount: number, activeChunksCount: number, estimatedRamMb: number }} params.stats
 * @param {{ maxGlobalAreas: number, maxGlobalChunks: number }} params.limits
 * @param {(dimensionId: string, blockX: number, blockZ: number) => boolean} [params.isChunkLoadedFn]
 * @returns {string}
 */
export function renderChunkMap({
  dimensionId,
  centerCx,
  centerCz,
  zoom,
  playerId,
  playerCx,
  playerCz,
  areas,
  preview,
  adminMode = false,
  stats,
  limits,
  isChunkLoadedFn = () => false
}) {
  const safeZoom = Math.max(5, Math.min(13, zoom % 2 === 0 ? zoom + 1 : zoom));
  const half = Math.floor(safeZoom / 2);
  const minCx = centerCx - half;
  const maxCx = centerCx + half;
  const minCz = centerCz - half;
  const maxCz = centerCz + half;

  const areasInDim = (areas ?? []).filter((a) => a.dimensionId === dimensionId);
  const activePreview =
    preview && preview.dimensionId === dimensionId ? preview : undefined;

  const dimLabel = DIMENSION_LABELS[dimensionId] ?? dimensionId;
  const blockRange = chunkBoundsToBlockBounds(minCx, minCz, maxCx, maxCz);
  const chunkBar = formatBudgetBar(stats.activeChunksCount, limits.maxGlobalChunks, 8);

  const lines = [
    `§l§b${dimLabel}§r §7| Centro Chunk (${centerCx}, ${centerCz}) | ${safeZoom}x${safeZoom}`,
    `§7Blocos: X ${blockRange.minBlockX}..${blockRange.maxBlockX} | Z ${blockRange.minBlockZ}..${blockRange.maxBlockZ}`,
    `§7Servidor: ${chunkBar} §f${stats.activeChunksCount}/${limits.maxGlobalChunks}c §7(${stats.activeAreasCount}/${limits.maxGlobalAreas} áreas, ~${stats.estimatedRamMb} MB)`
  ];

  if (activePreview) {
    const pvTag = activePreview.isValid ? "§ePRÉVIA VÁLIDA" : "§cPRÉVIA COM CONFLITO";
    lines.push(
      `${pvTag}§r: §f${activePreview.displayName} §7(${activePreview.bounds.width}x${activePreview.bounds.depth} = ${activePreview.bounds.chunkCount}c)`
    );
  }

  // Compass top
  const pad = " ".repeat(Math.max(1, safeZoom - 1));
  lines.push(`§7${pad}N (-Z)`);

  for (let cz = minCz; cz <= maxCz; cz++) {
    let row = "";
    for (let cx = minCx; cx <= maxCx; cx++) {
      const isPlayerCell = cx === playerCx && cz === playerCz;
      const isLoaded = isChunkLoadedFn(dimensionId, cx * 16 + 8, cz * 16 + 8);
      row += resolveCellSymbol({
        cx,
        cz,
        isPlayerCell,
        playerId,
        areasInDim,
        preview: activePreview,
        adminMode,
        isLoaded
      });
    }
    const isMidRow = cz === centerCz;
    if (isMidRow) {
      lines.push(`§7O ${row}§r §7L`);
    } else {
      lines.push(`  ${row}§r`);
    }
  }

  lines.push(`§7${pad}S (+Z)`);
  lines.push("");
  lines.push(
    `§f■§7Você §b■§7Em Área §e■§7Prévia §c■§7Conflito §a■§7Sua Ativa §2■§7Sua Pausada`
  );
  lines.push(
    adminMode
      ? `§d■§7Outro Ativa §5■§7Outro Pausada §3■§7Carregado §8■§7Vazio`
      : `§d■§7Outro Jogador §3■§7Carregado §8■§7Vazio`
  );

  return lines.join("\n");
}
