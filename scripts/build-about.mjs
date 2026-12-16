#!/usr/bin/env node
// Builds public/sobre.html, the about page: what the map shows, which lines carry bikes
// and under what rule, where the data comes from. It is plain HTML, readable without
// JavaScript, so search engines and people without the app can read the rules.
//
// The rules and the line lists come from the same files the map reads
// (public/data/rail-lines.json, bike-buses.json, emtu-seletivo.json): edit those, then
// run this. A test fails when the page is out of date. The prose lives here.
//
// Usage: node scripts/build-about.mjs   (npm run build:about)
//
// Cloudflare Pages serves sobre.html at /sobre (and redirects /sobre.html there), so
// that is the canonical address. The page has no colour of its own: it reads tokens.css.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'public', 'data');
export const OUT_HTML = join(ROOT, 'public', 'sobre.html');

const SITE = 'https://busao.bicisampa.info';
export const PAGE_URL = `${SITE}/sobre`;
const WIKI_PAGE = 'https://bicisampa.info/wiki/Bici_Bus%C3%A3o_Sampa';

const TITLE = 'Bicicleta no metrô, trem e ônibus de São Paulo · Bici Busão Sampa';
export const DESCRIPTION = 'Quando e onde levar a bicicleta no metrô, no trem e no ônibus da Grande São Paulo: a regra de cada linha, os bicicletários e os dados abertos.';

const readJson = (name) => JSON.parse(readFileSync(join(DATA, name), 'utf8'));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const link = (href, text) => `<a href="${esc(href)}">${esc(text)}</a>`;
const brDate = (iso) => iso.split('-').reverse().join('/');
const MODES = { metro: 'Metrô', train: 'Trem' };

// Who publishes each rule page, for the link text.
const RULE_SITES = [
  ['metro.sp.gov.br', 'Metrô'],
  ['cptm.sp.gov.br', 'CPTM'],
  ['/viaquatro/', 'ViaQuatro'],
  ['/viamobilidade5/', 'ViaMobilidade (linha 5)'],
  ['/viamobilidade8e9/', 'ViaMobilidade (linhas 8 e 9)'],
  ['linhauni.com.br', 'LinhaUni'],
];
const ruleSite = (url) => RULE_SITES.find(([part]) => url.includes(part))?.[1] ?? new URL(url).hostname;

// The files llms.txt lists, in the same order.
const OPEN_DATA = [
  ['rail-lines.json', 'linhas de metrô e trem, cores, horários de operação e regras de bicicleta'],
  ['bike-buses.json', 'linhas habituais dos ônibus com suporte para bicicleta e as regras da SPTrans'],
  ['emtu-seletivo.json', 'linhas seletivas da EMTU e a regra da bicicleta'],
  ['rail.geojson', 'trilhos e estações (OpenStreetMap)'],
  ['bus-routes.geojson', 'itinerários das linhas habituais (GTFS da SPTrans)'],
  ['bus-stops.geojson', 'pontos de parada dessas linhas (GTFS da SPTrans)'],
  ['emtu-routes.geojson', 'itinerários dos seletivos (feed da EMTU)'],
  ['emtu-stops.geojson', 'pontos dos seletivos (feed da EMTU)'],
  ['gtfs/emtu-seletivo.zip', 'GTFS dos seletivos, com horários nas paradas estimados pela distância'],
  ['bike-parking.geojson', 'bicicletários e paraciclos (OpenStreetMap e GeoSampa)'],
  ['bus-terminals.geojson', 'terminais de ônibus (GeoSampa)'],
];

