# Guia de Sobrevivência a Atualizações (26.70+ → 27.x+)

Este add-on foi construído para sobreviver a atualizações do Minecraft Bedrock com manutenção mínima e previsível.

## Por Que Não Quebra Facilmente

1. **Zero APIs Beta / Experimentais**: usa apenas `@minecraft/server` `2.12.0` e `@minecraft/server-ui` `2.4.0` (track estável).
2. **Isolamento Total em Adapters**:
   - Se a Mojang mudar um método de `@minecraft/server`, altere **apenas** `behavior_pack/scripts/adapters/minecraftAdapter.js`.
   - Se mudar algo em `@minecraft/server-ui`, altere **apenas** `behavior_pack/scripts/adapters/uiAdapter.js`.
3. **Sem Hacks de JSON UI**: utiliza apenas `ActionFormData`, `ModalFormData` e `MessageFormData` (estáveis tanto em JSON UI quanto em OreUI).
4. **Mapeamento Seguro de `ModalFormData` v2.x**: `extractModalValues()` descarta entradas `undefined` geradas por `header()`, `label()` e `divider()`, impedindo quebra silenciosa de índices.
5. **IDs Desacoplados de Nomes**: `/tickingarea` usa apenas `tm_xxxxxx` ASCII; acentos/espaços no nome amigável nunca quebram o comando.
6. **Persistência Versionada**: `SCHEMA_VERSION` em `core/config.js` e hook `migrateState()` em `services/persistenceService.js` permitem evoluir o formato salvo sem perder áreas dos jogadores.

## Checklist de Upgrade (Quando sair Bedrock 27.x ou `@minecraft/server` 3.x)

1. Faça backup de `worlds/<mundo>/`.
2. Verifique as notas oficiais da Microsoft Learn para:
   - Nova versão estável de `@minecraft/server`
   - Nova versão estável de `@minecraft/server-ui`
   - `min_engine_version` interno no `manifest.json` (`[1, 26, 70]` → próximo release oficial)
3. Atualize os campos em `behavior_pack/manifest.json` e `resource_pack/manifest.json` (mantenha `format_version: 2` até a v3 sair oficialmente de preview).
4. Se houver mudança de assinatura na API:
   - Atualize apenas `adapters/minecraftAdapter.js` e/ou `adapters/uiAdapter.js`.
   - Atualize os mocks correspondentes em `tests/mocks/mockMinecraft.js`.
5. Rode:
   ```bash
   npm run build
   ```
6. Teste em um mundo cópia no BDS: abrir Radar, criar prévia, confirmar, pausar, reativar, reiniciar o BDS (confirmar persistência) e validar o Console Admin.
