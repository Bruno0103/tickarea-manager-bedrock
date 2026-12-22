# Módulo: `services/persistenceService.js`

- **Caminho**: `behavior_pack/scripts/services/persistenceService.js`
- **Camada**: Service
- **Responsabilidade**: Persistir o estado do `GlobalStore` nas Dynamic Properties do mundo com fragmentação segura (shards <= `16.000` chars) e escrita debounced (`10 ticks`).

## Factory

`createPersistenceService({ topicBus, store, minecraftAdapter })`

## Inscrições Pub/Sub
- `system.loaded` → executa `loadNow()` e publica `state.hydrated`.
- `state.changed` → agenda gravação debounced via `runTimeout(..., 10)`.

## Métodos Retornados
- `loadNow()`: lê `tickmap:state_meta` e concatena `tickmap:state_0..N`, aplica `migrateState()`, hidrata o store. Em caso de JSON corrompido ou shard ausente, registra warning e restaura estado padrão sem derrubar o servidor.
- `saveNow()`: serializa `store.exportPersistentState()`, grava os shards necessários, remove shards antigos excedentes (`undefined`) e atualiza `tickmap:state_meta`.
- `getStorageStats()`: retorna `{ shards, lastSavedBytes, totalWorldBytes, lastSavedAt, pendingSave }`.
- `dispose()`: cancela timeout pendente e remove inscrições no `TopicBus`.
