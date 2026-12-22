// Gera index.html, en/index.html, 404.html, sitemap.xml e robots.txt a partir de pt.json e en.json.
// Uso: node gerador/gerar.mjs [--conteudo <pasta>] [--saida <pasta>] [--conferir]
// Com --conferir nada é escrito: sai com código 1 se a pasta de saída estiver desatualizada.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const SITE = 'https://guidesiderio.github.io/';
const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ARQUIVOS_ESTATICOS = ['site.css', 'icone.svg', 'foto.jpg', 'og.png', 'fontes/inter.woff2', 'fontes/OFL.txt'];
// Captura de entrega ou projeto: assets/projetos/<id>.webp, com o texto alternativo em rotulos.json.
const arquivoDaCaptura = (id) => `projetos/${id}.webp`;
const PAGINAS = {
  pt: { lang: 'pt-BR', locale: 'pt_BR', url: SITE, base: './', outra: 'en/', arquivo: 'index.html', curriculo: 'curriculo/curriculo-guilherme-desiderio.pdf' },
  en: { lang: 'en', locale: 'en_US', url: `${SITE}en/`, base: '../', outra: '../', arquivo: 'en/index.html', curriculo: 'curriculo/resume-guilherme-desiderio.pdf' },
};
const SECOES_COM_ID = ['experiencias', 'entregas', 'projetos'];

class ErroDeConteudo extends Error {}

// ---------- Validação ----------

const texto = (v) => (typeof v === 'string' && v.trim() ? null : 'precisa ser um texto não vazio');
const padrao = (regex, formato) => (v) =>
  typeof v === 'string' && regex.test(v) ? null : `precisa estar no formato ${formato}`;
const anoMes = padrao(/^\d{4}-(0[1-9]|1[0-2])$/, '"AAAA-MM"');
const semestre = padrao(/^\d{4}\.[12]$/, '"AAAA.S", com S igual a 1 ou 2');
const booleano = (v) => (typeof v === 'boolean' ? null : 'precisa ser true ou false');
const ano = (v) =>
  Number.isInteger(v) || (typeof v === 'string' && v.trim()) ? null : 'precisa ser um ano';
const identificador = padrao(/^[\w-]+$/, 'de letras sem acento, números e hífen, sem espaço');
const endereco = (v) =>
  typeof v === 'string' && /^https?:\/\//.test(v) && URL.canParse(v)
    ? null
    : 'precisa ser um endereço http ou https';
const enderecoOuEmail = (v) =>
  typeof v === 'string' && /^mailto:[^\s@?]+@[^\s@?]+$/.test(v) ? null : endereco(v) && `${endereco(v)}, ou mailto:`;
const ouNulo = (regra) => ({ ouNulo: regra });
const lista = (regra, minimo = 1) => ({ lista: regra, minimo });

const LINK = { rotulo: texto, url: endereco };
const ESTRUTURA = {
  idioma: texto,
  seo: { titulo: texto, descricao: texto },
  perfil: { nome: texto, titulo: texto, resumo: lista(texto), local: texto, disponibilidade: texto },
  links: lista({ rotulo: texto, url: enderecoOuEmail }),
  experiencias: lista({
    id: identificador, cargo: texto, organizacao: texto, inicio: anoMes, fim: ouNulo(anoMes),
    local: texto, itens: lista(texto),
  }),
  entregas: lista({
    id: identificador, nome: texto, organizacao: texto, ano, tecnologias: lista(texto),
    problema: texto, solucao: texto, resultado: texto, link: ouNulo(LINK),
  }),
  metodo: { titulo: texto, passos: lista({ titulo: texto, texto }) },
  projetos: lista({
    id: identificador, nome: texto, ano, tecnologias: lista(texto), descricao: texto, links: lista(LINK, 0),
  }),
  habilidades: lista({ grupo: texto, itens: lista(texto) }),
  formacao: lista({ curso: texto, instituicao: texto, inicio: anoMes, fim: semestre, previsao: booleano }),
  certificacoes: lista({ nome: texto, emissor: texto }, 0),
  idiomas: lista({ nome: texto, nivel: texto }, 0),
};

