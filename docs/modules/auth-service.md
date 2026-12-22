# Módulo: `services/authService.js`

- **Caminho**: `behavior_pack/scripts/services/authService.js`
- **Camada**: Service
- **Responsabilidade**: Avaliar autorização administrativa e entregar `tickmap:admin_controller` sem exigir cheats.

## Critério de Admin (`isAdmin`)
Um jogador é admin se atender a **qualquer um** destes critérios:
1. `minecraftAdapter.isPlayerOperator(player)` (`PlayerPermissionLevel.Operator`)
2. Possuir a tag `tickmap_admin`
3. Seu `name.toLowerCase()` estiver em `store.getAdminNames()`

## Inscrições Pub/Sub
- `admin.item.grant.requested` → valida permissão e invoca `minecraftAdapter.giveItemToPlayer(playerId, "tickmap:admin_controller", 1)`.
- `admin.role.update.requested` → valida permissão do ator e executa `addAdminName` ou `removeAdminName` no `GlobalStore`.

## API Retornada
- `isAdmin(player): boolean`
- `isAdminById(playerId): boolean`
- `dispose(): void`
