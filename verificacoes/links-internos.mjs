// Confere se os arquivos e as âncoras citados nas páginas existem.
// Uso: node verificacoes/links-internos.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arquivosVersionaveis, executar, lerHtml } from './apoio.mjs';

const SITE = 'https://guidesiderio.github.io';

function enderecosDoHtml(elementos) {
  const enderecos = [];
  for (const { nome, atributos: a } of elementos) {
    for (const atributo of ['href', 'src', 'poster']) if (atributo in a) enderecos.push(a[atributo]);
    for (const item of a.srcset?.split(',') ?? []) enderecos.push(item.trim().split(/\s+/)[0]);
    if (nome === 'meta' && /^(?:og:url|og:image|twitter:image)$/.test(a.property ?? a.name ?? '')) enderecos.push(a.content);
  }
  return enderecos;
}
const extrair = (texto, padrao) => [...texto.matchAll(padrao)].map((m) => m[1]);

export function verificar(raiz) {
  // A lista do Git diferencia maiúsculas, como o GitHub Pages. O Windows não diferencia.
  const existentes = new Set(arquivosVersionaveis(raiz));
  const ler = (arquivo) => readFileSync(join(raiz, arquivo), 'utf8');
  const erros = [];
  const ids = new Map();
  const citados = new Map();
  for (const arquivo of existentes) {
    if (arquivo.endsWith('.html')) {
      let elementos;
      try {
        elementos = lerHtml(ler(arquivo));
      } catch (erro) {
        erros.push(`${arquivo}: ${erro.message}`);
        continue;
      }
      ids.set(arquivo, new Set(elementos.map((e) => e.atributos.id).filter(Boolean)));
      citados.set(arquivo, enderecosDoHtml(elementos));
    } else if (arquivo.endsWith('.css')) {
      citados.set(arquivo, extrair(ler(arquivo), /url\(\s*["']?([^"')]+)/g));
    } else if (arquivo === 'sitemap.xml') {
      citados.set(arquivo, [...extrair(ler(arquivo), /<loc>([^<]+)/g), ...extrair(ler(arquivo), /href="([^"]+)"/g)]);
    } else if (arquivo === 'robots.txt') {
      citados.set(arquivo, extrair(ler(arquivo), /^Sitemap:\s*(\S+)/gim));
    }
  }
  if (!ids.size) erros.push('nenhuma página HTML encontrada');

  let total = 0;
  for (const [arquivo, enderecos] of citados) {
    for (const endereco of enderecos) {
      let url;
      try {
        url = new URL(endereco, `${SITE}/${arquivo}`);
      } catch {
        erros.push(`${arquivo}: endereço inválido "${endereco}"`);
        continue;
      }
      if (url.origin !== SITE) continue;
      total++;
      let destino = decodeURIComponent(url.pathname).slice(1);
      if (destino === '' || destino.endsWith('/')) destino += 'index.html';
      const ancora = decodeURIComponent(url.hash.slice(1));
      if (!existentes.has(destino)) erros.push(`${arquivo}: "${endereco}" aponta para ${destino}, que não existe`);
      else if (ancora && !ids.get(destino)?.has(ancora)) erros.push(`${arquivo}: âncora "#${ancora}" não existe em ${destino}`);
    }
  }
  return { erros, resumo: `${total} endereços conferidos em ${citados.size} arquivos.` };
}

if (import.meta.main) executar('Links internos', verificar);
