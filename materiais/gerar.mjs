// Gera currículo e textos do LinkedIn e do GitHub a partir de conteudo/.
// Uso: node materiais/gerar.mjs [--contato <arquivo fora do repositório>] [--sem-pdf]
import { execFile, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

const executar = promisify(execFile);
const PASTA = dirname(fileURLToPath(import.meta.url));
const RAIZ = dirname(PASTA);
const SAIDA = join(PASTA, 'saida');

export const LIMITES = { titulo: 220, sobre: 2600, descricao: 2000, bio: 160 };

// Competências citadas no título do LinkedIn. Precisam existir em conteudo/.
const DESTAQUES = ['SQL', 'PostgreSQL', 'Python', 'Qlik Sense'];

const ROTULOS = {
  pt: {
    site: 'https://guidesiderio.github.io/',
    babel: 'brazilian',
    pdf: 'Currículo',
    meses: ['Jan.', 'Fev.', 'Mar.', 'Abr.', 'Mai.', 'Jun.', 'Jul.', 'Ago.', 'Set.', 'Out.', 'Nov.', 'Dez.'],
    atual: (inicio) => `${inicio} até o momento`,
    formatura: (inicio, ano, semestre, previsao) => `${inicio} a ${ano}.${semestre}${previsao ? ' (previsão)' : ''}`,
    resumo: 'Resumo', educacao: 'Educação', experiencia: 'Experiência', entregas: 'Projetos profissionais',
    projetos: 'Projetos pessoais', habilidades: 'Habilidades Técnicas', certificacoes: 'Certificações', idiomas: 'Idiomas',
    linkedin: 'LinkedIn em português', titulo: 'Título', sobre: 'Sobre', descricao: 'Descrição',
    competencias: 'Competências', periodo: 'Período', local: 'Local', associado: 'Associado a', link: 'Link',
    listaEntregas: 'Entregas', tecnologias: 'Tecnologias',
    copiar: 'Copie só o texto de dentro dos blocos. O número ao lado do título é o total de caracteres e o limite.',
  },
  en: {
    site: 'https://guidesiderio.github.io/en/',
    babel: 'english',
    pdf: 'Resume',
    meses: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    atual: (inicio) => `${inicio} to present`,
    formatura: (inicio, ano, semestre, previsao) =>
      `${inicio} to ${semestre === '1' ? 'first' : 'second'} half of ${ano}${previsao ? ' (expected)' : ''}`,
    resumo: 'Summary', educacao: 'Education', experiencia: 'Experience', entregas: 'Professional Projects',
    projetos: 'Personal Projects', habilidades: 'Technical Skills', certificacoes: 'Certifications', idiomas: 'Languages',
    linkedin: 'LinkedIn in English', titulo: 'Headline', sobre: 'About', descricao: 'Description',
    competencias: 'Skills', periodo: 'Dates', local: 'Location', associado: 'Associated with', link: 'Link',
    listaEntregas: 'Selected work', tecnologias: 'Technologies',
    copiar: 'Copy only the text inside the blocks. The number next to each heading is the character count and the limit.',
  },
};

// --- Apoio ---
const mes = (r, valor) => `${r.meses[Number(valor.slice(5)) - 1]} ${valor.slice(0, 4)}`;
const periodo = (r, e) => (e.fim ? `${mes(r, e.inicio)} - ${mes(r, e.fim)}` : r.atual(mes(r, e.inicio)));
const semSigla = (organizacao) => organizacao.replace(/\s*\([^)]*\)/g, '');
const semProtocolo = (url) => url.replace(/^(?:https:\/\/(?:www\.)?|mailto:)/, '').replace(/\/$/, '');
const lista = (itens) => itens.map((item) => `• ${item}`).join('\n');

const descricaoDe = (e) => `${e.problema} ${e.solucao} ${e.resultado}`;

// "PRAD/UFPI" pertence à experiência cuja organização cita (PRAD) e (UFPI).
const entregasDe = (dados, experiencia) =>
  dados.entregas.filter((e) => e.organizacao.split('/').every((s) => experiencia.organizacao.includes(`(${s})`)));

export function limitar(nome, texto, limite) {
  if (texto.length > limite) throw new Error(`${nome}: ${texto.length} caracteres, limite de ${limite}`);
  return texto;
}

