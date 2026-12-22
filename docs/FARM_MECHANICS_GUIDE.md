# Guia de Mecânicas AFK com `/tickingarea` no Bedrock

Entender exatamente o que o comando nativo `/tickingarea` mantém ativo evita frustrações e ajuda a economizar RAM no servidor A03s.

## O que FUNCIONA 100% AFK (sem nenhum jogador por perto)

Todo chunk dentro de uma ticking area recebe **ticks de bloco, random ticks, fluidos, redstone e ticking de entidades já carregadas**, como se houvesse um jogador mantendo o chunk carregado:

- **Plantações e Random Ticks**: trigo, batata, cenoura, beterraba, cana-de-açúcar, bambu, cacto, melancia, abóbora, kelp, fungo do Nether, propagules de mangue, cacau, frutos doces, espalhamento de grama/micélio.
- **Blocos Especiais**: crescimento de brotos de ametista, oxidação de cobre, estalactites enchendo caldeirões, lama secando em argila sobre espeleotema, ovos de tartaruga chocando.
- **Redstone e Automação**: relógios, observadores, comparadores, pistões, dispensers, ejetores, funis, crafters, separadores de itens, sistemas de reset de interações.
- **Fornalhas e Processamento**: fundição contínua de itens e poções em suportes.
- **Mobs já existentes**: aldeões trocando/reabastecendo (desde que não dependam de spawn), carrinhos com funil, sistemas com allays ou gatos já presentes.
- **Exceção de Spawn**: portais do Nether continuam podendo gerar **piglins zumbificados** porque esse evento depende apenas de `randomtickspeed`.

## O que NÃO gera novos spawns sozinho

No Minecraft Bedrock, o **spawn natural de mobs** (hostis e passivos) é calculado em um raio ao redor dos jogadores conectados (**24 a 128 blocos** no `tick-distance` adequado). Portanto, dentro de uma ticking area **sem jogador na região**:

- **Mob Farms hostis (torre de mobs, creeper farm, guardian, slime, witch)** → NÃO geram novos mobs sem jogador próximo.
- **Iron Farms** → mantêm a vila carregada, porém o spawn de novos Iron Golems na prática exige presença/proximidade de jogador na maioria das configurações do Bedrock.

## Como Dimensionar Bem no A03s

| Tipo de Construção | Tamanho Sugerido | Chunks |
|---|---|---|
| Fornalha industrial / clock / reset de interação | `1x1` | 1 chunk |
| Farm média de cana/bambu/cacto/ametista | `1x2` ou `2x2` | 2–4 chunks |
| Base compacta + separador de itens | `2x2` ou `3x3` | 4–9 chunks |

Dica: use a opção **Pausar** no Radar quando uma farm já estiver com o estoque cheio para liberar RAM imediatamente para os demais jogadores.
