// Cada verificação recebe um erro proposital em uma cópia temporária do repositório.
// Os dados proibidos são montados em partes, para este arquivo também passar na verificação.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { PERMITIDOS } from '../conteudo/validar.mjs';
import { conferirPagina, verificar as acessibilidade } from './acessibilidade.mjs';
import { arquivosVersionaveis, RAIZ } from './apoio.mjs';
import { registrar, textosDoPdf } from './curriculo.mjs';
import { conferir, enderecosExternos } from './links-externos.mjs';
import { verificar as linksInternos } from './links-internos.mjs';
import { CURRICULOS, REGISTRO, verificar as privacidade } from './privacidade.mjs';

const copia = mkdtempSync(join(tmpdir(), 'verificacoes-'));
after(() => rmSync(copia, { recursive: true, force: true, maxRetries: 5 }));
for (const arquivo of arquivosVersionaveis()) {
  mkdirSync(dirname(join(copia, arquivo)), { recursive: true });
  cpSync(join(RAIZ, arquivo), join(copia, arquivo));
}
assert.equal(spawnSync('git', ['init', '-q'], { cwd: copia }).status, 0);

// Altera um arquivo da cópia, verifica e desfaz.
function com(arquivo, alterar, verificar) {
  const caminho = join(copia, arquivo);
  const original = existsSync(caminho) ? readFileSync(caminho) : null;
  const novo = alterar(original?.toString('utf8') ?? '');
  assert.notEqual(novo, original?.toString('utf8'), 'a alteração não mudou o arquivo');
  mkdirSync(dirname(caminho), { recursive: true });
  writeFileSync(caminho, novo);
  try {
    return verificar(copia).erros;
  } finally {
    if (original === null) rmSync(caminho);
    else writeFileSync(caminho, original);
  }
}
const trocar = (de, para) => (texto) => texto.replace(de, para);
const juntar = (...partes) => partes.join('');

test('a cópia sem alteração passa em tudo', () => {
  for (const verificar of [privacidade, linksInternos, acessibilidade]) assert.deepEqual(verificar(copia).erros, []);
});

describe('privacidade', () => {
  const privado = new URL(PERMITIDOS.find((p) => p.valor.startsWith('https:')).valor).hostname.split('.')[0];
  const email = PERMITIDOS.find((p) => p.valor.startsWith('mailto:')).valor.slice(7);
  const DADOS = {
    CPF: [juntar('123.456', '.789-09'), /CPF/],
    'CPF só com dígitos': [juntar('123456', '78909'), /CPF/],
    telefone: [juntar('(8', '6) 9', '8765', '-4321'), /telefone/],
    'link de WhatsApp com número': [juntar('https://wa.', 'me/55', '86', '9876', '54321'), /telefone ou WhatsApp/],
    'e-mail não autorizado': [juntar('alguem', '@', 'gmail.com'), /e-mail/],
    'e-mail parecido com o autorizado': [juntar('x', email), /e-mail/],
    'número SEI': [juntar('23.0.', '000012345', '-6'), /SEI/],
    'repositório privado': [juntar('o repositório ', privado), /repositório privado/],
    'link para repositório não listado': [juntar('https://github.com/guidesiderio', '/outro'), /fora da lista/],
  };
  // HTML gerado, código, documentação e arquivo novo, ainda não versionado.
  const LOCAIS = ['en/index.html', 'gerador/gerar.mjs', 'AGENTS.md', 'pasta nova/nota.txt'];
  // Uma varredura só: cada dado em uma linha própria, no fim de cada um dos locais.
  const dados = Object.values(DADOS).map(([dado]) => dado);
  const inicio = {};
  const acrescentar = (local) => (texto) => {
    inicio[local] = texto.split(/\r?\n/).length + 1;
    return `${texto}\n${dados.join('\n')}\n`;
  };
  const varrer = ([local, ...outros]) => (raiz) =>
    local ? { erros: com(local, acrescentar(local), varrer(outros)) } : privacidade(raiz);
  let erros;
  before(() => { ({ erros } = varrer(LOCAIS)(copia)); });

  Object.entries(DADOS).forEach(([nome, [dado, mensagem]], i) => {
    test(`recusa ${nome}`, () => {
      for (const local of LOCAIS) {
        const linha = `${local}:${inicio[local] + i}: `;
        assert.ok(erros.some((e) => e.startsWith(linha) && mensagem.test(e)), `não encontrado em ${linha}`);
      }
      assert.ok(erros.every((e) => !e.includes(dado)), 'a mensagem repete o dado');
    });
  });

  test('a palavra WhatsApp passa na documentação e é recusada na página', () => {
    const incluir = (texto) => `${texto}\nWhatsApp\n`;
    assert.deepEqual(com('README.md', incluir, privacidade), []);
    assert.equal(com('index.html', incluir, privacidade).length, 1);
  });

  test('recusa binário que não consegue ler', () => {
    assert.match(com('curriculo.pdf', () => '%PDF\0', privacidade).join(), /curriculo\.pdf: PDF não autorizado/);
    assert.match(com('dados.bin', () => 'x\0', privacidade).join(), /dados\.bin: arquivo binário/);
  });

  test('recusa currículo alterado ou sem registro', () => {
    assert.match(com(CURRICULOS[0], (texto) => `${texto}\n`, privacidade).join(), /PDF diferente do registrado/);
    assert.equal(com(REGISTRO, () => '{}\n', privacidade).length, 2);
  });

  test('não lê o que o Git ignora', () => {
    assert.deepEqual(com('materiais/saida/x.md', () => DADOS.CPF[0], privacidade), []);
  });
});