// --- LaTeX ---
const ESPECIAIS = {
  '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '#': '\\#', $: '\\$', '%': '\\%', '&': '\\&', _: '\\_',
  '~': '\\textasciitilde{}', '^': '\\textasciicircum{}', '<': '\\textless{}', '>': '\\textgreater{}',
  '|': '\\textbar{}', '"': '\\textquotedbl{}', '`': '\\textasciigrave{}',
};

export function escaparLatex(texto) {
  return texto
    .replace(/\s+/g, ' ')
    .replace(/[\\{}#$%&_~^<>|"`]/g, (c) => ESPECIAIS[c])
    // Sem isto, o LaTeX junta "--" em um traço e "''" em aspas.
    .replace(/-(?=-)/g, '-{}')
    .replace(/'(?=')/g, "'{}");
}

const escaparUrl = (url) =>
  url.replace(/[\\{}^`"<>|\s]/g, (c) => encodeURIComponent(c)).replace(/[%#&_~]/g, (c) => (c === '~' ? '\\string~' : `\\${c}`));
const href = (url, rotulo) => `\\href{${escaparUrl(url)}}{${escaparLatex(rotulo)}}`;

export function curriculo(dados, idioma, contato = {}) {
  const r = ROTULOS[idioma];
  const t = escaparLatex;
  const { perfil } = dados;
  const entrada = (a, b, c, d) => `\\entry{${t(a)}}{${t(b)}}{${t(c)}}{${t(d)}}`;
  const itens = (textos) => ['\\begin{itemize}', ...textos.map((x) => `\\item ${t(x)}`), '\\end{itemize}'];
  const grupo = (nome, valores) => `\\textbf{${t(nome)}}: ${t(valores.join(', '))}`;
  const linha = (partes) => partes.join(' $|$ ');

  const ehEmail = (l) => l.url.startsWith('mailto:');
  const links = (filtro) => dados.links.filter(filtro).map((l) => href(l.url, semProtocolo(l.url)));
  const cabecalho = [
    linha([
      t(`${perfil.local} (${perfil.disponibilidade[0].toLowerCase()}${perfil.disponibilidade.slice(1)})`),
      ...(contato.telefone ? [t(contato.telefone)] : []),
      ...links(ehEmail),
    ]),
    linha([...links((l) => !ehEmail(l)), href(r.site, semProtocolo(r.site))]),
  ].join('\\\\\n');

  // Com uma entrega só, os itens da experiência já a descrevem: ali entra apenas o link.
  const unicas = new Map(dados.experiencias.map((e) => [e, entregasDe(dados, e)]).filter(([, x]) => x.length === 1));
  const entregas = dados.entregas.filter((e) => ![...unicas.values()].flat().includes(e));
  const experiencia = (e) => {
    const linhas = itens(e.itens);
    const link = unicas.get(e)?.[0].link;
    if (link) linhas.splice(-1, 0, `$|$ ${href(link.url, link.rotulo)}`);
    return [entrada(e.organizacao, periodo(r, e), e.cargo, e.local), ...linhas];
  };

  const tex = [
    '\\documentclass[10pt,a4paper]{article}',
    '\\usepackage[utf8]{inputenc}',
    '\\usepackage{cmap}',
    '\\usepackage[T1]{fontenc}',
    '% Mesmo desenho da fonte padrão, em contorno: sem ela, "fi" e "ff" somem do texto extraído',
    '\\usepackage{lmodern}',
    `\\usepackage[${r.babel}]{babel}`,
    '\\usepackage[margin=1.25cm,top=0.7cm,bottom=0.5cm]{geometry}',
    '\\usepackage{enumitem}',
    '\\usepackage[hidelinks,bookmarks=false]{hyperref}',
    '\\usepackage{titlesec}',
    '\\usepackage{xcolor}',
    '% Texto extraível e PDF igual a cada execução',
    '\\input{glyphtounicode}',
    '\\pdfgentounicode=1',
    '\\pdfinfoomitdate=1',
    '\\pdftrailerid{}',
    `\\hypersetup{pdftitle={${t(`${r.pdf} - ${perfil.nome}`)}},pdfauthor={${t(perfil.nome)}},pdflang={${dados.idioma}}}`,
    '\\pagestyle{empty}',
    '\\setlength{\\parindent}{0pt}',
    '\\setlist[itemize]{leftmargin=1.2em,itemsep=0pt,topsep=1pt,parsep=0pt}',
    '\\titleformat{\\section}{\\large\\scshape}{}{0pt}{}[\\vspace{-0.6em}\\rule{\\linewidth}{0.4pt}]',
    '\\titlespacing*{\\section}{0pt}{3pt}{1pt}',
    '\\newcommand{\\entry}[4]{\\textbf{#1} \\hfill #2\\\\ \\textit{#3} \\hfill \\textit{#4}\\par}',
    '\\newcommand{\\proj}[3]{\\textbf{#1} $|$ \\textit{#2} \\hfill #3\\par}',
    '\\begin{document}',
    '\\begin{center}',
    `{\\LARGE\\scshape ${t(perfil.nome)}}\\\\[2pt]`,
    `\\small ${cabecalho}`,
    '\\end{center}',
    '',
    `\\section{${t(r.resumo)}}`,
    t(perfil.resumo.join(' ')),
    '',
    `\\section{${t(r.educacao)}}`,
    ...dados.formacao.map((f) => {
      const [ano, semestre] = f.fim.split('.');
      return entrada(f.instituicao, r.formatura(mes(r, f.inicio), ano, semestre, f.previsao), f.curso, perfil.local);
    }),
    '',
    `\\section{${t(r.experiencia)}}`,
    ...dados.experiencias.flatMap(experiencia),
    '',
    `\\section{${t(r.entregas)}}`,
    ...entregas.flatMap((e) => [
      `\\proj{${t(e.nome)}}{${t(e.tecnologias.join(', '))}}{${linha([
        t(`${e.organizacao}, ${e.ano}`),
        ...(e.link ? [href(e.link.url, e.link.rotulo)] : []),
      ])}}`,
      ...itens([descricaoDe(e)]),
    ]),
    '',
    `\\section{${t(dados.metodo.titulo)}}`,
    t(dados.metodo.passos.map((p) => p.texto).join(' ')),
    '',
    `\\section{${t(r.projetos)}}`,
    ...dados.projetos.flatMap((p) => [
      `\\proj{${t(p.nome)}}{${t(p.tecnologias.join(', '))}}{${linha([
        String(p.ano),
        ...p.links.map((l) => href(l.url, l.rotulo)),
      ])}}`,
      ...itens([p.descricao]),
    ]),
    '',
    `\\section{${t(r.habilidades)}}`,
    `${linha(dados.habilidades.map((h) => grupo(h.grupo, h.itens)))}\\\\`,
    `${grupo(r.certificacoes, dados.certificacoes.map((c) => `${c.nome} (${c.emissor})`))}\\\\`,
    grupo(r.idiomas, dados.idiomas.map((i) => `${i.nome} (${i.nivel.toLowerCase()})`)),
    '\\end{document}',
  ];
  return `${tex.join('\n')}\n`;
}

// --- LinkedIn e GitHub ---
const bloco = (texto) => `\`\`\`text\n${texto}\n\`\`\``;
const blocoLimitado = (nivel, nome, texto, limite) =>
  `${nivel} ${nome} (${limitar(nome, texto, limite).length}/${limite})\n\n${bloco(texto)}`;

export function linkedin(dados, idioma) {
  const r = ROTULOS[idioma];
  const { perfil } = dados;
  const competencias = dados.habilidades.flatMap((h) => h.itens);
  for (const nome of DESTAQUES) {
    if (!competencias.includes(nome)) throw new Error(`"${nome}" está no título do LinkedIn, mas não em habilidades`);
  }
  const atual = dados.experiencias.find((e) => e.fim === null);
  const titulo = [
    ...(atual ? [`${atual.cargo}, ${semSigla(atual.organizacao)}`] : []),
    perfil.titulo,
    DESTAQUES.join(', '),
  ].join(' | ');
  const sobre = [
    ...perfil.resumo,
    `${r.listaEntregas}:\n${lista(dados.entregas.map((e) => `${e.nome} (${e.organizacao}). ${e.resultado}`))}`,
    `${dados.metodo.titulo}:\n${lista(dados.metodo.passos.map((p) => p.texto))}`,
    `${perfil.disponibilidade}.\nSite: ${semProtocolo(r.site)}`,
  ].join('\n\n');

  const experiencias = dados.experiencias.map((e) => {
    const entregas = entregasDe(dados, e);
    const partes = [lista(e.itens)];
    // Com uma entrega só, os itens da experiência já a descrevem.
    if (entregas.length > 1) {
      partes.push(`${r.listaEntregas}:\n${lista(entregas.map((x) => `${x.nome}. ${descricaoDe(x)}`))}`);
    }
    return [
      `### ${e.cargo}, ${e.organizacao}`,
      `- ${r.periodo}: ${periodo(r, e)}\n- ${r.local}: ${e.local}`,
      blocoLimitado('####', r.descricao, partes.join('\n\n'), LIMITES.descricao),
    ].join('\n\n');
  });

  const projeto = (p, texto, links, associado) => [
    `### ${p.nome}`,
    [
      `- ${r.periodo}: ${p.ano}`,
      ...(associado ? [`- ${r.associado}: ${associado}`] : []),
      ...links.map((l) => `- ${r.link}: ${l.url}`),
    ].join('\n'),
    blocoLimitado('####', r.descricao, `${texto}\n\n${r.tecnologias}: ${p.tecnologias.join(', ')}`, LIMITES.descricao),
  ].join('\n\n');

  return `${[
    `# ${r.linkedin}`,
    r.copiar,
    blocoLimitado('##', r.titulo, titulo, LIMITES.titulo),
    blocoLimitado('##', r.sobre, sobre, LIMITES.sobre),
    `## ${r.experiencia}`,
    ...experiencias,
    `## ${r.entregas}`,
    ...dados.entregas.map((e) =>
      projeto(e, descricaoDe(e), e.link ? [e.link] : [], e.organizacao)),
    `## ${r.projetos}`,
    ...dados.projetos.map((p) => projeto(p, p.descricao, p.links)),
    `## ${r.competencias}`,
    bloco(competencias.join('\n')),
  ].join('\n\n')}\n`;
}

export function github(pt, en) {
  const parte = (dados, idioma, nome) => {
    const { perfil } = dados;
    const atual = dados.experiencias.find((e) => e.fim === null);
    const bio = [...(atual ? [atual.cargo] : []), perfil.titulo, perfil.local, perfil.disponibilidade].join(' | ');
    return [
      `## ${nome}`,
      blocoLimitado('###', 'Bio', bio, LIMITES.bio),
      `### ${idioma === 'pt' ? 'Apresentação' : 'Introduction'}`,
      bloco([...perfil.resumo, `Site: ${ROTULOS[idioma].site}`].join('\n\n')),
    ];
  };
  return `${[
    '# Perfil do GitHub',
    'O GitHub aceita uma bio só: escolha um idioma. O README do perfil é gerado por outro script.',
    ...parte(pt, 'pt', 'Português'),
    ...parte(en, 'en', 'English'),
  ].join('\n\n')}\n`;
}

