/**
 * Políticas de privacidade (LGPD, Lei nº 13.709/2018, art. 9º: informação clara ao titular).
 *
 * - `storePrivacyPolicy`: a do cardápio de cada restaurante (`/pedir/privacidade`). O restaurante é
 *   o controlador dos dados dos clientes dele; o Comandou é o operador (contrato, cláusula LGPD).
 *   O texto se monta com o que a loja usa de verdade (`PrivacyFacts`, de `GET /store/privacy`):
 *   parte desligada não aparece.
 * - `COMANDOU_PRIVACY_POLICY`: a do site do Comandou (`/privacidade`), onde o Comandou é o
 *   controlador de quem cria o restaurante ou fala com a gente.
 *
 * Mudou o que o sistema guarda, um fornecedor ou um prazo? Mude aqui, em `docs/lgpd.md` e a data
 * `PRIVACY_POLICY_UPDATED`. O teste `privacy-policy.test.ts` confere as partes obrigatórias.
 */
import { formatDocument } from './fiscal';

/** Data da última mudança das duas políticas (AAAA-MM-DD). */
export const PRIVACY_POLICY_UPDATED = '2026-12-09';

export interface PolicySection {
  title: string;
  paragraphs?: string[];
  items?: string[];
}

/** O que a política do cardápio precisa saber da loja (sem dado de cliente nenhum). */
export interface PrivacyFacts {
  name: string;
  legalName: string | null;
  /** Só CNPJ (14 números); cadastro como pessoa física não mostra o CPF. */
  cnpj: string | null;
  address: string | null;
  whatsapp: string | null;
  uses: {
    accounts: boolean;
    delivery: boolean;
    whatsapp: boolean;
    ai: boolean;
    loyalty: boolean;
    onlinePay: boolean;
    fiscal: boolean;
    birthdays: boolean;
  };
}

/** Fornecedores (suboperadores) que o sistema usa, onde ficam e para quê. */
export interface Subprocessor {
  name: string;
  what: string;
  where: string;
  /** Parte da loja que liga o fornecedor (sem: vale sempre). */
  when?: keyof PrivacyFacts['uses'];
}

export const SUBPROCESSORS: readonly Subprocessor[] = [
  {
    name: 'Servidores do Comandou',
    what: 'guardam o sistema e o banco de dados de cada restaurante, separado dos outros',
    where: 'nuvem contratada pelo Comandou',
  },
  {
    name: 'Backblaze B2',
    what: 'cópias de segurança do banco, cifradas antes de sair do servidor',
    where: 'Estados Unidos ou União Europeia',
  },
  {
    name: 'Resend',
    what: 'envio de e-mails (código de nova senha e avisos)',
    where: 'Estados Unidos',
  },
  {
    name: 'OpenStreetMap, ViaCEP e BrasilAPI',
    what: 'achar o endereço pelo CEP e o ponto no mapa (vai só o endereço, sem nome nem telefone)',
    where: 'Brasil e União Europeia',
    when: 'delivery',
  },
  {
    name: 'PagBank',
    what: 'pagamento online com Pix e cartão (os números do cartão vão direto para o PagBank)',
    where: 'Brasil',
    when: 'onlinePay',
  },
  {
    name: 'SEFAZ do estado (pelo Comandou ou pela Focus NFe)',
    what: 'emissão da nota fiscal: o Comandou, ou a Focus NFe para quem emite por ela, transmite a nota à SEFAZ do estado (com o CPF, quando você pede CPF na nota)',
    where: 'Brasil',
    when: 'fiscal',
  },
  {
    name: 'WhatsApp (Meta)',
    what: 'mensagens do pedido, código de entrada e conversa com a loja pelo WhatsApp',
    where: 'Estados Unidos e outros países',
    when: 'whatsapp',
  },
  {
    name: 'OpenRouter e o provedor do modelo de IA',
    what: 'o atendente automático lê a mensagem para responder (sem CPF e sem e-mail)',
    where: 'Estados Unidos e outros países',
    when: 'ai',
  },
];

const fmtPhone = (d: string) => {
  const n = d.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return n.length === 11
    ? n.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3')
    : n.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3');
};

