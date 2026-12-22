// Procura dado pessoal e repositório privado em todos os arquivos versionáveis.
// Uso: node verificacoes/privacidade.mjs
// As regras vêm de conteudo/validar.mjs. As mensagens não repetem o dado encontrado.
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { PERMITIDOS, problemasDePrivacidade } from '../conteudo/validar.mjs';
import { arquivosVersionaveis, executar } from './apoio.mjs';

// Formatos que não dá para ler como texto. Qualquer outro binário é recusado:
// um PDF, por exemplo, pode guardar um telefone que esta verificação não veria.
const BINARIOS = new Set(['.jpg', '.png', '.webp', '.woff2']);

// No que o visitante lê, nem a palavra "WhatsApp" ou um "mailto:" sem uso autorizado é aceito.
const PUBLICADOS = new Set(['.html', '.json']);

const literal = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Só o valor exato: nada antes nem depois que o transforme em outro endereço.
const exato = (valor) => new RegExp(`(?<![\\w.%+/-])${literal(valor)}(?![\\w/?%@-]|\\.\\w)`, 'g');
const ACEITOS = [
  ...PERMITIDOS.flatMap(({ valor }) => [exato(valor), ...(valor.startsWith('mailto:') ? [exato(valor.slice(7))] : [])]),
  // Dados fictícios de testes e exemplos: domínio reservado e telefone só com zeros.
  /(?<![\w.%+-])(?:mailto:)?[a-z]+@example\.com(?![\w-]|\.\w)/g,
  /\+55[ ]?00[ ]?0{5}-?0{4}(?!\d)/g,
  /(?<=wa\.me\/)5500000000000(?!\d)/g,
];

export function verificar(raiz) {
  const erros = [];
  let conferidos = 0;
  const binarios = [];
  for (const arquivo of arquivosVersionaveis(raiz)) {
    const extensao = extname(arquivo).toLowerCase();
    const opcoes = { mencoes: PUBLICADOS.has(extensao) };
    for (const problema of problemasDePrivacidade(arquivo, opcoes)) erros.push(`nome de arquivo (${extensao || 'sem extensão'}): ${problema}`);
    if (BINARIOS.has(extensao)) {
      binarios.push(arquivo);
      continue;
    }
    const conteudo = readFileSync(join(raiz, arquivo));
    if (conteudo.includes(0)) {
      erros.push(`${arquivo}: arquivo binário que não pode ser conferido`);
      continue;
    }
    conferidos++;
    conteudo.toString('utf8').split(/\r?\n/).forEach((linha, i) => {
      const resto = ACEITOS.reduce((texto, padrao) => texto.replace(padrao, ''), linha);
      for (const problema of problemasDePrivacidade(resto, opcoes)) erros.push(`${arquivo}:${i + 1}: ${problema}`);
    });
  }
  return { erros, resumo: `${conferidos} arquivos de texto conferidos; ${binarios.length} binários não lidos (imagens e fonte).` };
}

if (import.meta.main) executar('Privacidade', verificar);
