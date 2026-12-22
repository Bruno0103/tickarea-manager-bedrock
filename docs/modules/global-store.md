# Módulo: `core/globalStore.js`

- **Caminho**: `behavior_pack/scripts/core/globalStore.js`
- **Camada**: Core (puro)
- **Dependências**: `core/config.js`, `core/chunkMath.js`
- **Responsabilidade**: Fonte única da verdade para estado global persistente e transitório.

## Factory

`createGlobalStore({ topicBus })`

## Estrutura de Estado

- **Persistente** (exportado por `exportPersistentState()`):
  - `schemaVersion`: `number`
  - `limits`: limites normalizados e limitados a `VANILLA_HARD_LIMITS`
  - `areas`: `Map<areaId, AreaRecord>`
  - `admins`: `Set<string>` (nomes em minúsculas)
  - `auditLog`: ring buffer com no máximo `30` entradas
- **Transitório** (somente RAM, nunca salvo):
  - `previews`: `Map<playerId, PreviewState>`
  - `pointAnchors`: `Map<playerId, { dimensionId, x, y, z, cx, cz, createdAt }>`
  - `viewports`: `Map<playerId, { dimensionId, centerCx, centerCz, zoom }>`
  - `health`: `{ estimatedTps, tickMsAvg, sampleCount, updatedAt }`

## Métodos Públicos

| Grupo | Métodos |
|---|---|
| Persistência | `hydrate(data)` (não emite `state.changed`), `exportPersistentState()`, `getSnapshot()` (inclui `stats` + `byPlayerSummary`) |
| Limites | `getLimits()`, `updateLimits(partial, actor)` (emite `state.changed` com `reason: "limits.updated"`) |
| Áreas | `getArea(id)`, `getAreaByCommandName(cmd)`, `listAreas(filter?)`, `getAreasInDimension(dimId)`, `validateCandidateArea({...})`, `addArea(record, actor?)`, `updateArea(id, patch, actor?, skipAudit?)`, `removeArea(id, actor?)` |
| Transitório | `setPreview`, `getPreview`, `clearPreview`, `listPreviews`, `setPointAnchor`, `getPointAnchor`, `clearPointAnchor`, `getViewport`, `setViewport`, `clearPlayerTransient` |
| Admins | `addAdminName(name, actor)`, `removeAdminName(name, actor)`, `getAdminNames()` |
| Saúde & Auditoria | `setHealthMetrics(metrics)`, `getHealthMetrics()`, `appendAudit(actor, action, detail)`, `getAuditLog()` |

## Invariantes
- Nunca armazena objetos nativos `Player` ou `Dimension`.
- Cópias defensivas (`cloneArea`) impedem mutação externa do estado interno.
- `validateCandidateArea` contabiliza apenas áreas com `status === "active"` nas cotas ao vivo.
