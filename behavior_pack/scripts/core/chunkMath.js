/**
 * @fileoverview Pure chunk geometry, perimeter sampling, and identifier sanitization helpers.
 * @module core/chunkMath
 *
 * Invariants:
 * - Zero side effects and zero Minecraft API dependencies.
 * - Uses floor division (`Math.floor(coord / 16)`) so negative block coordinates map accurately.
 * - All block ranges returned by `chunkBoundsToBlockBounds` align cleanly to 16x16 chunk edges.
 */

import { COMMAND_PREFIX } from "./config.js";

/**
 * @typedef {Object} ChunkRect
 * @property {number} minCx - Minimum chunk X coordinate (inclusive).
 * @property {number} minCz - Minimum chunk Z coordinate (inclusive).
 * @property {number} maxCx - Maximum chunk X coordinate (inclusive).
 * @property {number} maxCz - Maximum chunk Z coordinate (inclusive).
 * @property {number} width - Number of chunks along X axis (>= 1).
 * @property {number} depth - Number of chunks along Z axis (>= 1).
 * @property {number} chunkCount - Total number of chunks (`width * depth`).
 */

/**
 * @typedef {Object} BlockBounds
 * @property {number} minBlockX - Minimum block X coordinate (inclusive).
 * @property {number} minBlockZ - Minimum block Z coordinate (inclusive).
 * @property {number} maxBlockX - Maximum block X coordinate (inclusive).
 * @property {number} maxBlockZ - Maximum block Z coordinate (inclusive).
 */

/**
 * @typedef {Object} PerimeterPoint
 * @property {number} x
 * @property {number} y
 * @property {number} z
 * @property {boolean} isCorner
 */

/**
 * Converts a world block coordinate (X or Z) to its containing chunk coordinate.
 * @param {number} coord - Block coordinate (can be float or negative).
 * @returns {number} Integer chunk coordinate.
 */
export function blockToChunk(coord) {
  return Math.floor(Number(coord) / 16);
}

/**
 * Converts inclusive chunk bounds into inclusive block coordinates covering full chunks.
 * @param {number} minCx
 * @param {number} minCz
 * @param {number} maxCx
 * @param {number} maxCz
 * @returns {BlockBounds}
 */
export function chunkBoundsToBlockBounds(minCx, minCz, maxCx, maxCz) {
  const loX = Math.min(Math.floor(minCx), Math.floor(maxCx));
  const hiX = Math.max(Math.floor(minCx), Math.floor(maxCx));
  const loZ = Math.min(Math.floor(minCz), Math.floor(maxCz));
  const hiZ = Math.max(Math.floor(minCz), Math.floor(maxCz));
  return {
    minBlockX: loX * 16,
    minBlockZ: loZ * 16,
    maxBlockX: hiX * 16 + 15,
    maxBlockZ: hiZ * 16 + 15
  };
}

/**
 * Normalizes any two chunk corner coordinates into a canonical ChunkRect.
 * @param {number} cx1
 * @param {number} cz1
 * @param {number} cx2
 * @param {number} cz2
 * @returns {ChunkRect}
 */
export function normalizeRectChunks(cx1, cz1, cx2, cz2) {
  const minCx = Math.min(Math.floor(cx1), Math.floor(cx2));
  const maxCx = Math.max(Math.floor(cx1), Math.floor(cx2));
  const minCz = Math.min(Math.floor(cz1), Math.floor(cz2));
  const maxCz = Math.max(Math.floor(cz1), Math.floor(cz2));
  const width = maxCx - minCx + 1;
  const depth = maxCz - minCz + 1;
  return {
    minCx,
    minCz,
    maxCx,
    maxCz,
    width,
    depth,
    chunkCount: width * depth
  };
}

/**
 * Builds a ChunkRect of given width x depth centered as closely as possible on (centerCx, centerCz).
 * For even dimensions (e.g., 2x2), extends toward +X/+Z from the floor-centered start.
 * @param {number} centerCx
 * @param {number} centerCz
 * @param {number} width - Positive integer chunk width.
 * @param {number} depth - Positive integer chunk depth.
 * @returns {ChunkRect}
 */
