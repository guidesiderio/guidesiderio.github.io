// Confere se os sites citados nas páginas respondem. Usa a internet: não entra em tudo.mjs.
// Uso: node verificacoes/links-externos.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { arquivosVersionaveis, lerHtml, RAIZ } from './apoio.mjs';

const SITE = 'https://guidesiderio.github.io';
// O LinkedIn responde com erro a robôs mesmo quando o perfil existe.
const SO_AVISO = /(?:^|\.)linkedin\.com$/;
// O servidor da UFPI não envia o certificado intermediário. O navegador completa a cadeia; o Node, não.
// Só este erro, só neste host, vira aviso. A verificação de certificado continua ligada.
const semIntermediario = (url, erro) =>
  new URL(url).hostname === 'ufpi.br' && erro.cause?.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE';

export function enderecosExternos(raiz) {
  const enderecos = new Set();
  for (const arquivo of arquivosVersionaveis(raiz).filter((a) => a.endsWith('.html'))) {
    for (const { nome, atributos: a } of lerHtml(readFileSync(join(raiz, arquivo), 'utf8'))) {
      if (nome !== 'a' || !/^https?:/i.test(a.href ?? '')) continue;
      const url = new URL(a.href);
      if (url.origin !== SITE) enderecos.add(url.href);
    }
  }
  return [...enderecos].sort();
}

// Tenta de novo só o que pode ser passageiro: rede, tempo esgotado, 408, 429 e 5xx.
export async function conferir(url, { tentativas = 3, limite = 15_000, pausa = 2_000, buscar = fetch } = {}) {
  let motivo;
  for (let i = 1; i <= tentativas; i++) {
    let passageiro = true;
    try {
      const resposta = await buscar(url, {
        signal: AbortSignal.timeout(limite),
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; verificador-de-links)' },
      });
      await resposta.body?.cancel();
      if (resposta.ok) return { url, situacao: 'ok', tentativas: i };
      motivo = `HTTP ${resposta.status}`;
      passageiro = [408, 429].includes(resposta.status) || resposta.status >= 500;
    } catch (erro) {
      if (semIntermediario(url, erro)) {
        motivo = 'o servidor não envia o certificado intermediário; o conteúdo não foi conferido, abra o link no navegador';
        return { url, situacao: 'aviso', motivo, tentativas: i };
      }
      motivo = erro.name === 'TimeoutError' ? `sem resposta em ${limite / 1000} s` : (erro.cause?.code ?? erro.message);
    }
    if (!passageiro || i === tentativas) {
      return { url, situacao: SO_AVISO.test(new URL(url).hostname) ? 'aviso' : 'falha', motivo, tentativas: i };
    }
    await esperar(pausa * i);
  }
}

if (import.meta.main) {
  const enderecos = enderecosExternos(RAIZ);
  const resultados = await Promise.all(enderecos.map((url) => conferir(url)));
  const noActions = process.env.GITHUB_ACTIONS === 'true';
  for (const { url, situacao, motivo, tentativas } of resultados) {
    console.log(`${situacao.padEnd(5)} ${url}${motivo ? ` (${motivo}, ${tentativas} tentativa(s))` : ''}`);
    if (noActions && situacao !== 'ok') console.log(`::${situacao === 'aviso' ? 'warning' : 'error'}::${url}: ${motivo}`);
  }
  const contar = (s) => resultados.filter((r) => r.situacao === s).length;
  console.log(`Links externos: ${contar('ok')} ok, ${contar('aviso')} aviso(s), ${contar('falha')} falha(s).`);
  if (!enderecos.length || contar('falha')) process.exitCode = 1;
}
