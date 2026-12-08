/**
 * Cliente mínimo do OpenRouter (API compatível com a da OpenAI): conversa em streaming, saldo
 * da conta e lista de modelos. A chave vem do painel Super Admin (cifrada no banco).
 */
export interface ChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Pedaço de uma mensagem com anexo: texto, imagem (data URL) ou arquivo PDF (data URL). */
export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'file'; file: { filename: string; file_data: string } };

export interface Usage {
  promptTokens: number;
  completionTokens: number;
  /** Custo em US$ informado pelo OpenRouter (0 se não vier). */
  costUsd: number;
}

export class OpenRouterError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

const num = (v: unknown) =>
  v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);

/**
 * Tokens de uma imagem quando o OpenRouter não manda os tokens dela. A API de imagens às vezes
 * devolve só `usage.cost` (ou nada), e com 0 token a foto saía de graça para o restaurante: o
 * limite do mês é contado em tokens. Aí a imagem conta pelo custo, no preço por token das imagens
 * que vêm com os tokens (gpt-image-1: 4.175 tokens por US$ 0,04, exemplo da documentação do
 * OpenRouter), e sem custo nenhum conta como uma imagem dessas (0.265.3).
 */
export const IMAGE_TOKENS_PER_USD = 4175 / 0.04;
export const IMAGE_FALLBACK_TOKENS = 4175;

export function imageUsage(u: Record<string, unknown> | undefined): Usage {
  const promptTokens = num(u?.prompt_tokens ?? u?.input_tokens) ?? 0;
  let completionTokens = num(u?.completion_tokens ?? u?.output_tokens) ?? 0;
  const costUsd = num(u?.cost) ?? 0;
  if (promptTokens + completionTokens <= 0)
    completionTokens =
      costUsd > 0 ? Math.ceil(costUsd * IMAGE_TOKENS_PER_USD) : IMAGE_FALLBACK_TOKENS;
  return { promptTokens, completionTokens, costUsd };
}

/**
 * Corpo do pedido com o modelo e, se houver, os modelos de reserva: o OpenRouter tenta o próximo
 * da lista quando o principal está fora do ar, sem saldo no provedor ou recusa a resposta
 * ("models", Model Fallbacks). A resposta diz qual respondeu (`model`).
 */
function withModels(model: string, fallbacks: readonly string[] | undefined) {
  const rest = (fallbacks ?? []).filter((m) => m && m !== model);
  return rest.length ? { model, models: [model, ...rest] } : { model };
}

function friendly(status: number, body: string): string {
  if (status === 401) return 'A chave do OpenRouter foi recusada';
  if (status === 402) return 'Sem saldo no OpenRouter';
  if (status === 429) return 'O OpenRouter pediu para esperar um pouco (muitas chamadas)';
  try {
    const j = JSON.parse(body) as { error?: { message?: string } };
    if (j.error?.message) return `OpenRouter: ${j.error.message}`;
  } catch {
    /* corpo não é JSON */
  }
  return `OpenRouter respondeu ${status}`;
}

