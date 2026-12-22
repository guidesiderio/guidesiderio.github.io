# Instruções para agentes

Site estático público. O texto vem de `conteudo/`; o HTML é gerado. Requer Node 24, sem dependência npm.

## Passo a passo para atualizar o conteúdo

1. Edite `conteudo/pt.json` e `conteudo/en.json`.
2. Rode `node gerador/gerar.mjs`.
3. Rode `node verificacoes/tudo.mjs`, que faz todas as verificações sem internet, e corrija o que ele apontar.
4. Abra as duas páginas no navegador, em largura de celular e de computador, e veja se algum texto ficou cortado.
5. Inclua no mesmo commit os JSON e os arquivos gerados.

## Regras

- Para mudar o conteúdo, edite só `conteudo/`. Nunca edite `index.html`, `en/index.html`, `404.html`, `sitemap.xml` ou `robots.txt`: a próxima geração apaga a mudança.
- PT e EN têm os mesmos itens, com os mesmos `id` e na mesma ordem. Traduza no mesmo commit.
- Os JSON têm texto simples, sem HTML nem Markdown. A estrutura é fixa: campo novo exige mudar o gerador e o validador.
- Escreva só fatos confirmados pelo Guilherme. Não invente número, data nem resultado.
- O repositório é público. Nada privado: CPF, nome de terceiro, número de processo ou do SEI, nome interno de tabela ou sistema, repositório privado.
- Contato só por LinkedIn, GitHub e o e-mail que já está em `links`. Nenhum outro e-mail, telefone ou WhatsApp. O validador recusa o resto.
- Projeto de código privado entra só com o endereço público do site, sem link nem menção ao repositório.
- O push na `main` publica o site. Só faça commit na `main` ou push com pedido explícito do Guilherme.

## Currículo, LinkedIn e GitHub

`node materiais/gerar.mjs` cria esses textos em `materiais/saida/`, que não é versionada e pode conter telefone. Instruções em `materiais/LEIAME.md`.

## Trocar o currículo para baixar

1. Substitua `assets/curriculo/curriculo-guilherme-desiderio.pdf` (PT) e `resume-guilherme-desiderio.pdf` (EN), com os mesmos nomes. Eles vêm prontos, feitos fora do repositório; não use a saída de `materiais/gerar.mjs`. Cada PDF deve ter uma página e nenhum telefone.
2. Rode `node verificacoes/curriculo.mjs --registrar`. O comando requer `pdftotext` e `pdfinfo`, procura dado pessoal no texto, nos metadados e nos links e grava o SHA-256 em `verificacoes/curriculo.json`. Não edite esse arquivo à mão.
3. Abra os PDFs (imagem não é lida), rode `node verificacoes/tudo.mjs` e inclua os PDFs e o registro no mesmo commit.

Qualquer outro PDF, ou um PDF diferente do registrado, é recusado. Não é preciso gerar as páginas de novo.

## Trocar a foto

Substitua `assets/foto.jpg` por outra com o mesmo nome. Nada mais muda, e não é preciso gerar de novo. Use JPEG quadrado, de 256 px a 400 px de lado, até 40 KB e sem metadados (a foto do celular pode guardar o local).

## Trocar as capturas das entregas e dos projetos

- Cada captura fica em `assets/projetos/<id do item>.webp`: 1120 px de largura, altura livre, até 60 KB, WebP com perda e sem metadados, tema escuro se o site tiver, sem dado pessoal na tela.
- Mesmo item: substitua o arquivo com o mesmo nome. Se a altura mudou, gere de novo. Se a tela mudou, atualize o texto alternativo em `capturas`, em `gerador/rotulos.json`, em PT e EN, e gere de novo.
- Item novo: crie o arquivo e a entrada em `capturas` nos dois idiomas. Só use tela pública ou de exemplo, com dados fictícios.
- A verificação de privacidade não lê imagem. Olhe a captura antes do commit.

## Mudanças no visual ou no gerador

- Rótulos de interface ficam em `gerador/rotulos.json`; estilo, em `assets/site.css`.
- Mantenha: nenhum pedido a terceiros, funcionamento sem JavaScript, contraste AA, foco visível, temas claro e escuro.
- Para ver uma prévia sem mexer na raiz: `node gerador/gerar.mjs --saida .previa/site`. A pasta `.previa/` não é versionada.
- As regras de privacidade ficam só em `conteudo/validar.mjs`; `verificacoes/privacidade.mjs` as aplica a todos os arquivos versionáveis.
- Mudou a saída do gerador? Gere de novo as páginas da raiz no mesmo commit.