function validar(valor, regra, caminho, erros) {
  if (valor === undefined) {
    erros.push(`${caminho}: campo ausente`);
  } else if (typeof regra === 'function') {
    const erro = regra(valor);
    if (erro) erros.push(`${caminho}: ${erro}`);
  } else if (regra.ouNulo) {
    if (valor !== null) validar(valor, regra.ouNulo, caminho, erros);
  } else if (regra.lista) {
    if (!Array.isArray(valor)) {
      erros.push(`${caminho}: precisa ser uma lista`);
      return;
    }
    if (valor.length < regra.minimo) erros.push(`${caminho}: precisa ter pelo menos ${regra.minimo} item`);
    valor.forEach((item, i) => validar(item, regra.lista, `${caminho}[${i}]`, erros));
  } else if (valor === null || typeof valor !== 'object' || Array.isArray(valor)) {
    erros.push(`${caminho}: precisa ser um objeto`);
  } else {
    const prefixo = caminho ? `${caminho}.` : '';
    for (const chave of Object.keys(regra)) validar(valor[chave], regra[chave], prefixo + chave, erros);
    for (const chave of Object.keys(valor)) {
      if (!(chave in regra)) erros.push(`${prefixo}${chave}: campo desconhecido`);
    }
  }
}

function lerJson(caminho) {
  let bruto;
  try {
    bruto = readFileSync(caminho, 'utf8');
  } catch (erro) {
    throw new ErroDeConteudo(`Não foi possível ler ${caminho} (${erro.code}).`);
  }
  try {
    return JSON.parse(bruto.replace(/^\uFEFF/, ''));
  } catch (erro) {
    throw new ErroDeConteudo(`JSON inválido em ${caminho}: ${erro.message}`);
  }
}

function lerConteudo(pasta) {
  const conteudo = {};
  const erros = [];
  for (const [chave, pagina] of Object.entries(PAGINAS)) {
    const caminho = join(pasta, `${chave}.json`);
    const dados = lerJson(caminho);
    const errosDoArquivo = [];
    validar(dados, ESTRUTURA, '', errosDoArquivo);
    if (!errosDoArquivo.length) {
      if (dados.idioma !== pagina.lang) errosDoArquivo.push(`idioma: precisa ser "${pagina.lang}"`);
      for (const secao of SECOES_COM_ID) {
        const ids = dados[secao].map((item) => item.id);
        const repetidos = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
        if (repetidos.length) errosDoArquivo.push(`${secao}: id repetido: ${repetidos.join(', ')}`);
      }
    }
    erros.push(...errosDoArquivo.map((erro) => `${chave}.json: ${erro}`));
    conteudo[chave] = dados;
  }
  if (!erros.length) {
    for (const secao of SECOES_COM_ID) {
      const ids = Object.keys(PAGINAS).map((chave) => conteudo[chave][secao].map((item) => item.id).join(', '));
      if (ids[0] !== ids[1]) {
        erros.push(`${secao}: os ids de pt.json (${ids[0]}) e en.json (${ids[1]}) precisam ser iguais e na mesma ordem`);
      }
    }
  }
  if (erros.length) throw new ErroDeConteudo(`Conteúdo inválido em ${pasta}:\n  - ${erros.join('\n  - ')}`);
  return conteudo;
}