export class OpenRouterClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly referer = 'https://comandou.com',
  ) {}

  private headers() {
    return {
      Authorization: `Bearer ${this.apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': this.referer,
      'X-Title': 'Comandou',
    };
  }

  /**
   * Conversa em streaming: chama onDelta a cada pedaço de texto e devolve o uso no fim
   * (o OpenRouter manda o uso no último pedaço quando pedimos usage.include).
   */
  async stream(
    model: string,
    messages: ChatTurn[],
    onDelta: (text: string) => void,
    opts: {
      maxTokens?: number;
      signal?: AbortSignal;
      timeoutMs?: number;
      /** Modelos de reserva, na ordem, se o principal falhar. */
      fallbacks?: readonly string[];
    } = {},
  ): Promise<{ text: string; usage: Usage; model: string }> {
    // O prazo vale sempre, mesmo com o sinal de quem chamou (ex.: a pessoa fechou a tela).
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? 90_000);
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        ...withModels(model, opts.fallbacks),
        messages,
        stream: true,
        max_tokens: opts.maxTokens ?? 900,
        temperature: 0.4,
        usage: { include: true },
      }),
      signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
    });
    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => '');
      throw new OpenRouterError(friendly(res.status, body), res.status);
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let text = '';
    let served = model;
    const usage: Usage = { promptTokens: 0, completionTokens: 0, costUsd: 0 };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        // Linhas que começam com ":" são só "estou vivo" do OpenRouter.
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        let j: {
          model?: string;
          choices?: { delta?: { content?: string } }[];
          usage?: Record<string, unknown>;
          error?: { message?: string };
        };
        try {
          j = JSON.parse(data);
        } catch {
          continue;
        }
        if (j.error) throw new OpenRouterError(`OpenRouter: ${j.error.message ?? 'erro'}`);
        if (typeof j.model === 'string' && j.model) served = j.model;
        const d = j.choices?.[0]?.delta?.content;
        if (d) {
          text += d;
          onDelta(d);
        }
        if (j.usage) {
          usage.promptTokens = num(j.usage.prompt_tokens) ?? usage.promptTokens;
          usage.completionTokens = num(j.usage.completion_tokens) ?? usage.completionTokens;
          usage.costUsd = num(j.usage.cost) ?? usage.costUsd;
        }
      }
    }
    return { text, usage, model: servedModel(model, served) };
  }

  /**
   * Uma resposta só (sem streaming), com imagem ou PDF junto da pergunta. Usado para ler o
   * cardápio de uma foto ou de um PDF e devolver os itens em JSON.
   */
  async complete(
    model: string,
    messages: { role: ChatTurn['role']; content: string | ContentPart[] }[],
    opts: {
      maxTokens?: number;
      json?: boolean;
      signal?: AbortSignal;
      /** Pesquisa na internet antes de responder (plugin "web" do OpenRouter): quantos resultados. */
      web?: number;
      /** Modelos de reserva, na ordem, se o principal falhar. */
      fallbacks?: readonly string[];
      /**
       * false = sem raciocínio ("pensar antes de responder"). O DeepSeek V4 Flash pensa por padrão:
       * a resposta demora e o pensamento conta no max_tokens (a resposta chegava cortada). Para
       * tarefa curta e com formato fixo, desligar deixa rápido. Modelo que não aceita desligar
       * recebe o pedido de novo sem esse campo.
       */
      reasoning?: false;
      /** Prefere os provedores mais rápidos do modelo (`provider.sort` do OpenRouter). */
      fast?: boolean;
    } = {},
  ): Promise<{
    text: string;
    usage: Usage;
    citations: string[];
    model: string;
    /** Por que a resposta parou ("stop", "length" = cortada no limite de tokens…). */
    finish: string | null;
  }> {
    const send = (noReasoning: boolean) =>
      fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          ...withModels(model, opts.fallbacks),
          messages,
          max_tokens: opts.maxTokens ?? 4000,
          temperature: 0.1,
          usage: { include: true },
          ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
          ...(opts.web ? { plugins: [{ id: 'web', max_results: opts.web }] } : {}),
          ...(noReasoning ? { reasoning: { enabled: false } } : {}),
          ...(opts.fast ? { provider: { sort: 'throughput' } } : {}),
        }),
        signal: opts.signal ?? AbortSignal.timeout(120_000),
      });
    let res = await send(opts.reasoning === false);
    let body = await res.text().catch(() => '');
    // O modelo escolhido no painel só responde pensando: pede de novo do jeito dele.
    if (!res.ok && res.status === 400 && opts.reasoning === false && /reason/i.test(body)) {
      res = await send(false);
      body = await res.text().catch(() => '');
    }
    if (!res.ok) throw new OpenRouterError(friendly(res.status, body), res.status);
    let j: {
      model?: string;
      choices?: {
        finish_reason?: string | null;
        message?: {
          content?: string | null;
          annotations?: { type?: string; url_citation?: { url?: string } }[];
        };
      }[];
      usage?: Record<string, unknown>;
      error?: { message?: string };
    };
    try {
      j = JSON.parse(body);
    } catch {
      throw new OpenRouterError('O OpenRouter devolveu uma resposta que não deu para ler');
    }
    if (j.error) throw new OpenRouterError(`OpenRouter: ${j.error.message ?? 'erro'}`);
    // Páginas que a pesquisa na internet usou (só com o plugin "web").
    const citations = (j.choices?.[0]?.message?.annotations ?? [])
      .map((a) => (a.type === 'url_citation' ? a.url_citation?.url : undefined))
      .filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u));
    return {
      citations: [...new Set(citations)].slice(0, 20),
      model: servedModel(model, j.model),
      finish: j.choices?.[0]?.finish_reason ?? null,
      text: j.choices?.[0]?.message?.content ?? '',
      usage: {
        promptTokens: num(j.usage?.prompt_tokens) ?? 0,
        completionTokens: num(j.usage?.completion_tokens) ?? 0,
        costUsd: num(j.usage?.cost) ?? 0,
      },
    };
  }

  /**
   * Gera uma imagem (modelos com saída de imagem, ex.: google/gemini-2.5-flash-image). Devolve o
   * primeiro arquivo da resposta (data URL em base64) já como bytes.
   */
  async image(
    model: string,
    prompt: string,
    opts: {
      signal?: AbortSignal;
      /** Foto para a IA editar (data URL), em vez de criar do zero. */
      input?: string;
    } = {},
  ): Promise<{ mime: string; bytes: Buffer; usage: Usage }> {
    const content: string | ContentPart[] = opts.input
      ? [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: opts.input } },
        ]
      : prompt;
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content }],
        modalities: ['image', 'text'],
        usage: { include: true },
      }),
      signal: opts.signal ?? AbortSignal.timeout(90_000),
    });
    const body = await res.text().catch(() => '');
    if (!res.ok) throw new OpenRouterError(friendly(res.status, body), res.status);
    let j: {
      choices?: { message?: { images?: { image_url?: { url?: string } }[] } }[];
      usage?: Record<string, unknown>;
      error?: { message?: string };
    };
    try {
      j = JSON.parse(body);
    } catch {
      throw new OpenRouterError('O OpenRouter devolveu uma resposta que não deu para ler');
    }
    if (j.error) throw new OpenRouterError(`OpenRouter: ${j.error.message ?? 'erro'}`);
    const url = j.choices?.[0]?.message?.images?.[0]?.image_url?.url ?? '';
    const m = url.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
    if (!m) throw new OpenRouterError('A IA não devolveu a imagem');
    return { mime: m[1]!, bytes: Buffer.from(m[2]!, 'base64'), usage: imageUsage(j.usage) };
  }

  /**
   * Edita uma foto pela API de imagens do OpenRouter (POST /images, com a foto em
   * `input_references`): é onde estão os modelos de edição mais baratos (ex.: openai/gpt-image-2).
   * Devolve a primeira imagem da resposta.
   */
  async editImage(
    model: string,
    prompt: string,
    /** Foto para editar (data URL); null cria a imagem do zero, só pelo pedido. */
    input: string | null,
    opts: {
      signal?: AbortSignal;
      /**
       * Proporção pedida (ex.: "1:1" para foto de item, que o cardápio mostra quadrada, 4:5 e
       * 4:3). O OpenRouter ajusta para o que o modelo aceita; modelo que recusa recebe o pedido
       * de novo sem ela.
       */
      aspectRatio?: string;
    } = {},
  ): Promise<{ mime: string; bytes: Buffer; usage: Usage }> {
    const send = (aspect?: string) =>
      fetch(`${this.baseUrl}/images`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          model,
          prompt,
          ...(input
            ? { input_references: [{ type: 'image_url', image_url: { url: input } }] }
            : {}),
          n: 1,
          output_format: 'jpeg',
          ...(aspect ? { aspect_ratio: aspect } : {}),
        }),
        signal: opts.signal ?? AbortSignal.timeout(120_000),
      });
    let res = await send(opts.aspectRatio);
    if (res.status === 400 && opts.aspectRatio) {
      await res.text().catch(() => '');
      res = await send();
    }
    const body = await res.text().catch(() => '');
    if (!res.ok) throw new OpenRouterError(friendly(res.status, body), res.status);
    let j: {
      data?: { b64_json?: string; url?: string; media_type?: string }[];
      media_type?: string;
      usage?: Record<string, unknown>;
      error?: { message?: string };
    };
    try {
      j = JSON.parse(body);
    } catch {
      throw new OpenRouterError('O OpenRouter devolveu uma resposta que não deu para ler');
    }
    if (j.error) throw new OpenRouterError(`OpenRouter: ${j.error.message ?? 'erro'}`);
    const first = j.data?.[0];
    let b64 = first?.b64_json ?? '';
    let mime = first?.media_type ?? j.media_type ?? 'image/jpeg';
    const m = (first?.url ?? '').match(/^data:(image\/[a-z+]+);base64,(.+)$/);
    if (!b64 && m) {
      mime = m[1]!;
      b64 = m[2]!;
    }
    if (!b64) throw new OpenRouterError('A IA não devolveu a imagem');
    return { mime, bytes: Buffer.from(b64, 'base64'), usage: imageUsage(j.usage) };
  }

  /**
   * Áudio → texto (POST /audio/transcriptions, corpo JSON com o áudio em base64). `format` é a
   * extensão do arquivo ("ogg" para a nota de voz do WhatsApp). O uso volta em `usage` (custo em
   * US$ e, nos modelos por token, os tokens).
   */
  async transcribe(
    model: string,
    audio: Uint8Array,
    format: string,
    opts: { language?: string; signal?: AbortSignal } = {},
  ): Promise<{ text: string; usage: Usage; seconds: number | null }> {
    const res = await fetch(`${this.baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        model,
        input_audio: { data: Buffer.from(audio).toString('base64'), format },
        ...(opts.language ? { language: opts.language } : {}),
        temperature: 0,
      }),
      signal: opts.signal ?? AbortSignal.timeout(60_000),
    });
    const body = await res.text().catch(() => '');
    if (!res.ok) throw new OpenRouterError(friendly(res.status, body), res.status);
    let j: { text?: string; usage?: Record<string, unknown>; error?: { message?: string } };
    try {
      j = JSON.parse(body);
    } catch {
      throw new OpenRouterError('O OpenRouter devolveu uma resposta que não deu para ler');
    }
    if (j.error) throw new OpenRouterError(`OpenRouter: ${j.error.message ?? 'erro'}`);
    const u = j.usage;
    return {
      text: typeof j.text === 'string' ? j.text.trim() : '',
      seconds: num(u?.seconds),
      usage: {
        promptTokens: num(u?.input_tokens ?? u?.prompt_tokens) ?? 0,
        completionTokens: num(u?.output_tokens ?? u?.completion_tokens) ?? 0,
        costUsd: num(u?.cost) ?? 0,
      },
    };
  }

  /**
   * Texto → voz (POST /audio/speech). Volta o áudio cru: em "pcm", 16 bits, mono, 24 kHz (o
   * padrão dos modelos de voz); em "mp3", o arquivo pronto. Sem uso na resposta (cobrado por
   * caractere no OpenRouter).
   */
  async speech(
    model: string,
    input: string,
    opts: {
      voice: string;
      format?: 'pcm' | 'mp3';
      instructions?: string;
      signal?: AbortSignal;
    },
  ): Promise<{ audio: Buffer; mime: string }> {
    const res = await fetch(`${this.baseUrl}/audio/speech`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        model,
        input,
        voice: opts.voice,
        response_format: opts.format ?? 'pcm',
        ...(opts.instructions ? { instructions: opts.instructions } : {}),
      }),
      signal: opts.signal ?? AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new OpenRouterError(friendly(res.status, body), res.status);
    }
    const audio = Buffer.from(await res.arrayBuffer());
    if (!audio.length) throw new OpenRouterError('A IA não devolveu o áudio');
    return { audio, mime: res.headers.get('content-type') ?? 'application/octet-stream' };
  }

  private async get(path: string): Promise<Record<string, unknown>> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok)
      throw new OpenRouterError(friendly(res.status, await res.text().catch(() => '')), res.status);
    return ((await res.json()) as { data?: Record<string, unknown> }).data ?? {};
  }

  /**
   * Créditos da conta inteira (comprados e gastos). O OpenRouter só responde com uma chave de
   * gerenciamento (Settings › Management Keys); a chave comum recebe 403.
   */
  async credits() {
    const c = await this.get('/credits');
    const totalUsd = num(c.total_credits);
    const usedUsd = num(c.total_usage);
    return {
      totalUsd,
      usedUsd,
      remainingUsd: totalUsd != null && usedUsd != null ? totalUsd - usedUsd : null,
    };
  }

  /** Dados da própria chave (/key): nome, limite e quanto sobra. Serve para saber se ela vale. */
  async keyInfo() {
    const k = await this.get('/key');
    return {
      label: typeof k.label === 'string' ? k.label : null,
      limitUsd: num(k.limit),
      remainingUsd: num(k.limit_remaining),
    };
  }

  /**
   * Gasto e limite desta chave (/key, funciona com a chave comum). Dia e mês do OpenRouter
   * contam em UTC. Os créditos da conta (/credits) só vêm se esta chave for de gerenciamento.
   */
  async account() {
    const [credits, key] = await Promise.allSettled([this.credits(), this.get('/key')]);
    const out = {
      totalUsd: null as number | null,
      usedUsd: null as number | null,
      remainingUsd: null as number | null,
      keyLabel: null as string | null,
      keyLimitUsd: null as number | null,
      keyDayUsd: null as number | null,
      keyMonthUsd: null as number | null,
      keyTotalUsd: null as number | null,
      error: null as string | null,
    };
    if (credits.status === 'fulfilled') Object.assign(out, credits.value);
    if (key.status === 'fulfilled') {
      const k = key.value;
      out.keyLabel = typeof k.label === 'string' ? k.label : null;
      out.keyLimitUsd = num(k.limit);
      out.keyDayUsd = num(k.usage_daily);
      out.keyMonthUsd = num(k.usage_monthly);
      out.keyTotalUsd = num(k.usage);
      // Sem créditos da conta: o que sobra no limite da chave (ou no orçamento que vale para ela).
      const budget = k.effective_budget as Record<string, unknown> | null | undefined;
      if (out.remainingUsd == null)
        out.remainingUsd = num(k.limit_remaining) ?? num(budget?.remaining_usd);
    }
    if (credits.status === 'rejected' && key.status === 'rejected')
      out.error = (key.reason as Error).message || 'Não consegui consultar o OpenRouter';
    return out;
  }
}

