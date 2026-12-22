// Uso: node --test gerador/gerar.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const pasta = mkdtempSync(join(tmpdir(), 'gerador-'));
after(() => rmSync(pasta, { recursive: true, force: true }));

const gerar = (conteudo, saida, ...opcoes) =>
  spawnSync(process.execPath, [join(import.meta.dirname, 'gerar.mjs'), '--conteudo', conteudo, '--saida', saida, ...opcoes], { encoding: 'utf8' });

function comConteudo(nome, alterar) {
  const conteudo = join(pasta, nome);
  cpSync(join(import.meta.dirname, 'exemplo'), conteudo, { recursive: true });
  const arquivo = join(conteudo, 'pt.json');
  const dados = JSON.parse(readFileSync(arquivo, 'utf8'));
  alterar(dados);
  writeFileSync(arquivo, JSON.stringify(dados));
  const saida = join(pasta, `${nome}-saida`);
  return { ...gerar(conteudo, saida), saida };
}

test('a mesma entrada gera a mesma saída', () => {
  const exemplo = join(import.meta.dirname, 'exemplo');
  for (const nome of ['a', 'b']) assert.equal(gerar(exemplo, join(pasta, nome)).status, 0);
  for (const arquivo of ['index.html', 'en/index.html', '404.html', 'sitemap.xml', 'robots.txt']) {
    assert.deepEqual(readFileSync(join(pasta, 'a', arquivo)), readFileSync(join(pasta, 'b', arquivo)));
  }
});

test('todo texto do conteúdo sai escapado, inclusive no JSON-LD', () => {
  const ataque = `</script><b x="1">'&`;
  const envenenar = (valor, chave) => {
    if (Array.isArray(valor)) return valor.map((item) => envenenar(item, chave));
    if (valor && typeof valor === 'object') {
      return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, envenenar(v, k)]));
    }
    if (typeof valor === 'string' && valor.startsWith('mailto:')) return valor;
    if (typeof valor !== 'string' || ['idioma', 'id', 'inicio', 'fim'].includes(chave)) return valor;
    return valor + ataque;
  };
  const { status, stderr, saida } = comConteudo('escape', (d) => Object.assign(d, envenenar(d)));
  assert.equal(status, 0, stderr);
  const codigo = readFileSync(join(saida, 'index.html'), 'utf8');
  assert.ok(!codigo.includes('<b x'));
  assert.equal(codigo.match(/<\/script>/g).length, 1);
  assert.ok(codigo.includes('&lt;/script&gt;&lt;b x=&quot;1&quot;&gt;&#39;&amp;'));
  const pessoa = JSON.parse(codigo.match(/ld\+json">(.*?)<\/script>/s)[1]);
  assert.ok(pessoa.name.endsWith(ataque));
});

test('conteúdo inválido falha com o caminho do campo e não escreve nada', () => {
  const { status, stderr, saida } = comConteudo('invalido', (d) => {
    delete d.entregas[1].resultado;
    d.experiencias[0].inicio = '2025-13';
    d.links[0].url = 'javascript:alert(1)';
  });
  assert.equal(status, 1);
  assert.match(stderr, /pt\.json: entregas\[1\]\.resultado: campo ausente/);
  assert.match(stderr, /pt\.json: experiencias\[0\]\.inicio: .*AAAA-MM/);
  assert.match(stderr, /pt\.json: links\[0\]\.url: .*http/);
  assert.ok(!existsSync(saida));
});

test('ids diferentes entre os idiomas falham', () => {
  const { status, stderr } = comConteudo('ids', (d) => d.projetos.reverse());
  assert.equal(status, 1);
  assert.match(stderr, /projetos: os ids/);
});

test('listas opcionais vazias não deixam bloco vazio', () => {
  const { status, stderr, saida } = comConteudo('vazio', (d) => {
    d.certificacoes = [];
    d.idiomas = [];
    d.projetos[0].links = [];
  });
  assert.equal(status, 0, stderr);
  const codigo = readFileSync(join(saida, 'index.html'), 'utf8');
  assert.ok(!/<ul[^>]*>\s*<\/ul>/.test(codigo));
  assert.ok(!codigo.includes('Certificações'));
});

test('--conferir aceita a saída atual, recusa a alterada e não escreve', () => {
  const exemplo = join(import.meta.dirname, 'exemplo');
  const saida = join(pasta, 'conferir');
  assert.equal(gerar(exemplo, saida).status, 0);
  const arquivo = join(saida, 'index.html');
  const original = readFileSync(arquivo, 'utf8');

  writeFileSync(arquivo, original.replace(/\n/g, '\r\n'));
  assert.equal(gerar(exemplo, saida, '--conferir').status, 0);

  const editado = original.replace('<h1>', '<h1>x');
  writeFileSync(arquivo, editado);
  rmSync(join(saida, 'robots.txt'));
  rmSync(join(saida, 'assets/og.png'));
  const { status, stderr } = gerar(exemplo, saida, '--conferir');
  assert.equal(status, 1);
  assert.match(stderr, /index\.html: desatualizado/);
  assert.match(stderr, /robots\.txt: não existe/);
  assert.match(stderr, /assets\/og\.png: não existe/);
  assert.equal(readFileSync(arquivo, 'utf8'), editado);
  assert.ok(!existsSync(join(saida, 'robots.txt')));
});