export function rectFromCenterAndSize(centerCx, centerCz, width, depth) {
  const safeW = Math.max(1, Math.floor(width));
  const safeD = Math.max(1, Math.floor(depth));
  const cX = Math.floor(centerCx);
  const cZ = Math.floor(centerCz);
  const minCx = cX - Math.floor((safeW - 1) / 2);
  const minCz = cZ - Math.floor((safeD - 1) / 2);
  return normalizeRectChunks(minCx, minCz, minCx + safeW - 1, minCz + safeD - 1);
}

/**
 * Builds a ChunkRect covering both world block positions.
 * @param {{x: number, z: number}} p1
 * @param {{x: number, z: number}} p2
 * @returns {ChunkRect}
 */
export function rectFromTwoBlockPoints(p1, p2) {
  return normalizeRectChunks(
    blockToChunk(p1.x),
    blockToChunk(p1.z),
    blockToChunk(p2.x),
    blockToChunk(p2.z)
  );
}

/**
 * Checks if chunk coordinate (cx, cz) lies within `rect` (inclusive).
 * @param {ChunkRect} rect
 * @param {number} cx
 * @param {number} cz
 * @returns {boolean}
 */
export function chunkRectContains(rect, cx, cz) {
  return cx >= rect.minCx && cx <= rect.maxCx && cz >= rect.minCz && cz <= rect.maxCz;
}

/**
 * Checks whether two chunk rectangles share at least one chunk.
 * @param {ChunkRect} rectA
 * @param {ChunkRect} rectB
 * @returns {boolean}
 */
export function chunkRectsOverlap(rectA, rectB) {
  return (
    rectA.minCx <= rectB.maxCx &&
    rectA.maxCx >= rectB.minCx &&
    rectA.minCz <= rectB.maxCz &&
    rectA.maxCz >= rectB.minCz
  );
}

/**
 * Returns the exact number of overlapping chunks between two ChunkRects.
 * @param {ChunkRect} rectA
 * @param {ChunkRect} rectB
 * @returns {number}
 */
export function countOverlapChunks(rectA, rectB) {
  const overlapX = Math.min(rectA.maxCx, rectB.maxCx) - Math.max(rectA.minCx, rectB.minCx) + 1;
  const overlapZ = Math.min(rectA.maxCz, rectB.maxCz) - Math.max(rectA.minCz, rectB.minCz) + 1;
  if (overlapX <= 0 || overlapZ <= 0) return 0;
  return overlapX * overlapZ;
}

/**
 * Computes sparse perimeter particle coordinates around a chunk-aligned rectangle.
 * Emits 4 corner pillars (3 vertical points each) plus horizontal edge points spaced by `step`
 * blocks, culled to `maxDistance` from `playerPos` and strictly capped at `maxPoints`.
 *
 * Corner points are prioritized before edge points so boundaries remain legible even under
 * aggressive mobile caps (e.g. `eco` profile with 24 points).
 *
 * @param {ChunkRect} rect - Chunk-aligned rectangle.
 * @param {number} y - Base Y coordinate (usually player Y + 1).
 * @param {number} step - Horizontal spacing in blocks (>= 1).
 * @param {number} maxPoints - Hard upper bound on returned points.
 * @param {{x: number, y?: number, z: number}} [playerPos] - Optional player origin for culling.
 * @param {number} [maxDistance=64] - Maximum horizontal distance in blocks from playerPos.
 * @returns {PerimeterPoint[]}
 */
