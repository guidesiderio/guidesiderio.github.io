# Currículo e textos do LinkedIn e do GitHub

`gerar.mjs` lê `conteudo/pt.json` e `conteudo/en.json` e escreve em `materiais/saida/`, que o Git ignora:

- `curriculo-pt.tex` e `curriculo-en.tex`, mais os PDFs quando o `pdflatex` está instalado;
- `linkedin-pt.md` e `linkedin-en.md`;
- `github-perfil.md`, com a bio e a apresentação.

Para mudar um texto, edite `conteudo/` e gere de novo. Não edite os arquivos de `saida/`.

## Uso

Requer Node 24. Não há dependências npm.

```
node materiais/gerar.mjs
node materiais/gerar.mjs --contato C:/caminho/fora/do/repositorio/contato.json
node materiais/gerar.mjs --sem-pdf
```

O gerador para com erro se `conteudo/` não passar na validação ou se um texto exceder o limite: título do LinkedIn 220 caracteres, Sobre 2.600, descrição 2.000 e bio do GitHub 160.

## Telefone no currículo

O e-mail vem de `conteudo/` e é público. O telefone é opcional e nunca entra no repositório: fica em um arquivo JSON local, indicado por `--contato`.

```json
{ "telefone": "+55 00 00000-0000" }
```

`telefone` é o único campo aceito. O gerador recusa um arquivo que esteja dentro deste ou de outro repositório Git. Sem `--contato`, o currículo sai com e-mail, LinkedIn, GitHub e site.

Os arquivos gerados com `--contato` contêm o telefone. Não os copie para uma pasta versionada.

## Currículo do site

Os PDFs públicos de `assets/curriculo/` vêm prontos, feitos fora do repositório, e são trocados à mão. Eles não são a saída de `materiais/gerar.mjs`, que não os cria nem altera. Para trocar, siga "Trocar o currículo para baixar" em [AGENTS.md](../AGENTS.md).

## Testes

```
node --test
```

Os testes de PDF são pulados se faltar `pdflatex` ou `pdftotext`.
