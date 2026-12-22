# TickArea Manager — Add-on Bedrock (26.70 / 26.71)

Gerenciador ultra-leve de `/tickingarea` para **Minecraft Bedrock Edition 26.70 / 26.71** (engine `[1, 26, 70]`), projetado especificamente para servidores dedicados (BDS) rodando em hardware modesto como o **Samsung Galaxy A03s (4 GB RAM total, <2 GB livre)**, **100% amigável a conquistas**, sem APIs experimentais/beta e sem hacks de JSON UI.

## Destaques Técnicos

- **Exclusivamente `/tickingarea`**: nenhuma entidade fantasma de chunk-loading, nenhum bloco customizado pesado, zero loops de tick contínuos em idle.
- **APIs Estáveis Oficiais**:
  - `@minecraft/server` `2.12.0` (isolado exclusivamente em `adapters/minecraftAdapter.js`)
  - `@minecraft/server-ui` `2.4.0` (isolado exclusivamente em `adapters/uiAdapter.js`)
  - `manifest.json` `format_version: 2`, `min_engine_version: [1, 26, 70]`, `metadata.product_type: "addon"`
- **Arquitetura Modular + Pub/Sub Assíncrono**: módulos independentes comunicando-se via `TopicBus` (com batching por tick e isolamento de erros) e governança centralizada no `GlobalStore`.
- **Mapa Visual Uniforme + Partículas Unicast**:
  - Mapa top-down em grade `7x7`, `9x9` ou `11x11` usando exclusivamente blocos `■` coloridos (alinhamento idêntico em Android, PC, Console e OreUI).
  - Demarcação pré-confirmação com partícula customizada leve (`tickmap:boundary_marker`) enviada **apenas para o jogador que está marcando/inspecionando**, com intervalo `clearRun` automático quando não há prévias ativas (consumo **0** em idle).
- **Dois Itens de Controle**:
  - **Radar de Chunks (`tickmap:controller`)**: craftável em sobrevivência (Cobre + Redstone + Bússola).
  - **Console Admin de Chunks (`tickmap:admin_controller`)**: não-craftável, entregue diretamente sem cheats a Operadores / tag `tickmap_admin` / lista de admins.
- **Sobrevivência a Versionamento**: zero APIs `-beta`/`-rc`, zero hacks de UI, IDs de comando sanitizados (`tm_xxxxxx`) separados do nome amigável, persistência fragmentada (`<= 16 KB` por shard) em Dynamic Properties.

## Instalação Direta (`TickAreaManager_v1.0.0.mcaddon`)

O arquivo pronto para abrir e instalar diretamente no **Minecraft Bedrock 26.70 / 26.71** é gerado em `dist/TickAreaManager_v1.0.0.mcaddon` (com cópia de conveniência na raiz do workspace em `../TickAreaManager_v1.0.0.mcaddon`). Ele segue o **padrão oficial Mojang `.mcaddon`**, contendo `TickAreaManager_BP.mcpack` e `TickAreaManager_RP.mcpack` diretamente na raiz do arquivo — um único toque ou duplo clique importa ambos os pacotes.

### 1. Abrir e importar no Minecraft

- **Android**:
  1. Localize `TickAreaManager_v1.0.0.mcaddon` no gerenciador de arquivos (*Meus Arquivos*, *Files* ou *ZArchiver*).
  2. Toque no arquivo e escolha **Abrir com → Minecraft**. *(Se o navegador/gerenciador renomear para `.mcaddon.zip`, remova o `.zip` do final antes de abrir.)*
  3. Aguarde as notificações **Importação iniciada** e **Importação bem-sucedida** (serão importados o Behavior Pack e o Resource Pack).
- **Windows (10/11)**:
  1. Dê **duplo clique** em `TickAreaManager_v1.0.0.mcaddon` no Explorador de Arquivos.
  2. O Minecraft Bedrock abrirá automaticamente e importará o Behavior Pack e o Resource Pack em sequência.
- **iOS / iPadOS**:
  1. Salve `TickAreaManager_v1.0.0.mcaddon` no app **Arquivos** (*Files*).
  2. Toque no arquivo ou use o botão **Compartilhar → Minecraft**.
  3. O Minecraft abrirá e importará os dois pacotes automaticamente.