const table = (head, rows) => `<div class="table-wrap"><table>
<thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
<tbody>
${rows.map((cells) => `<tr>${cells.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('\n')}
</tbody>
</table></div>`;

// A line's operating notes ("operação assistida…"), each with its end date when it has one.
const serviceNotes = (line) => line.service
  .filter((s) => s.note)
  .map((s) => (s.until ? `${s.note} (até ${brDate(s.until)})` : s.note))
  .join('; ');

/** The page, from the data files as they are now. */
export function buildAbout({ rail = readJson('rail-lines.json'), buses = readJson('bike-buses.json'), emtu = readJson('emtu-seletivo.json') } = {}) {
  const lead = 'O Bici Busão Sampa é um mapa ao vivo dos ônibus, do metrô e dos trens da Grande São Paulo que levam bicicleta, e dos lugares onde deixar a bici.';
  const railAnswer = rail.bikeRules.summary;
  const busIntro = 'Na cidade de São Paulo, só os ônibus superarticulados de 23 metros têm suporte para bicicleta (Portaria SMT 32/2016). Os superarticulados elétricos não têm suporte.';
  const busAnswer = `${busIntro} ${buses.rules.summary}`;
  const parkingAnswer = 'O mapa mostra os bicicletários e paraciclos dos 39 municípios da Região Metropolitana de São Paulo, a partir do OpenStreetMap e da lista da Prefeitura (GeoSampa), e a cor diz se dá para deixar a bici ali agora e em que condições.';

  const faq = [
    ['Posso levar bicicleta no metrô e no trem de São Paulo?', railAnswer],
    ['Quais ônibus levam bicicleta em São Paulo?', busAnswer],
    ['Onde deixar a bicicleta?', parkingAnswer],
  ];
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AboutPage',
        '@id': `${PAGE_URL}#page`,
        url: PAGE_URL,
        name: TITLE,
        description: DESCRIPTION,
        inLanguage: 'pt-BR',
        isPartOf: { '@id': `${SITE}/#app` },
        about: { '@type': 'WebApplication', '@id': `${SITE}/#app`, name: 'Bici Busão Sampa', url: `${SITE}/` },
        license: 'https://www.gnu.org/licenses/gpl-3.0.html',
      },
      {
        '@type': 'FAQPage',
        '@id': `${PAGE_URL}#faq`,
        inLanguage: 'pt-BR',
        mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
      },
    ],
  };
  // "<" never appears raw inside the script element.
  const jsonLdText = JSON.stringify(jsonLd, null, 2).replace(/</g, '\\u003c');

  const railRows = rail.lines.map((l) => [l.ref, l.name, l.operator, MODES[l.mode] ?? l.mode, serviceNotes(l)]);
  const busRows = buses.lines.map((l) => [l.code, l.name]);
  const emtuRows = emtu.lines.map((l) => [l.code, l.name, l.operator]);

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <!-- Generated by scripts/build-about.mjs from public/data/. Do not edit: run npm run build:about. -->
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>${esc(TITLE)}</title>
  <meta name="description" content="${esc(DESCRIPTION)}">
  <link rel="canonical" href="${PAGE_URL}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Bici Busão Sampa">
  <meta property="og:title" content="${esc(TITLE)}">
  <meta property="og:description" content="${esc(DESCRIPTION)}">
  <meta property="og:url" content="${PAGE_URL}">
  <meta property="og:image" content="${SITE}/icons/icon-512.png">
  <meta property="og:locale" content="pt_BR">
  <meta name="twitter:card" content="summary">
  <link rel="icon" href="/icons/icon-32.png" type="image/png" sizes="32x32">
  <link rel="stylesheet" href="/tokens.css">
  <style>
    body { margin: 0; background: var(--ui-surface-page); color: var(--ui-content-primary); font: var(--ui-type-body); }
    main { max-width: calc(var(--ui-size-panel-md) * 2); margin: 0 auto; padding: var(--ui-space-inset-xl) var(--ui-space-inset-lg); }
    h1 { margin: 0 0 var(--ui-space-gap-md); font: var(--ui-type-title); }
    h2 { margin: var(--ui-space-gap-xl) 0 var(--ui-space-gap-sm); font: var(--ui-type-heading); }
    h3 { margin: var(--ui-space-gap-lg) 0 var(--ui-space-gap-sm); font: var(--ui-type-label); }
    p, ul, .table-wrap { margin: 0 0 var(--ui-space-gap-md); }
    ul { padding-left: var(--ui-space-inset-xl); }
    a { color: var(--ui-accent-default); }
    .cta { display: inline-block; padding: var(--ui-space-inset-sm) var(--ui-space-inset-lg); border-radius: var(--ui-radius-control); background: var(--ui-accent-default); color: var(--ui-accent-on); font: var(--ui-type-label); text-decoration: none; }
    .note { color: var(--ui-content-secondary); font: var(--ui-type-body-sm); }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font: var(--ui-type-body-sm); }
    th, td { padding: var(--ui-space-inset-xs) var(--ui-space-inset-sm) var(--ui-space-inset-xs) 0; border-bottom: thin solid var(--ui-border-default); text-align: left; vertical-align: top; }
    th { font: var(--ui-type-label); }
  </style>
  <script type="application/ld+json">
${jsonLdText}
  </script>
