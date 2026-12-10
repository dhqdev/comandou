/**
 * Tudo o que a busca global encontra sem perguntar ao servidor: telas, seções dentro das telas
 * e atalhos de cadastro. Cada item só aparece para quem tem a permissão da tela.
 * `words` são sinônimos do jeito que a equipe fala ("sangria", "garçom", "cupom"…).
 */
export type StaticGroup = 'Telas' | 'Seções' | 'Atalhos';
export type StaticIcon =
  | 'pdv'
  | 'orders'
  | 'tables'
  | 'kitchen'
  | 'cash'
  | 'delivery'
  | 'menu'
  | 'store'
  | 'customers'
  | 'stock'
  | 'finance'
  | 'reports'
  | 'team'
  | 'printing'
  | 'fiscal'
  | 'whatsapp'
  | 'ai'
  | 'plan'
  | 'settings'
  | 'news'
  | 'agenda'
  | 'plus'
  | 'theme'
  | 'password'
  | 'account'
  | 'logout'
  | 'external';

export interface StaticEntry {
  id: string;
  group: StaticGroup;
  title: string;
  /** Onde fica, mostrado embaixo do título. */
  hint?: string;
  words?: string;
  icon: StaticIcon;
  /** Destino no app. Sem `to`, é uma ação do próprio menu (tema, senha, sair). */
  to?: string;
  /** Abre fora do sistema (ex.: o cardápio online). */
  external?: boolean;
  action?: 'theme' | 'password' | 'logout';
  /** Basta uma destas permissões. Sem `perms`, todos veem. */
  perms?: string[];
}

