# Módulo: `services/itemControllerService.js`

- **Caminho**: `behavior_pack/scripts/services/itemControllerService.js`
- **Camada**: Service
- **Responsabilidade**: Escutar uso de itens e rotear `tickmap:controller` / `tickmap:admin_controller` para o `TopicBus`.

## Factory
`createItemControllerService({ topicBus, minecraftAdapter })` → `{ dispose }`

## Otimizações e Inscrições
- Fast-path `O(1)` ignorando qualquer item diferente dos controladores.
- Debounce de `8 ticks` por jogador (evita toque duplo em telas Android).
- Limpa entradas do mapa `lastUseTick` no evento `player.left`.
- Publica `item.controller.used` ou `item.admin_controller.used`.