</head>
<body>
  <main>
    <h1>Bici Busão Sampa: a bicicleta no ônibus, no metrô e no trem de São Paulo</h1>
    <p>${esc(lead)}</p>
    <p><a class="cta" href="/">Abrir o mapa</a></p>

    <h2>O que o mapa mostra</h2>
    <ul>
      <li><b>Metrô e trens:</b> cada linha na cor da situação da bicicleta agora, a partir dos horários de operação, das regras das operadoras e da situação das linhas ao vivo.</li>
      <li><b>Ônibus da SPTrans:</b> a posição ao vivo dos superarticulados de 23 metros, os únicos com suporte para bicicleta, e o itinerário de cada linha.</li>
      <li><b>Seletivos da EMTU:</b> a posição ao vivo e o itinerário das linhas seletivas intermunicipais, em que a bici vai no bagageiro.</li>
      <li><b>Bicicletários e paraciclos</b> da Região Metropolitana, com o tipo de acesso e o horário.</li>
      <li><b>Terminais de ônibus</b> e, numa camada opcional, os ônibus de piso baixo.</li>
      <li>Um <b>planejador de viagem</b> que combina bicicleta, ônibus, metrô e trem.</li>
    </ul>

    <h2>${esc(faq[0][0])}</h2>
    <p>${esc(railAnswer)}</p>
    <p>A regra é a mesma nas ${railRows.length} linhas abaixo. No mapa, a linha fica verde quando a bicicleta está liberada, amarela (tracejada) quando a linha opera mas está fora do horário da bici, e vermelha (pontilhada) quando a linha está fechada ou paralisada.</p>
    ${table(['Linha', 'Nome', 'Operadora', 'Tipo', 'Operação'], railRows)}
    <p class="note">Feriados considerados: os nacionais, o estadual (9 de julho) e os municipais de São Paulo (25 de janeiro e Corpus Christi). O Carnaval é ponto facultativo e não conta.</p>
    <p class="note">Regras publicadas pelas operadoras: ${rail.bikeRules.sources.map((u) => link(u, ruleSite(u))).join(', ')}.</p>

    <h2>${esc(faq[1][0])}</h2>
    <p>${esc(busIntro)}</p>
    <p>${esc(buses.rules.summary)} Fonte: ${link(buses.rules.source, 'Portaria SMT 32/2016')}.</p>
    <p>A SPTrans não publica quais ônibus ou linhas têm suporte. As ${busRows.length} linhas abaixo são aquelas em que os superarticulados rodam normalmente. Um ônibus com suporte em outra linha também aparece no mapa, marcado como fora da rota habitual.</p>
    <p>A cor do ônibus e do itinerário responde a duas perguntas: verde é linha habitual com a bici liberada agora; amarelo, linha habitual fora do horário da bici; roxo, fora da rota habitual com a bici liberada; laranja, fora da rota habitual e fora do horário.</p>
    ${table(['Linha', 'Itinerário'], busRows)}

    <h3>Seletivos da EMTU (ônibus intermunicipais com bagageiro)</h3>
    <p>${esc(emtu.rules.summary)}</p>
    <p>Essa é a orientação do mapa, não uma regra oficial; por isso os seletivos não ganham cor de liberado ou fora do horário. Os outros ônibus intermunicipais não aparecem porque não aceitam bicicleta a bordo.</p>
    ${table(['Linha', 'Itinerário', 'Operadora'], emtuRows)}
    <p class="note">Lista das linhas: ${link(emtu.rules.source, 'Relatório Tarifário RMSP da EMTU')}, serviço seletivo.</p>

    <h2>${esc(faq[2][0])}</h2>
    <p>${esc(parkingAnswer)}</p>
    <ul>
      <li><b>Verde:</b> livre, gratuito e sem cadastro.</li>
      <li><b>Azul:</b> gratuito, com cadastro no local (documento com foto; a CPTM pede também comprovante de residência). É o caso dos bicicletários de estações e terminais.</li>
      <li><b>Rosa:</b> pago.</li>
      <li><b>Cinza:</b> só clientes ou pessoas autorizadas.</li>
      <li><b>Vermelho</b> (ícone riscado): fechado agora, pelo horário informado no OpenStreetMap.</li>
    </ul>
    <p>O bicicletário é uma casinha e aparece a partir do zoom 12; o paraciclo é um círculo e aparece a partir do zoom 14. Estacionamentos privados ficam de fora.</p>
    <p class="note">O número de vagas livres mostrado nas estações da ViaQuatro e da ViaMobilidade é, por enquanto, simulado, em teste, até a integração com a operadora.</p>
    <p>Nos terminais de ônibus da SPTrans com bicicletário, o número junto ao ícone do terminal é uma previsão de vagas livres para a próxima hora; o popup do terminal traz a faixa em volta desse número e as 24 horas seguintes. Não é contagem ao vivo: ela vem dos registros de entrada e saída cedidos pela Secretaria Municipal de Mobilidade Urbana e Transporte pela Lei de Acesso à Informação (pedido 105831), até 2 de dezembro de 2026. Quando o bicicletário já chegou perto da lotação naquele horário, o aviso é "Pode lotar".</p>

    <h2>Como usar o mapa</h2>
    <ul>
      <li>Ao abrir, o mapa pergunta o que você quer fazer: explorar o entorno, chegar num lugar de bicicleta ou chegar com acessibilidade. A escolha ajusta as camadas e o menu.</li>
      <li>O botão de camadas tem quatro abas: <b>Camadas</b> (mapa de fundo e o que aparece), <b>Legenda</b> (o que cada cor e forma quer dizer), <b>Ajustes</b> e <b>Info</b> (de onde vêm os dados).</li>
      <li>Toque num ônibus, numa estação, numa linha ou num bicicletário para ver os detalhes.</li>
      <li>Em <b>Planejar viagem</b>, escolha origem e destino pela busca ou tocando no mapa. Dá para escolher o estilo da rota de bici, quais transportes usar e compartilhar a viagem por um link.</li>
      <li>O mapa pode ser instalado no celular como aplicativo.</li>
    </ul>

    <h2>De onde vêm os dados?</h2>
    <ul>
      <li>${link('https://www.sptrans.com.br/desenvolvedores/', 'SPTrans')}: ônibus ao vivo (Olho Vivo), linhas e horários (GTFS) e o cadastro da frota.</li>
      <li>${link('https://www.emtu.sp.gov.br/', 'EMTU')}: seletivos ao vivo, itinerários e pontos.</li>
      <li>${link('https://trilhos.motiva.com.br/', 'Motiva')}: situação ao vivo das linhas de metrô e trem.</li>
      <li>${link('https://geosampa.prefeitura.sp.gov.br/', 'GeoSampa')} (Prefeitura de São Paulo): bicicletários e terminais.</li>
      <li>${link('https://www.openstreetmap.org/copyright', 'OpenStreetMap')}: mapa de fundo, trilhos, estações, ruas e bicicletários (© colaboradores do OpenStreetMap).</li>
    </ul>

    <h2>Dados abertos</h2>
    <p>Os arquivos que o mapa lê são estáticos e livres para reúso. As camadas geradas são refeitas toda segunda-feira.</p>
    <ul>
