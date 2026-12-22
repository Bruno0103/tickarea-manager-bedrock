# Módulo: `core/topicBus.js`

- **Caminho**: `behavior_pack/scripts/core/topicBus.js`
- **Camada**: Core (puro)
- **Responsabilidade**: Barramento Pub/Sub assíncrono com agendamento por tick, limite de fila em RAM e isolamento de erros por inscrito.

## Factory

`createTopicBus({ scheduler, maxQueueSize = 256, maxEventsPerTick = 24, onError? })`

- `scheduler`: objeto `{ scheduleNextTick(callback) }` (ex.: `createSchedulerFromAdapter(minecraftAdapter)`).
- `maxQueueSize`: limite máximo da fila (mínimo 16). Ao lotar, descarta primeiro telemetria descartável (`health.metrics.updated`, `audit.event`).
- `maxEventsPerTick`: teto de mensagens despachadas por tick para proteger a CPU do A03s.

## Métodos Retornados

| Método | Assinatura | Descrição |
|---|---|---|
| `subscribe` | `(topic, handler, subscriberName?) => unsubscribe` | Aceita match exato, wildcard de prefixo (`"area.*"`) ou global (`"*"`). |
| `once` | `(topic, handler, subscriberName?) => unsubscribe` | Executa apenas uma entrega e remove a inscrição. |
| `publish` | `(topic, payload?, meta?) => number` | Enfileira envelope congelado `{ id, topic, payload, meta, timestamp }` e agenda `flush` no próximo tick. Nunca dispara síncrono. |
| `flush` | `(maxBatch?) => number` | Processa até `maxBatch` mensagens; se sobrarem itens, reagenda próximo tick. Isola exceções síncronas e rejeições de Promises. |
| `getMetrics` | `() => { published, delivered, dropped, errors, queueDepth, subscriberCount }` | Snapshot read-only para o Console Admin. |
| `clear` | `() => void` | Limpa fila e inscrições. |
