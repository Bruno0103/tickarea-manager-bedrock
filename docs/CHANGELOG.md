# Changelog

## [1.0.0] — 2026-12-22

### Adicionado
- Add-on completo para **Minecraft Bedrock 26.70 / 26.71** (`min_engine_version: [1, 26, 70]`) com `@minecraft/server` `2.12.0` e `@minecraft/server-ui` `2.4.0` estáveis.
- Arquitetura modular desacoplada com `TopicBus` assíncrono (batching por tick + isolamento de erros) e `GlobalStore` centralizado.
- Isolamento estrito de dependências nativas em `adapters/minecraftAdapter.js` e `adapters/uiAdapter.js`.
- Execução exclusiva de `/tickingarea` via `services/tickingAreaService.js` (`add`, `remove`, `preload`, `remove_all`) com fila de 1 comando/tick para Economy Mode e sincronização.
- Mapa visual top-down uniforme (`■`) em `7x7`, `9x9` e `11x11` com navegação, zoom, marcação por presets, personalizado ou Âncora A → B.
- Prévia e inspeção com partícula customizada leve (`tickmap:boundary_marker`), envio estritamente unicast e destruição automática do `runInterval` quando ocioso (zero-idle).
- Dois itens de controle: `tickmap:controller` (craftável em sobrevivência) e `tickmap:admin_controller` (entregue sem cheats a admins autorizados).
- Console Admin completo: telemetria estimada (TPS, RAM, chunks, fila Pub/Sub), mapa global, gerenciamento de todas as áreas, ranking e pausa em lote por jogador, configuração de limites/economia/partículas, gerenciamento de admins, sincronização, auditoria e Pausa de Emergência com dupla confirmação.
- Persistência fragmentada (`<= 16 KB` por shard) em Dynamic Properties com debounce de 10 ticks e limpeza de shards antigos.
- Documentação completa em português (incluindo guia passo a passo de instalação direta via `.mcaddon` no Android, Windows, iOS e BDS, com ativação automática do Resource Pack pela dependência do Behavior Pack).
- Empacotamento `.mcaddon` no padrão oficial Mojang (`dist/TickAreaManager_v1.0.0.mcaddon` e cópia na raiz do workspace) contendo `TickAreaManager_BP.mcpack` e `TickAreaManager_RP.mcpack` diretamente na raiz do arquivo (sem pastas extras nem metadados de SO), além dos `.mcpack` individuais em `dist/`.
- Validação estática estendida (`scripts/validate.mjs`) cobrindo manifests, ausência de ciclo RP → BP, traduções (`languages.json`, `pt_BR.lang`, `en_US.lang` UTF-8 sem BOM) de BP e RP, chaves `item.*.name`, mapeamento `minecraft:icon` → `item_texture.json` → PNG, texturas de partículas, isolamento de adapters, sintaxe e documentação + suíte `node:test`.
