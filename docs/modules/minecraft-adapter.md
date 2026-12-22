# Módulo: `adapters/minecraftAdapter.js`

- **Caminho**: `behavior_pack/scripts/adapters/minecraftAdapter.js`
- **Camada**: Adapter (**ÚNICO arquivo que importa `@minecraft/server`**)
- **Versão Alvo**: `@minecraft/server` `2.12.0` (estável)

## Exportações

### `createMinecraftAdapter()`
Retorna objeto congelado encapsulando:

- **Eventos**: `onWorldLoad`, `onItemUse`, `onPlayerSpawn`, `onPlayerLeave`
- **Agendamento**: `scheduleNextTick` (`system.run`), `runTimeout`, `runInterval`, `clearRun`, `getCurrentTick`
- **Mundo & Jogadores**: `getAllPlayers`, `getPlayerById`, `getDimension`, `serializePlayer`, `isChunkLoaded`, `getDimensionHeightRange`
- **Comandos**: `runDimensionCommand(dimensionId, cmd)` → `{ ok, successCount, error? }` (remove `/` inicial, usa `dimension.runCommand` síncrono em `try/catch`)
- **Feedback & Partículas**: `spawnParticleForPlayer(playerId, effectId, location, colorRgb)` (usa `MolangVariableMap.setColorRGB("variable.color", ...)` em unicast, respeitando `heightRange` e `isChunkLoaded`), `setActionBar`, `sendMessage`, `playSound`
- **Permissões & Inventário**: `isPlayerOperator` (`playerPermissionLevel === PlayerPermissionLevel.Operator`), `hasPlayerTag`, `giveItemToPlayer` (via `EntityComponentTypes.Inventory` + `ItemStack`, sem cheats)
- **Persistência**: `getWorldDynamicProperty`, `setWorldDynamicProperty`, `getWorldDynamicPropertyIds`, `getWorldDynamicPropertyBytes`

### `createSchedulerFromAdapter(adapter)`
Retorna `{ scheduleNextTick }` compatível com `createTopicBus`.

## Notas de Sobrevivência
- Não utiliza `worldInitialize` (removido na v2.0), `runCommandAsync` (removido na v2.0) nem `player.isOp()`.