### 2. Ativar no Mundo (sem desativar conquistas)

1. Em **Jogar**, edite o mundo desejado (ou crie um novo mundo em **Sobrevivência** com **Cheats DESATIVADOS** e **Experimentos DESATIVADOS**).
2. Abra **Pacotes de Comportamento** (*Behavior Packs*) → **Disponíveis / Meus Pacotes** → selecione **TickArea Manager (Comportamento)** e clique em **Ativar**.
3. **Vínculo automático BP → RP**: o Behavior Pack declara dependência direta no UUID do Resource Pack no `manifest.json`; ao ativar o BP, o Minecraft **puxa e ativa o Resource Pack automaticamente**. Basta conferir em **Pacotes de Recursos → Ativos** que **TickArea Manager (Recursos)** já está listado.
4. Entre no mundo e crafte o **Radar de Chunks** (`tickmap:controller`) abaixo.

*(Para servidor dedicado BDS no Galaxy A03s, consulte [docs/BDS_SETUP_A03S.md](docs/BDS_SETUP_A03S.md).)*

## Receita do Radar de Chunks

Na bancada de trabalho (`crafting_table`):

```
[   ] [ C ] [   ]   C = Barra de Cobre (minecraft:copper_ingot)
[ R ] [ B ] [ R ]   R = Pó de Redstone (minecraft:redstone)
[   ] [ C ] [   ]   B = Bússola (minecraft:compass)
```

## Estrutura do Projeto

```
tickingarea-addon/
├── behavior_pack/
│   ├── manifest.json
│   ├── pack_icon.png
│   ├── texts/                  # languages.json, pt_BR.lang e en_US.lang do BP
│   ├── items/                  # tickmap:controller e tickmap:admin_controller
│   ├── recipes/                # receita de sobrevivência do Radar
│   └── scripts/
│       ├── main.js             # Composition root fino (zero lógica de negócio)
│       ├── core/               # config, chunkMath, topicBus, globalStore (puros)
│       ├── adapters/           # ÚNICO ponto de import de @minecraft/*
│       └── services/           # 8 serviços independentes via Pub/Sub
├── resource_pack/
│   ├── manifest.json
│   ├── pack_icon.png
│   ├── particles/              # boundary_marker.particle.json (unlit, tintável)
│   ├── textures/               # ícones pixel-art 16x16 + textura partícula 8x8
│   └── texts/                  # languages.json, pt_BR.lang e en_US.lang do RP
├── docs/                       # Documentação completa (evita releitura de código)
├── scripts/                    # build-assets.mjs, validate.mjs, package.mjs
├── tests/                      # Testes unitários e integração (node:test)
└── dist/                       # .mcaddon oficial (BP+RP .mcpack) e .mcpack individuais
```

## Comandos

```bash
npm run build:assets   # Gera os 5 PNGs pixel-art em Node.js puro
npm run validate       # Valida manifests, traduções BP/RP, itens/ícones, partículas, adapters, sintaxe e docs
npm test               # Executa toda a suíte node:test
npm run package        # Gera dist/TickAreaManager_BP/RP_v1.0.0.mcpack, dist/TickAreaManager_v1.0.0.mcaddon e cópia na raiz do workspace
npm run build          # Executa todo o pipeline acima em sequência
```

## Índice da Documentação

- [Arquitetura e Orçamento A03s](docs/ARCHITECTURE.md)
- [Catálogo Completo de Tópicos Pub/Sub](docs/TOPICS_CATALOG.md)
- [Referência Mestre de APIs](docs/API_REFERENCE.md)
- [Guia de Instalação no BDS (Samsung Galaxy A03s)](docs/BDS_SETUP_A03S.md)
- [Guia de Mecânicas AFK de Farms no Bedrock](docs/FARM_MECHANICS_GUIDE.md)
- [Guia de Sobrevivência a Atualizações](docs/VERSION_SURVIVAL.md)
- [Changelog](docs/CHANGELOG.md)
- Documentação individual de todos os 15 módulos JS em [`docs/modules/`](docs/modules/)