describe('registro do currículo', () => {
  const telefone = juntar('(8', '6) 9', '8765', '-4321');
  // PDF mínimo, de uma ou mais páginas, com um link.
  function criarPdf({ texto = 'Nome', titulo = 'Curriculo', link = 'https://github.com/guidesiderio', paginas = 1 }) {
    const literal = (t) => `(${t.replace(/[()\\]/g, '\\$&')})`;
    const conteudo = `BT /F1 12 Tf 50 700 Td ${literal(texto)} Tj ET`;
    const objetos = [
      '<</Type/Catalog/Pages 2 0 R>>',
      `<</Type/Pages/Count ${paginas}/Kids[${'3 0 R '.repeat(paginas)}]>>`,
      '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Annots[6 0 R]/Resources<</Font<</F1 5 0 R>>>>>>',
      `<</Length ${conteudo.length}>>\nstream\n${conteudo}\nendstream`,
      '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
      `<</Type/Annot/Subtype/Link/Rect[0 0 9 9]/A<</S/URI/URI${literal(link)}>>>>`,
      `<</Title${literal(titulo)}>>`,
    ];
    let pdf = '%PDF-1.5\n';
    const posicoes = objetos.map((objeto, i) => {
      const posicao = pdf.length;
      pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
      return `${String(posicao).padStart(10, '0')} 00000 n \n`;
    });
    const fim = pdf.length;
    return `${pdf}xref\n0 8\n0000000000 65535 f \n${posicoes.join('')}trailer\n<</Size 8/Root 1 0 R/Info 7 0 R>>\nstartxref\n${fim}\n%%EOF\n`;
  }
  const falta = ['pdftotext', 'pdfinfo'].find((p) => spawnSync(p, ['-v']).error);
  const skip = falta ? `${falta} não instalado` : false;
  const registroAtual = () => readFileSync(join(copia, REGISTRO), 'utf8');

  test('os PDFs atuais passam e o registro não muda', { skip }, () => {
    const antes = JSON.parse(registroAtual());
    assert.deepEqual(registrar(copia).erros, []);
    assert.deepEqual(JSON.parse(registroAtual()), antes);
  });

  test('um PDF novo e correto é registrado', { skip }, () => {
    const antes = registroAtual();
    try {
      assert.deepEqual(com(CURRICULOS[0], () => criarPdf({}), (raiz) => {
        assert.deepEqual(registrar(raiz).erros, []);
        return privacidade(raiz);
      }), []);
    } finally {
      writeFileSync(join(copia, REGISTRO), antes);
    }
  });

  const CASOS = {
    'telefone no texto': [{ texto: telefone }, /: texto: contém telefone/],
    'telefone nos metadados': [{ titulo: telefone }, /: metadados: contém telefone/],
    'telefone no link': [{ link: `tel:${telefone}` }, /: links e campos: contém telefone/],
    'telefone de exemplo, só com zeros': [{ texto: '+55 00 00000-0000' }, /: texto: contém telefone/],
    'duas páginas': [{ paginas: 2 }, /tem 2 páginas/],
    'PDF sem texto': [{ texto: '' }, /não tem texto/],
  };
  for (const [nome, [dados, mensagem]] of Object.entries(CASOS)) {
    test(`recusa ${nome} e não grava`, { skip }, () => {
      const antes = registroAtual();
      const erros = com(CURRICULOS[1], () => criarPdf(dados), registrar);
      assert.match(erros.join('\n'), mensagem);
      assert.ok(!erros.join().includes(telefone), 'a mensagem repete o dado');
      assert.equal(registroAtual(), antes);
    });
  }

  test('sem pdftotext o registro falha com mensagem clara', () => {
    const { status, stderr } = spawnSync(process.execPath, [join(copia, 'verificacoes/curriculo.mjs'), '--registrar'], {
      cwd: copia, env: { PATH: '' }, encoding: 'utf8',
    });
    assert.equal(status, 1);
    assert.match(stderr, /pdftotext não encontrado/);
  });

  test('lê link dentro de fluxo comprimido, com escape e em hexadecimal', () => {
    const uri = `tel:${telefone}`;
    const comEscape = uri.replace(/[()]/g, '\\$&').replace('8', '\\070');
    const objetos = `1 0 2 60 <</S/URI/URI(${comEscape})>> <</S/URI/URI <${Buffer.from(uri).toString('hex')}>>>`;
    const fluxo = (dados) => Buffer.concat([Buffer.from('1 0 obj\n<</Type/ObjStm/Filter/FlateDecode>>\nstream\n'), dados, Buffer.from('\nendstream\nendobj\n')]);
    assert.deepEqual(textosDoPdf(fluxo(deflateSync(objetos))), [uri, uri]);
    assert.throws(() => textosDoPdf(fluxo(Buffer.from('nada'))), /não pode ser descomprimido/);
    assert.throws(() => textosDoPdf(Buffer.from('trailer <</Encrypt 9 0 R>>')), /senha/);
  });
});

