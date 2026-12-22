# Módulo: `services/previewService.js`

- **Caminho**: `behavior_pack/scripts/services/previewService.js`
- **Camada**: Service
- **Responsabilidade**: Exibir demarcação de perímetro em tempo real com partículas **unicast** e consumo zero em idle.

## Factory
`createPreviewService({ topicBus, store, minecraftAdapter })` → `{ isLoopActive, tickPreviews, dispose }`

## Garantias de Performance (A03s)
- **Zero-Idle**: inicia `runInterval(tickPreviews, 20)` apenas quando há `>= 1` prévia ativa e chama `clearRun` imediatamente quando o último registro sai ou expira.
- **Unicast**: utiliza exclusivamente `minecraftAdapter.spawnParticleForPlayer(...)`.
- **Auto-limpeza**: cancela prévias expiradas, offline ou após mudança de dimensão.
- **Cores por contexto**:
  - Âmbar (`previewValid`) — prévia válida
  - Vermelho (`previewInvalid`) — conflito / cota excedida
  - Verde (`inspectOwn`) — inspeção da própria área
  - Magenta (`inspectAdmin`) — inspeção administrativa

## Inscrições Pub/Sub
- `preview.start.requested`
- `preview.inspect.requested`
- `preview.cancel.requested`
- `player.left`
