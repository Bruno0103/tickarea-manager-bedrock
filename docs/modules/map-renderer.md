# Módulo: `services/mapRenderer.js`

- **Caminho**: `behavior_pack/scripts/services/mapRenderer.js`
- **Camada**: Service (puro, sem imports de `@minecraft/*`)
- **Responsabilidade**: Renderizar o mapa top-down de chunks em texto colorido usando exclusivamente blocos uniformes `■`.

## Exportações
- `MAP_COLORS`: mapa congelado de símbolos (`player`, `playerInArea`, `previewInvalid`, `previewValid`, `ownActive`, `otherActive`, `ownPaused`, `otherPaused`, `loaded`, `unloaded`).
- `renderChunkMap(params): string`

## Prioridade de Cor por Célula `(cx, cz)`
1. Posição do jogador (`§f■` ou `§b■` se estiver dentro de uma área ativa)
2. Prévia com conflito (`§c■`)
3. Prévia válida (`§e■`)
4. Própria área ativa (`§a■`)
5. Área ativa de outro jogador (`§d■`)
6. Própria área pausada (`§2■`)
7. Área pausada de outro jogador (`§5■`, exibida apenas em `adminMode`)
8. Chunk naturalmente carregado (`§3■`, via `isChunkLoadedFn`)
9. Chunk descarregado (`§8■`)

## Saída
Inclui cabeçalho (dimensão, chunk central, intervalo de blocos, barra de orçamento do servidor), bússola (`N (-Z)`, `O ... L`, `S (+Z)`) e legenda compacta.
