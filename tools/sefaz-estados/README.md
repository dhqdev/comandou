# Tabela dos estados da SEFAZ

O emissor fiscal próprio do Comandou fala direto com a SEFAZ de cada estado. Os endereços
(autorização, consulta, eventos, inutilização, status, QR Code e consulta da NFC-e, SVC da NF-e)
saem daqui; as regras de cada estado (prazos, CSC, CSRT, contingência) ficam escritas à mão em
`packages/shared/src/sefaz-estados.ts`, cada uma com a fonte e a data em que foi conferida.

## De onde vêm os endereços

Da biblioteca **nfephp** (sped-nfe), que a comunidade mantém em dia com as mudanças das SEFAZ:

| Arquivo guardado em `nfephp/` | Caminho no nfephp | O que tem |
| --- | --- | --- |
| `wsnfe_4.00_mod55.xml` | `storage/wsnfe_4.00_mod55.xml` | Serviços da NF-e por autorizador (estado, SVRS, SVAN, SVC-AN, SVC-RS, AN) |
| `wsnfe_4.00_mod65.xml` | `storage/wsnfe_4.00_mod65.xml` | Serviços da NFC-e e o endereço do QR Code de cada estado |
| `autorizadores.json` | `storage/autorizadores.json` | Quem autoriza cada estado, por modelo |
| `uri_consulta_nfce.json` | `storage/uri_consulta_nfce.json` | Consulta pela chave (`urlChave`), produção (`1`) e homologação (`2`) |
| `Contingency.php` | `src/Factories/Contingency.php` | SVC de cada estado (lista `$list`) |

Os arquivos ficam guardados como vieram (o Prettier não mexe nesta pasta) e o sha256 de cada um
vai para o arquivo gerado, junto com a data do download (`FONTE.json`). O nfephp é distribuído
sob LGPL-3.0, GPL-3.0 ou MIT, à escolha; usamos só os dados destes arquivos.

## Como usar

```bash
node tools/sefaz-estados/gerar.mjs            # refaz packages/shared/src/sefaz-enderecos.ts
node tools/sefaz-estados/gerar.mjs --baixar   # baixa a versão nova do nfephp e refaz
node tools/sefaz-estados/gerar.mjs --conferir # só confere (erro se a tabela não bate)
node --test tools/sefaz-estados/*.test.mjs    # o mesmo que o CI roda
```

O gerador recusa a tabela se um serviço SOAP vier sem `https`, se um estado ficar sem quem
autoriza, sem o serviço de autorização em algum ambiente, sem o QR Code, sem a consulta ou sem a
SVC. Baixou e mudou? Confira o `git diff` do `sefaz-enderecos.ts`, rode os testes e entregue com
versão nova, como qualquer mudança.

O emissor lê a tabela por `@comandou/shared/sefaz` (`enderecoSefaz`, `qrCodeNfce`,
`urlChaveNfce`, `regrasDoEstado`). A daily da IA (Super Admin › Emissor fiscal) compara as
páginas oficiais com a tabela e abre chamado quando algo muda; ela nunca muda a tabela sozinha.
