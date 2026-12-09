import type { ReactNode } from 'react';
import type { HelpDict } from '../../design-system';
import type { PanelTab } from './Overview';

/**
 * O que quer dizer cada campo, coluna e número do Super Admin › Emissor fiscal (pedido do David:
 * "explique o que significa cada campo, cada coisa, porque eu não entendo nada de nota fiscal").
 * Os campos (TextField, SelectField) acham a explicação pelo rótulo; colunas, linhas e números usam
 * `<HelpTip label="…" />`. Texto para quem nunca viu uma nota fiscal.
 */
export const EMITTER_HELP: HelpDict = {
  // Palavras que aparecem em todo o painel
  'NFC-e': {
    text: 'Nota Fiscal de Consumidor eletrônica (modelo 65): o cupom fiscal que o caixa dá ao cliente que come ou pede. É a nota de quase toda venda do restaurante.',
  },
  'NF-e': {
    text: 'Nota Fiscal eletrônica (modelo 55): a nota completa, pedida por empresa que compra do restaurante (com CNPJ e endereço). Fica desligada quando o restaurante não usa.',
  },
  SEFAZ: {
    text: 'Secretaria da Fazenda do estado. É ela que recebe cada nota e diz se aceita (autoriza) ou recusa. Cada estado tem a sua; alguns usam a de outro estado.',
  },
  Certificado: {
    text: 'Certificado digital A1: um arquivo (.pfx) com senha, comprado numa certificadora, que funciona como a assinatura da empresa em cada nota. Vale um ano; vencido, nenhuma nota sai.',
  },
  CSC: {
    text: 'Código de Segurança do Contribuinte: um código que o restaurante pega no site da SEFAZ do estado. No emissor do Comandou só é usado quando a nota sai sem internet (contingência off-line).',
  },
  'Última nota': { text: 'Quando o restaurante emitiu a nota mais recente.' },
  'Último erro': {
    text: 'A última nota recusada: o código da SEFAZ e o que ele quer dizer. A aba Recusas mostra todas, agrupadas.',
  },
  Restaurante: { text: 'O restaurante dono da nota.' },
  Estado: {
    text: 'A sigla do estado (UF) onde a empresa do restaurante fica. As regras e a SEFAZ mudam de estado para estado.',
  },

  // Visão geral
  'Notas hoje · Comandou': {
    text: 'Notas emitidas hoje pelo emissor do próprio Comandou (direto na SEFAZ): quantas foram aceitas e quantas recusadas.',
  },
  'Notas hoje · Focus': {
    text: 'Notas emitidas hoje pela Focus NFe, a empresa que emite em nome do Comandou para quem ainda não passou para o emissor próprio.',
  },
  'Tempo até autorizar': {
    text: 'Quanto tempo, em média, a SEFAZ levou hoje para aceitar uma nota. Acima de alguns segundos, a SEFAZ está lenta.',
  },
  'Contingência sem transmitir': {
    text: 'Notas que saíram sem a SEFAZ (ela ou a internet caiu) e ainda precisam ser mandadas. O Comandou manda sozinho quando a SEFAZ volta; o estado dá um prazo para isso.',
  },

  // Estados
  Resposta: {
    text: 'Quanto a SEFAZ demorou para responder na última consulta. A consulta roda a cada 5 minutos só nos estados com restaurante no emissor do Comandou.',
  },
  Restaurantes: { text: 'Quantos restaurantes emitem nota neste estado.' },
  Regras: {
    text: 'O que muda neste estado: prazo para cancelar, se tem inutilização, se exige responsável técnico, se aceita nota sem internet e como conseguir o CSC. Toque no estado para ver tudo, com a fonte.',
  },
  Autorizador: {
    text: 'A SEFAZ que recebe as notas deste estado. Muitos estados usam a SVRS (do Rio Grande do Sul) ou a SVAN. "Contingência" é a SEFAZ reserva da NF-e quando a do estado cai (SVC).',
  },
  'QR Code': {
    text: 'O código no rodapé da NFC-e que o cliente lê com o celular para conferir a nota. O Comandou usa a versão 3 (sem CSC) nos dois ambientes; a versão 2, com o CSC, só na nota sem internet.',
  },
  'Cancelar a NFC-e': {
    text: 'Quanto tempo depois de emitida a NFC-e ainda pode ser cancelada. Passou o prazo, a SEFAZ recusa o cancelamento.',
  },
  'Cancelar a NF-e': { text: 'Quanto tempo depois de emitida a NF-e ainda pode ser cancelada.' },
  'Cancelamento por substituição': {
    text: 'Se o estado deixa cancelar uma NFC-e trocando por outra certa (quando a primeira saiu errada e a segunda já foi emitida).',
  },
  'Inutilização de números': {
    text: 'Avisar a SEFAZ que um número de nota pulou e não vai ser usado (a numeração não pode ter buraco). Alguns estados não têm mais o serviço.',
  },
  'Prazo da inutilização': { text: 'Até quando dá para inutilizar um número que pulou.' },
  'Responsável técnico': {
    text: 'Os dados da empresa que fez o sistema de nota (o Comandou): CNPJ, contato, e-mail e telefone. Vão dentro de toda nota; alguns estados recusam a nota sem eles.',
  },
  CSRT: {
    text: 'Código de Segurança do Responsável Técnico: um código que alguns estados dão à empresa que fez o sistema (o Comandou), depois de um cadastro na SEFAZ. Só é preciso nos estados que pedem.',
  },
  'Contingência off-line': {
    text: 'Se o estado aceita a NFC-e sair sem internet (a SEFAZ fora do ar) e ser mandada depois, e em quanto tempo ela precisa ser mandada.',
  },
  'CSC de homologação separado': {
    text: 'Se o estado dá um CSC para o teste (homologação) diferente do CSC das notas de verdade (produção).',
  },

  // Certificados
  Onde: {
    text: 'Onde o certificado está guardado: no Comandou (emissor próprio) ou na Focus NFe.',
  },
  Validade: { text: 'Até quando o certificado vale. Depois disso nenhuma nota sai.' },
  Faltam: {
    text: 'Quantos dias faltam para o certificado vencer. Com 30, 15 e 7 dias e no dia do vencimento o painel avisa.',
  },
  'Último aviso': {
    text: 'Quando o restaurante foi avisado pela última vez (e-mail e mensagem no Suporte) de que o certificado vai vencer.',
  },

  // Atualizações (calendário fiscal)
  Homologação: {
    text: 'Data em que a mudança começa a valer no ambiente de teste da SEFAZ, onde as notas não valem. É quando dá para testar.',
  },
  Produção: {
    text: 'Data em que a mudança passa a valer nas notas de verdade. Depois dela, nota no jeito antigo pode ser recusada.',
  },
  Situação: {
    text: 'Como o Comandou está com esta mudança: "Acompanhando" (olhando, ainda sem nada a fazer), "Precisa mudar o Comandou" (tem trabalho a fazer antes da data), "O Comandou já faz" ou "Não afeta o Comandou".',
  },
  'Chamado ligado (número)': {
    text: 'O número do chamado (aba Chamados) onde está o trabalho desta mudança, se tiver.',
  },
  'Período das recusas': { text: 'De quando são as recusas mostradas: hoje ou os últimos dias.' },

  // Configuração
  'Emissor dos restaurantes novos': {
    text: 'Por onde sai a nota de quem configurar a nota fiscal daqui em diante: pela Focus NFe ou pelo emissor do Comandou. Quem já emite não muda.',
  },
  'Série das notas do Comandou': {
    text: 'Um número (de 1 a 889) que separa a numeração das notas do Comandou da numeração da Focus. Assim duas notas nunca têm o mesmo número.',
    example: 'Focus na série 1, Comandou na série 2.',
  },
  'CNPJ do Comandou': {
    text: 'O CNPJ da empresa dona do Comandou, que vai como responsável técnico em toda nota.',
  },
  'Nome do contato': { text: 'Quem a SEFAZ procura no Comandou se tiver dúvida sobre as notas.' },
  'E-mail': { text: 'E-mail do contato técnico do Comandou, que vai dentro de toda nota.' },
  Telefone: { text: 'Telefone do contato técnico do Comandou, com DDD.' },
  'Id do CSRT': {
    text: 'O número que a SEFAZ dá junto com o CSRT (geralmente 01). Os dois sempre andam juntos.',
  },
};

