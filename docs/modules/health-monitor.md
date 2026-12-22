# Módulo: `services/healthMonitor.js`

- **Caminho**: `behavior_pack/scripts/services/healthMonitor.js`
- **Camada**: Service
- **Responsabilidade**: Estimar TPS/ms por tick com baixíssimo overhead e formatar barras de uso de memória/chunks.

## Exportações
- `formatBudgetBar(used, max, width = 10): string` — barra uniforme `█` colorida (verde `<70%`, amarelo `70–89%`, vermelho `>=90%`).
- `getHealthBadge(tps, usedChunks, maxChunks): string` — `"§aEstável"`, `"§eAtenção"` ou `"§cCrítico"`.
- `createHealthMonitor({ topicBus, store, minecraftAdapter })` → `{ start, sampleNow, dispose }`.

## Funcionamento
- Amostra a cada `100 ticks` (`5s` nominais) comparando `Date.now()` com `5000ms` esperados.
- Aplica média móvel exponencial (`EMA_ALPHA = 0.3`).
- Salva no `GlobalStore` e publica `health.metrics.updated`.
