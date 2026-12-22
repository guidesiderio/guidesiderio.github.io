// Funções comuns às verificações. Sem dependência npm.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = dirname(dirname(fileURLToPath(import.meta.url)));

// Arquivos versionados e novos que o Git não ignora, com "/" no caminho.
export function arquivosVersionaveis(raiz = RAIZ) {
  const git = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: raiz, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  if (git.status !== 0) throw new Error(`git ls-files falhou: ${git.stderr || git.error?.message}`);
  const arquivos = [...new Set(git.stdout.split('\0').filter(Boolean))].filter((a) => existsSync(join(raiz, a)));
  if (!arquivos.length) throw new Error('nenhum arquivo encontrado para conferir');
  return arquivos.sort();
}

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const decodificar = (texto) => texto.replace(/&(amp|lt|gt|quot|#39);/g, (_, nome) => ENTIDADES[nome]);
const SEM_FECHAMENTO = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

// Leitor simples, suficiente para o HTML bem formado que o gerador escreve.
// Devolve os elementos na ordem do documento. `filhos` mistura elementos e textos.
export function lerHtml(codigo) {
  const elementos = [];
  const pilha = [{ nome: '#raiz', atributos: {}, filhos: [] }];
  const padrao = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-z][\w-]*)\s*>|<([a-z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*\/?>/gi;
  let fim = 0;
  let marca;
  while ((marca = padrao.exec(codigo))) {
    const texto = codigo.slice(fim, marca.index);
    if (texto) pilha.at(-1).filhos.push(decodificar(texto));
    fim = padrao.lastIndex;
    const [, fecha, abre, bruto] = marca;
    if (fecha) {
      const nome = fecha.toLowerCase();
      if (pilha.at(-1).nome !== nome) throw new Error(`HTML malformado: </${nome}> fecha <${pilha.at(-1).nome}>`);
      pilha.pop();
    } else if (abre) {
      const atributos = {};
      for (const [, nome, a, b, c] of bruto.matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g)) {
        atributos[nome.toLowerCase()] = decodificar(a ?? b ?? c ?? '');
      }
      const elemento = { nome: abre.toLowerCase(), atributos, filhos: [] };
      pilha.at(-1).filhos.push(elemento);
      elementos.push(elemento);
      if (elemento.nome === 'script' || elemento.nome === 'style') {
        const fechamento = codigo.toLowerCase().indexOf(`</${elemento.nome}`, fim);
        if (fechamento < 0) throw new Error(`HTML malformado: <${elemento.nome}> sem fechamento`);
        padrao.lastIndex = codigo.indexOf('>', fechamento) + 1;
        fim = padrao.lastIndex;
      } else if (!SEM_FECHAMENTO.has(elemento.nome)) pilha.push(elemento);
    }
  }
  if (pilha.length > 1) throw new Error(`HTML malformado: <${pilha.at(-1).nome}> sem fechamento`);
  return elementos;
}

// Execução pela linha de comando: lista os erros e sai com código 1 se houver algum.
export function executar(nome, verificar) {
  try {
    const { erros, resumo } = verificar(RAIZ);
    for (const erro of erros) console.error(`- ${erro}`);
    if (erros.length) {
      console.error(`${nome}: ${erros.length} erro(s).`);
      process.exitCode = 1;
    } else console.log(`${nome}: ${resumo}`);
  } catch (erro) {
    console.error(`${nome}: ${erro.message}`);
    process.exitCode = 1;
  }
}