test('e-mail vira link mailto no topo e no rodapé, fora do sameAs', () => {
  const { status, stderr, saida } = comConteudo('email', () => {});
  assert.equal(status, 0, stderr);
  const codigo = readFileSync(join(saida, 'index.html'), 'utf8');
  assert.equal(codigo.match(/<a href="mailto:pessoa@example\.com">/g).length, 2);
  const pessoa = JSON.parse(codigo.match(/ld\+json">(.*?)<\/script>/s)[1]);
  assert.ok(pessoa.sameAs.every((url) => url.startsWith('https://')));
});

test('mailto fora de links é recusado', () => {
  const { status, stderr } = comConteudo('email-fora', (d) => { d.projetos[0].links[0].url = 'mailto:pessoa@example.com'; });
  assert.equal(status, 1);
  assert.match(stderr, /projetos\[0\]\.links\[0\]\.url/);
});

test('cada captura tem texto alternativo nos dois idiomas, arquivo leve e tamanho declarado', () => {
  const raiz = join(import.meta.dirname, '..');
  const { pt, en } = JSON.parse(readFileSync(join(import.meta.dirname, 'rotulos.json'), 'utf8'));
  const ids = Object.keys(pt.capturas);
  assert.deepEqual(Object.keys(en.capturas), ids);
  const saida = join(pasta, 'capturas');
  assert.equal(gerar(join(raiz, 'conteudo'), saida).status, 0);
  for (const id of ids) {
    const webp = readFileSync(join(saida, `assets/projetos/${id}.webp`));
    assert.ok(webp.length <= 60 * 1024, id);
    // Tamanho lido do quadro VP8, depois do código de início 9d 01 2a.
    const inicio = webp.indexOf(Buffer.from([0x9d, 0x01, 0x2a])) + 3;
    const [largura, altura] = [webp.readUInt16LE(inicio), webp.readUInt16LE(inicio + 2)];
    assert.equal(largura, 1120, id);
    for (const pagina of ['index.html', 'en/index.html']) {
      const imagem = readFileSync(join(saida, pagina), 'utf8').match(new RegExp(`<img[^>]*/projetos/${id}\\.webp"[^>]*>`))?.[0];
      assert.match(imagem ?? '', new RegExp(`width="${largura}" height="${altura}" loading="lazy"[^>]* alt="[^"]+"`), `${pagina}: ${id}`);
    }
  }
});

test('cada página oferece o currículo do seu idioma no topo e os dois no contato', () => {
  const saida = join(pasta, 'curriculo');
  assert.equal(gerar(join(import.meta.dirname, 'exemplo'), saida).status, 0);
  const PT = ['curriculo-guilherme-desiderio.pdf', 'pt-BR'];
  const EN = ['resume-guilherme-desiderio.pdf', 'en'];
  const paginas = [
    ['index.html', './', 'Currículo', 'Baixar currículo (PDF)', [[...PT, 'Português (PDF)'], [...EN, 'Inglês (PDF)']]],
    ['en/index.html', '../', 'Resume', 'Download resume (PDF)', [[...EN, 'English (PDF)'], [...PT, 'Portuguese (PDF)']]],
  ];
  for (const [arquivo, base, rotulo, baixar, contato] of paginas) {
    const link = ([pdf, idioma], conteudo, lang = '') =>
      `<a href="${base}assets/curriculo/${pdf}"${lang} hreflang="${idioma}" type="application/pdf" download>${conteudo}</a>`;
    const linhas = readFileSync(join(saida, arquivo), 'utf8').match(/<li class="baixar">.*?<\/li>/gs);
    assert.deepEqual(linhas, [
      `<li class="baixar">${link(contato[0], baixar, ` lang="${contato[0][1]}"`)}</li>`,
      `<li class="baixar"><span>${rotulo}</span>\n<div>\n${contato.map((c) => `${link(c, `${c[2]}<span class="so-leitor">: ${rotulo}</span>`)}\n`).join('')}</div>\n</li>`,
    ]);
    for (const [pdf] of contato) assert.ok(existsSync(join(saida, 'assets/curriculo', pdf)));
  }
});

test('sem um dos PDFs do currículo o gerador falha e não escreve nada', () => {
  const raiz = join(pasta, 'sem-pdf');
  for (const nome of ['gerador', 'conteudo', 'assets']) cpSync(join(import.meta.dirname, '..', nome), join(raiz, nome), { recursive: true });
  rmSync(join(raiz, 'assets/curriculo/resume-guilherme-desiderio.pdf'));
  const { status, stderr } = spawnSync(process.execPath, [join(raiz, 'gerador/gerar.mjs')], { encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /assets\/curriculo\/resume-guilherme-desiderio\.pdf: não existe/);
  assert.ok(!existsSync(join(raiz, 'index.html')));
});