export function computePerimeterPoints(rect, y, step, maxPoints, playerPos, maxDistance = 64) {
  if (maxPoints <= 0 || step <= 0) return [];
  const bounds = chunkBoundsToBlockBounds(rect.minCx, rect.minCz, rect.maxCx, rect.maxCz);
  const xMin = bounds.minBlockX;
  const xMax = bounds.maxBlockX + 1;
  const zMin = bounds.minBlockZ;
  const zMax = bounds.maxBlockZ + 1;
  const baseY = Math.floor(y);
  const maxDistSq = maxDistance > 0 ? maxDistance * maxDistance : Infinity;

  const isWithinDistance = (px, pz) => {
    if (!playerPos) return true;
    const dx = px - playerPos.x;
    const dz = pz - playerPos.z;
    return dx * dx + dz * dz <= maxDistSq;
  };

  /** @type {PerimeterPoint[]} */
  const points = [];
  const seen = new Set();

  const pushPoint = (px, py, pz, isCorner) => {
    if (points.length >= maxPoints) return;
    if (!isWithinDistance(px, pz)) return;
    const key = `${px},${py},${pz}`;
    if (seen.has(key)) return;
    seen.add(key);
    points.push({ x: px, y: py, z: pz, isCorner });
  };

  // Priority 1: Four vertical corner pillars (3 points each: baseY-1, baseY, baseY+2)
  const corners = [
    [xMin, zMin],
    [xMax, zMin],
    [xMax, zMax],
    [xMin, zMax]
  ];
  const pillarOffsets = [0, 2, -1];
  for (const offset of pillarOffsets) {
    for (const [cx, cz] of corners) {
      pushPoint(cx, baseY + offset, cz, true);
    }
  }

  // Priority 2: Perimeter edge dots spaced by `step` blocks
  const safeStep = Math.max(1, Math.floor(step));
  const edgeCandidates = [];
  for (let x = xMin + safeStep; x < xMax; x += safeStep) {
    edgeCandidates.push([x, zMin]);
    edgeCandidates.push([x, zMax]);
  }
  for (let z = zMin + safeStep; z < zMax; z += safeStep) {
    edgeCandidates.push([xMin, z]);
    edgeCandidates.push([xMax, z]);
  }

  // Sort edge points closest-first if playerPos is available so nearby borders always appear
  if (playerPos) {
    edgeCandidates.sort((a, b) => {
      const da = (a[0] - playerPos.x) ** 2 + (a[1] - playerPos.z) ** 2;
      const db = (b[0] - playerPos.x) ** 2 + (b[1] - playerPos.z) ** 2;
      return da - db;
    });
  }

  for (const [ex, ez] of edgeCandidates) {
    if (points.length >= maxPoints) break;
    pushPoint(ex, baseY, ez, false);
  }

  return points;
}

/**
 * Produces a deterministic, command-safe ASCII tickingarea name (`tm_<6-alnum>`).
 * @param {string} id - Arbitrary source ID.
 * @returns {string} Guaranteed `tm_[a-z0-9]{6}` string.
 */
export function sanitizeCommandName(id) {
  const cleaned = String(id ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (cleaned.length >= 6) {
    return `${COMMAND_PREFIX}${cleaned.slice(0, 6)}`;
  }
  // Deterministic lightweight hash padding if source string is short
  let hash = 2166136261;
  const raw = String(id ?? "area");
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const suffix = (hash >>> 0).toString(36).padStart(6, "0");
  return `${COMMAND_PREFIX}${(cleaned + suffix).slice(0, 6)}`;
}

/**
 * Validates and normalizes a human-readable area display name.
 * Strips Minecraft formatting codes (`§`) and collapses whitespace.
 * @param {string} name
 * @returns {{ valid: boolean, value: string, error?: string }}
 */
export function validateDisplayName(name) {
  const raw = String(name ?? "");
  const sanitized = raw
    .replace(/§./g, "")
    .replace(/§/g, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (sanitized.length < 1) {
    return { valid: false, value: "", error: "O nome da área não pode ficar vazio." };
  }
  if (sanitized.length > 32) {
    return {
      valid: false,
      value: sanitized.slice(0, 32),
      error: "O nome deve ter no máximo 32 caracteres."
    };
  }
  return { valid: true, value: sanitized };
}
