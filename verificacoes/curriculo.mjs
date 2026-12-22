// Confere os dois currículos em PDF e registra o SHA-256 de cada um.
// Uso: node verificacoes/curriculo.mjs --registrar   (requer pdftotext e pdfinfo)
// Só o PDF registrado passa em verificacoes/privacidade.mjs, que confere o hash sem precisar deles.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { problemasDePrivacidade } from '../conteudo/validar.mjs';
import { executar } from './apoio.mjs';
import { CURRICULOS, REGISTRO, resumoDoArquivo, semPermitidos } from './privacidade.mjs';

// Conteúdo do arquivo mais o dos fluxos comprimidos: o LaTeX guarda os links dentro deles.
function partesDoPdf(pdf) {
  const bruto = pdf.toString('latin1');
  // Senha e anexo esconderiam conteúdo desta leitura.
  if (/\/(?:Encrypt|EmbeddedFiles?)\b/.test(bruto)) throw new Error('PDF com senha ou com anexo');
  const partes = [bruto];
  for (const { index, 0: marca } of bruto.matchAll(/(?<!end)stream\r?\n/g)) {
    const dicionario = bruto.slice(bruto.lastIndexOf(' obj', index), index);
    try {
      partes.push(inflateSync(pdf.subarray(index + marca.length)).toString('latin1'));
    } catch {
      // Imagem ou fonte pode usar outro formato. Fluxo de objetos precisa ser lido.
      if (/\/ObjStm\b/.test(dicionario)) throw new Error('fluxo de objetos que não pode ser descomprimido');
    }
  }
  if (partes.slice(1).some((p) => /\/EmbeddedFiles?\b/.test(p))) throw new Error('PDF com anexo');
  return partes;
}

const ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
function decodificar(valor) {
  const bytes = valor.startsWith('<')
    ? Buffer.from(valor.replace(/[^\da-f]/gi, '').replace(/^(?:..)*.$/, '$&0'), 'hex')
    : Buffer.from(
      valor.slice(1, -1).replace(/\\(?:([0-7]{1,3})|(\r\n|[\s\S]))/g, (_, octal, c) =>
        octal ? String.fromCharCode(parseInt(octal, 8) & 255) : /[\r\n]/.test(c) ? '' : ESCAPES[c] ?? c),
      'latin1',
    );
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  return bytes.toString('latin1');
}

// Valores de texto dos objetos: endereço de link (/URI), título, comentário e outros metadados.
export function textosDoPdf(pdf) {
  const padrao = /(?:\/[^\s()<>[\]{}/%]+|\bobj)\s*(\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*\)|<[\da-f\s]+>)/gi;
  return partesDoPdf(pdf).flatMap((parte) => [...parte.matchAll(padrao)].map(([, valor]) => decodificar(valor)));
}

function extrair(programa, args, cwd) {
  const { status, stdout, error } = spawnSync(programa, args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (error?.code === 'ENOENT') throw new Error(`${programa} não encontrado. Instale o Poppler ou o Xpdf e registre de novo.`);
  if (status !== 0) throw new Error(`${programa} não conseguiu ler o PDF`);
  return stdout;
}

function problemasDoCurriculo(raiz, arquivo) {
  const texto = extrair('pdftotext', ['-enc', 'UTF-8', arquivo, '-'], raiz);
  const dados = extrair('pdfinfo', ['-enc', 'UTF-8', arquivo], raiz);
  const erros = [];
  const paginas = Number(dados.match(/^Pages:\s*(\d+)/m)?.[1]);
  if (paginas !== 1) erros.push(`tem ${paginas || 'número desconhecido de'} páginas; o currículo precisa ter 1`);
  if (!texto.trim()) erros.push('não tem texto que possa ser conferido');
  const fontes = { texto: [texto], metadados: [dados], 'links e campos': textosDoPdf(readFileSync(join(raiz, arquivo))) };
  for (const [fonte, valores] of Object.entries(fontes)) {
    const achados = new Set(valores.flatMap((valor) => [...problemasDePrivacidade(semPermitidos(valor))]));
    for (const problema of achados) erros.push(`${fonte}: ${problema}`);
  }
  return erros;
}

// Grava só se os dois passarem.
export function registrar(raiz) {
  const erros = [];
  const registro = {};
  for (const arquivo of CURRICULOS) {
    try {
      registro[arquivo] = resumoDoArquivo(readFileSync(join(raiz, arquivo)));
      erros.push(...problemasDoCurriculo(raiz, arquivo).map((e) => `${arquivo}: ${e}`));
    } catch (erro) {
      erros.push(`${arquivo}: ${erro.code === 'ENOENT' ? 'não existe' : erro.message}`);
    }
  }
  if (!erros.length) writeFileSync(join(raiz, REGISTRO), `${JSON.stringify(registro, null, 2)}\n`);
  return { erros, resumo: `${CURRICULOS.length} PDFs conferidos e registrados em ${REGISTRO}.` };
}

if (import.meta.main) {
  if (process.argv[2] === '--registrar') executar('Currículo', registrar);
  else {
    console.error('Uso: node verificacoes/curriculo.mjs --registrar');
    process.exitCode = 1;
  }
}
