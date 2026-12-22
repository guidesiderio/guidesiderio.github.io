// Valida pt.json e en.json. Uso: node conteudo/validar.mjs [pasta]
// Sem argumento, usa a pasta deste arquivo. Sai com código 1 se houver erro.
// As regras de privacidade são exportadas para verificacoes/privacidade.mjs.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pasta = process.argv[2]
  ? resolve(process.argv[2])
  : dirname(fileURLToPath(import.meta.url));
const erros = [];
const erro = (arquivo, caminho, mensagem) =>
  erros.push(`${arquivo}${caminho ? ` > ${caminho}` : ''}: ${mensagem}`);

// --- Tipos. Cada verificador devolve uma mensagem de erro ou null. ---
const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const comPadrao = (padrao, descricao) => (v) =>
  typeof v === 'string' && padrao.test(v) ? null : `formato esperado: ${descricao}; recebido ${JSON.stringify(v)}`;

const texto = (v) => {
  if (typeof v !== 'string') return `esperado texto, recebido ${JSON.stringify(v)}`;
  if (v.trim() === '') return 'texto vazio';
  if (v !== v.trim()) return 'texto com espaço no início ou no fim';
  if (/<\/?[a-z!][^>]*>|&(?:#\d+|#x[\da-f]+|[a-z]+);/i.test(v)) return 'texto contém HTML';
  if (/\*\*|__|`|\]\(|^#{1,6}\s|^[-*]\s/m.test(v)) return 'texto contém Markdown';
  return null;
};
const id = comPadrao(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'id em minúsculas, com números e hífens');
const mes = comPadrao(/^\d{4}-(?:0[1-9]|1[0-2])$/, 'data "AAAA-MM"');
const semestre = comPadrao(/^\d{4}\.[12]$/, 'semestre "AAAA.S"');
const url = (v) => {
  const valida = typeof v === 'string' && !/\s/.test(v) && URL.canParse(v) && new URL(v).protocol === 'https:';
  return valida ? null : `esperada URL https, recebido ${JSON.stringify(v)}`;
};
const EMAIL_PUBLICO = 'mailto:guilhermedesiderio23@gmail.com';
const urlOuEmail = (v) => (v === EMAIL_PUBLICO ? null : url(v));
const ano = (v) =>
  Number.isInteger(v) && v >= 2000 && v <= 2100 ? null : `esperado ano como número, recebido ${JSON.stringify(v)}`;
const booleano = (v) => (typeof v === 'boolean' ? null : `esperado true ou false, recebido ${JSON.stringify(v)}`);
const ouNulo = (tipo) => ({ ouNulo: tipo });
const LINK = { rotulo: texto, url };

const ESTRUTURA = {
  idioma: texto,
  seo: { titulo: texto, descricao: texto },
  perfil: { nome: texto, titulo: texto, resumo: [texto], local: texto, disponibilidade: texto },
  links: [{ rotulo: texto, url: urlOuEmail }],
  experiencias: [
    { id, cargo: texto, organizacao: texto, inicio: mes, fim: ouNulo(mes), local: texto, itens: [texto] },
  ],
  entregas: [
    {
      id, nome: texto, organizacao: texto, ano, tecnologias: [texto],
      problema: texto, solucao: texto, resultado: texto, link: ouNulo(LINK),
    },
  ],
  metodo: { titulo: texto, passos: [{ titulo: texto, texto }] },
  projetos: [{ id, nome: texto, ano, tecnologias: [texto], descricao: texto, links: [LINK] }],
  habilidades: [{ grupo: texto, itens: [texto] }],
  formacao: [{ curso: texto, instituicao: texto, inicio: mes, fim: semestre, previsao: booleano }],
  certificacoes: [{ nome: texto, emissor: texto }],
  idiomas: [{ nome: texto, nivel: texto }],
};

function conferir(arquivo, valor, tipo, caminho) {
  if (tipo.ouNulo) {
    if (valor !== null) conferir(arquivo, valor, tipo.ouNulo, caminho);
  } else if (typeof tipo === 'function') {
    const mensagem = tipo(valor);
    if (mensagem) erro(arquivo, caminho, mensagem);
  } else if (Array.isArray(tipo)) {
    if (!Array.isArray(valor)) return erro(arquivo, caminho, 'esperada uma lista');
    if (valor.length === 0) erro(arquivo, caminho, 'lista vazia');
    valor.forEach((item, i) => conferir(arquivo, item, tipo[0], `${caminho}[${i}]`));
  } else {
    if (!ehObjeto(valor)) return erro(arquivo, caminho, 'esperado um objeto');
    const filho = (campo) => (caminho ? `${caminho}.${campo}` : campo);
    for (const campo of Object.keys(tipo)) {
      if (!Object.hasOwn(valor, campo)) erro(arquivo, filho(campo), 'campo obrigatório ausente');
      else conferir(arquivo, valor[campo], tipo[campo], filho(campo));
    }
    for (const campo of Object.keys(valor)) {
      if (!Object.hasOwn(tipo, campo)) erro(arquivo, filho(campo), 'campo fora da estrutura');
    }
  }
}

function conferirRegras(arquivo, dados, idioma) {
  if (dados.idioma !== idioma) erro(arquivo, 'idioma', `esperado "${idioma}"`);
  for (const secao of ['experiencias', 'entregas', 'projetos']) {
    if (!Array.isArray(dados[secao])) continue;
    const vistos = new Set();
    dados[secao].forEach((item, i) => {
      if (vistos.has(item?.id)) erro(arquivo, `${secao}[${i}].id`, `id repetido: "${item.id}"`);
      vistos.add(item?.id);
    });
  }
  if (!Array.isArray(dados.experiencias)) return;
  dados.experiencias.forEach((item, i) => {
    if (typeof item?.fim === 'string' && item.fim < item.inicio) {
      erro(arquivo, `experiencias[${i}].fim`, 'fim anterior ao início');
    }
  });
}

// --- Comparação entre idiomas: forma igual e valores iguais nestes campos. ---
const IGUAIS = new Set(['id', 'inicio', 'fim', 'ano', 'previsao', 'url', 'tecnologias']);

function comparar(pt, en, caminho, exigirIgual) {
  const tipoDe = (v) => (v === null ? 'null' : Array.isArray(v) ? 'lista' : typeof v);
  const par = 'pt.json x en.json';
  if (tipoDe(pt) !== tipoDe(en)) {
    erro(par, caminho, `tipos diferentes (${tipoDe(pt)} e ${tipoDe(en)})`);
  } else if (Array.isArray(pt)) {
    if (pt.length !== en.length) erro(par, caminho, `quantidade de itens diferente (${pt.length} e ${en.length})`);
    for (let i = 0; i < Math.min(pt.length, en.length); i++) comparar(pt[i], en[i], `${caminho}[${i}]`, exigirIgual);
  } else if (ehObjeto(pt)) {
    for (const campo of new Set([...Object.keys(pt), ...Object.keys(en)])) {
      const filho = caminho ? `${caminho}.${campo}` : campo;
      if (!Object.hasOwn(pt, campo) || !Object.hasOwn(en, campo)) {
        erro(par, filho, `campo só existe em ${Object.hasOwn(pt, campo) ? 'pt.json' : 'en.json'}`);
      } else comparar(pt[campo], en[campo], filho, exigirIgual || IGUAIS.has(campo));
    }
  } else if (exigirIgual && pt !== en) {
    erro(par, caminho, `valores diferentes (${JSON.stringify(pt)} e ${JSON.stringify(en)})`);
  }
}

// --- Privacidade. As mensagens não repetem o dado encontrado. ---
// Exceções autorizadas pelo dono do site: só o valor exato, só no campo indicado.
export const PERMITIDOS = [
  { valor: EMAIL_PUBLICO, campo: /^links\[\d+\]\.url$/ },
  { valor: 'https://guia-bcc-ufpi.vercel.app', campo: /^projetos\[\d+\]\.links\[\d+\]\.url$/ },
];
// [nome, padrão do dado, padrão da simples menção]. O conteúdo do site recusa os dois;
// código e documentação podem citar a palavra "WhatsApp", mas não um número.
const PROIBIDOS = [
  ['e-mail', /[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/i, /mailto:/i],
  ['CPF', /(?<!\d)\d{3}(?:[.\s]\d{3}[.\s]?\d{3}[-\s]?|\d{3}[.\s]\d{3}[-\s]?|\d{6}[-\s])\d{2}(?!\d)/],
  ['CPF ou telefone (11 dígitos seguidos)', /(?<!\d)\d{11}(?!\d)/],
  [
    'telefone ou WhatsApp',
    /\b(?:tel:|wa\.me\/|whatsapp\.com\/\S*?phone=)\+?\d|\+\d{1,3}[\s.(-]*\d{2}|\(\d{2}\)\s*\d|(?<!\d)(?:\d{2}[\s.-]+)?9[\s.]?\d{4}[\s.-]?\d{4}(?!\d)|(?<!\d)\d{2}[\s.-]+\d{4}[\s.-]?\d{4}(?!\d)|(?<!\d)[2-5]\d{3}-(?!20\d{2}(?!\d))\d{4}(?!\d)/i,
    /\btel:|\bwa\.me\b|whatsapp/i,
  ],
  [
    'número SEI ou de processo',
    /(?<!\d)(?:\d{2}\.\d\.\d{9}-\d|\d{4,5}\.\d{6}\/\d{4}-\d{2}|\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4})(?!\d)|\bSEI\s*(?:n[º°o.]*\s*)?[:#]?\s*\d/i,
  ],
];

// Este arquivo é público. Por isso os repositórios privados aparecem só como
// SHA-256 do nome em minúsculas. Para incluir outro, acrescente o hash dele.
const REPOSITORIOS_PRIVADOS = new Set([
  'ada9c69b758c2b7e279536b555f48b63714a709b8e2efbe9f385a8908e877880',
  '990899a300a935d3c6f1578940cfe214f8e72a52954467da3535b52bb7154b8d',
  'd942634aa9c6149e5f6d38bdab94a0da479383b42a31f27e1d5c055004973b4a',
  'a65331947a392f5084867756b6582f16b68cb3d228c7c382ef8dd6d0e3943356',
]);
const REPOSITORIOS_PUBLICOS = new Set(['clima-teresina', 'banco-de-horas-intranet', 'guidesiderio.github.io']);

function citaRepositorioPrivado(conteudo) {
  // Testa cada palavra com hífen e seus trechos: "x-nome-privado" também é encontrado.
  for (const palavra of conteudo.toLowerCase().match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? []) {
    const partes = palavra.split('-');
    for (let i = 0; i < partes.length; i++) {
      for (let j = i + 1; j <= partes.length; j++) {
        const hash = createHash('sha256').update(partes.slice(i, j).join('-')).digest('hex');
        if (REPOSITORIOS_PRIVADOS.has(hash)) return true;
      }
    }
  }
  return false;
}

export function problemasDePrivacidade(original, { mencoes = true } = {}) {
  let conteudo = original.normalize('NFKC');
  try {
    conteudo += `\n${decodeURIComponent(conteudo)}`;
  } catch {
    // Texto com "%" que não é codificação de URL: basta o original.
  }
  const achados = PROIBIDOS.filter(([, dado, mencao]) => dado.test(conteudo) || (mencoes && mencao?.test(conteudo))).map(([nome]) => `contém ${nome}`);
  if (citaRepositorioPrivado(conteudo)) achados.push('cita repositório privado');
  for (const [, repo] of conteudo.matchAll(/github\.com\/guidesiderio\/([\w.-]+)/gi)) {
    if (!REPOSITORIOS_PUBLICOS.has(repo.toLowerCase().replace(/\.git$/, ''))) {
      achados.push('link para repositório fora da lista de públicos em validar.mjs');
    }
  }
  return new Set(achados);
}

function conferirPrivacidade(arquivo, bruto, dados) {
  const vistos = new Set();
  let restante = bruto;
  const percorrer = (valor, caminho) => {
    if (PERMITIDOS.some((p) => p.valor === valor && p.campo.test(caminho))) {
      // Retira só esta ocorrência: uma cópia em outro lugar do arquivo ainda é recusada.
      restante = restante.replace(JSON.stringify(valor), '""');
    } else if (typeof valor === 'string' || typeof valor === 'number') {
      for (const problema of problemasDePrivacidade(String(valor))) {
        vistos.add(problema);
        erro(arquivo, caminho, problema);
      }
    } else if (valor !== null && typeof valor === 'object') {
      for (const [chave, filho] of Object.entries(valor)) {
        percorrer(filho, Array.isArray(valor) ? `${caminho}[${chave}]` : caminho ? `${caminho}.${chave}` : chave);
      }
    }
  };
  percorrer(dados, '');
  // O texto bruto cobre nomes de campo, chaves repetidas e JSON inválido.
  for (const problema of problemasDePrivacidade(restante)) {
    if (!vistos.has(problema)) erro(arquivo, '', problema);
  }
}

function ler(arquivo, idioma) {
  let bruto;
  try {
    bruto = readFileSync(join(pasta, arquivo), 'utf8');
  } catch (e) {
    return erro(arquivo, '', `não foi possível ler o arquivo (${e.code})`);
  }
  let dados;
  try {
    dados = JSON.parse(bruto);
  } catch (e) {
    // A mensagem do Node pode citar um trecho do arquivo; mostra só a posição.
    const posicao = e.message.match(/line \d+ column \d+/)?.[0].replace('line', 'linha').replace('column', 'coluna');
    erro(arquivo, '', `JSON inválido${posicao ? ` (${posicao})` : ''}`);
  }
  conferirPrivacidade(arquivo, bruto, dados);
  if (dados === undefined) return undefined;
  conferir(arquivo, dados, ESTRUTURA, '');
  if (!ehObjeto(dados)) return undefined;
  conferirRegras(arquivo, dados, idioma);
  return dados;
}

if (import.meta.main) {
  const pt = ler('pt.json', 'pt-BR');
  const en = ler('en.json', 'en');
  if (pt && en) comparar(pt, en, '', false);

  if (erros.length > 0) {
    console.error(`Conteúdo inválido: ${erros.length} erro(s).`);
    for (const mensagem of erros) console.error(`- ${mensagem}`);
    process.exitCode = 1;
  } else {
    console.log('Conteúdo válido: pt.json e en.json.');
  }
}
