# Catálogo de Tópicos Pub/Sub (`TOPICS`)

Todos os tópicos são definidos e congelados em [`core/config.js`](../behavior_pack/scripts/core/config.js). O `TopicBus` despacha mensagens de forma assíncrona no próximo tick (`maxEventsPerTick = 24`, `maxQueueSize = 256`).

## Ciclo de Vida

| Tópico | Publicador(es) | Inscrito(s) | Payload |
|---|---|---|---|
| `system.loaded` | `main.js` (`onWorldLoad`) | `persistenceService`, `healthMonitor` | `{ startedAt: number }` |
| `state.hydrated` | `persistenceService` | `tickingAreaService` | `{ ok: boolean, empty: boolean, shards?: number, bytes?: number, error?: string, areaCount: number }` |
| `state.changed` | `globalStore` | `persistenceService`, `tickingAreaService` (`limits.updated`) | `{ revision: number, reason: string }` |
| `player.joined` | `main.js` (`onPlayerSpawn` inicial) | `tickingAreaService` | `{ player: { id, name, dimensionId, location, isOperator } }` |
| `player.left` | `main.js` (`onPlayerLeave`) | `tickingAreaService`, `previewService`, `itemControllerService`, `uiService` | `{ playerId: string, playerName: string }` |

## Gatilhos de Item

| Tópico | Publicador(es) | Inscrito(s) | Payload |
|---|---|---|---|
| `item.controller.used` | `itemControllerService` | `uiService` | `{ playerId, playerName, dimensionId, location }` |
| `item.admin_controller.used` | `itemControllerService` | `uiService` | `{ playerId, playerName, dimensionId, location }` |

## Prévia e Partículas

| Tópico | Publicador(es) | Inscrito(s) | Payload |
|---|---|---|---|
| `preview.start.requested` | `uiService` | `previewService` | `{ playerId, dimensionId, bounds, displayName, category, preload, isValid }` |
| `preview.inspect.requested` | `uiService` | `previewService` | `{ playerId, areaId, isAdmin, durationSeconds? }` |
| `preview.cancel.requested` | `uiService`, `tickingAreaService` | `previewService` | `{ playerId, silent?: boolean }` |

## Ciclo de Vida das Áreas (`/tickingarea`)

| Tópico | Publicador(es) | Inscrito(s) | Payload |
|---|---|---|---|
| `area.create.requested` | `uiService` | `tickingAreaService` | `{ ownerId, ownerName, dimensionId, bounds, displayName, category, preload }` |
| `area.remove.requested` | `uiService` | `tickingAreaService` | `{ actorId, areaId }` |
| `area.toggle.requested` | `uiService` | `tickingAreaService` | `{ actorId, areaId, status?: "active" \| "paused" }` |
| `area.preload.requested` | `uiService` | `tickingAreaService` | `{ actorId, areaId, preload?: boolean }` |
| `area.rename.requested` | `uiService` | `tickingAreaService` | `{ actorId, areaId, displayName }` |
| `area.created` | `tickingAreaService` | *(extensível)* | `{ area: AreaRecord }` |
| `area.removed` | `tickingAreaService` | *(extensível)* | `{ area: AreaRecord, actorId }` |
| `area.updated` | `tickingAreaService` | *(extensível)* | `{ area: AreaRecord }` |

## Administração e Governança

| Tópico | Publicador(es) | Inscrito(s) | Payload |
|---|---|---|---|
| `admin.item.grant.requested` | `uiService` | `authService` | `{ playerId }` |
| `admin.role.update.requested` | `uiService` | `authService` | `{ actorId, operation: "add" \| "remove", targetName }` |
| `admin.emergency.pause_all.requested` | `uiService` | `tickingAreaService` | `{ actorId }` |
| `admin.sync.requested` | `uiService` | `tickingAreaService` | `{ actorId }` |

## Telemetria e Feedback

| Tópico | Publicador(es) | Inscrito(s) | Payload | Descartável se fila cheia? |
|---|---|---|---|---|
| `health.metrics.updated` | `healthMonitor` | *(extensível)* | `{ estimatedTps, tickMsAvg, sampleCount, updatedAt }` | Sim |
| `ui.feedback` | `authService`, `tickingAreaService`, `previewService` | `uiService` | `{ playerId, level: "info" \| "success" \| "error", message }` | Não |
| `audit.event` | *(reservado para auditoria externa)* | *(extensível)* | `{ actor, action, detail }` | Sim |

## Wildcards Suportados

O `TopicBus` aceita:
- Match exato: `topicBus.subscribe("area.created", fn)`
- Prefixo wildcard: `topicBus.subscribe("area.*", fn)`
- Global wildcard: `topicBus.subscribe("*", fn)`
