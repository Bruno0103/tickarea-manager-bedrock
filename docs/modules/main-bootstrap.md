# Módulo: `main.js` (Bootstrap)

- **Caminho**: `behavior_pack/scripts/main.js`
- **Camada**: Composition Root
- **Responsabilidade**: Instanciar adapters, `TopicBus`, `GlobalStore` e todos os serviços independentes, além de encaminhar eventos nativos de ciclo de vida ao barramento.

## Fluxo de Inicialização
1. Cria `minecraftAdapter` e `uiAdapter`.
2. Cria `topicBus` com `createSchedulerFromAdapter(minecraftAdapter)`, `maxQueueSize: 256`, `maxEventsPerTick: 24`.
3. Cria `globalStore`.
4. Inicializa `persistenceService`, `authService`, `tickingAreaService`, `previewService`, `healthMonitor`, `itemControllerService` e `uiService`.
5. Conecta:
   - `onWorldLoad` → publica `system.loaded`
   - `onPlayerSpawn` (`initialSpawn === true`) → publica `player.joined`
   - `onPlayerLeave` → publica `player.left`

## Invariante
- Zero lógica de negócio, zero chamadas a `/tickingarea`, zero manipulação direta de estado.
