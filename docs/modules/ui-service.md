# Módulo: `services/uiService.js`

- **Caminho**: `behavior_pack/scripts/services/uiService.js`
- **Camada**: Service
- **Dependências**: `core/config.js`, `core/chunkMath.js`, `services/mapRenderer.js`, `services/healthMonitor.js` (funções puras).
- **Responsabilidade**: Renderizar todas as telas do Jogador e do Console Admin via `uiAdapter` e publicar ações no `TopicBus`.

## Factory
`createUiService({ topicBus, store, minecraftAdapter, uiAdapter, authService, persistenceService? })` → `{ showMapScreen, showAdminDashboard, dispose }`

## Telas do Jogador (`tickmap:controller`)
- Mapa interativo (`7x7`, `9x9`, `11x11`) com navegação N/S/O/L, centralizar e zoom
- Confirmar ou cancelar prévia ativa com partículas
- Marcar nova área (presets `1x1`, `2x2`, `3x3`, `Personalizado`, ou `Âncora A → B`)
- Minhas Áreas & Detalhes (inspecionar 20s, pausar/reativar, renomear, preload se liberado, centralizar no mapa, remover com confirmação)
- Ajuda / Guia AFK
- Para admins autorizados: atalho para Console Admin + botão **Obter Item Admin**

## Telas do Admin (`tickmap:admin_controller`)
- Dashboard com telemetria A03s (TPS, RAM est., chunks, áreas, fila Pub/Sub, storage)
- Mapa Global (exibe áreas pausadas de outros jogadores)
- Todas as Áreas (filtro/ordenação por ativas e chunks)
- Uso por Jogador (ranking + pausa em lote com confirmação)
- Configuração de Limites, Modo de Economia e Perfil de Partículas
- Gerenciar Admins (adicionar/remover por gamertag)
- Sincronizar Motor (`/tickingarea`)
- Log de Auditoria (últimos 20 eventos exibidos; buffer de 30)
- Pausa de Emergência (`/tickingarea remove_all`) com **dupla confirmação**

## Inscrições Pub/Sub
- `item.controller.used`, `item.admin_controller.used`, `ui.feedback`, `player.left`.
