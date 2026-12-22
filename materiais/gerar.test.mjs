import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { curriculo, escaparLatex, gerar, github, lerContato, limitar, linkedin } from './gerar.mjs';

const PASTA = dirname(fileURLToPath(import.meta.url));
const RAIZ = dirname(PASTA);
const ler = (nome) => JSON.parse(readFileSync(join(RAIZ, 'conteudo', nome), 'utf8'));
const pt = ler('pt.json');
const en = ler('en.json');
const EMAIL = pt.links.find((l) => l.url.startsWith('mailto:')).url.slice(7);
const FICTICIO = { telefone: '+55 00 00000-0000' };

// As saídas de teste ficam na pasta ignorada pelo Git; o contato fictício, fora do repositório.
mkdirSync(join(PASTA, 'saida'), { recursive: true });
const saida = mkdtempSync(join(PASTA, 'saida', 'teste-'));
const fora = mkdtempSync(join(tmpdir(), 'contato-ficticio-'));
after(() => {
  rmSync(saida, { recursive: true, force: true });
  rmSync(fora, { recursive: true, force: true });
});
const contato = (nome, valor) => {
  const caminho = join(fora, nome);
  writeFileSync(caminho, typeof valor === 'string' ? valor : JSON.stringify(valor));
  return caminho;
};
const cli = (args, env = process.env) =>
  spawnSync(process.execPath, [join(PASTA, 'gerar.mjs'), ...args], { encoding: 'utf8', env });
const temPrograma = (nome, arg) => !spawnSync(nome, [arg]).error;

test('escapa os caracteres especiais do LaTeX', () => {
  assert.equal(escaparLatex('a & b_c 100% #1 $5 {x}'), 'a \\& b\\_c 100\\% \\#1 \\$5 \\{x\\}');
  assert.equal(escaparLatex('\\~^'), '\\textbackslash{}\\textasciitilde{}\\textasciicircum{}');
  assert.equal(escaparLatex('<|>"`'), '\\textless{}\\textbar{}\\textgreater{}\\textquotedbl{}\\textasciigrave{}');
  assert.equal(escaparLatex("a---b ''"), "a-{}-{}-b '{}'");
  assert.equal(escaparLatex('uma\nlinha'), 'uma linha');
});

test('currículo sem contato tem o e-mail de conteudo/ e não tem telefone', () => {
  for (const [dados, idioma] of [[pt, 'pt'], [en, 'en']]) {
    const tex = curriculo(dados, idioma);
    assert.ok(tex.includes(`\\href{mailto:${EMAIL}}{${EMAIL}}`));
    assert.doesNotMatch(tex, /\d{4}-\d{4}/);
    assert.match(tex, /linkedin\.com\/in\/guidesiderio/);
    assert.match(tex, /github\.com\/guidesiderio/);
    assert.match(tex, /guidesiderio\.github\.io/);
  }
});

test('currículo com contato mostra o telefone antes do e-mail', () => {
  const tex = curriculo(pt, 'pt', FICTICIO);
  assert.ok(tex.includes(`${FICTICIO.telefone} $|$ \\href{mailto:${EMAIL}}`));
});

test('todo texto de conteudo/ usado no currículo aparece nele', () => {
  for (const [dados, idioma] of [[pt, 'pt'], [en, 'en']]) {
    const tex = curriculo(dados, idioma);
    const textos = [
      ...dados.perfil.resumo,
      ...dados.experiencias.flatMap((e) => [e.cargo, e.organizacao, ...e.itens]),
      // A entrega única da PRAD aparece nos itens da experiência, com o link.
      ...dados.entregas.filter((e) => e.organizacao === 'TJ-PI').flatMap((e) => [e.nome, e.problema, e.solucao, e.resultado]),
      'ufpi.br/ccon/painel-contratos-ccon',
      ...dados.metodo.passos.map((p) => p.texto),
      ...dados.projetos.flatMap((p) => [p.nome, p.descricao, ...p.tecnologias]),
      ...dados.habilidades.flatMap((h) => h.itens),
      ...dados.certificacoes.map((c) => c.nome),
      ...dados.idiomas.map((i) => i.nome),
    ];
    for (const texto of textos) assert.ok(tex.includes(escaparLatex(texto)), `${idioma}: falta "${texto}"`);
  }
});

test('limite: aceita o valor exato e recusa um caractere a mais', () => {
  assert.equal(limitar('x', 'a'.repeat(220), 220).length, 220);
  assert.throws(() => limitar('Título', 'a'.repeat(221), 220), /Título: 221 caracteres, limite de 220/);
});

test('LinkedIn e GitHub falham quando um campo passa do limite', () => {
  const com = (mudar) => {
    const dados = structuredClone(pt);
    mudar(dados);
    return dados;
  };
  linkedin(pt, 'pt');
  linkedin(en, 'en');
  github(pt, en);
  const titulo = com((d) => { d.perfil.titulo = 'x'.repeat(220); });
  assert.throws(() => linkedin(titulo, 'pt'), /Título: .* limite de 220/);
  assert.throws(() => github(titulo, en), /Bio: .* limite de 160/);
  assert.throws(() => linkedin(com((d) => { d.perfil.resumo = ['x'.repeat(2600)]; }), 'pt'), /Sobre: .* limite de 2600/);
  assert.throws(() => linkedin(com((d) => { d.experiencias[0].itens = ['x'.repeat(2000)]; }), 'pt'), /Descrição: .* limite de 2000/);
  assert.throws(() => linkedin(com((d) => { d.habilidades[0].itens = ['ETL']; }), 'pt'), /não em habilidades/);
});

