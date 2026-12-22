# Módulo: `core/chunkMath.js`

- **Caminho**: `behavior_pack/scripts/core/chunkMath.js`
- **Camada**: Core (puro)
- **Dependências**: `core/config.js` (`COMMAND_PREFIX`)
- **Responsabilidade**: Matemática de coordenadas de chunk, detecção de sobreposição, amostragem esparsa de perímetro de partículas e sanitização de identificadores.

## API Pública

| Função | Assinatura | Retorno | Notas |
|---|---|---|---|
| `blockToChunk` | `(coord: number)` | `number` | Usa `Math.floor(coord / 16)` (exato para coordenadas negativas). |
| `chunkBoundsToBlockBounds` | `(minCx, minCz, maxCx, maxCz)` | `{ minBlockX, minBlockZ, maxBlockX, maxBlockZ }` | Alinha em múltiplos inteiros de 16 (`hi * 16 + 15`). |
| `normalizeRectChunks` | `(cx1, cz1, cx2, cz2)` | `ChunkRect` | Ordena cantos e calcula `width`, `depth`, `chunkCount`. |
| `rectFromCenterAndSize` | `(centerCx, centerCz, width, depth)` | `ChunkRect` | Centraliza área `width x depth` (para pares, estende a +X/+Z). |
| `rectFromTwoBlockPoints` | `(p1: {x, z}, p2: {x, z})` | `ChunkRect` | Constrói retângulo cobrindo dois pontos de bloco. |
| `chunkRectContains` | `(rect, cx, cz)` | `boolean` | Inclusivo nas bordas. |
| `chunkRectsOverlap` | `(rectA, rectB)` | `boolean` | Verdadeiro se compartilharem >= 1 chunk. |
| `countOverlapChunks` | `(rectA, rectB)` | `number` | Quantidade exata de chunks em comum. |
| `computePerimeterPoints` | `(rect, y, step, maxPoints, playerPos?, maxDistance=64)` | `PerimeterPoint[]` | Prioriza os 4 pilares de canto (3 alturas: `y-1`, `y`, `y+2`), depois pontos de borda mais próximos do jogador. Aplica culling por distância e teto estrito `maxPoints`. |
| `sanitizeCommandName` | `(id: string)` | `string` | Retorna token seguro `tm_[a-z0-9]{6}`. |
| `validateDisplayName` | `(name: string)` | `{ valid, value, error? }` | Remove códigos `§`, quebras de linha e valida comprimento `1..32`. |