/**
 * "O que é esta aba?": duas ou três frases no topo de cada aba, fechadas até tocar (o painel
 * segue sem texto fixo no topo).
 */
export const TAB_GUIDE: Record<PanelTab, ReactNode> = {
  geral: (
    <>
      <p>
        O resumo do dia: quantas notas saíram pelo emissor do Comandou e pela Focus NFe, quantas a
        SEFAZ recusou e quantas estão esperando para ser mandadas.
      </p>
      <p>
        Os alertas embaixo são o que precisa de alguém agora; cada um tem o botão que leva a
        resolver.
      </p>
    </>
  ),
  restaurantes: (
    <>
      <p>
        Cada restaurante com a nota fiscal ligada e por onde sai cada nota: Focus (a empresa que
        emite em nome do Comandou) ou Comandou (direto na SEFAZ).
      </p>
      <p>
        Toque no restaurante para ver o que falta (cada item leva direto ao campo no sistema dele) e
        para trocar o emissor.
      </p>
    </>
  ),
  recusas: (
    <>
      <p>
        Notas que a SEFAZ não aceitou, juntas pelo motivo. Cada motivo tem um código (ex.: 539 =
        nota repetida) e o painel diz o que quer dizer e quem precisa arrumar: o restaurante (um
        dado errado) ou o Comandou.
      </p>
    </>
  ),
  estados: (
    <>
      <p>
        Os 27 estados: se a SEFAZ de cada um está no ar e as regras de cada estado (prazo para
        cancelar, nota sem internet, CSC, responsável técnico).
      </p>
      <p>
        "A conferir" quer dizer que a regra veio de pesquisa e ainda falta alguém confirmar no site
        oficial do estado.
      </p>
    </>
  ),
  certificados: (
    <>
      <p>
        O certificado digital é a assinatura da empresa em cada nota e vence em um ano. Aqui ficam
        os que vencem logo, com o botão para avisar o restaurante.
      </p>
    </>
  ),
  atualizacoes: (
    <>
      <p>
        Toda manhã o Comandou lê as páginas oficiais da nota fiscal (Portal da NF-e e SEFAZ) e anota
        as mudanças. O calendário mostra cada mudança (nota técnica) com a data de teste
        (homologação) e a data em que passa a valer (produção).
      </p>
    </>
  ),
  ia: (
    <>
      <p>
        Uma conversa com a IA sobre a nota fiscal. Ela vê os números do painel agora e ajuda a
        configurar, com o passo a passo e o link de cada lugar.
      </p>
    </>
  ),
  config: (
    <>
      <p>
        O que vale para todos os restaurantes: ligar o emissor do Comandou, por onde sai a nota de
        quem chega, a série das notas e os dados do Comandou como responsável técnico.
      </p>
      <p>
        O que é de cada restaurante (CNPJ, certificado, CSC) fica no sistema dele, em Fiscal ›
        Configuração › Emissor do Comandou.
      </p>
    </>
  ),
};
