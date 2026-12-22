# Referência Mestre de APIs

Este índice resume todos os módulos do add-on para evitar releitura de código-fonte. Cada linha aponta para o contrato detalhado do módulo.

| Módulo | Camada | Responsabilidade | Principais Exportações | Doc Detalhada |
|---|---|---|---|---|
| `core/config.js` | Core | Constantes, defaults A03s e `TOPICS` | `ADDON_VERSION`, `SCHEMA_VERSION`, `ITEM_IDS`, `ADMIN_TAG`, `DEFAULT_LIMITS`, `VANILLA_HARD_LIMITS`, `PARTICLE_PROFILES`, `PARTICLE_COLORS`, `ECONOMY_MODES`, `TOPICS` | [config.md](modules/config.md) |
| `core/chunkMath.js` | Core | Geometria de chunks e sanitização | `blockToChunk`, `chunkBoundsToBlockBounds`, `normalizeRectChunks`, `rectFromCenterAndSize`, `rectFromTwoBlockPoints`, `chunkRectContains`, `chunkRectsOverlap`, `countOverlapChunks`, `computePerimeterPoints`, `sanitizeCommandName`, `validateDisplayName` | [chunk-math.md](modules/chunk-math.md) |
| `core/topicBus.js` | Core | Pub/Sub assíncrono com batching | `createTopicBus({ scheduler, maxQueueSize, maxEventsPerTick, onError })` → `{ subscribe, once, publish, flush, getMetrics, clear }` | [topic-bus.md](modules/topic-bus.md) |
| `core/globalStore.js` | Core | Estado global persistente e transitório | `createGlobalStore({ topicBus })` → `{ hydrate, exportPersistentState, getSnapshot, getLimits, updateLimits, validateCandidateArea, addArea, updateArea, removeArea, ... }` | [global-store.md](modules/global-store.md) |
| `adapters/minecraftAdapter.js` | Adapter | Único import de `@minecraft/server` | `createMinecraftAdapter()`, `createSchedulerFromAdapter(adapter)` | [minecraft-adapter.md](modules/minecraft-adapter.md) |
| `adapters/uiAdapter.js` | Adapter | Único import de `@minecraft/server-ui` | `createUiAdapter()`, `extractModalValues(fields, formValues)` | [ui-adapter.md](modules/ui-adapter.md) |
| `services/persistenceService.js` | Service | Persistência shardada + debounce | `createPersistenceService({ topicBus, store, minecraftAdapter })` → `{ loadNow, saveNow, getStorageStats, dispose }` | [persistence.md](modules/persistence.md) |
| `services/authService.js` | Service | Permissões admin e entrega do item admin | `createAuthService({ topicBus, store, minecraftAdapter })` → `{ isAdmin, isAdminById, dispose }` | [auth-service.md](modules/auth-service.md) |
| `services/tickingAreaService.js` | Service | Executor exclusivo de `/tickingarea` | `buildAddCommand`, `buildRemoveCommand`, `buildPreloadCommand`, `buildRemoveAllCommand`, `createTickingAreaService(...)` | [tickingarea-service.md](modules/tickingarea-service.md) |
| `services/previewService.js` | Service | Partículas unicast zero-idle | `createPreviewService({ topicBus, store, minecraftAdapter })` → `{ isLoopActive, tickPreviews, dispose }` | [preview-service.md](modules/preview-service.md) |
| `services/mapRenderer.js` | Service | Mapa visual `■` colorido | `MAP_COLORS`, `renderChunkMap(params)` | [map-renderer.md](modules/map-renderer.md) |
| `services/healthMonitor.js` | Service | TPS estimado e barras de orçamento | `formatBudgetBar`, `getHealthBadge`, `createHealthMonitor(...)` | [health-monitor.md](modules/health-monitor.md) |
| `services/itemControllerService.js` | Service | Gatilhos dos itens com debounce mobile | `createItemControllerService({ topicBus, minecraftAdapter })` → `{ dispose }` | [item-controller.md](modules/item-controller.md) |
| `services/uiService.js` | Service | Menus do jogador e Console Admin | `createUiService(...)` → `{ showMapScreen, showAdminDashboard, dispose }` | [ui-service.md](modules/ui-service.md) |
| `main.js` | Bootstrap | Composition root | Wiring de adapters, bus, store, serviços e eventos | [main-bootstrap.md](modules/main-bootstrap.md) |

## Tipos Principais

### `ChunkRect`
```ts
{
  minCx: number,
  minCz: number,
  maxCx: number,
  maxCz: number,
  width: number,
  depth: number,
  chunkCount: number
}
```

### `AreaRecord`
```ts
{
  id: string,
  commandName: string,           // Ex: "tm_a1b2c3"
  displayName: string,           // Ex: "Farm de Cana"
  ownerId: string,
  ownerName: string,
  dimensionId: "minecraft:overworld" | "minecraft:nether" | "minecraft:the_end",
  bounds: ChunkRect,
  category: "farm" | "redstone" | "work" | "reset" | "other",
  preload: boolean,
  status: "active" | "paused",
  pauseReason: null | "manual" | "admin" | "economy",
  createdAt: number,
  updatedAt: number
}
```