/**
 * Qual modelo respondeu, para o registro de uso. O OpenRouter às vezes devolve o nome com a
 * versão do dia ("deepseek/deepseek-v4-flash-0423"): se começa com o pedido, fica o pedido (o
 * cartão do modelo no Super Admin soma tudo junto); se foi a reserva, fica a reserva.
 */
export function servedModel(asked: string, served: string | null | undefined): string {
  const s = (served ?? '').trim();
  if (!s || s === asked || s.startsWith(`${asked}-`) || s.startsWith(`${asked}:`)) return asked;
  return /^[A-Za-z0-9._:/-]{3,120}$/.test(s) ? s : asked;
}

export interface ModelInfo {
  id: string;
  name: string;
  /** US$ por 1 milhão de tokens. */
  promptPerM: number;
  completionPerM: number;
  context: number | null;
}

/** Modelos de texto do OpenRouter, do mais barato para o mais caro (sem chave). */
export async function listModels(baseUrl: string): Promise<ModelInfo[]> {
  const res = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new OpenRouterError(`OpenRouter respondeu ${res.status}`, res.status);
  const j = (await res.json()) as {
    data?: {
      id: string;
      name?: string;
      context_length?: number;
      pricing?: { prompt?: string; completion?: string };
      architecture?: { output_modalities?: string[] };
    }[];
  };
  return (j.data ?? [])
    .filter(
      (m) =>
        !m.architecture?.output_modalities || m.architecture.output_modalities.includes('text'),
    )
    .map((m) => ({
      id: m.id,
      name: m.name ?? m.id,
      promptPerM: (num(m.pricing?.prompt) ?? 0) * 1e6,
      completionPerM: (num(m.pricing?.completion) ?? 0) * 1e6,
      context: m.context_length ?? null,
    }))
    .filter((m) => m.promptPerM >= 0 && m.completionPerM >= 0)
    .sort((a, b) => a.promptPerM + a.completionPerM * 3 - (b.promptPerM + b.completionPerM * 3));
}
