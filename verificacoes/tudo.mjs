// Roda, em paralelo, todas as verificações que não usam a internet.
// Uso: node verificacoes/tudo.mjs
import { spawn } from 'node:child_process';
import { RAIZ } from './apoio.mjs';

const LIMITE = 180_000;
const TAREFAS = [
  ['Conteúdo', ['conteudo/validar.mjs']],
  ['Páginas geradas', ['gerador/gerar.mjs', '--conferir']],
  ['Privacidade', ['verificacoes/privacidade.mjs']],
  ['Links internos', ['verificacoes/links-internos.mjs']],
  ['Acessibilidade', ['verificacoes/acessibilidade.mjs']],
  // Sem caminho, o Node encontra todos os arquivos *.test.mjs do repositório.
  ['Testes', ['--test', '--test-reporter=spec']],
];

const rodar = ([nome, args]) =>
  new Promise((resolver) => {
    const inicio = Date.now();
    let saida = '';
    const processo = spawn(process.execPath, args, { cwd: RAIZ, timeout: LIMITE });
    for (const fluxo of [processo.stdout, processo.stderr]) {
      fluxo.setEncoding('utf8');
      fluxo.on('data', (parte) => { saida += parte; });
    }
    processo.on('error', (erro) => { saida += erro.message; });
    processo.on('close', (codigo, sinal) => {
      if (sinal) saida += `\nInterrompido (${sinal}). Limite: ${LIMITE / 1000} s.`;
      resolver({ nome, saida: saida.trim(), ok: codigo === 0, segundos: ((Date.now() - inicio) / 1000).toFixed(1) });
    });
  });

const resultados = await Promise.all(TAREFAS.map(rodar));
for (const { nome, saida, ok, segundos } of resultados) {
  console.log(`${ok ? 'ok   ' : 'FALHA'} ${nome} (${segundos} s)`);
  if (!ok) console.log(saida.replace(/^/gm, '      '));
  const contagem = nome === 'Testes' && ok && saida.match(/pass (\d+)/)?.[1];
  if (contagem) console.log(`      ${contagem} testes passaram`);
  // Teste pulado aparece sempre, para não parecer que foi feito.
  for (const [, teste] of saida.matchAll(/^\s*﹣ (.+)$/gm)) {
    const aviso = `Teste pulado: ${teste.replace(/ \([\d.]+ms\) # /, ': ')}`;
    console.log(`AVISO ${aviso}`);
    if (process.env.GITHUB_ACTIONS === 'true') console.log(`::warning::${aviso}`);
  }
}
const falhas = resultados.filter((r) => !r.ok).length;
console.log(falhas ? `\n${falhas} verificação(ões) com falha.` : '\nTudo certo.');
process.exitCode = falhas ? 1 : 0;
