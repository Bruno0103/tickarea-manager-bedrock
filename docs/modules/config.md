# Módulo: `core/config.js`

- **Caminho**: `behavior_pack/scripts/core/config.js`
- **Camada**: Core (puro, sem dependências externas)
- **Responsabilidade**: Centralizar constantes imutáveis (`deepFreeze`), limites padrão otimizados para Galaxy A03s (4 GB RAM) e o registro canônico `TOPICS`.

## Exportações

| Símbolo | Tipo / Valor | Descrição |
|---|---|---|
| `ADDON_VERSION` | `"1.0.0"` | Versão semântica do add-on. |
| `SCHEMA_VERSION` | `1` | Versão do esquema persistente salvo em Dynamic Properties. |
| `NAMESPACE` | `"tickmap"` | Prefixo para identificadores e propriedades dinâmicas. |
| `ITEM_IDS` | `{ controller, adminController }` | `"tickmap:controller"` e `"tickmap:admin_controller"`. |
| `ADMIN_TAG` | `"tickmap_admin"` | Tag que concede acesso administrativo sem cheats. |
| `COMMAND_PREFIX` | `"tm_"` | Prefixo ASCII sanitizado para nomes no `/tickingarea`. |
| `DIMENSIONS` | `string[]` | `minecraft:overworld`, `minecraft:nether`, `minecraft:the_end`. |
| `DIMENSION_LABELS` | `Record<string, string>` | Rótulos legíveis em português. |
| `AREA_CATEGORIES` | `Array<{ id, label, short }>` | `farm`, `redstone`, `work`, `reset`, `other`. |
| `ECONOMY_MODES` | `Array<{ id, label }>` | `always_on`, `when_any_player_online`, `owner_online_only`. |
| `PARTICLE_PROFILES` | `Record<id, { id, label, step, maxPoints, maxDistance }>` | `off` (0), `eco` (24), `normal` (48), `high` (72). |
| `PARTICLE_COLORS` | `Record<name, { red, green, blue }>` | `previewValid`, `previewInvalid`, `inspectOwn`, `inspectAdmin`. |
| `VANILLA_HARD_LIMITS` | `{ maxAreas: 10, maxChunksPerArea: 100 }` | Limites rígidos do motor Bedrock. |
| `DEFAULT_LIMITS` | `Object` | Defaults A03s: `maxGlobalAreas: 6`, `maxGlobalChunks: 24`, `maxAreasPerPlayer: 2`, `maxChunksPerArea: 9`, `maxChunksPerPlayer: 9`, `allowPreloadForPlayers: false`, `allowOverlap: false`, `economyMode: "always_on"`, `particleProfile: "normal"`, `previewDurationSeconds: 45`, `maxActivePreviews: 4`, `estimatedMbPerChunk: 1.5`. |
| `PERSISTENCE_KEYS` | `Object` | `meta`, `shardPrefix`, `maxShardLength: 16000`, `saveDebounceTicks: 10`. |
| `MAX_AUDIT_ENTRIES` | `30` | Limite do buffer circular de auditoria. |
| `TOPICS` | `Record<string, string>` | Dicionário congelado de todos os tópicos Pub/Sub. |
| `MAP_ZOOM_SIZES` | `[7, 9, 11]` | Dimensões ímpares permitidas no mapa. |

## Invariantes
- Todos os objetos e arrays exportados passam por `deepFreeze`.
- Nenhuma importação de `@minecraft/*`.