test('recusa contato dentro do repositório, mesmo que o arquivo não exista', () => {
  for (const caminho of ['contato.json', 'materiais/saida/contato.json', 'conteudo/pt.json']) {
    assert.throws(() => lerContato(join(RAIZ, caminho)), /dentro de um repositório Git/);
  }
  const r = cli(['--contato', join(RAIZ, 'contato.json'), '--sem-pdf']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /dentro de um repositório Git/);
});

test('recusa contato em outro repositório Git', () => {
  const outro = join(fora, 'outro');
  mkdirSync(join(outro, 'pasta'), { recursive: true });
  writeFileSync(join(outro, '.git'), 'gitdir: ficticio');
  assert.throws(() => lerContato(contato('outro/pasta/contato.json', FICTICIO)), /dentro de um repositório Git/);
});

test('lê contato válido e recusa arquivo ausente ou malformado sem mostrar o conteúdo', () => {
  assert.deepEqual(lerContato(contato('ok.json', FICTICIO)), FICTICIO);
  assert.throws(() => lerContato(join(fora, 'nao-existe.json')), /não encontrado/);
  for (const ruim of ['{SEGREDO', '[]', 'null', {}, { cpf: 'SEGREDO' }, { telefone: 'SEGREDO' }, { ...FICTICIO, email: 'SEGREDO' }, { telefone: 123 }]) {
    assert.throws(() => lerContato(contato('ruim.json', ruim)), (e) => !e.message.includes('SEGREDO'));
  }
});

test('sem pdflatex, gera os textos e apaga PDF antigo', async () => {
  const destino = join(saida, 'sem-pdflatex');
  mkdirSync(destino);
  writeFileSync(join(destino, 'curriculo-pt.pdf'), 'antigo');
  const caminho = process.env.PATH;
  process.env.PATH = '';
  try {
    assert.match(await gerar({ saida: destino }), /pdflatex não encontrado/);
  } finally {
    process.env.PATH = caminho;
  }
  assert.ok(!existsSync(join(destino, 'curriculo-pt.pdf')));
  assert.ok(existsSync(join(destino, 'curriculo-pt.tex')));
});

const semLatex = temPrograma('pdflatex', '--version') ? false : 'pdflatex não instalado';
const semExtrator = temPrograma('pdftotext', '-v') ? semLatex : 'pdftotext não instalado';
const extrair = (pdf) => {
  const r = spawnSync('pdftotext', ['-enc', 'UTF-8', '-layout', pdf, '-'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

// Em paralelo, com teto de dois testes, porque cada compilação leva alguns segundos.
describe('PDF', { concurrency: 2 }, () => {
  test('duas execuções com PDF dão arquivos idênticos', { skip: semLatex }, async () => {
    const arquivo = contato('pdf.json', FICTICIO);
    const destinos = [join(saida, 'a'), join(saida, 'b')];
    const situacoes = await Promise.all(destinos.map((destino) => gerar({ saida: destino, contato: arquivo })));
    assert.deepEqual(situacoes, ['PDFs compilados.', 'PDFs compilados.']);
    const [a, b] = destinos.map((d) => readdirSync(d).sort());
    assert.deepEqual(a, b);
    assert.equal(a.length, 7);
    for (const nome of a) {
      assert.ok(readFileSync(join(destinos[0], nome)).equals(readFileSync(join(destinos[1], nome))), `${nome} mudou`);
    }
  });

  test('texto extraído do PDF mantém acentos, ligaduras e contato, em uma página', { skip: semExtrator }, async () => {
    const destino = join(saida, 'texto');
    await gerar({ saida: destino, contato: contato('texto.json', FICTICIO) });
    const casos = [
      ['curriculo-pt.pdf', ['Desidério', 'Experiência', 'classifica 331', 'déficit', 'Certificações', '2º Grau', 'Guia do BCC/UFPI', 'Airflow']],
      ['curriculo-en.pdf', ['Desidério', 'Experience', 'classifies 331', 'Staffing', 'university’s first', 'Certifications', 'UFPI Computer Science Guide', 'Airflow']],
    ];
    for (const [nome, trechos] of casos) {
      const texto = extrair(join(destino, nome));
      for (const trecho of [...trechos, FICTICIO.telefone, EMAIL]) {
        assert.ok(texto.includes(trecho), `${nome}: falta "${trecho}"`);
      }
      assert.doesNotMatch(texto, /[\uFB00-\uFB04]/, `${nome} tem caractere de ligatura`);
      assert.equal(texto.split('\f').length - 1, 1, `${nome} deve ter uma página`);
    }
  });

  test('caracteres especiais chegam ao PDF como foram escritos', { skip: semExtrator }, () => {
    const destino = join(saida, 'especiais');
    mkdirSync(destino);
    const dados = structuredClone(pt);
    const especiais = 'A&B 100% #1 $5 a_b {c} x~y 2^3 \\z <d> "e" f|g h--i `j';
    dados.perfil.resumo = [especiais];
    dados.links[1].url = 'https://github.com/guidesiderio?a=1&b=%20#c_~d';
    writeFileSync(join(destino, 'x.tex'), curriculo(dados, 'pt'));
    const r = spawnSync('pdflatex', ['-interaction=nonstopmode', '-halt-on-error', 'x.tex'], { cwd: destino, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout);
    assert.ok(extrair(join(destino, 'x.pdf')).includes(especiais));
  });
});