/** Quem responde pelos dados, numa frase ("Fumaça Ltda (CNPJ …), o restaurante Fumaça"). */
export function controllerLine(f: PrivacyFacts) {
  const legal = f.legalName && f.legalName !== f.name ? f.legalName : null;
  const id = [legal, f.cnpj ? `CNPJ ${formatDocument(f.cnpj)}` : null].filter(Boolean).join(', ');
  return id ? `${f.name} (${id})` : f.name;
}

export function storePrivacyPolicy(f: PrivacyFacts): PolicySection[] {
  const u = f.uses;
  const contact = [
    u.accounts ? 'na sua conta, em Conta › Privacidade e dados' : null,
    f.whatsapp ? `pelo WhatsApp da loja, ${fmtPhone(f.whatsapp)}` : null,
    f.address ? `no balcão da loja (${f.address})` : 'no balcão da loja',
  ].filter((x): x is string => !!x);

  const data: string[] = [
    'Pedido: seu nome, celular, os itens, as observações, a forma de pagamento e a hora. Serve para preparar, entregar e cobrar o pedido e para avisar você do andamento.',
  ];
  if (u.delivery)
    data.push(
      'Entrega: o endereço e o ponto no mapa que você confirma. Serve para calcular a taxa e para o entregador chegar até você.',
    );
  if (u.accounts)
    data.push(
      'Conta: nome, celular, senha (guardada embaralhada, ninguém consegue ler), e, se você quiser, e-mail, CPF, aniversário, foto, endereços salvos e favoritos. Também guardamos quando você entrou e de qual navegador, para proteger a sua conta.',
      'Comunidade do cardápio: o que você publica (fotos, vídeos, nota e comentários), as curtidas e quem você segue. Isso aparece para os outros clientes da loja com o seu nome de perfil; você apaga quando quiser.',
    );
  if (u.fiscal)
    data.push(
      'Nota fiscal: o CPF, só quando você pede CPF na nota. A nota segue as regras da Receita.',
    );
  if (u.onlinePay)
    data.push(
      'Pagamento online: o Pix e o cartão são processados pelo PagBank. A loja não vê nem guarda o número do cartão; para o PagBank vão o nome, o CPF e o e-mail que você digita na hora de pagar.',
    );
  if (u.whatsapp)
    data.push(
      'WhatsApp: as mensagens que você troca com a loja, o código de entrada e os avisos do pedido.',
    );
  if (u.ai)
    data.push(
      'Atendente automático: no WhatsApp da loja, uma inteligência artificial lê as suas mensagens (e o áudio, quando a loja liga) para responder, mostrar o cardápio e montar o pedido. Ela não decide nada sozinha sobre você: reserva e pedido só valem depois da sua confirmação, e você pode pedir para falar com uma pessoa.',
    );
  if (u.loyalty)
    data.push('Fidelidade: os seus pontos, o nível, as recompensas e os cupons que você usou.');
  if (u.birthdays)
    data.push(
      'Aniversário: se você informar a data, a loja pode mandar uma mensagem de parabéns. Dá para desligar em Meus dados.',
    );

  const bases = [
    'Fazer e entregar o seu pedido e manter a sua conta: execução do contrato com você (art. 7º, V, da LGPD).',
    'Nota fiscal e registros de venda: obrigação legal (art. 7º, II).',
    'Proteger a sua conta e evitar fraudes (registro de acessos e bloqueio de tentativas erradas): legítimo interesse (art. 7º, IX) e proteção do crédito (art. 7º, X).',
    'Promoções e novidades: só com o seu consentimento (art. 7º, I), na caixa "Aceito receber promoções". Você desmarca quando quiser.',
  ];

  const used = SUBPROCESSORS.filter((s) => !s.when || u[s.when]);

  return [
    {
      title: 'Quem cuida dos seus dados',
      paragraphs: [
        `${controllerLine(f)} é quem decide como os seus dados são usados neste cardápio (o controlador, na LGPD).`,
        'O cardápio funciona no sistema Comandou, que guarda e processa os dados só por ordem da loja (o operador) e nunca para finalidade própria, venda ou anúncio.',
      ],
    },
    { title: 'O que guardamos e para quê', items: data },
    { title: 'Por que podemos usar (bases legais)', items: bases },
    {
      title: 'Com quem os dados são compartilhados',
      paragraphs: [
        'Ninguém compra os seus dados. Eles passam só pelos fornecedores de que o sistema precisa para funcionar, cada um com a parte que precisa:',
      ],
      items: used.map((s) => `${s.name}: ${s.what} (${s.where}).`),
    },
    {
      title: 'Dados fora do Brasil',
      paragraphs: [
        'Alguns desses fornecedores guardam ou processam dados fora do Brasil. Isso só acontece com contratos que exigem a mesma proteção da LGPD (art. 33).',
      ],
    },
    {
      title: 'Por quanto tempo',
      items: [
        u.accounts
          ? 'Conta, endereços, conversas e publicações: até você apagar a conta.'
          : 'Conversas com a loja: até você pedir para apagar.',
        'Pedidos, pagamentos e notas fiscais: pelo prazo da lei fiscal (no mínimo 5 anos). Se você apagar a conta, eles ficam sem o seu nome, celular e endereço.',
        'Registro de acessos (data e navegador): 90 dias depois de sair.',
        'Cópias de segurança (cifradas): o dado apagado ainda fica nelas até a cópia vencer, em 30 dias.',
      ],
    },
    {
      title: 'Os seus direitos',
      paragraphs: [
        'A LGPD (art. 18) garante a você: saber se a loja tem dados seus, ver esses dados, corrigir o que estiver errado, levar os dados para outro lugar, apagar o que não for obrigatório guardar, saber com quem foram compartilhados e retirar o consentimento das promoções.',
        u.accounts
          ? 'Na sua conta, em Conta › Privacidade e dados, você baixa tudo o que a loja guarda de você num arquivo e apaga a conta, na hora. Seus dados de cadastro você corrige em Meus dados.'
          : 'Para ver, corrigir ou apagar os seus dados, peça à loja pelos contatos abaixo.',
        `Também pode pedir à loja: ${contact.join('; ')}. A resposta vem em até 15 dias.`,
        'Se achar que os seus dados foram mal usados, você pode reclamar na Autoridade Nacional de Proteção de Dados (ANPD), em gov.br/anpd.',
      ],
    },
    {
      title: 'Como protegemos',
      items: [
        'Tudo trafega com criptografia (HTTPS).',
        'A senha fica embaralhada e nunca é mostrada, nem para a loja.',
        'Os dados de cada restaurante ficam num banco próprio, separado dos outros.',
        'Na loja, cada pessoa da equipe só vê o que a função dela precisa, e as ações ficam registradas.',
        'As cópias de segurança são cifradas.',
        'Se acontecer um incidente que possa trazer risco a você, a loja avisa você e a ANPD.',
      ],
    },
    {
      title: 'Cookies e o que fica no aparelho',
      paragraphs: [
        `Usamos só o necessário para o cardápio funcionar: o cookie que mantém você na sua conta e o que fica guardado no aparelho (sacola, tema, último cardápio aberto). Não há cookies de anúncio nem rastreamento de outras empresas.${
          u.delivery ? ' O mapa da entrega é carregado do OpenStreetMap.' : ''
        }`,
      ],
    },
    {
      title: 'Crianças',
      paragraphs: [
        'O cardápio não foi feito para crianças. Menores de 12 anos só usam com um responsável, que cria a conta.',
      ],
    },
    {
      title: 'Mudanças nesta política',
      paragraphs: [
        'Quando a política mudar, a data abaixo muda junto. Mudança que dependa do seu consentimento será perguntada antes.',
      ],
    },
  ];
}