// --- Telefone: só de arquivo fora de qualquer repositório Git ---
const dentroDe = (pasta, caminho) => {
  const r = relative(pasta, caminho);
  return r === '' || (!/^\.\.(?:[\\/]|$)/.test(r) && !isAbsolute(r));
};

export function lerContato(caminho) {
  const absoluto = resolve(caminho);
  const recusar = () => {
    throw new Error('o arquivo de contato está dentro de um repositório Git. Guarde-o em uma pasta fora dele');
  };
  if (dentroDe(RAIZ, absoluto)) recusar();
  let real;
  try {
    real = realpathSync.native(absoluto); // resolve atalhos que apontem para o repositório
  } catch {
    throw new Error('arquivo de contato não encontrado');
  }
  if (dentroDe(realpathSync.native(RAIZ), real)) recusar();
  for (const inicio of [absoluto, real]) {
    for (let pasta = dirname(inicio); ; pasta = dirname(pasta)) {
      if (existsSync(join(pasta, '.git'))) recusar();
      if (pasta === dirname(pasta)) break;
    }
  }

  // As mensagens não repetem o conteúdo do arquivo.
  let dados;
  try {
    dados = JSON.parse(readFileSync(real, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('o arquivo de contato não é um JSON válido');
  }
  if (dados === null || typeof dados !== 'object' || Array.isArray(dados)) {
    throw new Error('o arquivo de contato deve ter um objeto com "telefone"');
  }
  if (Object.keys(dados).some((c) => c !== 'telefone')) {
    throw new Error('o arquivo de contato só aceita o campo "telefone" (o e-mail vem de conteudo/)');
  }
  const { telefone } = dados;
  if (typeof telefone !== 'string' || !/^\+?[\d\s().-]{8,25}$/.test(telefone)) {
    throw new Error('"telefone" inválido no arquivo de contato');
  }
  return dados;
}

// --- PDF ---
async function compilar(saida, nome, opcoes) {
  const temporaria = mkdtempSync(join(saida, '.tmp-'));
  try {
    const { stdout } = await executar('pdflatex', [
      ...opcoes, '-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error',
      `-output-directory=${basename(temporaria)}`, `${nome}.tex`,
    ], { cwd: saida, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
    if (/^Overfull \\hbox/m.test(stdout)) console.warn(`Aviso: ${nome}.pdf tem linha passando da margem.`);
    if (!/\(1 page[,)]/.test(stdout)) console.warn(`Aviso: ${nome}.pdf passou de uma página.`);
    copyFileSync(join(temporaria, `${nome}.pdf`), join(saida, `${nome}.pdf`));
  } catch (e) {
    const motivo = e.stdout?.split(/\r?\n/).filter((l) => l.startsWith('!')).join(' ') || `código ${e.code}`;
    throw new Error(`pdflatex falhou em ${nome}.tex: ${motivo}`);
  } finally {
    rmSync(temporaria, { recursive: true, force: true });
  }
}

export async function gerar({ contato, saida = SAIDA, pdf = true } = {}) {
  const validacao = spawnSync(process.execPath, [join(RAIZ, 'conteudo', 'validar.mjs')], { encoding: 'utf8' });
  if (validacao.status !== 0) throw new Error(`conteudo/ não passou na validação.\n${validacao.stderr}`);
  const ler = (nome) => JSON.parse(readFileSync(join(RAIZ, 'conteudo', nome), 'utf8'));
  const [pt, en] = [ler('pt.json'), ler('en.json')];
  const dadosContato = contato === undefined ? {} : lerContato(contato);

  // Monta tudo antes de gravar: um erro não deixa a saída pela metade.
  const arquivos = {
    'curriculo-pt.tex': curriculo(pt, 'pt', dadosContato),
    'curriculo-en.tex': curriculo(en, 'en', dadosContato),
    'linkedin-pt.md': linkedin(pt, 'pt'),
    'linkedin-en.md': linkedin(en, 'en'),
    'github-perfil.md': github(pt, en),
  };
  mkdirSync(saida, { recursive: true });
  const curriculos = ['curriculo-pt', 'curriculo-en'];
  // Um PDF antigo poderia ter contato ou texto desatualizado.
  for (const nome of curriculos) rmSync(join(saida, `${nome}.pdf`), { force: true });
  for (const [nome, texto] of Object.entries(arquivos)) writeFileSync(join(saida, nome), texto);
  if (!pdf) return 'PDF não gerado (--sem-pdf).';
  const versao = spawnSync('pdflatex', ['--version'], { encoding: 'utf8' });
  if (versao.error?.code === 'ENOENT') return 'PDF não gerado: pdflatex não encontrado.';
  // Sem esta opção, o MiKTeX pode baixar pacotes da internet.
  const opcoes = versao.stdout?.includes('MiKTeX') ? ['--disable-installer'] : [];
  const resultados = await Promise.allSettled(curriculos.map((nome) => compilar(saida, nome, opcoes)));
  const falha = resultados.find((x) => x.status === 'rejected');
  if (falha) throw falha.reason;
  return 'PDFs compilados.';
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { contato: { type: 'string' }, 'sem-pdf': { type: 'boolean' } } });
    const situacao = await gerar({ contato: values.contato, pdf: !values['sem-pdf'] });
    console.log(`Arquivos gerados em materiais/saida/. ${situacao}`);
  } catch (e) {
    console.error(`Erro: ${e.message}`);
    process.exitCode = 1;
  }
}