// ---------- HTML ----------

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapar = (valor) => String(valor).replace(/[&<>"']/g, (c) => ESCAPES[c]);

// Todo valor interpolado em html`` é escapado, exceto o que já saiu de html``.
class Html {
  constructor(codigo) { this.codigo = codigo; }
}
const paraHtml = (valor) => {
  if (valor instanceof Html) return valor.codigo;
  if (Array.isArray(valor)) return valor.map(paraHtml).join('');
  return valor === null || valor === undefined || valor === false ? '' : escapar(valor);
};
const html = (partes, ...valores) =>
  new Html(partes.reduce((saida, parte, i) => saida + paraHtml(valores[i - 1]) + parte));

const preencher = (modelo, valores) => modelo.replace(/\{(\w+)\}/g, (_, chave) => valores[chave]);
const jsonSeguro = (dados) => new Html(JSON.stringify(dados).replace(/</g, '\\u003c'));

function formatadores(r) {
  const mes = (valor) => {
    const [a, m] = valor.split('-');
    return preencher(r.mes_ano, { mes: r.meses[Number(m) - 1], ano: a });
  };
  const semestreTexto = (valor) => {
    const [a, s] = valor.split('.');
    return preencher(r.semestres[Number(s) - 1], { ano: a });
  };
  return {
    periodo: (inicio, fim) =>
      preencher(fim ? r.periodo : r.periodo_atual, { inicio: mes(inicio), fim: fim && mes(fim) }),
    periodoFormacao: (f) =>
      preencher(f.previsao ? r.periodo_previsto : r.periodo, { inicio: mes(f.inicio), fim: semestreTexto(f.fim) }),
  };
}

const ehEmail = (link) => link.url.startsWith('mailto:');
const linkDeContato = (link, conteudo) =>
  html`<a href="${link.url}"${!ehEmail(link) && html` rel="me"`}>${conteudo}</a>`;
const linkComContexto = (link, nome) =>
  html`<a href="${link.url}">${link.rotulo}<span class="so-leitor">: ${nome}</span></a>`;
const tecnologias = (r, itens) =>
  html`<p class="tecnologias"><span class="so-leitor">${r.tecnologias}: </span>${itens.join(' · ')}</p>`;

const linkDoCurriculo = (base, chave, conteudo, langDoTexto) => {
  const { lang, curriculo } = PAGINAS[chave];
  return html`<a href="${base}assets/${curriculo}"${langDoTexto && html` lang="${langDoTexto}"`} hreflang="${lang}" type="application/pdf" download>${conteudo}</a>`;
};

// Largura e altura ficam no cabeçalho do WebP comum (VP8). O formato estendido, que aceita metadados, é recusado.
function tamanhoDaCaptura(id) {
  const arquivo = arquivoDaCaptura(id);
  const imagem = readFileSync(join(RAIZ, 'assets', arquivo));
  if (imagem.toString('latin1', 8, 16) !== 'WEBPVP8 ') {
    throw new ErroDeConteudo(`assets/${arquivo}: use WebP com perda, sem transparência nem metadados`);
  }
  return { largura: imagem.readUInt16LE(26) & 0x3fff, altura: imagem.readUInt16LE(28) & 0x3fff };
}
function captura(r, base, id) {
  if (!r.capturas[id]) return null;
  const { largura, altura } = tamanhoDaCaptura(id);
  return html`<img class="captura" src="${base}assets/${arquivoDaCaptura(id)}" width="${largura}" height="${altura}" loading="lazy" decoding="async" alt="${r.capturas[id]}">`;
}

function cabecaHtml({ lang, titulo, base, extra }) {
  return html`<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo}</title>
${extra}
<meta name="color-scheme" content="light dark">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#08090a">
<link rel="icon" href="${base}assets/icone.svg" type="image/svg+xml">
<link rel="preload" href="${base}assets/fontes/inter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${base}assets/site.css">
</head>`;
}

function dadosDaPessoa(c, url) {
  const organizacao = (nome) => ({ '@type': 'Organization', name: nome });
  const escola = (f) => ({ '@type': 'EducationalOrganization', name: f.instituicao });
  const atuais = c.experiencias.filter((e) => e.fim === null);
  const concluidas = c.formacao.filter((f) => !f.previsao).map(escola);
  const emCurso = c.formacao.filter((f) => f.previsao).map(escola);
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: c.perfil.nome,
    jobTitle: atuais[0]?.cargo ?? c.perfil.titulo,
    description: c.seo.descricao,
    url,
    sameAs: c.links.filter((l) => !ehEmail(l)).map((l) => l.url),
    ...(atuais.length && { worksFor: atuais.map((e) => organizacao(e.organizacao)) }),
    ...(concluidas.length && { alumniOf: concluidas }),
    ...(emCurso.length && { affiliation: emCurso }),
    knowsAbout: c.habilidades.flatMap((h) => h.itens),
    ...(c.idiomas.length && { knowsLanguage: c.idiomas.map((i) => i.nome) }),
  };
}

function metadados(c, chave) {
  const pagina = PAGINAS[chave];
  const outra = PAGINAS[chave === 'pt' ? 'en' : 'pt'];
  return html`<meta name="description" content="${c.seo.descricao}">
<link rel="canonical" href="${pagina.url}">
<link rel="alternate" hreflang="pt-BR" href="${PAGINAS.pt.url}">
<link rel="alternate" hreflang="en" href="${PAGINAS.en.url}">
<link rel="alternate" hreflang="x-default" href="${PAGINAS.pt.url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${c.perfil.nome}">
<meta property="og:title" content="${c.seo.titulo}">
<meta property="og:description" content="${c.seo.descricao}">
<meta property="og:url" content="${pagina.url}">
<meta property="og:locale" content="${pagina.locale}">
<meta property="og:locale:alternate" content="${outra.locale}">
<meta property="og:image" content="${SITE}assets/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${c.perfil.nome}">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${jsonSeguro(dadosDaPessoa(c, pagina.url))}</script>`;
}

function pagina(c, rotulos, chave) {
  const r = rotulos[chave];
  const { lang, base, outra } = PAGINAS[chave];
  const f = formatadores(r);
  const secoes = [
    ['entregas', r.entregas], ['experiencia', r.experiencia], ['projetos', r.projetos], ['metodo', c.metodo.titulo],
    ['habilidades', r.habilidades], ['formacao', r.formacao], ['contato', r.contato],
  ];
  const idiomas = html`<nav class="idiomas" aria-label="${r.idiomas_nav}">
<ul>
${['pt', 'en'].map((i) => html`<li>${i === chave
    ? html`<a href="./" lang="${PAGINAS[i].lang}" hreflang="${PAGINAS[i].lang}" aria-current="page">${i === 'pt' ? 'Português' : 'English'}</a>`
    : html`<a href="${outra}" lang="${PAGINAS[i].lang}" hreflang="${PAGINAS[i].lang}" rel="alternate">${i === 'pt' ? 'Português' : 'English'}</a>`}</li>
`)}</ul>
</nav>`;

  return html`${cabecaHtml({ lang, titulo: c.seo.titulo, base, extra: metadados(c, chave) })}
<body>
<a class="pular" href="#conteudo">${r.pular}</a>
<div class="pagina">
<header class="lateral">
<div class="fixo">
<div class="identidade">
<img class="foto" src="${base}assets/foto.jpg" width="64" height="64" alt="${preencher(r.foto, { nome: c.perfil.nome })}">
<h1>${c.perfil.nome}</h1>
<p class="cargo">${c.perfil.titulo}</p>
<dl class="fatos">
<div><dt class="so-leitor">${r.local}</dt><dd>${c.perfil.local}</dd></div>
<div><dt class="so-leitor">${r.disponibilidade}</dt><dd>${c.perfil.disponibilidade}</dd></div>
</dl>
</div>
${idiomas}
<nav class="secoes" aria-label="${r.navegacao}">
<ul>
${secoes.map(([id, nome]) => html`<li><a href="#${id}">${nome}</a></li>
`)}</ul>
</nav>
<ul class="links">
${c.links.map((l) => html`<li>${linkDeContato(l, l.rotulo)}</li>
`)}<li class="baixar">${linkDoCurriculo(base, chave, r.baixar_curriculo, PAGINAS[chave].lang)}</li>
</ul>
</div>
</header>

<main>
<section class="resumo" id="conteudo" tabindex="-1" aria-label="${r.apresentacao}">
${c.perfil.resumo.map((p) => html`<p>${p}</p>
`)}</section>

<div class="secoes-conteudo">
<section id="entregas" aria-labelledby="t-entregas">
<h2 id="t-entregas">${r.entregas}</h2>
${c.entregas.map((e) => html`<article class="item entrega" id="entrega-${e.id}">
<p class="quando"><span>${e.ano}</span> <span>${e.organizacao}</span></p>
<div>
<h3>${e.nome}</h3>
<p class="resultado"><span class="so-leitor">${r.resultado}: </span>${e.resultado}</p>
<p class="detalhe"><span class="rotulo">${r.problema}</span> ${e.problema}</p>
<p class="detalhe"><span class="rotulo">${r.solucao}</span> ${e.solucao}</p>
${tecnologias(r, e.tecnologias)}
${e.link && html`<p class="links">${linkComContexto(e.link, e.nome)}</p>`}
${captura(r, base, e.id)}
</div>
</article>
`)}</section>

<section id="experiencia" aria-labelledby="t-experiencia">
<h2 id="t-experiencia">${r.experiencia}</h2>
${c.experiencias.map((e) => html`<article class="item experiencia" id="experiencia-${e.id}">
<p class="quando"><span>${f.periodo(e.inicio, e.fim)}</span> <span>${e.local}</span></p>
<div>
<h3>${e.cargo}</h3>
<p class="origem">${e.organizacao}</p>
<ul class="topicos">
${e.itens.map((item) => html`<li>${item}</li>
`)}</ul>
</div>
</article>
`)}</section>

<section id="projetos" aria-labelledby="t-projetos">
<h2 id="t-projetos">${r.projetos}</h2>
${c.projetos.map((p) => html`<article class="item projeto" id="projeto-${p.id}">
<p class="quando"><span>${p.ano}</span></p>
<div>
<h3>${p.nome}</h3>
<p class="descricao">${p.descricao}</p>
${tecnologias(r, p.tecnologias)}
${p.links.length > 0 && html`<ul class="links">
${p.links.map((l) => html`<li>${linkComContexto(l, p.nome)}</li>
`)}</ul>`}
${captura(r, base, p.id)}
</div>
</article>
`)}</section>

<section id="metodo" aria-labelledby="t-metodo">
<h2 id="t-metodo">${c.metodo.titulo}</h2>
<ul>
${c.metodo.passos.map((p) => html`<li class="item"><h3>${p.titulo}</h3><p class="descricao">${p.texto}</p></li>
`)}</ul>
</section>

<section id="habilidades" aria-labelledby="t-habilidades">
<h2 id="t-habilidades">${r.habilidades}</h2>
<dl>
${c.habilidades.map((h) => html`<div class="item"><dt>${h.grupo}</dt><dd>${h.itens.join(', ')}</dd></div>
`)}</dl>
</section>

<section id="formacao" aria-labelledby="t-formacao">
<h2 id="t-formacao">${r.formacao}</h2>
${c.formacao.map((x) => html`<article class="item">
<p class="quando"><span>${f.periodoFormacao(x)}</span></p>
<div>
<h3>${x.curso}</h3>
<p class="origem">${x.instituicao}</p>
</div>
</article>
`)}${c.certificacoes.length > 0 && html`<div class="item">
<h3>${r.certificacoes}</h3>
<ul class="pares">
${c.certificacoes.map((x) => html`<li>${x.nome} <span>${x.emissor}</span></li>
`)}</ul>
</div>
`}${c.idiomas.length > 0 && html`<div class="item">
<h3>${r.idiomas}</h3>
<ul class="pares">
${c.idiomas.map((x) => html`<li>${x.nome} <span>${x.nivel}</span></li>
`)}</ul>
</div>
`}</section>
</div>
</main>

<footer id="contato">
<h2>${r.contato}</h2>
<p class="descricao">${r.contato_texto}</p>
<ul>
${c.links.map((l) => html`<li>${linkDeContato(l, html`<span>${l.rotulo}</span> <span>${l.url.replace(/^mailto:|^https?:\/\/(www\.)?|\/$/g, '')}</span>`)}</li>
`)}<li class="baixar"><span>${r.curriculo}</span>
<div>
${[chave, chave === 'pt' ? 'en' : 'pt'].map((i) => html`${linkDoCurriculo(base, i, html`${r.curriculo_idiomas[i]}<span class="so-leitor">: ${r.curriculo}</span>`)}
`)}</div>
</li>
</ul>
</footer>
</div>
</body>
</html>
`.codigo;
}

// O GitHub Pages serve o 404.html em qualquer caminho, por isso os endereços começam em "/".
function pagina404(rotulos) {
  const bloco = (r, chave, titulo) => html`<div lang="${PAGINAS[chave].lang}">
<${titulo}>${r.nao_encontrada}</${titulo}>
<p>${r.nao_encontrada_texto}</p>
<p><a href="${chave === 'pt' ? '/' : '/en/'}">${r.voltar}</a></p>
</div>`;
  return html`${cabecaHtml({
    lang: 'pt-BR',
    titulo: rotulos.pt.nao_encontrada,
    base: '/',
    extra: html`<meta name="robots" content="noindex">`,
  })}
<body class="erro">
<main>
${bloco(rotulos.pt, 'pt', 'h1')}
${bloco(rotulos.en, 'en', 'h2')}
</main>
</body>
</html>
`.codigo;
}

// Sem lastmod: a data mudaria a saída sem mudança no conteúdo.
function sitemap() {
  const alternativas = [['pt-BR', PAGINAS.pt.url], ['en', PAGINAS.en.url], ['x-default', PAGINAS.pt.url]]
    .map(([lang, url]) => html`    <xhtml:link rel="alternate" hreflang="${lang}" href="${url}"/>
`);
  return html`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${Object.values(PAGINAS).map(({ url }) => html`  <url>
    <loc>${url}</loc>
${alternativas}  </url>
`)}</urlset>
`.codigo;
}

const ROBOTS = `User-agent: *
Allow: /

Sitemap: ${SITE}sitemap.xml
`;

// ---------- Execução ----------

// O Git no Windows pode trocar LF por CRLF; essa diferença não conta.
function conferirSaida(arquivos, estaticos, saida) {
  const problemas = [];
  for (const [arquivo, codigo] of arquivos) {
    const destino = join(saida, arquivo);
    if (!existsSync(destino)) problemas.push(`${arquivo}: não existe`);
    else if (readFileSync(destino, 'utf8').replace(/\r\n/g, '\n') !== codigo) problemas.push(`${arquivo}: desatualizado`);
  }
  for (const arquivo of estaticos) {
    if (!existsSync(join(saida, 'assets', arquivo))) problemas.push(`assets/${arquivo}: não existe`);
  }
  if (problemas.length) {
    throw new ErroDeConteudo(
      `Arquivos diferentes do que o gerador criaria:\n  - ${problemas.join('\n  - ')}\nRode: node gerador/gerar.mjs`,
    );
  }
}

function executar() {
  const { values } = parseArgs({
    options: {
      conteudo: { type: 'string', default: join(RAIZ, 'conteudo') },
      saida: { type: 'string', default: RAIZ },
      conferir: { type: 'boolean', default: false },
    },
  });
  const saida = resolve(values.saida);
  const conteudo = lerConteudo(resolve(values.conteudo));
  const rotulos = lerJson(join(RAIZ, 'gerador', 'rotulos.json'));
  const estaticos = [
    ...ARQUIVOS_ESTATICOS,
    ...Object.values(PAGINAS).map(({ curriculo }) => curriculo),
    ...Object.keys(rotulos.pt.capturas).map(arquivoDaCaptura),
  ];
  const ausentes = estaticos.filter((arquivo) => !existsSync(join(RAIZ, 'assets', arquivo)));
  if (ausentes.length) throw new ErroDeConteudo(ausentes.map((arquivo) => `assets/${arquivo}: não existe`).join('\n'));

  // Tudo é montado antes da primeira escrita: um erro não deixa o site pela metade.
  const arquivos = Object.entries(PAGINAS).map(([chave, { arquivo }]) => [
    arquivo, pagina(conteudo[chave], rotulos, chave),
  ]);
  arquivos.push(['404.html', pagina404(rotulos)], ['sitemap.xml', sitemap()], ['robots.txt', ROBOTS]);

  if (values.conferir) {
    conferirSaida(arquivos, estaticos, saida);
    console.log(`Atualizado em ${saida}: ${arquivos.length} arquivos conferidos.`);
    return;
  }
  for (const [arquivo, codigo] of arquivos) {
    const destino = join(saida, arquivo);
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, codigo);
  }
  if (saida !== RAIZ) {
    for (const arquivo of estaticos) {
      cpSync(join(RAIZ, 'assets', arquivo), join(saida, 'assets', arquivo));
    }
  }
  console.log(`Gerado em ${saida}: ${arquivos.map(([arquivo]) => arquivo).join(', ')}`);
}

try {
  executar();
} catch (erro) {
  if (!(erro instanceof ErroDeConteudo) && !erro.code?.startsWith('ERR_PARSE_ARGS')) throw erro;
  console.error(erro.message);
  process.exitCode = 1;
}
