// Procura dado pessoal e repositório privado em todos os arquivos versionáveis.
// Uso: node verificacoes/privacidade.mjs
// As regras vêm de conteudo/validar.mjs. As mensagens não repetem o dado encontrado.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { PERMITIDOS, problemasDePrivacidade } from '../conteudo/validar.mjs';
import { arquivosVersionaveis, executar } from './apoio.mjs';

// Formatos que não dá para ler como texto. Qualquer outro binário é recusado:
// um PDF, por exemplo, pode guardar um telefone que esta verificação não veria.
const BINARIOS = new Set(['.jpg', '.png', '.webp', '.woff2']);

// Únicos PDFs aceitos, e só com o SHA-256 que verificacoes/curriculo.mjs registrou depois de ler o conteúdo.
export const CURRICULOS = ['assets/curriculo/curriculo-guilherme-desiderio.pdf', 'assets/curriculo/resume-guilherme-desiderio.pdf'];
export const REGISTRO = 'verificacoes/curriculo.json';
// Em base64, porque em hexadecimal uma sequência de dígitos pode parecer telefone.
export const resumoDoArquivo = (conteudo) => `sha256-${createHash('sha256').update(conteudo).digest('base64')}`;

// No que o visitante lê, nem a palavra "WhatsApp" ou um "mailto:" sem uso autorizado é aceito.
const PUBLICADOS = new Set(['.html', '.json']);

const literal = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Só o valor exato: nada antes nem depois que o transforme em outro endereço.
const exato = (valor) => new RegExp(`(?<![\\w.%+/-])${literal(valor)}(?![\\w/?%@-]|\\.\\w)`, 'g');
const AUTORIZADOS = PERMITIDOS.flatMap(({ valor }) => [exato(valor), ...(valor.startsWith('mailto:') ? [exato(valor.slice(7))] : [])]);
const retirar = (texto, padroes) => padroes.reduce((resto, padrao) => resto.replace(padrao, ''), texto);
export const semPermitidos = (texto) => retirar(texto, AUTORIZADOS);
const ACEITOS = [
  ...AUTORIZADOS,
  // Dados fictícios de testes e exemplos: domínio reservado e telefone só com zeros.
  /(?<![\w.%+-])(?:mailto:)?[a-z]+@example\.com(?![\w-]|\.\w)/g,
  /\+55[ ]?00[ ]?0{5}-?0{4}(?!\d)/g,
  /(?<=wa\.me\/)5500000000000(?!\d)/g,
];

export function verificar(raiz) {
  const erros = [];
  let conferidos = 0;
  const binarios = [];
  const registro = existsSync(join(raiz, REGISTRO)) ? JSON.parse(readFileSync(join(raiz, REGISTRO), 'utf8')) : {};
  let curriculos = 0;
  for (const arquivo of arquivosVersionaveis(raiz)) {
    const extensao = extname(arquivo).toLowerCase();
    const opcoes = { mencoes: PUBLICADOS.has(extensao) };
    for (const problema of problemasDePrivacidade(arquivo, opcoes)) erros.push(`nome de arquivo (${extensao || 'sem extensão'}): ${problema}`);
    if (BINARIOS.has(extensao)) {
      binarios.push(arquivo);
      continue;
    }
    const conteudo = readFileSync(join(raiz, arquivo));
    if (extensao === '.pdf') {
      if (!CURRICULOS.includes(arquivo)) erros.push(`${arquivo}: PDF não autorizado`);
      else if (registro[arquivo] !== resumoDoArquivo(conteudo)) {
        erros.push(`${arquivo}: PDF diferente do registrado. Rode: node verificacoes/curriculo.mjs --registrar`);
      } else curriculos++;
      continue;
    }
    if (conteudo.includes(0)) {
      erros.push(`${arquivo}: arquivo binário que não pode ser conferido`);
      continue;
    }
    conferidos++;
    conteudo.toString('utf8').split(/\r?\n/).forEach((linha, i) => {
      const resto = retirar(linha, ACEITOS);
      for (const problema of problemasDePrivacidade(resto, opcoes)) erros.push(`${arquivo}:${i + 1}: ${problema}`);
    });
  }
  return { erros, resumo: `${conferidos} arquivos de texto conferidos; ${binarios.length} binários não lidos (imagens e fonte); ${curriculos} currículos iguais ao registro.` };
}

if (import.meta.main) executar('Privacidade', verificar);