describe('links internos', () => {
  const CASOS = {
    'arquivo que não existe': ['index.html', trocar('./assets/site.css', './assets/nao-existe.css'), /nao-existe\.css, que não existe/],
    'âncora que não existe': ['en/index.html', trocar('href="#metodo"', 'href="#nada"'), /âncora "#nada"/],
    'maiúscula trocada': ['index.html', trocar('./assets/foto.jpg', './assets/Foto.jpg'), /Foto\.jpg, que não existe/],
    'página do sitemap que não existe': ['sitemap.xml', trocar('/en/</loc>', '/es/</loc>'), /es\/index\.html, que não existe/],
    'fonte do CSS que não existe': ['assets/site.css', trocar('fontes/inter.woff2', 'fontes/x.woff2'), /fontes\/x\.woff2, que não existe/],
    'imagem de compartilhamento que não existe': ['index.html', trocar('/assets/og.png"', '/assets/x.png"'), /assets\/x\.png, que não existe/],
  };
  for (const [nome, [arquivo, alterar, mensagem]] of Object.entries(CASOS)) {
    test(`recusa ${nome}`, () => assert.match(com(arquivo, alterar, linksInternos).join('\n'), mensagem));
  }

  test('recusa arquivo citado que foi apagado', () => {
    const [de, para] = [join(copia, 'assets/foto.jpg'), join(copia, '.git/foto.jpg')];
    renameSync(de, para);
    try {
      assert.equal(linksInternos(copia).erros.length, 2);
    } finally {
      renameSync(para, de);
    }
  });
});

