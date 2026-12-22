// Gera index.html, en/index.html, 404.html, sitemap.xml e robots.txt a partir de pt.json e en.json.
// Uso: node gerador/gerar.mjs [--conteudo <pasta>] [--saida <pasta>] [--conferir]
// Com --conferir nada é escrito: sai com código 1 se a pasta de saída estiver desatualizada.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const SITE = 'https://guidesiderio.github.io/';
const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ARQUIVOS_ESTATICOS = ['site.css', 'icone.svg', 'foto.jpg', 'og.png', 'fontes/archivo.woff2', 'fontes/OFL.txt'];
const PAGINAS = {
  pt: { lang: 'pt-BR', locale: 'pt_BR', url: SITE, base: './', outra: 'en/', arquivo: 'index.html' },
  en: { lang: 'en', locale: 'en_US', url: `${SITE}en/`, base: '../', outra: '../', arquivo: 'en/index.html' },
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
  html`<p class="tecnologias"><span class="rotulo">${r.tecnologias}</span> ${itens.join(', ')}</p>`;

function cabecaHtml({ lang, titulo, base, extra }) {
  return html`<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo}</title>
${extra}
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#0f2747">
<link rel="icon" href="${base}assets/icone.svg" type="image/svg+xml">
<link rel="preload" href="${base}assets/fontes/archivo.woff2" as="font" type="font/woff2" crossorigin>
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

function pagina(c, r, chave) {
  const { lang, base, outra } = PAGINAS[chave];
  const f = formatadores(r);
  const secoes = ['entregas', 'experiencia', 'metodo', 'projetos', 'habilidades', 'formacao', 'contato'];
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
<header class="topo faixa">
<div class="largura topo-linha">
<nav class="secoes" aria-label="${r.navegacao}">
<ul>
${secoes.map((s) => html`<li><a href="#${s}">${r[s]}</a></li>
`)}</ul>
</nav>
${idiomas}
</div>
</header>
<main id="conteudo" tabindex="-1">

<section class="apresentacao faixa" aria-label="${r.apresentacao}">
<div class="largura">
<div class="identidade">
<h1>${c.perfil.nome}</h1>
<img class="foto" src="${base}assets/foto.jpg" width="128" height="128" alt="${preencher(r.foto, { nome: c.perfil.nome })}">
</div>
<p class="cargo">${c.perfil.titulo}</p>
<div class="abertura">
<div class="resumo">
${c.perfil.resumo.map((p) => html`<p>${p}</p>
`)}<ul class="links">
${c.links.map((l) => html`<li>${linkDeContato(l, l.rotulo)}</li>
`)}</ul>
</div>
<div class="lateral">
<dl class="fatos">
<div><dt>${r.disponibilidade}</dt><dd>${c.perfil.disponibilidade}</dd></div>
<div><dt>${r.local}</dt><dd>${c.perfil.local}</dd></div>
</dl>
<nav class="indice" aria-labelledby="indice-titulo">
<p id="indice-titulo">${r.indice}</p>
<ul>
${c.entregas.map((e) => html`<li><a href="#entrega-${e.id}">${e.nome}</a> <span>${e.ano}</span></li>
`)}</ul>
</nav>
</div>
</div>
</div>
</section>

<section class="largura entregas" id="entregas" aria-labelledby="t-entregas">
<h2 id="t-entregas">${r.entregas}</h2>
${c.entregas.map((e) => html`<article class="entrega" id="entrega-${e.id}">
<header>
<h3>${e.nome}</h3>
<p class="origem">${e.organizacao}, ${e.ano}</p>
</header>
<div class="fluxo">
<div class="etapa"><h4>${r.problema}</h4><p>${e.problema}</p></div>
<div class="etapa"><h4>${r.solucao}</h4><p>${e.solucao}</p></div>
<div class="etapa etapa-resultado"><h4>${r.resultado}</h4><p>${e.resultado}</p></div>
</div>
<footer>
${tecnologias(r, e.tecnologias)}
${e.link && html`<p>${linkComContexto(e.link, e.nome)}</p>`}
</footer>
</article>
`)}</section>

<section class="largura bloco" id="experiencia" aria-labelledby="t-experiencia">
<h2 id="t-experiencia">${r.experiencia}</h2>
<div class="corpo">
${c.experiencias.map((e) => html`<article class="experiencia" id="experiencia-${e.id}">
<h3>${e.cargo}</h3>
<p class="origem">${e.organizacao}</p>
<p class="quando">${f.periodo(e.inicio, e.fim)}. ${e.local}</p>
<ul>
${e.itens.map((item) => html`<li>${item}</li>
`)}</ul>
</article>
`)}</div>
</section>

<section class="metodo" id="metodo" aria-labelledby="t-metodo">
<div class="largura bloco">
<h2 id="t-metodo">${c.metodo.titulo}</h2>
<ol class="corpo passos">
${c.metodo.passos.map((p) => html`<li><h3>${p.titulo}</h3><p>${p.texto}</p></li>
`)}</ol>
</div>
</section>

<section class="largura bloco" id="projetos" aria-labelledby="t-projetos">
<h2 id="t-projetos">${r.projetos}</h2>
<div class="corpo">
${c.projetos.map((p) => html`<article class="projeto" id="projeto-${p.id}">
<h3>${p.nome}</h3>
<p class="origem">${p.ano}</p>
<p>${p.descricao}</p>
${tecnologias(r, p.tecnologias)}
${p.links.length > 0 && html`<ul class="links">
${p.links.map((l) => html`<li>${linkComContexto(l, p.nome)}</li>
`)}</ul>`}
</article>
`)}</div>
</section>

<section class="largura bloco" id="habilidades" aria-labelledby="t-habilidades">
<h2 id="t-habilidades">${r.habilidades}</h2>
<dl class="corpo tabela">
${c.habilidades.map((h) => html`<div><dt>${h.grupo}</dt><dd>${h.itens.join(', ')}</dd></div>
`)}</dl>
</section>

<section class="largura bloco" id="formacao" aria-labelledby="t-formacao">
<h2 id="t-formacao">${r.formacao}</h2>
<div class="corpo">
${c.formacao.map((x) => html`<article class="curso">
<h3>${x.curso}</h3>
<p class="origem">${x.instituicao}</p>
<p class="quando">${f.periodoFormacao(x)}</p>
</article>
`)}<div class="complementos">
${c.certificacoes.length > 0 && html`<div>
<h3>${r.certificacoes}</h3>
<ul>
${c.certificacoes.map((x) => html`<li>${x.nome}<span class="emissor">${x.emissor}</span></li>
`)}</ul>
</div>`}
${c.idiomas.length > 0 && html`<div>
<h3>${r.idiomas}</h3>
<ul>
${c.idiomas.map((x) => html`<li>${x.nome}<span class="emissor">${x.nivel}</span></li>
`)}</ul>
</div>`}
</div>
</div>
</section>
</main>

<footer class="contato faixa" id="contato">
<div class="largura bloco">
<h2>${r.contato}</h2>
<div class="corpo">
<p>${r.contato_texto}</p>
<ul class="perfis">
${c.links.map((l) => html`<li>${linkDeContato(l, html`${l.rotulo}<span>${l.url.replace(/^mailto:|^https?:\/\/(www\.)?|\/$/g, '')}</span>`)}</li>
`)}</ul>
</div>
</div>
</footer>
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
<body class="erro faixa">
<main class="largura">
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
function conferirSaida(arquivos, saida) {
  const problemas = [];
  for (const [arquivo, codigo] of arquivos) {
    const destino = join(saida, arquivo);
    if (!existsSync(destino)) problemas.push(`${arquivo}: não existe`);
    else if (readFileSync(destino, 'utf8').replace(/\r\n/g, '\n') !== codigo) problemas.push(`${arquivo}: desatualizado`);
  }
  for (const arquivo of ARQUIVOS_ESTATICOS) {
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

  // Tudo é montado antes da primeira escrita: um erro não deixa o site pela metade.
  const arquivos = Object.entries(PAGINAS).map(([chave, { arquivo }]) => [
    arquivo, pagina(conteudo[chave], rotulos[chave], chave),
  ]);
  arquivos.push(['404.html', pagina404(rotulos)], ['sitemap.xml', sitemap()], ['robots.txt', ROBOTS]);

  if (values.conferir) {
    conferirSaida(arquivos, saida);
    console.log(`Atualizado em ${saida}: ${arquivos.length} arquivos conferidos.`);
    return;
  }
  for (const [arquivo, codigo] of arquivos) {
    const destino = join(saida, arquivo);
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, codigo);
  }
  if (saida !== RAIZ) {
    for (const arquivo of ARQUIVOS_ESTATICOS) {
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
