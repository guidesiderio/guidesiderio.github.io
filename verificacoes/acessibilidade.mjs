// Acessibilidade básica do HTML: idioma, títulos, texto alternativo, nome dos links e ids.
// Uso: node verificacoes/acessibilidade.mjs
// Contraste, foco e leitor de tela não são conferidos aqui.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arquivosVersionaveis, executar, lerHtml } from './apoio.mjs';

function nomeAcessivel(elemento, porId) {
  if (typeof elemento === 'string') return elemento;
  const { atributos: a, filhos } = elemento;
  if (a['aria-hidden'] === 'true' || 'hidden' in a) return '';
  if (a['aria-labelledby']) {
    return a['aria-labelledby'].split(/\s+/).map((id) => porId.get(id)?.filhos.map((f) => nomeAcessivel(f, porId)).join('') ?? '').join(' ');
  }
  if (a['aria-label']?.trim()) return a['aria-label'];
  if (elemento.nome === 'img') return a.alt ?? '';
  return filhos.map((f) => nomeAcessivel(f, porId)).join('') || (a.title ?? '');
}

export function conferirPagina(codigo) {
  const elementos = lerHtml(codigo);
  const erros = [];
  const porId = new Map();
  for (const elemento of elementos) {
    const { id } = elemento.atributos;
    if (id === undefined) continue;
    if (!id) erros.push(`<${elemento.nome}> com id vazio`);
    else if (porId.has(id)) erros.push(`id repetido: "${id}"`);
    else porId.set(id, elemento);
  }
  const html = elementos.find((e) => e.nome === 'html');
  if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]+)*$/.test(html?.atributos.lang ?? '')) erros.push('<html> sem lang válido');

  const titulos = elementos.filter((e) => /^h[1-6]$/.test(e.nome));
  const quantidade = titulos.filter((e) => e.nome === 'h1').length;
  if (quantidade !== 1) erros.push(`esperado um h1, encontrados ${quantidade}`);
  let anterior = 0;
  for (const titulo of titulos) {
    const nivel = Number(titulo.nome[1]);
    const nome = nomeAcessivel(titulo, porId).trim();
    if (nivel > anterior + 1) erros.push(`título fora de ordem: h${nivel} "${nome}" depois de ${anterior ? `h${anterior}` : 'nenhum título'}`);
    if (!nome) erros.push(`h${nivel} vazio`);
    anterior = nivel;
  }
  for (const elemento of elementos) {
    const { nome, atributos: a } = elemento;
    if (nome === 'img' && !('alt' in a)) erros.push(`imagem sem alt: ${a.src ?? '(sem src)'}`);
    if (nome === 'a' && 'href' in a && !nomeAcessivel(elemento, porId).trim()) erros.push(`link sem nome: ${a.href}`);
  }
  return erros;
}

export function verificar(raiz) {
  const paginas = arquivosVersionaveis(raiz).filter((a) => a.endsWith('.html'));
  const erros = paginas.length ? [] : ['nenhuma página HTML encontrada'];
  for (const pagina of paginas) {
    try {
      erros.push(...conferirPagina(readFileSync(join(raiz, pagina), 'utf8')).map((erro) => `${pagina}: ${erro}`));
    } catch (erro) {
      erros.push(`${pagina}: ${erro.message}`);
    }
  }
  return { erros, resumo: `${paginas.length} páginas conferidas.` };
}

if (import.meta.main) executar('Acessibilidade', verificar);