describe('acessibilidade', () => {
  const CASOS = {
    'página sem lang': [trocar('<html lang="pt-BR">', '<html>'), /sem lang/],
    'dois h1': [trocar(/<h2 id="t-projetos">(.*?)<\/h2>/, '<h1 id="t-projetos">$1</h1>'), /esperado um h1, encontrados 2/],
    'página sem h1': [trocar(/<h1>(.*?)<\/h1>/, '<p>$1</p>'), /esperado um h1, encontrados 0/],
    'título que pula nível': [trocar(/<h2 id="t-entregas">(.*?)<\/h2>/, '<p id="t-entregas">$1</p>'), /h3 .* depois de h1/],
    'imagem sem alt': [trocar(/ alt="[^"]*"/, ''), /imagem sem alt: \.\/assets\/foto\.jpg/],
    'link sem nome': [trocar('>GitHub</a>', '><span aria-hidden="true">x</span></a>'), /link sem nome: https:\/\/github/],
    'id repetido': [trocar('id="metodo"', 'id="projetos"'), /id repetido: "projetos"/],
    'elemento sem fechamento': [trocar('</main>', ''), /HTML malformado/],
  };
  for (const [nome, [alterar, mensagem]] of Object.entries(CASOS)) {
    test(`recusa ${nome}`, () => assert.match(com('index.html', alterar, acessibilidade).join('\n'), mensagem));
  }

  test('aceita nome por aria-label, aria-labelledby e alt', () => {
    const pagina = `<!doctype html><html lang="en"><body><h1 id="t">T</h1><a href="/a" aria-label="A"></a>
<a href="/b" aria-labelledby="t"></a><a href="/c"><img src="c.png" alt="C"></a><img src="d.png" alt=""></body></html>`;
    assert.deepEqual(conferirPagina(pagina), []);
  });
});

describe('links externos', { concurrency: true }, () => {
  const chamadas = {};
  const servidor = createServer((pedido, resposta) => {
    const n = (chamadas[pedido.url] = (chamadas[pedido.url] ?? 0) + 1);
    if (pedido.url === '/trava') return;
    resposta.statusCode = { '/ok': 200, '/404': 404, '/500': 500, '/volta': n < 2 ? 503 : 200 }[pedido.url];
    resposta.end();
  });
  const pronto = new Promise((resolver) => servidor.listen(0, '127.0.0.1', resolver));
  after(() => {
    servidor.closeAllConnections();
    servidor.close();
  });
  const testar = async (caminho) => {
    await pronto;
    const { situacao, tentativas, motivo } = await conferir(`http://127.0.0.1:${servidor.address().port}${caminho}`, { limite: 1000, pausa: 5 });
    return { situacao, tentativas, motivo };
  };

  test('página que responde', async () => assert.equal((await testar('/ok')).situacao, 'ok'));
  test('404 falha sem nova tentativa', async () =>
    assert.deepEqual(await testar('/404'), { situacao: 'falha', tentativas: 1, motivo: 'HTTP 404' }));
  test('500 falha depois de três tentativas', async () =>
    assert.deepEqual(await testar('/500'), { situacao: 'falha', tentativas: 3, motivo: 'HTTP 500' }));
  test('erro passageiro passa na segunda tentativa', async () => {
    const { situacao, tentativas } = await testar('/volta');
    assert.deepEqual([situacao, tentativas], ['ok', 2]);
  });
  test('site que não responde falha no limite de tempo', async () =>
    assert.deepEqual(await testar('/trava'), { situacao: 'falha', tentativas: 3, motivo: 'sem resposta em 1 s' }));
  test('bloqueio do LinkedIn vira aviso', async () => {
    const buscar = async () => new Response(null, { status: 403 });
    assert.equal((await conferir('https://www.linkedin.com/in/x', { buscar, pausa: 1 })).situacao, 'aviso');
    assert.equal((await conferir('https://naolinkedin.com/', { buscar, pausa: 1 })).situacao, 'falha');
  });
  test('certificado intermediário ausente vira aviso só em ufpi.br', async () => {
    const comErro = (code) => async () => {
      throw new TypeError('fetch failed', { cause: Object.assign(new Error(code), { code }) });
    };
    const situacao = async (url, buscar) => (await conferir(url, { buscar, pausa: 1 })).situacao;
    const ausente = 'UNABLE_TO_VERIFY_LEAF_SIGNATURE';
    const aviso = await conferir('https://ufpi.br/x', { buscar: comErro(ausente), pausa: 1 });
    assert.equal(aviso.situacao, 'aviso');
    assert.match(aviso.motivo, /certificado intermediário/);
    for (const host of ['exemplo.com', 'www.ufpi.br', 'naoufpi.br', 'ufpi.br.exemplo.com']) {
      assert.equal(await situacao(`https://${host}/x`, comErro(ausente)), 'falha', host);
    }
    for (const code of ['CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'SELF_SIGNED_CERT_IN_CHAIN', 'ENOTFOUND']) {
      assert.equal(await situacao('https://ufpi.br/x', comErro(code)), 'falha', code);
    }
    const tempo = async () => { throw new DOMException('tempo', 'TimeoutError'); };
    assert.equal(await situacao('https://ufpi.br/x', tempo), 'falha');
    assert.equal(await situacao('https://ufpi.br/x', async () => new Response(null, { status: 404 })), 'falha');
  });
  test('encontra os links das páginas, sem o próprio site', () => {
    const enderecos = enderecosExternos(copia);
    assert.ok(enderecos.includes('https://github.com/guidesiderio'));
    assert.ok(enderecos.every((url) => !url.startsWith('https://guidesiderio.github.io')));
  });
});
