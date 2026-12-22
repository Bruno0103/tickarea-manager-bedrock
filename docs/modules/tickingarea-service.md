# Módulo: `services/tickingAreaService.js`

- **Caminho**: `behavior_pack/scripts/services/tickingAreaService.js`
- **Camada**: Service (**ÚNICO executor de comandos `/tickingarea`**)
- **Dependências**: `core/config.js`, `core/chunkMath.js`

## Builders Exportados (Puros)
- `buildAddCommand(bounds, commandName, preload)` → `tickingarea add <minX> 0 <minZ> <maxX> 0 <maxZ> <cmdName> <true|false>`
- `buildRemoveCommand(commandName)` → `tickingarea remove <cmdName>`
- `buildPreloadCommand(commandName, preload)` → `tickingarea preload <cmdName> <true|false>`
- `buildRemoveAllCommand()` → `tickingarea remove_all`

## Factory
`createTickingAreaService({ topicBus, store, minecraftAdapter, authService })` → `{ enforceEconomyMode, dispose }`

## Inscrições Pub/Sub
- `state.hydrated`, `player.joined`, `player.left`, `state.changed` (`reason === "limits.updated"`) → `enforceEconomyMode()` (1 comando por tick via fila interna).
- `area.create.requested` → valida nome e cota, executa `tickingarea add`, só grava no `GlobalStore` se `res.ok === true`, cancela prévia e emite `area.created`.
- `area.remove.requested` → verifica dono/admin, executa `tickingarea remove` (se ativa), remove do store e emite `area.removed`.
- `area.toggle.requested` → pausa (`remove`) ou reativa (revalida cota + `add`).
- `area.preload.requested` → verifica admin (ou `allowPreloadForPlayers`), executa `tickingarea preload`.
- `area.rename.requested` → atualiza `displayName` sem recriar o ticking area no motor.
- `admin.emergency.pause_all.requested` → executa `tickingarea remove_all` nas 3 dimensões e marca ativas como pausadas (`pauseReason: "admin"`).
- `admin.sync.requested` → remove e readiciona todas as áreas ativas na fila de 1/tick.
