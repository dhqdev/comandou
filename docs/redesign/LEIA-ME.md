# Comandou: pacote do redesenho

Tudo o que a próxima conversa precisa para implementar o redesenho: o brief (`BRIEF.md`), as imagens de todas as telas e as páginas HTML de cada quadro. Exportado do canvas em 30/11/2026.

Este `BRIEF.md` substitui o `comandou-redesign-brief.md` enviado antes. O texto é o mesmo, com a lista de imagens de cada fase e duas regras novas.

## Como usar

### Jeito 1: Claude Code no repositório (recomendado)

1. Descompacte o zip em `docs/redesign/` dentro do repositório do Comandou.
2. Para as imagens não irem para o git, coloque `docs/redesign/` no `.gitignore`. São 12 MB.
3. Abra o Claude Code na raiz do repositório e cole a mensagem abaixo.

### Jeito 2: conversa nova no Claude

1. Abra uma conversa nova e anexe o `comandou-redesign.zip`.
2. Cole a mensagem abaixo. Troque `docs/redesign/` por "no zip que anexei".

## Mensagem para colar

```
Vou implementar no Comandou (github.com/dhqdev/comandou) o redesenho que aprovei para celular, tablet e notebook.
Está tudo em docs/redesign/: o BRIEF.md, as imagens de cada tela e as páginas HTML dos quadros.

1. Leia o BRIEF.md inteiro e depois o telas/INDICE.md.
2. Abra só as imagens da fase em que estiver (seção 9 do brief), não todas de uma vez.
3. Antes de começar, me pergunte as decisões da seção 10 que travam a fase 1 (pontos de corte e tablet em pé).
4. Vamos uma fase por vez. Construa direto no código, me mostre os prints nos tamanhos da seção 9 (claro e escuro) e espere meu ok antes da próxima.
5. Não faça commit nem push sem eu pedir.
```

## O que tem na pasta

- `BRIEF.md`: o que fazer, regras, tela por tela, fases e decisões pendentes.
- `telas/INDICE.md`: cada quadro com as imagens, a página HTML e a nota do porquê.
- `telas/`: as imagens.
  - `celular/`, `tablet/` e `notebook/`, cada uma com a pasta `escuro/`.
  - `prototipo/`: 21 estados do protótipo.
  - `geral/`: proposta, componentes, movimento e inventário.
  - `antes/`: como as telas estão hoje.
- `html/`: cada quadro como página. Abra no Chrome para ver as medidas exatas.
- `fonte/`: os quadros originais do canvas.

Se o canvas mudar, peça para exportar de novo.
