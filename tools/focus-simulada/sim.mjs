/**
 * Focus NFe simulada: responde as mesmas rotas da API v2 da Focus que o Comandou usa
 * (apps/api/src/fiscal/focus.client.ts), sem SEFAZ, sem CNPJ de verdade e sem certificado.
 * Serve para ver o fluxo inteiro da nota fiscal no ambiente de desenvolvimento.
 *
 * Este arquivo é só a regra (sem rede): `handle(pedido)` devolve a resposta. O servidor HTTP e as
 * páginas ficam em server.mjs e pages.mjs. Nada aqui vale como nota fiscal.
 */

/** Jeitos de responder a próxima nota, escolhidos no painel da simulação. */
export const MODES = {
  autorizar: 'Autorizar na hora',
  demorar: 'Demorar alguns segundos (processando) e autorizar',
  recusar: 'SEFAZ recusa (NCM inexistente)',
  'recusar-cpf': 'SEFAZ recusa (CPF do consumidor inválido)',
  contingencia: 'SEFAZ fora do ar: autorizar em contingência offline',
  fora: 'Focus fora do ar (erro 503 até trocar o modo)',
};

/**
 * Atalho sem abrir o painel: os centavos do total da venda escolhem o que acontece.
 * Ex.: uma venda de R$ 10,91 é recusada; R$ 10,93 sai em contingência.
 */
export const CENTS_RULES = {
  91: 'recusar',
  92: 'demorar',
  93: 'contingencia',
  94: 'cair-duas-vezes',
  95: 'recusar-cpf',
};

const REJECTIONS = {
  recusar: { status_sefaz: '778', mensagem_sefaz: 'Rejeição: Informado NCM inexistente' },
  'recusar-cpf': {
    status_sefaz: '237',
    mensagem_sefaz: 'Rejeição: CPF do destinatário inválido',
  },
};

/** Código da UF na chave de acesso. */
const UF_CODES = {
  RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22, CE: 23, RN: 24, PB: 25,
  PE: 26, AL: 27, SE: 28, BA: 29, MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42, RS: 43, MS: 50,
  MT: 51, GO: 52, DF: 53,
}; // prettier-ignore

/** NCMs comuns de restaurante, para a busca de NCM do cadastro dos itens. */
const NCMS = [
  ['21069090', 'Outras preparações alimentícias (lanches, pratos prontos)'],
  ['19059090', 'Outros produtos de padaria, pastelaria e da indústria de bolachas'],
  ['19022000', 'Massas alimentícias recheadas'],
  ['16010000', 'Enchidos e produtos semelhantes, de carne'],
  ['16025000', 'Preparações e conservas de carne bovina'],
  ['20041000', 'Batatas preparadas ou conservadas, congeladas'],
  ['21050010', 'Sorvetes, mesmo que contenham cacau'],
  ['22011000', 'Águas minerais e águas gaseificadas'],
  ['22021000', 'Águas e refrigerantes, adicionados de açúcar'],
  ['22029900', 'Outras bebidas não alcoólicas (sucos prontos)'],
  ['22030000', 'Cervejas de malte'],
  ['22041090', 'Outros vinhos espumantes'],
  ['22084000', 'Rum e cachaça'],
  ['20098990', 'Outros sucos de frutas ou de produtos hortícolas'],
  ['09012100', 'Café torrado, não descafeinado'],
];

/**
 * Dígito verificador da chave de acesso (módulo 11, pesos 2 a 9 da direita para a esquerda).
 * Cada posição vale o código ASCII menos 48: número vale ele mesmo e a letra do CNPJ novo
 * vale A = 17, B = 18… (NT conjunta 2025.001, a mesma conta do dígito do CNPJ).
 */
export function keyDigit(key43) {
  let sum = 0;
  let w = 2;
  for (let i = key43.length - 1; i >= 0; i--) {
    sum += (key43.charCodeAt(i) - 48) * w;
    w = w === 9 ? 2 : w + 1;
  }
  const dv = 11 - (sum % 11);
  return dv >= 10 ? 0 : dv;
}

