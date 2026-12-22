// Uso: node --test conteudo/validar.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const pasta = mkdtempSync(join(tmpdir(), 'validar-'));
after(() => rmSync(pasta, { recursive: true, force: true }));

// Aplica a mesma mudança em pt.json e en.json, para sobrar só o erro testado.
function validar(alterar, alterarTexto = (t) => t) {
  for (const arquivo of ['pt.json', 'en.json']) {
    const dados = JSON.parse(readFileSync(join(import.meta.dirname, arquivo), 'utf8'));
    alterar(dados);
    writeFileSync(join(pasta, arquivo), alterarTexto(JSON.stringify(dados)));
  }
  return spawnSync(process.execPath, [join(import.meta.dirname, 'validar.mjs'), pasta], { encoding: 'utf8' });
}
const EMAIL = JSON.parse(readFileSync(join(import.meta.dirname, 'pt.json'), 'utf8')).links.find((l) => l.url.startsWith('mailto:')).url;
const GUIA = 'https://guia-bcc-ufpi.vercel.app';

test('o conteúdo atual é válido', () => {
  const { status, stderr } = validar(() => {});
  assert.equal(status, 0, stderr);
});

const RECUSADOS = {
  'outro e-mail em links': (d) => { d.links[2].url = 'mailto:outra@example.com'; },
  'e-mail com parâmetros': (d) => { d.links[2].url = `${EMAIL}?subject=x`; },
  'e-mail autorizado em texto': (d) => { d.perfil.resumo[0] += ` ${EMAIL.slice(7)}`; },
  'e-mail autorizado em link de projeto': (d) => { d.projetos[0].links[0].url = EMAIL; },
  'telefone em links': (d) => { d.links[2].url = 'tel:+5500000000000'; },
  'WhatsApp em links': (d) => { d.links[2].url = 'https://wa.me/5500000000000'; },
  'repositório do guia no GitHub': (d) => { d.projetos[1].links[0].url = `https://github.com/guidesiderio/${new URL(GUIA).hostname.split('.')[0]}`; },
  'endereço do guia com caminho': (d) => { d.projetos[1].links[0].url = `${GUIA}/x`; },
  'endereço do guia fora de projetos': (d) => { d.links[0].url = GUIA; },
};
for (const [nome, alterar] of Object.entries(RECUSADOS)) {
  test(`recusa ${nome}`, () => assert.equal(validar(alterar).status, 1));
}

test('recusa e-mail escondido em chave repetida', () => {
  const { status } = validar(() => {}, (t) => t.replace('{', `{"seo":${JSON.stringify(EMAIL)},`));
  assert.equal(status, 1);
});
