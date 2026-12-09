# Esquemas XSD da NF-e e da NFC-e (testes do emissor próprio)

Esquemas oficiais do leiaute 4.00 (pacote **PL_010h**), usados só nos testes: cada nota, evento
e inutilização que o emissor próprio monta é conferido com `xmllint --schema` contra eles
(`apps/api/test/emissor-apoio.ts`, `validarXsd`).

- Origem: projeto aberto nfephp, que copia os pacotes publicados no Portal Nacional da NF-e:
  `https://raw.githubusercontent.com/nfephp-org/sped-nfe/master/schemes/PL_010h/`
- Baixados em 08/12/2026. Os arquivos não foram alterados (resumos SHA-256 abaixo).
- Em 09/12/2026 entraram os da Distribuição de DF-e (`distDFeInt_v1.01`, `tiposDistDFe_v1.01`)
  e da manifestação do destinatário (`envConfRecebto_v1.00`, `leiauteConfRecebto_v1.00`), da
  mesma pasta, para as notas recebidas pela SEFAZ.

## Pendências

- **PL_010i v1.02 (07/12/2026)**: é o pacote mais novo e ainda não estava no nfephp nem acessível
  daqui. Quando sair, ponha a pasta `PL_010i` ao lado desta e troque `XSD_DIR` no
  `emissor-apoio.ts`. Os testes dizem se algo do XML precisa mudar.
- No PL_010h o `Id` dos eventos e da inutilização só aceita números (`ID[0-9]{52}`): evento de
  nota com CNPJ com letras só passa no XSD quando o pacote novo trouxer o padrão com letras.
- Em produção o XSD não é conferido (não há validador sem biblioteca nativa): o emissor faz as
  próprias checagens antes de assinar e a SEFAZ confere o resto (rejeição 225).

## Resumos SHA-256

```
cff8456db0a6fe1195543d731ed9563b0664df2d6135ea77115dcd3069506b5a  consReciNFe_v4.00.xsd
ec103f360d2193f56a18630ec2b9676a1d09d1dbf2d98123f8c42ad0497e3db5  consSitNFe_v4.00.xsd
1712598b391a46e24fb399b79c3e8049349bd00c892ec30249daf21aad0fc324  consStatServ_v4.00.xsd
22cc19e1bb09808ec475d0ad830303699cbf167d630e57023f7d7f1e7c2cb1cc  DFeTiposBasicos_v1.00.xsd
790458e851c9a4dfb4602f3bc4fea393bad1927cb83c954c3702b2a850e1e24d  distDFeInt_v1.01.xsd
7b75c1a452fd155ad2dd9f88c93a234da10ebc07ea9f956c3e1dadc5813fe469  envCCe_v1.00.xsd
10ef65765360c7b2bc6196055f5ed4cd5e3a6531973d9310257e8ad32d851a93  envConfRecebto_v1.00.xsd
62bb598bb8d2bffd003ef80fd2f1de282083851adb89c4841f90c7961b4a3bce  envEvento_v1.00.xsd
c490b4e5abf9570096baad3155b8bacbcad26c5a0dc7337d515d48ba665c78b6  envEventoCancNFe_v1.00.xsd
d3cc6b3eb31e2006ea3563cf5104ff0e4f9a0e33477c63b27b75af81c3de42a6  envEventoCancSubst_v1.00.xsd
2abfc6198ece784e7a6a4bd1093002d1513d3dbecd4b51d9a207d4ae81ffc2ef  enviNFe_v4.00.xsd
bdb5b01bc77885756f4660bb14f120ae5f8853f962deb50fbf42c96df65b8f29  inutNFe_v4.00.xsd
903bc4104f60788bf15baa966eef7857f9f667164d81a6f44444c861382e7dc8  leiauteCCe_v1.00.xsd
1d675cefabf2827802a534102fd36ac2604f726ea555eb723a6f837ee36f9fa4  leiauteConfRecebto_v1.00.xsd
fdeb61f1ea5d81cdbe948b8d9505d74c04967203d16685a638094058dac03ad1  leiauteConsSitNFe_v4.00.xsd
a02de771f9cd26b8440dc39f661d43aae8e71205052d0041510984b4143e4070  leiauteConsStatServ_v4.00.xsd
7f81b2346c5878fdabc55563153fe24ef727fc007fcc245a93d67a50e825d13b  leiauteEvento_v1.00.xsd
c3c69c1622cfa7af3420f98510c35eee444b30696be0fb19970bbfb10ab6c870  leiauteEventoCancNFe_v1.00.xsd
61361186824c11a1892928a58b827381e4534d73874aada0c9ff8b9e9a44ce11  leiauteEventoCancSubst_v1.00.xsd
bb9a47cea038c84d322189ea8694ae1f3c4f3cf2a5e6390e5e9674b5a0c115e5  leiauteInutNFe_v4.00.xsd
f1bedcdf38e8f6536be2f1a3fb8fb5c27a23364f62a8f7dab0ff884635a000e6  leiauteNFe_v4.00.xsd
920fd7c04a35b49d0b7f56792e650e63cef76cf1b23f10995b1bbec1f0202774  nfe_v4.00.xsd
bd074f25c350c931fc07745f20716d338fe27fbd10520baa73432e5238ef3865  procEventoNFe_v1.00.xsd
fe95c091dab0f35cc56734ffb870d753d35770501dc360956283cad52deb8239  procInutNFe_v4.00.xsd
d61d15303f8ccf77e6e5d77a8153255a6906e0d00385dc5000db19ed3bfa96e0  procNFe_v4.00.xsd
90c5381a6468726cf63e3c8bf0593cbe8dcbf121d5c3a160dc987add3d88be47  retConsReciNFe_v4.00.xsd
b1f23b66a55356ecf1207a833ec4d57093a54d7a58f8d6d237db0694ccb4393d  retConsSitNFe_v4.00.xsd
157eb4e4019f584a3473a52c1fb8ca9edcfef4b9767199bb9f169796a9934b33  retConsStatServ_v4.00.xsd
c98332af1c891497b7550a3373bebe21adce3c75fc14c9daa82040901b19f436  retEnvCCe_v1.00.xsd
bad50e4ce2c19781b8f9efaaa7d8633ed7919656ff00a0e55b173553ba7e07ee  retEnvEventoCancNFe_v1.00.xsd
126119c07bac4d0c54c312321380628a62ea9711cdadfd81850f2e79c101e85e  retEnvEventoCancSubst_v1.00.xsd
c905bc7690f9171a9183e868b6906edf518a2142531b5977f05d38e7b6768299  retEnviNFe_v4.00.xsd
f088a06df63d8b4e24a726b73ec3328cdb54a575a75351fbf4a9476934c9dafd  retInutNFe_v4.00.xsd
72dc4d308728aee042fa8f1f5a6b61d16381948d94f3ae4d7983f5a44ec12819  tiposBasico_v1.03.xsd
772619c85723e598840667ca66e7298a250442df47eeb94b397d2a333ce62047  tiposBasico_v4.00.xsd
4d5705e883de8ae8728dcbabe51724e587adba53c9187f4e29f8a11bd0f4f634  tiposDistDFe_v1.01.xsd
78f924e7c9cbeb1e4be900b3b1e7faf2d901972635842980fd43dabb533c512b  xmldsig-core-schema_v1.01.xsd
```