/** Chave de acesso de 44 posições, no formato da SEFAZ (letras só onde vai o CNPJ). */
export function accessKey({ uf, date, cnpj, model, series, number, offline, code }) {
  const ym = `${String(date.getFullYear()).slice(2)}${String(date.getMonth() + 1).padStart(2, '0')}`;
  const base =
    String(UF_CODES[uf] ?? 35) +
    ym +
    cnpjOf(cnpj).padStart(14, '0').slice(-14) +
    String(model) +
    String(series).padStart(3, '0') +
    String(number).padStart(9, '0') +
    (offline ? '9' : '1') +
    String(code).padStart(8, '0');
  return base + keyDigit(base);
}

const digits = (v) => String(v ?? '').replace(/\D/g, '');
/** CNPJ sem pontuação: o novo pode ter letras nas 12 primeiras posições. */
const cnpjOf = (v) =>
  String(v ?? '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '');
/** Chave de acesso sem o "NFe" da frente nem espaços. */
const keyOf = (v) => cnpjOf(String(v ?? '').replace(/^NFC?e/i, ''));
const toCents = (v) => Math.round(Number(String(v ?? '0').replace(',', '.')) * 100) || 0;

/** Total da nota: soma dos pagamentos (o que o cliente pagou) menos o troco. */
export function noteTotal(payload) {
  const pays = Array.isArray(payload?.formas_pagamento) ? payload.formas_pagamento : [];
  if (pays.length)
    return pays.reduce((s, p) => s + toCents(p.valor_pagamento), 0) - toCents(payload?.valor_troco);
  const items = Array.isArray(payload?.items) ? payload.items : [];
  return items.reduce(
    (s, i) => s + toCents(i.valor_bruto) - toCents(i.valor_desconto) + toCents(i.valor_frete),
    0,
  );
}

const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * A Focus simulada. Guarda tudo na memória (ou no arquivo, pelo `snapshot`/`restore`).
 * `now` e `random` podem ser trocados nos testes.
 */
export class FocusSim {
  constructor(opts = {}) {
    this.publicUrl = String(opts.publicUrl ?? 'http://localhost:4010').replace(/\/+$/, '');
    this.uf = String(opts.uf ?? 'SP').toUpperCase();
    this.delayMs = opts.delayMs ?? 6000;
    this.now = opts.now ?? (() => new Date());
    this.random = opts.random ?? Math.random;
    this.mode = 'autorizar';
    this.cancelRefuse = false;
    /** ref → nota */
    this.notes = new Map();
    /** `${modelo}:${cnpj}:${serie}` → último número usado */
    this.counters = new Map();
    /** id → empresa (modo revenda) */
    this.companies = new Map();
    /** faixas inutilizadas */
    this.voided = [];
    /** últimos pedidos que o Comandou fez (para a tela da simulação) */
    this.log = [];
  }

  snapshot() {
    return {
      mode: this.mode,
      cancelRefuse: this.cancelRefuse,
      notes: [...this.notes.values()],
      counters: [...this.counters.entries()],
      companies: [...this.companies.values()],
      voided: this.voided,
    };
  }

  restore(s) {
    if (!s || typeof s !== 'object') return;
    if (s.mode in MODES) this.mode = s.mode;
    this.cancelRefuse = !!s.cancelRefuse;
    for (const n of s.notes ?? []) this.notes.set(n.ref, n);
    for (const [k, v] of s.counters ?? []) this.counters.set(k, v);
    for (const c of s.companies ?? []) this.companies.set(String(c.id), c);
    this.voided = Array.isArray(s.voided) ? s.voided : [];
  }

  setMode(mode) {
    if (!(mode in MODES)) return false;
    this.mode = mode;
    return true;
  }

  /** A SEFAZ voltou: as notas em contingência passam a constar como recebidas. */
  settleContingency() {
    let n = 0;
    for (const note of this.notes.values())
      if (note.status === 'autorizado' && note.offline && !note.settledAt) {
        note.settledAt = this.now().toISOString();
        note.protocolo = this.protocol();
        n++;
      }
    return n;
  }

  /** Apaga as notas e a numeração (começar do zero). */
  reset() {
    this.notes.clear();
    this.counters.clear();
    this.voided = [];
    this.log = [];
  }

  protocol() {
    return `1${String(UF_CODES[this.uf] ?? 35)}${String(Math.floor(this.random() * 1e11)).padStart(12, '0')}`;
  }

  /**
   * Trata um pedido do Comandou. Pedido: { method, url, auth, body }. `url` com o caminho e a
   * busca (ex.: "/v2/nfce?ref=abc"). Resposta: { status, headers?, body (objeto ou texto) }.
   */
  handle(req) {
    const res = this.route(req);
    const u = new URL(req.url, 'http://sim');
    if (!u.pathname.startsWith('/_sim') && !u.pathname.startsWith('/danfe'))
      this.log.unshift({
        at: this.now().toISOString(),
        method: req.method,
        path: u.pathname + (u.search || ''),
        status: res.status,
        result:
          typeof res.body === 'object' && res.body
            ? (res.body.status ?? res.body.codigo ?? '')
            : '',
      });
    this.log.length = Math.min(this.log.length, 80);
    return res;
  }

  route({ method, url, auth, body }) {
    const u = new URL(url, 'http://sim');
    const path = u.pathname;
    const json = (status, b, headers) => ({ status, body: b, headers });

    // Arquivos abertos no navegador (DANFE e consulta pública): sem token, como na SEFAZ.
    let m = /^\/danfe\/(.+)\.html$/.exec(path);
    if (m && method === 'GET') {
      const note = this.notes.get(decodeURIComponent(m[1]));
      return note
        ? { status: 200, type: 'html', body: { page: 'danfe', note } }
        : json(404, { codigo: 'nao_encontrado' });
    }
    if (path === '/consulta' && method === 'GET') {
      const key = keyOf(u.searchParams.get('chave') ?? u.searchParams.get('p')?.split('|')[0]);
      const note = [...this.notes.values()].find((n) => n.chave === key);
      return { status: note ? 200 : 404, type: 'html', body: { page: 'consulta', note, key } };
    }

    const token = this.tokenOf(auth);
    if (!token) return json(401, { codigo: 'nao_autorizado', mensagem: 'Token não informado' });
    if (/^errad|^invalid/i.test(token))
      return json(401, { codigo: 'nao_autorizado', mensagem: 'Token inválido' });

    // ------------------------------------------------------------ empresas (modo revenda)
    if (path === '/v2/empresas' && method === 'GET')
      return json(
        200,
        [...this.companies.values()].map((c) => this.companyOut(c)),
      );
    if (path === '/v2/empresas' && method === 'POST') return this.saveCompany(null, body);
    m = /^\/v2\/empresas\/([^/]+)$/.exec(path);
    if (m) {
      const c = this.companies.get(m[1]);
      if (!c) return json(404, { codigo: 'nao_encontrado', mensagem: 'Empresa não encontrada' });
      if (method === 'GET') return json(200, this.companyOut(c));
      if (method === 'PUT') return this.saveCompany(c, body);
    }
    m = /^\/v2\/cnpjs\/([0-9A-Za-z]{12}\d{2})$/.exec(path);
    if (m && method === 'GET') {
      if (/^0+$/.test(m[1]))
        return json(404, { codigo: 'nao_encontrado', mensagem: 'CNPJ não encontrado' });
      return json(200, {
        razao_social: 'RESTAURANTE SIMULADO LTDA',
        nome_fantasia: 'Restaurante Simulado',
        optante_simples_nacional: true,
        optante_mei: false,
        endereco: {
          tipo_logradouro: 'Rua',
          logradouro: 'das Notas de Teste',
          numero: '100',
          bairro: 'Centro',
          nome_municipio: 'São Paulo',
          uf: this.uf,
          cep: '01001000',
        },
      });
    }

    // ------------------------------------------------------------ tabela de NCM
    if (path === '/v2/ncms' && method === 'GET') {
      const code = digits(u.searchParams.get('codigo'));
      const text = (u.searchParams.get('descricao') ?? '').toLowerCase();
      const rows = NCMS.filter(([c, d]) =>
        code ? c.startsWith(code) : text ? d.toLowerCase().includes(text) : true,
      ).map(([codigo, d]) => ({ codigo, descricao: d, descricao_completa: d }));
      return json(200, rows);
    }

    // ------------------------------------------------------------ notas recebidas (fornecedores)
    if (path === '/v2/nfes_recebidas' && method === 'GET') {
      const v = Number(u.searchParams.get('versao') ?? 0);
      const rows = v === 0 ? this.receivedRows(u.searchParams.get('cnpj')) : [];
      return json(200, rows, {
        'X-Max-Version': String(rows.length ? 2 : v),
        'X-Total-Count': String(rows.length),
      });
    }
    m = /^\/v2\/nfes_recebidas\/(\d{6}[0-9A-Z]{12}\d{26})\/manifesto$/.exec(path);
    if (m && method === 'POST')
      return json(200, {
        status: 'evento_registrado',
        status_sefaz: '135',
        mensagem_sefaz: 'Evento registrado e vinculado a NF-e',
      });
    m = /^\/v2\/nfes_recebidas\/(\d{6}[0-9A-Z]{12}\d{26})\.(xml|pdf)$/.exec(path);
    if (m && method === 'GET')
      return m[2] === 'xml'
        ? {
            status: 200,
            type: 'xml',
            body: `<nfeProc><chNFe>${m[1]}</chNFe><tpAmb>2</tpAmb></nfeProc>`,
          }
        : { status: 200, type: 'pdf', body: minimalPdf(`NF-e recebida (simulada) ${m[1]}`) };

    // ------------------------------------------------------------ XML das notas emitidas
    m = /^\/arquivos\/(.+)\.xml$/.exec(path);
    if (m && method === 'GET') {
      const [ref, what] = decodeURIComponent(m[1]).split('~');
      const note = this.notes.get(ref);
      if (!note) return json(404, { codigo: 'nao_encontrado' });
      return { status: 200, type: 'xml', body: noteXml(note, what) };
    }
    m = /^\/arquivos\/(.+)\.pdf$/.exec(path);
    if (m && method === 'GET')
      return { status: 200, type: 'pdf', body: minimalPdf(`Carta de correção (simulada) ${m[1]}`) };

    // ------------------------------------------------------------ inutilização
    m = /^\/v2\/(nfce|nfe)\/inutilizacao$/.exec(path);
    if (m && method === 'POST') return this.voidRange(m[1], body ?? {});

    // ------------------------------------------------------------ carta de correção e e-mail
    m = /^\/v2\/nfe\/([^/]+)\/carta_correcao$/.exec(path);
    if (m && method === 'POST') {
      const note = this.notes.get(decodeURIComponent(m[1]));
      if (!note || note.status !== 'autorizado')
        return json(404, { codigo: 'nao_encontrado', mensagem: 'Nota fiscal não encontrada' });
      note.cce = (note.cce ?? 0) + 1;
      note.cceText = String(body?.correcao ?? '');
      return json(200, {
        status: 'autorizado',
        status_sefaz: '135',
        mensagem_sefaz: 'Evento registrado e vinculado a NF-e',
        numero_carta_correcao: note.cce,
        caminho_xml_carta_correcao: `/arquivos/${encodeURIComponent(`${note.ref}~cce${note.cce}`)}.xml`,
        caminho_pdf_carta_correcao: `/arquivos/${encodeURIComponent(`${note.ref}~cce${note.cce}`)}.pdf`,
      });
    }
    m = /^\/v2\/(nfce|nfe)\/([^/]+)\/email$/.exec(path);
    if (m && method === 'POST') {
      const note = this.notes.get(decodeURIComponent(m[2]));
      if (note) note.emails = [...(note.emails ?? []), ...(body?.emails ?? [])];
      return json(200, {});
    }

    // ------------------------------------------------------------ emitir
    m = /^\/v2\/(nfce|nfe)$/.exec(path);
    if (m && method === 'POST')
      return this.emit(m[1], u.searchParams.get('ref'), body ?? {}, token);

    // ------------------------------------------------------------ consultar e cancelar
    m = /^\/v2\/(nfce|nfe)\/([^/]+)$/.exec(path);
    if (m) {
      const note = this.notes.get(decodeURIComponent(m[2]));
      if (!note || note.kind !== m[1])
        return json(404, { codigo: 'nao_encontrado', mensagem: 'Nota fiscal não encontrada' });
      if (method === 'GET') return json(200, this.view(note));
      if (method === 'DELETE') return this.cancel(note, body ?? {});
    }
    return json(404, {
      codigo: 'nao_encontrado',
      mensagem: `Rota desconhecida na simulação: ${method} ${path}`,
    });
  }

  tokenOf(auth) {
    const m = /^Basic\s+(.+)$/i.exec(String(auth ?? ''));
    if (!m) return null;
    const [user] = Buffer.from(m[1], 'base64').toString('utf8').split(':');
    return user || null;
  }

  // ---------------------------------------------------------------- empresas

  saveCompany(current, body = {}) {
    if (body.senha_certificado === 'errada')
      return {
        status: 422,
        body: { codigo: 'erro_validacao', mensagem: 'Certificado ou senha inválidos' },
      };
    const id = current ? current.id : String(this.companies.size + 101);
    const year = new Date(this.now().getTime() + 365 * 864e5);
    const c = {
      ...(current ?? {}),
      ...body,
      id,
      token_homologacao: current?.token_homologacao ?? `sim-homolog-${id}-${rand(this.random)}`,
      token_producao: current?.token_producao ?? `sim-producao-${id}-${rand(this.random)}`,
      certificado_valido_ate:
        body.arquivo_certificado_base64 || !current
          ? year.toISOString().replace(/\.\d{3}Z$/, '-03:00')
          : current.certificado_valido_ate,
    };
    delete c.arquivo_certificado_base64;
    delete c.senha_certificado;
    this.companies.set(id, c);
    return { status: 200, body: this.companyOut(c) };
  }

  companyOut(c) {
    return {
      id: Number(c.id),
      nome: c.nome ?? null,
      nome_fantasia: c.nome_fantasia ?? null,
      cnpj: c.cnpj ?? null,
      token_homologacao: c.token_homologacao,
      token_producao: c.token_producao,
      certificado_valido_ate: c.certificado_valido_ate,
      certificado_cnpj: c.cnpj ?? null,
      habilita_nfce: c.habilita_nfce ?? true,
      habilita_nfe: c.habilita_nfe ?? false,
    };
  }

  // ---------------------------------------------------------------- notas

  receivedRows(cnpj) {
    const dest = cnpjOf(cnpj).padStart(14, '0');
    const d = this.now();
    const day = (n) => new Date(d.getTime() - n * 864e5).toISOString().slice(0, 19) + '-03:00';
    const key = (n, sup) =>
      accessKey({
        uf: this.uf,
        date: d,
        cnpj: sup,
        model: 55,
        series: 1,
        number: n,
        code: 12345678,
      });
    void dest;
    return [
      {
        nome_emitente: 'Distribuidora de Bebidas Simulada Ltda',
        documento_emitente: '11222333000181',
        chave_nfe: key(266, '11222333000181'),
        valor_total: '845.30',
        data_emissao: day(3),
        situacao: 'autorizada',
        manifestacao_destinatario: null,
        nfe_completa: false,
        tipo_nfe: '1',
        versao: 1,
      },
      {
        nome_emitente: 'Hortifruti Simulado',
        documento_emitente: '22333444000190',
        chave_nfe: key(267, '22333444000190'),
        valor_total: '120.00',
        data_emissao: day(1),
        situacao: 'autorizada',
        manifestacao_destinatario: 'ciencia',
        nfe_completa: true,
        tipo_nfe: '1',
        versao: 2,
      },
    ];
  }

  /** Modo desta nota: os centavos do total vencem o modo do painel. */
  modeFor(payload) {
    const cents = noteTotal(payload) % 100;
    return CENTS_RULES[cents] ?? this.mode;
  }

  emit(kind, ref, payload, token) {
    if (!ref)
      return {
        status: 400,
        body: { codigo: 'requisicao_invalida', mensagem: 'Informe o parâmetro ref' },
      };
    const prev = this.notes.get(ref);
    // Nota recusada pode ser corrigida e mandada de novo com a mesma referência (mesmo número).
    if (prev && prev.status !== 'erro_autorizacao')
      return {
        status: 422,
        body: { codigo: 'already_processed', mensagem: 'Nota fiscal já processada' },
      };

    const mode = this.modeFor(payload);
    if (mode === 'fora')
      return {
        status: 503,
        body: { codigo: 'indisponivel', mensagem: 'Serviço indisponível (simulado)' },
      };
    if (mode === 'cair-duas-vezes') {
      const tries = (this.downTries ??= new Map());
      const n = (tries.get(ref) ?? 0) + 1;
      tries.set(ref, n);
      if (n <= 2)
        return {
          status: 503,
          body: { codigo: 'indisponivel', mensagem: 'Serviço indisponível (simulado)' },
        };
    }

    const cnpj = cnpjOf(payload.cnpj_emitente) || '00000000000000';
    const series = prev?.serie ?? '1';
    const model = kind === 'nfce' ? 65 : 55;
    const counter = `${model}:${cnpj}:${series}`;
    let number = prev?.numero ? Number(prev.numero) : 0;
    if (!number) {
      number = (this.counters.get(counter) ?? 0) + 1;
      while (this.voided.some((v) => v.counter === counter && number >= v.from && number <= v.to))
        number++;
      this.counters.set(counter, number);
    }
    const now = this.now();
    const offline = mode === 'contingencia' && kind === 'nfce';
    const chave = accessKey({
      uf: this.uf,
      date: now,
      cnpj,
      model,
      series,
      number,
      offline,
      code: Math.floor(this.random() * 1e8),
    });
    const note = {
      ref,
      kind,
      token: token.slice(0, 4) + '…',
      payload,
      total: noteTotal(payload),
      cnpj,
      serie: String(series),
      numero: String(number),
      chave,
      createdAt: now.toISOString(),
      status: 'processando_autorizacao',
      mode,
    };
    this.notes.set(ref, note);

    // NF-e é assíncrona na Focus: sempre começa "processando". NFC-e só quando pedido.
    if (kind === 'nfe' || mode === 'demorar') {
      note.readyAt = now.getTime() + (kind === 'nfe' && mode !== 'demorar' ? 0 : this.delayMs);
      return { status: 202, body: { cnpj_emitente: cnpj, ref, status: 'processando_autorizacao' } };
    }
    this.finish(note);
    return { status: 201, body: this.view(note) };
  }

  /** Decide a nota: autoriza ou recusa, pelo modo dela. */
  finish(note) {
    delete note.readyAt;
    const rej = REJECTIONS[note.mode];
    if (rej) {
      Object.assign(note, { status: 'erro_autorizacao', ...rej });
      return;
    }
    Object.assign(note, {
      status: 'autorizado',
      status_sefaz: '100',
      mensagem_sefaz: 'Autorizado o uso da NF-e',
      authorizedAt: this.now().toISOString(),
      offline: note.mode === 'contingencia' && note.kind === 'nfce',
      protocolo: note.mode === 'contingencia' && note.kind === 'nfce' ? null : this.protocol(),
    });
  }

  /** O que a Focus devolve na consulta (e na resposta da emissão). */
  view(note) {
    if (note.status === 'processando_autorizacao') {
      if (note.readyAt != null && this.now().getTime() >= note.readyAt) {
        this.finish(note);
        // A Focus só mostra o resultado na consulta seguinte ao processamento.
        if (note.kind === 'nfce') return this.view(note);
      }
      if (note.status === 'processando_autorizacao')
        return { cnpj_emitente: note.cnpj, ref: note.ref, status: 'processando_autorizacao' };
    }
    const base = {
      cnpj_emitente: note.cnpj,
      ref: note.ref,
      status: note.status,
      status_sefaz: note.status_sefaz,
      mensagem_sefaz: note.mensagem_sefaz,
    };
    if (note.status === 'erro_autorizacao') return base;
    const files = {
      chave_nfe: `NFe${note.chave}`,
      numero: note.numero,
      serie: note.serie,
      modelo: note.kind === 'nfce' ? '65' : '55',
      caminho_xml_nota_fiscal: `/arquivos/${encodeURIComponent(note.ref)}.xml`,
      caminho_danfe: `${this.publicUrl}/danfe/${encodeURIComponent(note.ref)}.html`,
      ...(note.kind === 'nfce'
        ? {
            qrcode_url: `${this.publicUrl}/consulta?p=${note.chave}|2|2|1|SIMULADA`,
            url_consulta_nf: `${this.publicUrl}/consulta`,
          }
        : {}),
      ...(note.protocolo ? { protocolo: note.protocolo } : {}),
    };
    if (note.status === 'cancelado')
      return {
        ...base,
        ...files,
        caminho_xml_cancelamento: `/arquivos/${encodeURIComponent(`${note.ref}~cancelamento`)}.xml`,
      };
    return {
      ...base,
      ...files,
      ...(note.offline
        ? { contingencia_offline: true, contingencia_offline_efetivada: !!note.settledAt }
        : {}),
    };
  }

  cancel(note, body) {
    const justificativa = String(body.justificativa ?? '');
    if (justificativa.length < 15 || justificativa.length > 255)
      return {
        status: 400,
        body: {
          codigo: 'requisicao_invalida',
          mensagem: 'A justificativa deve ter entre 15 e 255 caracteres',
        },
      };
    if (note.status === 'cancelado') return { status: 200, body: this.view(note) };
    if (note.status !== 'autorizado')
      return {
        status: 422,
        body: {
          codigo: 'nfe_nao_autorizada',
          mensagem: 'Nota fiscal não autorizada, não pode ser cancelada',
        },
      };
    if (note.offline && !note.settledAt)
      return {
        status: 200,
        body: {
          status: 'erro_cancelamento',
          status_sefaz: '217',
          mensagem_sefaz: 'Rejeição: NFC-e em contingência ainda não recebida pela SEFAZ',
        },
      };
    if (this.cancelRefuse)
      return {
        status: 200,
        body: {
          status: 'erro_cancelamento',
          status_sefaz: '501',
          mensagem_sefaz: 'Rejeição: Prazo de cancelamento superior ao previsto na Legislação',
        },
      };
    Object.assign(note, {
      status: 'cancelado',
      status_sefaz: '135',
      mensagem_sefaz: 'Evento registrado e vinculado a NF-e',
      cancelledAt: this.now().toISOString(),
      cancelReason: justificativa,
    });
    return { status: 200, body: this.view(note) };
  }

  voidRange(kind, body) {
    const cnpj = cnpjOf(body.cnpj);
    const series = String(Number(body.serie ?? 1));
    const from = Number(body.numero_inicial);
    const to = Number(body.numero_final);
    const just = String(body.justificativa ?? '');
    if (!cnpj || !from || !to || to < from || just.length < 15)
      return {
        status: 400,
        body: { codigo: 'requisicao_invalida', mensagem: 'Faixa ou justificativa inválida' },
      };
    const model = kind === 'nfce' ? 65 : 55;
    const counter = `${model}:${cnpj}:${series}`;
    const used = [...this.notes.values()].some(
      (n) =>
        n.cnpj === cnpj &&
        n.kind === kind &&
        n.serie === series &&
        Number(n.numero) >= from &&
        Number(n.numero) <= to &&
        n.status !== 'erro_autorizacao',
    );
    if (used)
      return {
        status: 200,
        body: {
          status: 'erro_autorizacao',
          status_sefaz: '241',
          mensagem_sefaz: 'Rejeição: Um número da faixa já foi utilizado',
        },
      };
    this.voided.push({ counter, from, to, at: this.now().toISOString(), reason: just });
    return {
      status: 200,
      body: {
        status: 'autorizado',
        status_sefaz: '102',
        mensagem_sefaz: 'Inutilização de número homologado',
        serie: series,
        numero_inicial: String(from),
        numero_final: String(to),
        modelo: String(model),
        protocolo_sefaz: this.protocol(),
        caminho_xml: `/arquivos/${encodeURIComponent(`inutilizacao-${model}-${series}-${from}-${to}`)}.xml`,
      },
    };
  }
}

function rand(random) {
  return Math.floor(random() * 36 ** 6)
    .toString(36)
    .padStart(6, '0');
}

/** XML simplificado da nota (não é o leiaute completo da SEFAZ, só o bastante para conferir). */
export function noteXml(note, what) {
  const p = note.payload ?? {};
  const items = (p.items ?? [])
    .map(
      (i, n) =>
        `<det nItem="${n + 1}"><prod><cProd>${esc(i.codigo_produto)}</cProd><xProd>${esc(i.descricao)}</xProd><NCM>${esc(i.codigo_ncm)}</NCM><CFOP>${esc(i.cfop)}</CFOP><qCom>${esc(i.quantidade_comercial)}</qCom><vUnCom>${esc(i.valor_unitario_comercial)}</vUnCom><vProd>${esc(i.valor_bruto)}</vProd></prod></det>`,
    )
    .join('');
  const tag = what?.startsWith('cce')
    ? 'procEventoNFe'
    : what === 'cancelamento'
      ? 'procEventoNFe'
      : 'nfeProc';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- SIMULAÇÃO do Comandou: este XML não foi enviado à SEFAZ e não tem valor fiscal. -->
<${tag} versao="4.00" simulado="true"${what ? ` evento="${esc(what)}"` : ''}>
<NFe><infNFe Id="NFe${note.chave}"><ide><mod>${note.kind === 'nfce' ? 65 : 55}</mod><serie>${note.serie}</serie><nNF>${note.numero}</nNF><tpAmb>2</tpAmb><dhEmi>${note.createdAt}</dhEmi></ide><emit><CNPJ>${note.cnpj}</CNPJ></emit>${items}<total><ICMSTot><vNF>${(note.total / 100).toFixed(2)}</vNF></ICMSTot></total></infNFe></NFe>
<protNFe><infProt><tpAmb>2</tpAmb><chNFe>${note.chave}</chNFe><nProt>${note.protocolo ?? ''}</nProt><cStat>${esc(note.status_sefaz)}</cStat><xMotivo>${esc(note.mensagem_sefaz)}</xMotivo></infProt></protNFe>
</${tag}>
`;
}

/** PDF de uma página com uma linha de texto (para DANFE de NF-e recebida e carta de correção). */
export function minimalPdf(text) {
  const t = String(text)
    .replace(/[()\\]/g, '')
    .replace(/[^\x20-\x7e]/g, '?');
  const stream = `BT /F1 12 Tf 50 780 Td (${t}) Tj 0 -20 Td (SIMULACAO - sem valor fiscal) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => {
    offs.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offs) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

export { esc };
