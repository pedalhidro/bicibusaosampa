# Bici Busão Sampa

Mapa ao vivo dos ônibus e trilhos da Grande São Paulo que levam bicicleta, em
[busao.bicisampa.info](https://busao.bicisampa.info).

- **Metrô e trens** (linhas 1 a 15 e 17): linhas finas na cor da situação da
  bicicleta agora, sobre um contorno escuro (o símbolo de ferrovia dos mapas), para
  não se confundirem com os itinerários de ônibus:
  - 🟢 verde: liberada
  - 🟡 amarelo: a linha opera, mas está fora do horário da bici
  - 🔴 vermelho: a linha está fechada ou paralisada

  O status sai dos horários de operação e das regras de bicicleta de cada operadora,
  combinados com o status operacional ao vivo das linhas. As estações aparecem a
  partir do zoom 12, com o símbolo do Metrô ou da CPTM.
- **Ônibus SPTrans**: posição ao vivo (Olho Vivo) de todos os superarticulados de
  23 m, os únicos com suporte para bicicleta
  ([Portaria SMT 32/2016](https://legislacao.prefeitura.sp.gov.br/leis/portaria-secretaria-municipal-de-mobilidade-e-transportes-32-de-7-de-maio-de-2016)).
  Os superarticulados elétricos não têm suporte e ficam de fora.
  - Cada ônibus é uma caixa com uma seta apontando o sentido da viagem.
  - A cor do ônibus, do itinerário e do código da linha combina duas perguntas:

    | | Linha habitual dos superarticulados | Fora da rota habitual |
    |---|---|---|
    | **Bici liberada agora** | 🟩 verde | 🟪 roxo |
    | **Fora do horário da bici** | 🟨 amarelo | 🟧 laranja |

  - "Linha habitual" é uma linha em que os superarticulados rodam normalmente, com
    itinerário no mapa. Um ônibus com suporte em outra linha
    aparece como **fora da rota habitual**: o itinerário dessa linha é
    carregado na hora e ela é listada à parte no painel.
  - Os itinerários têm 10 m de largura no chão (no mínimo 1,5 px na tela) e ficam
    deslocados, para que sentidos e linhas no mesmo corredor apareçam lado a lado.
- **Ônibus seletivos da EMTU**: posição ao vivo e itinerário das 20 linhas
  seletivas intermunicipais (ônibus rodoviários, só passageiros sentados), em
  azul-petróleo e com cantos retos. A bici vai no bagageiro, se houver espaço. A EMTU
  não publica regra nem horário para bicicletas nesses ônibus, então o mapa não dá
  um status: confirme com o motorista. O planejador de viagens usa essas linhas com a
  bici a qualquer hora, com horários estimados.

- **Bicicletários e paraciclos** de toda a Grande SP (os 39 municípios da RMSP),
  do OpenStreetMap e da lista oficial da Prefeitura (GeoSampa). O bicicletário
  (casinha) aparece a partir do zoom 12, e o paraciclo (círculo) a partir do 14. A cor diz
  se dá para deixar a bici ali agora, e em que condições:
  - 🟢 verde: livre, gratuito e sem cadastro
  - 🔵 azul: gratuito, com cadastro no local (documento com foto; a CPTM pede também
    comprovante de residência). É o caso dos bicicletários de estações e terminais.
  - 🩷 rosa: pago
  - ⚪ cinza: só clientes ou autorizados
  - 🔴 vermelho: fechado agora, pelo horário informado no OpenStreetMap

  Nas estações da ViaQuatro e da ViaMobilidade com bicicletário, o número embaixo do
  ícone da estação é quantas vagas estão livres agora: 🟢 verde quando há vagas, 🟡
  amarelo quando restam poucas (10% ou menos) e 🟠 laranja quando lotou. O popup da
  estação traz o horário do bicicletário e o gráfico das vagas livres nas últimas 24
  horas. O número aparece com a camada Bicicletários ligada e some quando o
  bicicletário está fechado. **Por enquanto esses números são simulados**, em teste,
  até a integração com a operadora; o app avisa isso no popup e na legenda.

  Nos terminais de ônibus da SPTrans com bicicletário, o número junto ao ícone do
  terminal é uma **previsão** de vagas livres para a próxima hora: 🟢 verde quando deve
  ter vaga, 🟡 amarelo quando pode lotar. Os números pequenos ao lado, na notação dos
  físicos (5 com +2 em cima e −4 embaixo), dizem quantas pode haver a mais ou a menos.
  O número fica embaixo do ícone; se ali cobriria um vizinho (uma estação colada ao
  terminal), vai para cima ou para o lado. O popup do terminal traz
  a faixa em volta desse número e o gráfico das próximas 24 horas. Não é contagem ao vivo: é uma tabela
  por terminal, tipo de dia e hora (`public/data/terminal-spaces.json`), calculada dos
  registros de entrada e saída cedidos pela SMT pela Lei de Acesso à Informação (pedido
  105831), até 2/12/2026. A faixa cobriu cerca de 90% das horas em meses fora da
  calibração. Quando o bicicletário já chegou a menos de 10% da lotação naquele
  horário, o popup avisa "Pode lotar", de propósito do lado cauteloso. Feriado conta
  como domingo; Natal, janeiro e Carnaval ainda não aparecem nos registros.

  Estacionamentos privados ficam de fora. O popup mostra operador, vagas, se é
  coberto, até quando fica aberto e o link para corrigir os dados no OpenStreetMap.
- **Terminais de ônibus** (GeoSampa): os da SPTrans (cinza-azulado), os
  metropolitanos da EMTU (azul-petróleo) e os rodoviários (cinza), junto com as
  estações a partir do zoom 12. O popup diz o bicicletário mais próximo (até 200 m).
- **Ônibus de piso baixo** (camada opcional, desligada no início): todos os ônibus
  SPTrans de piso baixo ao vivo, de qualquer linha, como pontos azuis a partir do
  zoom 12. Saem do cadastro da frota da SPTrans (10/04/2026), que diz a porta de
  embarque em nível; os demais ônibus da frota são de piso alto, com elevador.

O botão de camadas, no canto superior direito, tem quatro abas: Camadas, Legenda, Ajustes e Info (o que é o app e de onde vêm os dados). Em **Camadas**: o mapa
de fundo (OpenStreetMap, OpenStreetMap claro, Positron e Voyager da CARTO, ou nenhum), o topográfico colorido
por cima, e liga e desliga trilhos, estações e terminais, os ônibus da SPTrans
(itinerários e ônibus ao vivo), os da EMTU, bicicletários, paraciclos e os ônibus de
piso baixo. Os da EMTU, os paraciclos e os de piso baixo começam desligados. Em **Legenda**: o que cada
cor e forma quer dizer. No canto do mapa ficam só os créditos obrigatórios (OpenStreetMap e, com os mapas da
CARTO, a CARTO), ao lado de um resumo do que está ao vivo (toque nele para ver as linhas).

Ao abrir, o app pergunta **o que você quer fazer** (dá para desmarcar "Mostrar esta
tela nas próximas vezes"): explorar o entorno,
chegar num lugar de bicicleta ou chegar num lugar com acessibilidade (por enquanto só
o mapa: ônibus de piso baixo, estações e terminais). A escolha ajusta as camadas e o
menu, e dá para mudar depois na aba **Ajustes** do botão de camadas, que também volta
tudo ao padrão.

O **planejador de viagens** tem estilos de rota de bici (padrão, ciclovias primeiro,
menos subidas, mais direto) e preferências marcáveis, escritos como os *custom
models* do GraphHopper em [public/data/bike-models.json](public/data/bike-models.json);
em "Personalizado" dá para escrever as próprias regras. Também dá para escolher quais
transportes usar (ônibus SPTrans, metrô e trens, seletivos EMTU).

Os outros ônibus intermunicipais (EMTU, hoje Artesp) não aparecem porque não aceitam
bicicleta a bordo.

## Regras usadas

| Sistema | Dias úteis | Sábado | Domingo e feriado |
|---|---|---|---|
| Metrô, ViaQuatro, ViaMobilidade, CPTM, TIC Trens, LinhaUni | 10h–16h e 21h até o fechamento | dia todo | dia todo |
| Ônibus SPTrans (superarticulados) | 10h01–15h59 e 19h01–5h59 | a partir das 14h | dia todo |
| Seletivos EMTU (bagageiro) | sem regra publicada | sem regra publicada | sem regra publicada |

Os horários de operação de cada linha ficam em
[public/data/rail-lines.json](public/data/rail-lines.json). O Metrô roda 24h de
sábado para domingo nas linhas 1, 2, 3 e 15 até 31/01/2027 (fase experimental). As
linhas 6 e 17 estão em operação reduzida.

Os feriados considerados são os nacionais, o estadual (9/7) e os municipais de São
Paulo (25/1 e Corpus Christi). Carnaval é ponto facultativo e não entra.

## Quais ônibus aparecem

A SPTrans não publica quais ônibus têm suporte para bicicleta. Usamos o cadastro da
frota (`assets/00_businfo_consolidado.csv`): os veículos da cidade de São Paulo do
tipo "Articulado 23m" (cerca de 1.400) viram a lista de prefixos em
[data/bike-fleet.json](data/bike-fleet.json), gerada por `npm run build:data -- fleet`.
O tipo "E-Articulado 23m" (elétrico) fica de fora.

As linhas habituais desses ônibus ficam em
[public/data/bike-buses.json](public/data/bike-buses.json). Para atualizar a lista
com o que está rodando agora (de preferência num horário de pico):

```sh
node scripts/suggest-lines.mjs           # mostra as linhas e quantos superarticulados há em cada uma
node scripts/suggest-lines.mjs --write   # acrescenta as linhas regulares (3+ ônibus e 20%+ da frota da linha)
```

## GTFS dos seletivos da EMTU

A EMTU não publica um GTFS atual. Montamos um para as linhas seletivas, em
[busao.bicisampa.info/data/gtfs/emtu-seletivo.zip](https://busao.bicisampa.info/data/gtfs/emtu-seletivo.zip),
regenerado toda semana a partir do feed dos apps da EMTU: pontos, itinerários,
partidas por tipo de dia e tempo de viagem de cada sentido. Os horários nas paradas
do meio são estimados pela distância ao longo do itinerário (`timepoint=0`); feriados
seguem a tabela de domingo. Todas as viagens têm `bikes_allowed=1` (bici no bagageiro,
sem regra publicada pela EMTU).

## Como funciona

O visual (cores, tokens, regras e decisões de design) está em [DESIGN.md](DESIGN.md).

```
public/                       site estático (Leaflet)
  data/rail-lines.json        linhas, cores, horários de operação e regras de bicicleta
  data/bike-buses.json        linhas habituais dos superarticulados e regras da SPTrans
  data/rail.geojson           trilhos e estações (gerado, OpenStreetMap)
  data/bus-routes.geojson     itinerários das linhas habituais (gerado, GTFS SPTrans)
  data/bus-stops.geojson      pontos de parada dessas linhas (gerado, GTFS SPTrans; não vão
                              mais para o mapa, densos demais, mas seguem para reúso)
  data/bike-parking.geojson   bicicletários e paraciclos (gerado, OpenStreetMap + GeoSampa)
  data/bus-terminals.geojson  terminais de ônibus (gerado, GeoSampa)
  data/bike-models.json       estilos de rota de bici do planejador (editado à mão)
  sobre.html                  página "sobre" em /sobre, com a regra e as linhas de cada sistema
                              (gerada dos três .json de linhas: npm run build:about)
  data/lines/<código>.json    itinerário e pontos de cada linha da SPTrans, para as que
                              aparecem fora da rota habitual (gerado, GTFS SPTrans)
  data/emtu-seletivo.json     linhas seletivas da EMTU (do relatório tarifário) e regra
  data/emtu-routes.geojson    itinerários dessas linhas (gerado, feed da EMTU)
  data/emtu-stops.geojson     pontos dessas linhas (gerado, feed da EMTU)
  data/gtfs/emtu-seletivo.zip GTFS dessas linhas (gerado, feed da EMTU; horários nas
                              paradas estimados pela distância), livre para reúso
data/bike-fleet.json          prefixos dos ônibus com suporte (gerado, cadastros da frota)
data/low-floor-fleet.json     prefixos dos ônibus de piso baixo (gerado, "Frota cadastrada" da SPTrans)
functions/api/buses.js        só os ônibus da frota com suporte (cache de 20 s), via relay em produção
functions/api/config.js       configurações públicas do ambiente (chave da CARTO para os mapas de fundo)
functions/api/low-floor.js    ônibus de piso baixo ao vivo (cache de 20 s), via relay em produção
functions/api/emtu-buses.js   ônibus seletivos da EMTU ao vivo (cache de 20 s), via relay
relay/                        relay no Cloud Run: a SPTrans bloqueia o Cloudflare, e o
                              certificado do feed da EMTU venceu (o Cloudflare o recusa)
functions/api/route.js        itinerário via GeoSampa, para linhas que faltam no GTFS (cache de 1 dia)
functions/api/rail-status.js  status ao vivo das linhas (feed usado por trilhos.motiva.com.br, cache de 60 s)
scripts/build-data.mjs        gera os arquivos de dados (geometrias simplificadas a ~2 m)
scripts/parking.mjs           classifica os bicicletários (tipo, acesso, horário)
scripts/suggest-lines.mjs     sugere linhas habituais a partir das posições ao vivo
```

As funções existem porque nem o Olho Vivo, nem o feed de status, nem o GeoSampa
aceitam chamadas diretas do navegador (não têm CORS), e o token da SPTrans precisa
ficar no servidor.

O workflow [refresh-data](.github/workflows/refresh-data.yml) regenera os `.geojson`
toda segunda-feira e sempre que as listas de linhas mudam.

## Desenvolvimento

Precisa de Node 24 e de um token gratuito da API Olho Vivo, criado em
[sptrans.com.br/desenvolvedores](https://www.sptrans.com.br/desenvolvedores/) na
opção "Meus Aplicativos".

```sh
npm install
cp .env.example .env            # e preencha SPTRANS_TOKEN
npm run dev                      # http://localhost:8788
npm test
npm run build:data               # regenera as camadas (ou só uma: -- rail, -- bus, -- emtu, -- parking, -- terminals)
```

Os seletivos da EMTU só aparecem ao vivo com o relay rodando local (ele usa o
`SPTRANS_TOKEN` do `.env`):

```sh
(set -a; . ./.env; RELAY_KEY=teste PORT=8791 node relay/server.mjs) &
npx wrangler pages dev --binding OLHOVIVO_RELAY_URL=http://localhost:8791 --binding OLHOVIVO_RELAY_KEY=teste
```

## Publicação (Cloudflare Pages)

1. **Criar o projeto.** Crie um projeto Pages ligado a este repositório, sem comando
   de build e com diretório de saída `public`. As funções em `functions/` são
   publicadas junto.
2. **Configurar o token.** Nas variáveis do projeto, crie o segredo `SPTRANS_TOKEN`,
   ou rode `npx wrangler pages secret put SPTRANS_TOKEN`.
3. **Ligar o domínio.** Em *Custom domains*, adicione `busao.bicisampa.info`. A zona
   `bicisampa.info` já está no Cloudflare, então o CNAME é criado automaticamente.

Para publicar direto da máquina, sem integração com o Git: `npm run deploy`.

## Fontes

- Regras de bicicleta:
  - [Metrô](https://www.metro.sp.gov.br/sua-viagem/bicicletas/bicicleta-metro/)
  - [CPTM](https://www.cptm.sp.gov.br/cptm/sua-viagem/bicicletas-na-cptm)
  - [ViaQuatro](https://trilhos.motiva.com.br/viaquatro/guia-de-uso/)
  - [ViaMobilidade 5](https://trilhos.motiva.com.br/viamobilidade5/guia-de-uso/)
  - [ViaMobilidade 8 e 9](https://trilhos.motiva.com.br/viamobilidade8e9/guia-de-uso/)
  - [LinhaUni](https://www.linhauni.com.br/guia-do-passageiro)
  - [SPTrans](https://prefeitura.sp.gov.br/web/mobilidade/w/noticias/313171)
- Horários de operação:
  - [Metrô](https://www.metro.sp.gov.br/sua-viagem/horarios/)
  - [operação 24h](https://www.agenciasp.sp.gov.br/metro-de-sao-paulo-estende-operacao-24-horas-nos-fins-de-semana-ate-janeiro-de-2027/)
  - [Linha 17](https://viatrolebus.com.br/2026/09/linha-17-passa-a-operar-ate-as-22h/)
- Dados:
  - [API Olho Vivo](https://www.sptrans.com.br/desenvolvedores/)
  - EMTU: [relatório tarifário RMSP](https://www.emtu.sp.gov.br/EMTU/pdf/RELAT%C3%93RIO%20TARIF%C3%81RIO%20RMSP%20-%20SITE%20%2027.08.25.pdf)
    (lista das linhas seletivas) e `rest-emtu.noxxonsat.com.br` (posições, itinerários e pontos)
  - [GTFS SPTrans (espelho do Mobility Database)](https://files.mobilitydatabase.org/mdb-8/latest.zip)
  - © colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright)
  - [GeoSampa](https://geosampa.prefeitura.sp.gov.br/) (camada `bicicletario_paraciclo`)
  - Regras dos bicicletários:
    [CPTM](https://WWW.CPTM.SP.GOV.BR/sua-viagem/bicicletas-CPTM/Documents/Regulamento%20%20Biciclet%C3%A1rio.pdf),
    [terminais SPTrans](https://diariodotransporte.com.br/2019/08/23/bicicletario-do-terminal-pq-dom-pedro-ll-tera-controle-de-acesso-a-partir-desta-segunda-feira/)
  - Ícones do [Metrô](https://commons.wikimedia.org/wiki/File:Metr%C3%B4-SP_icon.svg)
    e da [CPTM](https://commons.wikimedia.org/wiki/File:CPTM_icon.svg), via Wikimedia Commons

## Licença

[GPL-3.0](LICENSE)