${OPEN_DATA.map(([file, what]) => `      <li>${link(`/data/${file}`, file.split('/').pop())}: ${esc(what)}.</li>`).join('\n')}
      <li>${link('/llms.txt', 'llms.txt')}: o resumo do site para agentes e modelos de linguagem.</li>
    </ul>

    <h2>Código e licença</h2>
    <p>O Bici Busão Sampa é software livre, sob a licença GPL-3.0 ou posterior. O código está em ${link('https://github.com/pedalhidro/bicibusaosampa', 'github.com/pedalhidro/bicibusaosampa')}.</p>

    <h2>Veja também</h2>
    <ul>
      <li>${link('https://bicisampa.info/', 'Bicicleta no Sítio Urbano de São Paulo')}: a wiki sobre a bicicleta em São Paulo, com a ${link(WIKI_PAGE, 'página do Bici Busão Sampa')}.</li>
      <li>${link('https://levabici.pedalhidrografi.co/', 'levabici')}: avaliações de quem levou a bicicleta em ônibus rodoviário, avião, trem e barca no Brasil.</li>
      <li>${link('https://amora.pedalhidrografi.co/', 'amora')}: o mapa dos passeios do Pedal Hidrográfico, que usa as camadas deste mapa.</li>
    </ul>
    <p><a class="cta" href="/">Abrir o mapa</a></p>
  </main>
  <script src="/vendor/atencao/atencao.js"></script>
  <script type="module" src="/js/attention.js"></script>
</body>
</html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(OUT_HTML, buildAbout());
  console.log('about → public/sobre.html');
}
