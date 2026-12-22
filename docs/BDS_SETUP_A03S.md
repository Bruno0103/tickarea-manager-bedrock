# Configuração do BDS no Samsung Galaxy A03s (4 GB RAM)

Este guia otimiza o **Minecraft Bedrock Dedicated Server (BDS)** para rodar com folga em um **Samsung Galaxy A03s** (~1,5 GB Android + ~0,5 GB BDS base + <2 GB livre) preservando conquistas.

## 1. `server.properties` Recomendado

```properties
server-name=Servidor Survival A03s
gamemode=survival
difficulty=normal
allow-cheats=false
max-players=6
online-mode=true
allow-list=true
view-distance=6
tick-distance=4
player-idle-timeout=30
default-player-permission-level=member
compression-threshold=1
```

Notas críticas:
- **`allow-cheats=false`**: obrigatório para manter conquistas ativas no mundo! Os comandos `/tickingarea` são executados pelo **Script API no contexto de servidor (`dimension.runCommand`)**, funcionando mesmo com `allow-cheats=false`.
- **`tick-distance=4`**: menor valor permitido no BDS — economiza muita RAM e CPU para compensar as ticking areas ativas.
- **`view-distance=6` a `8`**: reduz picos de memória quando jogadores exploram terrenos novos.
- **`max-players=6`**: recomendado para manter estabilidade abaixo de 2 GB livres no A03s.

## 2. Permissões Sem Cheats (`permissions.json`)

Em vez de ligar cheats, adicione seu XUID como `operator` no arquivo `permissions.json` na raiz do BDS:

```json
[
  {
    "permission": "operator",
    "xuid": "SEU_XUID_AQUI"
  }
]
```

> **Como obter o item de Admin sem cheats?**
> Entre no servidor, crafte o **Radar de Chunks** (`tickmap:controller`), abra-o e clique em **`★ + Obter Item Admin`**. O `authService` valida seu `PlayerPermissionLevel.Operator` e entrega `tickmap:admin_controller` diretamente no inventário!

## 3. Instalação do Add-on (Cliente Direto `.mcaddon` e BDS)

O arquivo `TickAreaManager_v1.0.0.mcaddon` (em `dist/TickAreaManager_v1.0.0.mcaddon` e copiado na raiz do workspace) segue o **padrão oficial Mojang `.mcaddon`**, contendo `TickAreaManager_BP.mcpack` e `TickAreaManager_RP.mcpack` na raiz do arquivo.

### Método A — Abrir e Instalar Diretamente no Minecraft (Android, Windows e iOS)

Ideal para jogar localmente, testar ou preparar o mundo antes de enviá-lo para o BDS:

1. **Importe `TickAreaManager_v1.0.0.mcaddon`**:
   - **Android**: toque no arquivo no gerenciador de arquivos (*Meus Arquivos*, *Files* ou *ZArchiver*) e selecione **Abrir com → Minecraft** (garanta que não haja `.zip` extra no fim do nome).
   - **Windows (10/11)**: dê **duplo clique** no arquivo `TickAreaManager_v1.0.0.mcaddon`.
   - **iOS / iPadOS**: abra no app **Arquivos** (*Files*) e toque no arquivo (ou use **Compartilhar → Minecraft**).
2. O Minecraft exibirá **Importação iniciada** e importará automaticamente o **Behavior Pack** e o **Resource Pack**.
3. Nas configurações do mundo (**Sobrevivência**, **Cheats OFF**, **Experimentos OFF**):
   - Abra **Pacotes de Comportamento** → **Disponíveis / Meus Pacotes** → ative **TickArea Manager (Comportamento)**.
   - Por causa da dependência declarada no `manifest.json`, ativar o **Behavior Pack puxa e ativa automaticamente o Resource Pack (`TickArea Manager (Recursos)`)** em *Pacotes de Recursos*. Confirme na aba *Ativos*.
4. *(Opcional para BDS)*: após criar/configurar o mundo no cliente, copie a pasta do mundo para `worlds/<NomeDoMundo>/` no BDS.

### Método B — Instalação Manual Direta no BDS

Para instalar diretamente nas pastas do servidor dedicado usando os `.mcpack` (ou pastas `behavior_pack/` e `resource_pack/`):

1. Extraia `dist/TickAreaManager_BP_v1.0.0.mcpack` (ou copie `behavior_pack/`) para: `behavior_packs/tickarea_manager/` (com `manifest.json` diretamente dentro dessa pasta).
2. Extraia `dist/TickAreaManager_RP_v1.0.0.mcpack` (ou copie `resource_pack/`) para: `resource_packs/tickarea_manager/` (com `manifest.json` diretamente dentro dessa pasta).
3. Ative no mundo editando `worlds/<NomeDoMundo>/world_behavior_packs.json`:

```json
[
  {
    "pack_id": "a7f3c910-4b2e-4d8a-9c11-7e5a2b010001",
    "version": [1, 0, 0]
  }
]
```

4. E `worlds/<NomeDoMundo>/world_resource_packs.json`:

```json
[
  {
    "pack_id": "a7f3c910-4b2e-4d8a-9c11-7e5a2b020001",
    "version": [1, 0, 0]
  }
]
```

## 4. Checklist de Preservação de Conquistas

- [x] `allow-cheats=false` no `server.properties`
- [x] Nenhum experimento ativado (Beta APIs, Holiday Creator Features, etc. todos **OFF**)
- [x] Mundo criado e mantido sempre em `survival` (nunca aberto em `creative`)
- [x] Ambos `manifest.json` possuem `"metadata": { "product_type": "addon" }` e `format_version: 2`
- [x] Dependências apontam apenas para versões estáveis (`@minecraft/server: 2.12.0`, `@minecraft/server-ui: 2.4.0`)

## 5. Ajuste Fino de Desempenho no Galaxy A03s

Pelo **Console Admin (`tickmap:admin_controller`) → Limites, Economia & Partículas**:

- Se notar TPS abaixo de `17.5`:
  1. Ative o **Modo de Economia**: `Ativo com Qualquer Jogador Online` (zera o custo quando ninguém está jogando!).
  2. Reduza **Máx. Chunks Globais** de `24` para `16` ou `12`.
  3. Mude **Perfil de Partículas** para `eco` (24 pontos) ou `off`.
- Em caso de emergência (TPS crítico / lag severo): use **Pausa de Emergência** (executa `/tickingarea remove_all` nas 3 dimensões sem apagar os registros para poder reativar depois).

## 6. Limitação Honesta Sobre Conquistas no Bedrock

Conforme documentação oficial da Mojang (março/outubro 2026), em clientes oficiais apenas add-ons distribuídos pelo Marketplace têm garantia total da Mojang para conquistas em todos os contextos; para add-ons externos/próprios, manter `product_type: "addon"`, `allow-cheats=false`, Survival e zero toggles experimentais atende todos os requisitos técnicos locais sem acionar os bloqueios de cheat/experimento no `level.dat`.