const SCREENS: StaticEntry[] = [
  {
    id: 's-pdv',
    group: 'Telas',
    title: 'PDV',
    hint: 'Vender no balcão, mesa ou entrega',
    words: 'ponto de venda caixa rapido balcao venda vender pedido novo quadro',
    icon: 'pdv',
    to: '/',
  },
  {
    id: 's-pedidos',
    group: 'Telas',
    title: 'Pedidos',
    hint: 'Histórico do dia, status e pagamento',
    words: 'historico vendas comandas status cancelar',
    icon: 'orders',
    to: '/pedidos',
    perms: ['orders:read'],
  },
  {
    id: 's-salao',
    group: 'Telas',
    title: 'Salão',
    hint: 'Mesas, comandas e fechamento de conta',
    words: 'mesas mesa comanda comandas garcom conta fechar conta transferir',
    icon: 'tables',
    to: '/mesas',
    perms: ['tables:operate', 'payments:create'],
  },
  {
    id: 's-reservas',
    group: 'Telas',
    title: 'Reservas',
    hint: 'Agenda de reservas de mesa',
    words: 'reserva reservar agenda mesa grupo aniversario horario',
    icon: 'tables',
    to: '/reservas',
    perms: ['tables:operate', 'settings:manage'],
  },
  {
    id: 's-cozinha',
    group: 'Telas',
    title: 'Cozinha',
    hint: 'Tela de produção (KDS)',
    words: 'kds producao preparo chapa bar setor',
    icon: 'kitchen',
    to: '/cozinha',
    perms: ['kitchen:operate', 'orders:read'],
  },
  {
    id: 's-caixa',
    group: 'Telas',
    title: 'Caixa',
    hint: 'Abertura, sangria, suprimento e fechamento',
    words: 'abrir caixa fechar caixa sangria suprimento fechamento conferencia gaveta troco',
    icon: 'cash',
    to: '/caixa',
    perms: ['cash:operate', 'cash:close', 'reports:read'],
  },
  {
    id: 's-entregas',
    group: 'Telas',
    title: 'Entregas',
    hint: 'Despachar pedidos e acompanhar motoboys',
    words: 'delivery motoboy entregador despachar rastreio rota',
    icon: 'delivery',
    to: '/entregas',
    perms: ['delivery:manage'],
  },
  {
    id: 's-cardapio',
    group: 'Telas',
    title: 'Cardápio',
    hint: 'Categorias, produtos, preços e fotos',
    words: 'produtos itens precos categorias adicionais opcoes complementos esgotar foto',
    icon: 'menu',
    to: '/cardapio',
  },
  {
    id: 's-cardapios',
    group: 'Telas',
    title: 'Cardápios Principal e Delivery',
    hint: 'Itens e preços de cada canal',
    words: 'multi cardapio delivery principal preco diferente ifood reajuste',
    icon: 'menu',
    to: '/cardapio/cardapios',
  },
  {
    id: 's-complementos',
    group: 'Telas',
    title: 'Grupos de complementos',
    hint: 'Adicionais, tamanhos, sabores de pizza',
    words: 'modificadores adicionais opcoes variacao tamanho sabores pizza meio a meio retirar',
    icon: 'menu',
    to: '/cardapio/complementos',
  },
  {
    id: 's-familias',
    group: 'Telas',
    title: 'Famílias de itens',
    hint: 'Agrupam as vendas nos relatórios',
    words: 'familia agrupamento relatorio bebidas lanches',
    icon: 'menu',
    to: '/cardapio/familias',
  },
  {
    id: 's-loja',
    group: 'Telas',
    title: 'Loja online',
    hint: 'Cardápio online para o cliente pedir',
    words: 'site cardapio online delivery proprio link qr code pedir',
    icon: 'store',
    to: '/loja-online',
    perms: ['settings:manage'],
  },
  {
    id: 's-clientes',
    group: 'Telas',
    title: 'Clientes',
    hint: 'Contas do cardápio online',
    words: 'cliente contatos telefone endereco fidelidade',
    icon: 'customers',
    to: '/clientes',
    perms: ['customers:read'],
  },
  {
    id: 's-estoque',
    group: 'Telas',
    title: 'Estoque',
    hint: 'Insumos, lotes, produção, recebimento e saídas',
    words: 'insumos compras entrada perda contagem inventario lote producao recebimento',
    icon: 'stock',
    to: '/estoque',
    perms: ['stock:read'],
  },
  {
    id: 's-financeiro',
    group: 'Telas',
    title: 'Financeiro',
    hint: 'Contas, fechamentos, conciliação e DRE',
    words:
      'contas a pagar receber boleto despesas fornecedor dinheiro dre lucro conciliacao extrato fechamento',
    icon: 'finance',
    to: '/financeiro',
    perms: ['finance:read'],
  },
  {
    id: 's-relatorios',
    group: 'Telas',
    title: 'Relatórios',
    hint: 'Resultado, extrato, cancelamentos, caixa, produtos, delivery e clientes, com Excel',
    words:
      'relatorio vendas faturamento ticket medio dashboard numeros calendario lucro margem cmv excel planilha extrato cancelamentos fechamento caixa perdas motoboy bairro frete clientes engenharia curva abc',
    icon: 'reports',
    to: '/relatorios',
    perms: ['reports:read'],
  },
  {
    id: 's-equipe',
    group: 'Telas',
    title: 'Equipe',
    hint: 'Usuários, papéis e acessos',
    words: 'usuarios funcionarios garcom atendente gerente acesso permissao login senha esqueceu',
    icon: 'team',
    to: '/equipe',
    perms: ['users:manage'],
  },
  {
    id: 's-impressao',
    group: 'Telas',
    title: 'Impressão',
    hint: 'Impressoras e fila de impressão',
    words: 'impressora cupom comanda imprimir agente termica',
    icon: 'printing',
    to: '/impressao',
    perms: ['printing:manage'],
  },
  {
    id: 's-fiscal',
    group: 'Telas',
    title: 'Fiscal',
    hint: 'NFC-e, NF-e e configuração da nota fiscal',
    words: 'nfce nfc-e nota cupom fiscal sefaz focus',
    icon: 'fiscal',
    to: '/fiscal/nfce',
    perms: ['fiscal:read', 'fiscal:emit', 'fiscal:manage'],
  },
  {
    id: 's-whatsapp',
    group: 'Telas',
    title: 'WhatsApp',
    hint: 'Conexão e mensagens automáticas',
    words: 'whats zap mensagens avisos qr code conectar',
    icon: 'whatsapp',
    to: '/whatsapp',
    perms: ['messaging:manage'],
  },
  {
    id: 's-integracoes',
    group: 'Telas',
    title: 'Aplicativos de delivery',
    hint: 'iFood e outros aplicativos: lojas, pedidos chegando e itens sem vínculo',
    words:
      'ifood keeta 99food 99 food rappi aiqfome open delivery aplicativo app integracao integracoes marketplace pedidos de aplicativo vinculo',
    icon: 'delivery',
    to: '/integracoes',
    perms: ['orders:manage'],
  },
  {
    id: 's-assistente-ia',
    group: 'Telas',
    title: 'Assistente de IA',
    hint: 'Como a IA atende os clientes no WhatsApp e o que ela oferece',
    words:
      'ia inteligencia artificial robo bot chatbot atendente virtual atendimento automatico whatsapp responder clientes',
    icon: 'ai',
    to: '/assistente-ia',
    perms: ['settings:manage'],
  },
  {
    id: 's-plano',
    group: 'Telas',
    title: 'Assinatura',
    hint: 'Conta › Assinatura: plano, pagamento, contrato e uso do restaurante',
    words: 'plano mensalidade pagamento pix boleto cartão fatura limite contrato',
    icon: 'plan',
    to: '/plano',
    perms: ['plan:read'],
  },
  {
    id: 's-uso-ia',
    group: 'Telas',
    title: 'Uso de IA',
    hint: 'Conta › Uso de IA: quanto o restaurante usou de IA e em que partes do sistema',
    words: 'uso ia inteligencia artificial tokens consumo limite gasto assistente quanto usei',
    icon: 'ai',
    to: '/conta/uso-ia',
    perms: ['plan:read'],
  },
  {
    id: 's-chamados',
    group: 'Telas',
    title: 'Chamados',
    hint: 'Relatar um problema ou pedir melhoria à equipe do Comandou',
    words: 'suporte ajuda problema erro bug chamado ticket melhoria reclamacao',
    icon: 'news',
    to: '/chamados',
    perms: ['plan:read'],
  },
  {
    id: 's-ajustes',
    group: 'Telas',
    title: 'Ajustes',
    hint: 'Conta › Ajustes: mesas, setores e terminais de caixa',
    words: 'configuracoes configurar preferencias',
    icon: 'settings',
    to: '/configuracoes',
    perms: ['settings:manage', 'orders:read'],
  },
  {
    id: 's-conta',
    group: 'Telas',
    title: 'Conta',
    hint: 'Assinatura, ajustes, ajuda, tema, instalar o app, senha e sair',
    words: 'minha conta perfil usuario meus dados instalar app aplicativo celular pwa sair',
    icon: 'account',
    to: '/conta',
  },
  {
    id: 's-agenda',
    group: 'Telas',
    title: 'Agenda pessoal',
    hint: 'Compromissos, lembretes pelo WhatsApp e cobranças de fiado',
    words: 'agenda compromisso lembrete calendario tarefa fiado cobranca pendura',
    icon: 'agenda',
    to: '/agenda',
  },
  {
    id: 's-novidades',
    group: 'Telas',
    title: 'Novidades',
    hint: 'O que mudou no sistema',
    words: 'versao atualizacao releases changelog',
    icon: 'news',
    to: '/novidades',
  },
];