/** Política do site do Comandou (o Comandou é o controlador de quem cria o restaurante). */
export const COMANDOU_PRIVACY_POLICY: readonly PolicySection[] = [
  {
    title: 'Quem somos',
    paragraphs: [
      'O Comandou é um sistema para restaurantes: cardápio online, PDV, salão, cozinha, caixa, entregas e gestão.',
      'Nesta página, "nós" é o Comandou. Somos o controlador dos dados de quem visita este site, cria um restaurante ou fala com a gente.',
      'Os dados dos clientes de cada restaurante (quem pede pelo cardápio) são do restaurante: lá o restaurante é o controlador e o Comandou é o operador, que só trata os dados por ordem dele. Cada cardápio tem a própria política de privacidade, em /pedir/privacidade.',
    ],
  },
  {
    title: 'O que guardamos e para quê',
    items: [
      'Criar o restaurante: o seu nome, e-mail, celular, o nome e a cidade do restaurante, o CNPJ ou CPF, a razão social e o que você mandar para montar o cardápio (fotos, PDF, links). Serve para criar o restaurante, dar o acesso e preparar o contrato.',
      'Assinatura: dados de cobrança e o histórico de pagamentos.',
      'Uso do sistema: quem entrou, quando e de qual navegador e endereço IP, e as ações importantes (registro de auditoria), para segurança e suporte.',
      'Suporte: as conversas e os chamados que você abre.',
      'Inteligência artificial: o que você manda para montar o cardápio é lido por um modelo de IA, só para isso.',
    ],
  },
  {
    title: 'Por que podemos usar (bases legais)',
    items: [
      'Criar e manter o restaurante, cobrar e dar suporte: execução do contrato (art. 7º, V, da LGPD).',
      'Notas e registros fiscais da cobrança: obrigação legal (art. 7º, II).',
      'Segurança, prevenção de fraude e melhoria do sistema: legítimo interesse (art. 7º, IX).',
    ],
  },
  {
    title: 'Com quem compartilhamos',
    paragraphs: [
      'Não vendemos dados. Usamos fornecedores para o sistema funcionar, com contrato e só a parte que cada um precisa:',
    ],
    items: [
      ...SUBPROCESSORS.map((s) => `${s.name}: ${s.what} (${s.where}).`),
      'Asaas: cobrança da assinatura (Brasil).',
      'Aplicativos de delivery que o restaurante ligar (iFood, 99Food, Keeta, Rappi, aiqfome): recebem e mandam os pedidos daquele aplicativo.',
    ],
  },
  {
    title: 'Dados fora do Brasil',
    paragraphs: [
      'Alguns fornecedores ficam fora do Brasil. A transferência segue o art. 33 da LGPD, com cláusulas que exigem a mesma proteção.',
    ],
  },
  {
    title: 'Por quanto tempo',
    items: [
      'Cadastro e dados do restaurante: enquanto houver contrato. Ao fim, os dados são devolvidos ou apagados como manda o contrato, menos o que a lei manda guardar.',
      'Teste grátis que não virou cliente: até você pedir para apagar.',
      'Registros de acesso: 90 dias depois de encerrar a sessão; registro de auditoria: 5 anos.',
      'Cópias de segurança (cifradas): 30 dias.',
    ],
  },
  {
    title: 'Os seus direitos',
    paragraphs: [
      'Você pode pedir para confirmar, ver, corrigir, levar, apagar e saber com quem compartilhamos os seus dados (art. 18 da LGPD). Os dados do restaurante você corrige no próprio sistema, em Conta › Dados do restaurante e Meus dados.',
      'Para o resto, fale com a gente pelo suporte do sistema ou pelo contato deste site. Respondemos em até 15 dias. Você também pode reclamar na ANPD (gov.br/anpd).',
    ],
  },
  {
    title: 'Como protegemos',
    items: [
      'Criptografia em todo o tráfego (HTTPS) e nas cópias de segurança.',
      'Um banco de dados para cada restaurante, com isolamento também dentro do banco.',
      'Senhas embaralhadas, chaves e tokens cifrados, e o painel do Comandou com código do autenticador.',
      'Acesso por permissão, com registro de quem fez o quê.',
      'Em incidente com risco aos titulares, avisamos a ANPD e as pessoas afetadas em até 3 dias úteis (Resolução CD/ANPD nº 15/2024), e o restaurante quando os dados forem dos clientes dele.',
    ],
  },
  {
    title: 'Cookies',
    paragraphs: [
      'Só os necessários: o de entrar no sistema e as preferências guardadas no aparelho. Não usamos cookies de anúncio nem rastreadores de outras empresas.',
    ],
  },
  {
    title: 'Mudanças nesta política',
    paragraphs: ['Quando a política mudar, a data abaixo muda junto.'],
  },
];
