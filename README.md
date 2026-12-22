# guidesiderio.github.io

Site pessoal de Guilherme Oliveira Desidério, em português e inglês: entregas, experiência, projetos, habilidades e formação.

- Português: https://guidesiderio.github.io/
- Inglês: https://guidesiderio.github.io/en/

O texto fica em dois arquivos JSON. Um gerador em Node 24, sem dependência npm, cria o HTML estático. O GitHub Pages publica a raiz da `main`.

## Como atualizar

1. Edite `conteudo/pt.json` e `conteudo/en.json`, com os mesmos itens nos dois.
2. Gere as páginas e rode todas as verificações:

```sh
node gerador/gerar.mjs
node verificacoes/tudo.mjs
```

3. Faça commit do conteúdo e dos arquivos gerados. O push na `main` publica o site.

As regras completas estão em [AGENTS.md](AGENTS.md).

## Como testar

```sh
node verificacoes/tudo.mjs
```

O comando roda o validador, os testes, a conferência das páginas geradas, a privacidade, os links internos e a acessibilidade básica. O GitHub Actions roda o mesmo comando em cada push na `main` e em cada pull request. Os links externos são conferidos uma vez por mês, ou com `node verificacoes/links-externos.mjs`.

Para ver o site no computador, com Python instalado: `python -m http.server 8000` e abra http://localhost:8000.

## Estrutura

| Caminho | Uso |
| --- | --- |
| `conteudo/` | Textos do site e o validador |
| `gerador/gerar.mjs` | Cria as páginas; `--conteudo` e `--saida` mudam as pastas |
| `gerador/rotulos.json` | Menu, títulos de seção, links do currículo, texto alternativo das capturas e formatos de data |
| `gerador/exemplo/` | Conteúdo fictício usado nos testes |
| `materiais/` | Gera currículo e textos do LinkedIn e do GitHub a partir de `conteudo/`; veja [LEIAME.md](materiais/LEIAME.md) |
| `verificacoes/` | Verificações locais e do GitHub Actions |
| `assets/curriculo/` | Currículo em PDF, em português e inglês; para trocar, veja [AGENTS.md](AGENTS.md) |
| `assets/` | Estilo, foto, capturas das entregas e dos projetos, ícone, imagem de compartilhamento e fonte |
| `index.html`, `en/`, `404.html`, `sitemap.xml`, `robots.txt` | Gerados: não edite à mão |
| `.nojekyll` | Faz o GitHub Pages publicar os arquivos sem passar pelo Jekyll |

A fonte Inter usa a licença SIL OFL 1.1, em `assets/fontes/OFL.txt`.