const SECTIONS: StaticEntry[] = [
  // Ajustes
  {
    id: 'c-mesas',
    group: 'Seções',
    title: 'Cadastro de mesas',
    hint: 'Ajustes',
    words: 'mesa nova mesa salao',
    icon: 'settings',
    to: '/configuracoes?foco=secao-mesas',
    perms: ['settings:manage'],
  },
  {
    id: 'c-setores',
    group: 'Seções',
    title: 'Setores de produção',
    hint: 'Ajustes',
    words: 'cozinha bar chapa tempo atraso',
    icon: 'settings',
    to: '/configuracoes?foco=secao-setores',
    perms: ['settings:manage'],
  },
  {
    id: 'c-terminais',
    group: 'Seções',
    title: 'Terminais de caixa',
    hint: 'Ajustes',
    words: 'caixa terminal novo caixa',
    icon: 'settings',
    to: '/configuracoes?foco=secao-caixas',
    perms: ['settings:manage'],
  },
  // Entregas
  {
    id: 'c-repasses',
    group: 'Seções',
    title: 'Pagar os entregadores',
    hint: 'Entregas',
    words:
      'motoboy pagamento ganhos repasses acerto calendario comissao diaria km inss irrf rpa mei pagar entregador recibo',
    icon: 'delivery',
    to: '/entregas?aba=acerto',
    perms: ['finance:read'],
  },
  // Loja online
  {
    id: 'c-aparencia',
    group: 'Seções',
    title: 'Aparência da loja',
    hint: 'Loja online',
    words: 'cores logo tema capa cadastro de clientes',
    icon: 'store',
    to: '/loja-online?aba=aparencia',
    perms: ['settings:manage'],
  },
  {
    id: 'c-banners',
    group: 'Seções',
    title: 'Banners',
    hint: 'Loja online',
    words: 'promocao imagem destaque topo',
    icon: 'store',
    to: '/loja-online?aba=banners',
    perms: ['settings:manage'],
  },
  {
    id: 'c-destaques',
    group: 'Seções',
    title: 'Produtos em destaque',
    hint: 'Loja online',
    words: 'destaques selo mais pedido novidade',
    icon: 'store',
    to: '/loja-online?aba=destaques',
    perms: ['settings:manage'],
  },
  {
    id: 'c-aniversarios',
    group: 'Seções',
    title: 'Parabéns de aniversário',
    hint: 'Clientes',
    words:
      'aniversario aniversariantes parabens feliz aniversario data de nascimento whatsapp arte presente mensagem automatica',
    icon: 'customers',
    to: '/clientes?aniversarios=1',
    perms: ['customers:read'],
  },
  {
    id: 'c-fidelidade',
    group: 'Seções',
    title: 'Programa de fidelidade',
    hint: 'Loja online',
    words: 'fidelidade pontos carimbos cartao fidelidade recompensa cashback premio cliente fiel',
    icon: 'store',
    to: '/loja-online?aba=fidelidade',
    perms: ['settings:manage'],
  },
  {
    id: 'c-cupons',
    group: 'Seções',
    title: 'Cupons de desconto',
    hint: 'Loja online',
    words: 'cupom cupons desconto codigo promocional entrega gratis primeiro pedido',
    icon: 'store',
    to: '/loja-online?aba=cupons',
    perms: ['settings:manage'],
  },
  {
    id: 'c-app-cliente',
    group: 'Seções',
    title: 'App do cliente',
    hint: 'Loja online',
    words: 'app cliente ajuda perguntas frequentes faq avisos notificacoes sobre instagram',
    icon: 'store',
    to: '/loja-online?aba=app',
    perms: ['settings:manage'],
  },
  {
    id: 'c-pix',
    group: 'Seções',
    title: 'Pix pelo cardápio',
    hint: 'Loja online',
    words: 'pix chave qr code copia e cola comprovante pagamento online pagar agora',
    icon: 'store',
    to: '/loja-online?aba=pix',
    perms: ['settings:manage'],
  },
  {
    id: 'c-funcionamento',
    group: 'Seções',
    title: 'Horário de funcionamento',
    hint: 'Loja online',
    words: 'horario aberto fechado taxa de entrega pedido minimo tempo',
    icon: 'store',
    to: '/loja-online?aba=funcionamento',
    perms: ['settings:manage'],
  },
  // Estoque
  {
    id: 'c-ficha',
    group: 'Seções',
    title: 'Fichas técnicas',
    hint: 'Estoque',
    words: 'ficha tecnica receita composicao baixa automatica cmv preparo',
    icon: 'stock',
    to: '/estoque/fichas',
    perms: ['stock:read'],
  },
  {
    id: 'c-lotes',
    group: 'Seções',
    title: 'Lotes e validade',
    hint: 'Estoque',
    words: 'lote validade vencido vencendo fabricacao etiqueta',
    icon: 'stock',
    to: '/estoque/lotes',
    perms: ['stock:read'],
  },
  {
    id: 'c-producao',
    group: 'Seções',
    title: 'Produção',
    hint: 'Estoque',
    words: 'producao preparo molho massa recheio bipar etiqueta',
    icon: 'stock',
    to: '/estoque/producao',
    perms: ['stock:read'],
  },
  {
    id: 'c-recebimento',
    group: 'Seções',
    title: 'Recebimento de mercadoria',
    hint: 'Estoque',
    words: 'recebimento compra entrada nota fiscal fornecedor mercadoria',
    icon: 'stock',
    to: '/estoque/recebimento',
    perms: ['stock:read'],
  },
  {
    id: 'c-movimentos',
    group: 'Seções',
    title: 'Saída e perdas',
    hint: 'Estoque › Movimentações',
    words: 'saida de estoque historico saidas perdas movimentos consumo interno doacao',
    icon: 'stock',
    to: '/estoque/saida',
    perms: ['stock:read'],
  },
  {
    id: 'c-inventario',
    group: 'Seções',
    title: 'Inventário',
    hint: 'Estoque',
    words: 'inventario contagem conferencia balanco',
    icon: 'stock',
    to: '/estoque/inventario',
    perms: ['stock:read'],
  },
  {
    id: 'c-fatores',
    group: 'Seções',
    title: 'Unidades de compra',
    hint: 'Estoque › Fichas técnicas',
    words: 'fator de conversao fatores unidade de compra caixa fardo saco embalagem',
    icon: 'stock',
    to: '/estoque/fatores',
    perms: ['stock:read'],
  },
  {
    id: 'c-precificacao',
    group: 'Seções',
    title: 'Custo e preço (CMV e preço sugerido)',
    hint: 'Estoque › Fichas técnicas',
    words: 'precificacao preco sugerido cmv margem markup custo mudancas de custo',
    icon: 'stock',
    to: '/estoque/precificacao',
    perms: ['stock:read'],
  },
  // Financeiro
  {
    id: 'c-fin-visao',
    group: 'Seções',
    title: 'Visão geral do financeiro',
    hint: 'Financeiro',
    words: 'graficos grafico painel dashboard previsao leituras resumo do mes lucro saldo',
    icon: 'finance',
    to: '/financeiro?aba=overview',
    perms: ['finance:read'],
  },
  {
    id: 'c-fluxo',
    group: 'Seções',
    title: 'Fluxo de caixa',
    hint: 'Financeiro',
    words: 'entradas saidas saldo projecao',
    icon: 'finance',
    to: '/financeiro?aba=flow',
    perms: ['finance:read'],
  },
  {
    id: 'c-conciliacao',
    group: 'Seções',
    title: 'Conciliação bancária',
    hint: 'Financeiro',
    words: 'conferencia maquininha cartao pix extrato ofx banco recebiveis taxa',
    icon: 'finance',
    to: '/financeiro?aba=reconcile',
    perms: ['finance:read'],
  },
  {
    id: 'c-fechamentos',
    group: 'Seções',
    title: 'Fechamentos de caixa',
    hint: 'Financeiro',
    words: 'fechamento do dia caixa fechado quebra sobra falta taxas maquininha lancar',
    icon: 'finance',
    to: '/financeiro?aba=closings',
    perms: ['finance:read'],
  },
  {
    id: 'c-dre',
    group: 'Seções',
    title: 'DRE (resultado do mês)',
    hint: 'Financeiro',
    words:
      'dre demonstracao resultado lucro prejuizo cmv margem ponto de equilibrio indicadores despesas',
    icon: 'finance',
    to: '/financeiro?aba=dre',
    perms: ['finance:read'],
  },
  {
    id: 'c-taxas-maquininha',
    group: 'Seções',
    title: 'Taxas e prazos das maquininhas',
    hint: 'Financeiro',
    words: 'taxa mdr cartao credito debito vale refeicao prazo recebimento d+1 d+30',
    icon: 'finance',
    to: '/financeiro?acao=taxas',
    perms: ['finance:write'],
  },
  // Relatórios
  {
    id: 'c-mais-vendidos',
    group: 'Seções',
    title: 'Mais vendidos',
    hint: 'Relatórios',
    words: 'ranking produtos top',
    icon: 'reports',
    to: '/relatorios?foco=secao-mais-vendidos',
    perms: ['reports:read'],
  },
  {
    id: 'c-recebimentos',
    group: 'Seções',
    title: 'Recebimentos por forma de pagamento',
    hint: 'Relatórios',
    words: 'pix cartao dinheiro credito debito',
    icon: 'reports',
    to: '/relatorios?foco=secao-recebimentos',
    perms: ['reports:read'],
  },
  {
    id: 'c-canais',
    group: 'Seções',
    title: 'Vendas por canal',
    hint: 'Relatórios',
    words: 'balcao mesa delivery retirada',
    icon: 'reports',
    to: '/relatorios?foco=secao-canais',
    perms: ['reports:read'],
  },
  // Impressão
  {
    id: 'c-app-impressao',
    group: 'Seções',
    title: 'Baixar aplicativo de impressão',
    hint: 'Impressão',
    words: 'download instalar impressora termica programa windows usb',
    icon: 'printing',
    to: '/impressao?foco=secao-aplicativo',
    perms: ['printing:manage'],
  },
  {
    id: 'c-agentes',
    group: 'Seções',
    title: 'Computadores conectados',
    hint: 'Impressão',
    words: 'agentes impressora instalar computador token codigo conectar',
    icon: 'printing',
    to: '/impressao?foco=secao-agentes',
    perms: ['printing:manage'],
  },
  {
    id: 'c-fila',
    group: 'Seções',
    title: 'Fila de impressão',
    hint: 'Impressão',
    words: 'reimprimir cupom comanda',
    icon: 'printing',
    to: '/impressao?foco=secao-fila',
    perms: ['printing:manage'],
  },
  // Nota fiscal
  {
    id: 'c-notas',
    group: 'Seções',
    title: 'Notas emitidas',
    hint: 'Fiscal',
    words: 'nfce cancelar nota xml danfe recusada recusadas rejeitada rejeitadas erro sefaz',
    icon: 'fiscal',
    to: '/fiscal/nfce',
    perms: ['fiscal:read', 'fiscal:emit', 'fiscal:manage'],
  },
  {
    id: 'c-emissao',
    group: 'Seções',
    title: 'Emissão de nota',
    hint: 'Fiscal',
    words: 'automatica ambiente homologacao producao',
    icon: 'fiscal',
    to: '/fiscal/configuracao?foco=secao-emissao',
    perms: ['fiscal:manage'],
  },
  {
    id: 'c-focus',
    group: 'Seções',
    title: 'Dados fiscais (Focus NFe)',
    hint: 'Fiscal',
    words: 'cnpj token ncm cfop csosn certificado',
    icon: 'fiscal',
    to: '/fiscal/configuracao?foco=secao-focus',
    perms: ['fiscal:manage'],
  },
  {
    id: 'c-pagamentos-nota',
    group: 'Seções',
    title: 'Pagamentos na nota (maquininha e Pix)',
    hint: 'Fiscal',
    words:
      'maquininha credenciadora cnpj cartao bandeira autorizacao nsu pix estatico dinamico qr code nfce',
    icon: 'fiscal',
    to: '/fiscal/configuracao?foco=secao-pagamentos-nota',
    perms: ['fiscal:manage'],
  },
  {
    id: 'c-nfe',
    group: 'Seções',
    title: 'NF-e',
    hint: 'Fiscal',
    words: 'nfe nf-e nota fiscal produto modelo 55 empresa cnpj inscricao estadual',
    icon: 'fiscal',
    to: '/fiscal/nfe',
    perms: ['fiscal:read', 'fiscal:emit', 'fiscal:manage'],
  },
  {
    id: 'c-padroes',
    group: 'Seções',
    title: 'Padrões fiscais',
    hint: 'Fiscal',
    words: 'ncm cfop cst csosn icms pis cofins ipi ibs cbs tributacao regra fiscal',
    icon: 'fiscal',
    to: '/fiscal/padroes',
    perms: ['fiscal:manage', 'fiscal:rules'],
  },
  {
    id: 'c-inutilizacao',
    group: 'Seções',
    title: 'Inutilização de numeração',
    hint: 'Fiscal',
    words: 'inutilizar numero pulado sefaz',
    icon: 'fiscal',
    to: '/fiscal/inutilizacao',
    perms: ['fiscal:read', 'fiscal:emit', 'fiscal:manage'],
  },
  {
    id: 'c-recebidas',
    group: 'Seções',
    title: 'Notas recebidas',
    hint: 'Fiscal',
    words: 'nota fornecedor manifestacao ciencia confirmar compra xml entrada',
    icon: 'fiscal',
    to: '/fiscal/recebidas',
    perms: ['fiscal:read', 'fiscal:emit', 'fiscal:manage'],
  },
  // WhatsApp
  {
    id: 'c-qr',
    group: 'Seções',
    title: 'Conectar WhatsApp (QR Code)',
    hint: 'WhatsApp',
    words: 'qr code conectar celular numero',
    icon: 'whatsapp',
    to: '/whatsapp?foco=secao-qr',
    perms: ['messaging:manage'],
  },
  {
    id: 'c-avisos',
    group: 'Seções',
    title: 'Avisos automáticos',
    hint: 'WhatsApp',
    words: 'mensagens automaticas pedido saiu pronto confirmacao',
    icon: 'whatsapp',
    to: '/whatsapp?foco=secao-avisos',
    perms: ['messaging:manage'],
  },
  {
    id: 'c-wa-mensagens',
    group: 'Seções',
    title: 'Conversas do WhatsApp',
    hint: 'WhatsApp',
    words: 'mensagens conversas responder cliente audio erro falhou enviadas',
    icon: 'whatsapp',
    to: '/whatsapp?foco=secao-mensagens',
    perms: ['messaging:manage'],
  },
];

