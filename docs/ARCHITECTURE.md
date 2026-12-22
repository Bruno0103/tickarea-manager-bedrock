# Arquitetura — TickArea Manager

## Visão Geral

O add-on utiliza uma arquitetura em camadas com **fronteiras rígidas de isolamento** e **comunicação assíncrona orientada a tópicos (Pub/Sub)**:

```mermaid
flowchart TD
    MC["@minecraft/server 2.12.0"] --> MA["adapters/minecraftAdapter.js"]
    UI_LIB["@minecraft/server-ui 2.4.0"] --> UA["adapters/uiAdapter.js"]

    MAIN["scripts/main.js (Bootstrap)"] --> MA
    MAIN --> UA
    MAIN --> BUS["core/topicBus.js (Pub/Sub Assíncrono)"]
    MAIN --> STORE["core/globalStore.js (Estado Global Único)"]

    subgraph Services["Serviços Independentes"]
      PERS["persistenceService"]
      AUTH["authService"]
      TA["tickingAreaService (/tickingarea)"]
      PREV["previewService (Partículas Unicast)"]
      MAP["mapRenderer (Puro)"]
      HLTH["healthMonitor (TPS / RAM)"]
      ITEM["itemControllerService"]
      UIS["uiService"]
    end

    BUS <--> PERS
    BUS <--> AUTH
    BUS <--> TA
    BUS <--> PREV
    BUS <--> HLTH
    BUS <--> ITEM
    BUS <--> UIS

    STORE <--> PERS
    STORE <--> AUTH
    STORE <--> TA
    STORE <--> PREV
    STORE <--> HLTH
    STORE <--> UIS

    UIS --> MAP
    UIS --> UA
    TA --> MA
    PREV --> MA
    PERS --> MA
    AUTH --> MA
    ITEM --> MA
```

## Camadas e Invariantes

1. **`core/` (Puro, sem dependência de engine)**:
   - `config.js`: constantes imutáveis (`deepFreeze`), limites padrão A03s e dicionário canônico `TOPICS`.
   - `chunkMath.js`: geometria de chunks, alinhamento 16x16, perímetro esparso de partículas e sanitização de IDs.
   - `topicBus.js`: barramento Pub/Sub assíncrono com `scheduleNextTick`, `maxEventsPerTick: 24`, fila limitada (`256`) e isolamento de falhas por inscrito.
   - `globalStore.js`: fonte única da verdade separando **estado persistente** (`limits`, `areas`, `admins`, `auditLog`) de **estado transitório em RAM** (`previews`, `pointAnchors`, `viewports`, `health`). Nunca guarda instâncias nativas `Player` ou `Dimension`.

2. **`adapters/` (Fronteira única com APIs da Mojang)**:
   - `minecraftAdapter.js`: **único** arquivo que importa `@minecraft/server`.
   - `uiAdapter.js`: **único** arquivo que importa `@minecraft/server-ui`.
   - Verificado automaticamente em `npm run validate`.

3. **`services/` (Domínios independentes)**:
   - Nenhum serviço importa outro serviço diretamente para disparar mutações; ações cruzadas passam pelo `TopicBus`.
   - `tickingAreaService` é o **único** módulo autorizado a invocar `/tickingarea`.
   - `uiService` apenas consome funções puras de formatação (`mapRenderer`, `healthMonitor`) e publica tópicos de intenção.

4. **`main.js` (Composition Root)**:
   - Apenas instancia dependências e encaminha `worldLoad`, `playerSpawn (initialSpawn)` e `playerLeave` ao `TopicBus`.

## Fluxo Assíncrono de Criação de Área

```mermaid
sequenceDiagram
    participant P as Jogador
    participant IC as itemControllerService
    participant Bus as TopicBus
    participant UI as uiService
    participant PV as previewService
    participant TA as tickingAreaService
    participant GS as globalStore
    participant PS as persistenceService

    P->>IC: Usa tickmap:controller
    IC->>Bus: publish("item.controller.used")
    Bus-->>UI: abre Mapa (ActionFormData)
    P->>UI: Define nome, categoria e tamanho
    UI->>Bus: publish("preview.start.requested")
    Bus-->>PV: inicia intervalo 20t (partículas unicast)
    P->>UI: Confirma prévia no Mapa
    UI->>Bus: publish("area.create.requested")
    Bus-->>TA: valida cota + executa /tickingarea add
    TA->>GS: addArea(...) -> publish("state.changed")
    TA->>Bus: publish("preview.cancel.requested")
    Bus-->>PV: clearRun (volta a 0 custo em idle!)
    Bus-->>PS: debounce 10t -> grava shards Dynamic Properties
```

## Orçamento de RAM — Samsung Galaxy A03s (4 GB Total)

| Componente | Estimativa de RAM | Notas |
|---|---|---|
| Android + Sistema | ~1.500 MB | Ocupação base informada |
| BDS Bedrock Base | ~500 MB | Sem players / `view-distance=6`, `tick-distance=4` |
| Margem livre disponível | ~2.000 MB | Precisa suportar jogadores + chunks + GC |
| Runtime deste Add-on (JS + Store) | **< 2 MB** | Zero entidades, mapas pequenos, fila limitada a 256 msgs |
| Chunks extras padrão (24 chunks) | **~36 MB** (est. `1.5 MB/chunk`) | Limite padrão conservador; ajustável no Console Admin |
| Partículas em idle | **0 KB / 0 CPU** | Intervalo `runInterval` é destruído via `clearRun` quando vazio |

## Estratégias de Baixo Impacto

- **Zero-Idle Loop**: `previewService` só mantém um `runInterval(20)` enquanto `previews.length > 0`.
- **Unicast estrito**: `player.spawnParticle` nunca faz broadcast para outros jogadores.
- **Teto de partículas por perfil**: `off` (0), `eco` (24 pts), `normal` (48 pts), `high` (72 pts).
- **Debounce de escrita**: `persistenceService` agrupa múltiplas alterações dentro de `10 ticks` (0,5s) antes de gravar no disco flash do celular.
- **Fila de comandos `/tickingarea`**: transições de Economy Mode e sincronização executam **1 comando por tick** para evitar travamentos (spikes) na CPU ARM.