// Assistente de IA
const AI_SECTIONS: StaticEntry[] = [
  {
    id: 'c-ia-cardapio',
    group: 'Seções',
    title: 'Itens que a IA pode oferecer',
    hint: 'Assistente de IA',
    words: 'cardapio ia produtos liberar esconder robo',
    icon: 'ai',
    to: '/assistente-ia?foco=secao-ia-cardapio',
    perms: ['settings:manage'],
  },
  {
    id: 'c-ia-menu',
    group: 'Seções',
    title: 'Atendimento por menu e pedido pelo WhatsApp',
    hint: 'Assistente de IA',
    words: 'menu numerado pedido whatsapp call center cadastro pagamento entrega retirada',
    icon: 'ai',
    to: '/assistente-ia?foco=secao-ia-menu',
    perms: ['settings:manage'],
  },
  {
    id: 'c-ia-equipe',
    group: 'Seções',
    title: 'Conversas com a equipe (devolver para a IA)',
    hint: 'Assistente de IA',
    words: 'atendente pessoa humano devolver voltar ia whatsapp pausada quieta equipe',
    icon: 'ai',
    to: '/assistente-ia?foco=secao-ia-equipe',
    perms: ['settings:manage'],
  },
];

const SHORTCUTS: StaticEntry[] = [
  {
    id: 'a-pedido',
    group: 'Atalhos',
    title: 'Novo pedido',
    hint: 'PDV',
    words: 'vender venda lancar pedido balcao',
    icon: 'plus',
    to: '/',
    perms: ['orders:write'],
  },
  {
    id: 'a-comanda',
    group: 'Atalhos',
    title: 'Abrir comanda avulsa',
    hint: 'Salão',
    words: 'nova comanda cartao comanda sem mesa',
    icon: 'plus',
    to: '/mesas?acao=comanda',
    perms: ['tables:operate'],
  },
  {
    id: 'a-produto',
    group: 'Atalhos',
    title: 'Cadastrar produto',
    hint: 'Cardápio',
    words: 'novo produto novo item adicionar item',
    icon: 'plus',
    to: '/cardapio/itens/novo',
    perms: ['catalog:write'],
  },
  {
    id: 'a-categoria',
    group: 'Atalhos',
    title: 'Criar categoria',
    hint: 'Cardápio',
    words: 'nova categoria grupo de produtos',
    icon: 'plus',
    to: '/cardapio?acao=categoria',
    perms: ['catalog:write'],
  },
  {
    id: 'a-insumo',
    group: 'Atalhos',
    title: 'Cadastrar insumo',
    hint: 'Estoque',
    words: 'novo insumo materia prima ingrediente',
    icon: 'plus',
    to: '/estoque?acao=insumo',
    perms: ['stock:write'],
  },
  {
    id: 'a-conta',
    group: 'Atalhos',
    title: 'Lançar conta a pagar ou receber',
    hint: 'Financeiro',
    words: 'nova conta despesa boleto lancamento',
    icon: 'plus',
    to: '/financeiro?acao=conta',
    perms: ['finance:write'],
  },
  {
    id: 'a-pessoa',
    group: 'Atalhos',
    title: 'Adicionar pessoa à equipe',
    hint: 'Equipe',
    words: 'novo usuario funcionario garcom convidar acesso',
    icon: 'plus',
    to: '/equipe?acao=pessoa',
    perms: ['users:manage'],
  },
  {
    id: 'a-cardapio',
    group: 'Atalhos',
    title: 'Ver cardápio online',
    hint: 'Abre em outra aba',
    words: 'link loja site cliente pedir',
    icon: 'external',
    to: '/pedir',
    external: true,
  },
  {
    id: 'a-tema',
    group: 'Atalhos',
    title: 'Alternar tema claro/escuro',
    words: 'modo escuro dark claro light cores',
    icon: 'theme',
    action: 'theme',
  },
  {
    id: 'a-senha',
    group: 'Atalhos',
    title: 'Trocar minha senha',
    words: 'senha password conta',
    icon: 'password',
    action: 'password',
  },
  {
    id: 'a-sair',
    group: 'Atalhos',
    title: 'Sair do sistema',
    words: 'logout desconectar encerrar sessao',
    icon: 'logout',
    action: 'logout',
  },
];

export const STATIC_ENTRIES: StaticEntry[] = [
  ...SCREENS,
  ...SECTIONS,
  ...AI_SECTIONS,
  ...SHORTCUTS,
];

/**
 * Telas que existem no app do restaurante (o primeiro pedaço do caminho). O assistente de IA só
 * vira link para estes caminhos: link inventado viraria "Página não encontrada".
 */
export const APP_ROUTE_ROOTS = [
  '',
  'pdv',
  'pedidos',
  'mesas',
  'reservas',
  'cozinha',
  'caixa',
  'relatorios',
  'configuracoes',
  'cardapio',
  'loja-online',
  'clientes',
  'chamados',
  'novidades',
  'conta',
  'agenda',
  'entregas',
  'estoque',
  'financeiro',
  'equipe',
  'impressao',
  'fiscal',
  'integracoes',
  'whatsapp',
  'assistente-ia',
  'plano',
  'garcom',
  'mais',
] as const;

/**
 * Telas com mais de um nível (o resto tem um nível só: "/financeiro/dre" não existe, a aba vai
 * em "?aba="). Cardápio, Estoque, Fiscal e o app do garçom têm rotas internas que nunca caem em
 * "Página não encontrada" (o que não existe volta para o começo da tela).
 */
const SUBPATHS: Record<string, RegExp> = {
  cardapio: /^[\w\-/]+$/,
  estoque: /^[\w\-/]+$/,
  fiscal: /^[\w\-/]+$/,
  garcom: /^[\w\-/]+$/,
  conta: /^uso-ia$/,
  chamados: /^[\w-]+$/,
  plano: /^pagar\/[\w-]+$/,
  equipe: /^[\w-]+\/app$/,
};

/**
 * O caminho ("/fiscal/configuracao?foco=…") cai numa tela que existe? Confere a tela e o resto
 * do caminho: "/conta/assinatura" (inventado pela IA) daria "Página não encontrada".
 */
export function isKnownAppPath(path: string): boolean {
  if (!path.startsWith('/') || path.startsWith('//')) return false;
  const pathname = (path.split(/[?#]/)[0] ?? '').replace(/\/+$/, '');
  const [first = '', ...rest] = pathname.slice(1).split('/');
  let root: string;
  try {
    root = decodeURIComponent(first).toLowerCase();
  } catch {
    return false;
  }
  if (!(APP_ROUTE_ROOTS as readonly string[]).includes(root)) return false;
  if (!rest.length) return true;
  return SUBPATHS[root]?.test(rest.join('/')) ?? false;
}
