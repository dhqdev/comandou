/**
 * Modelos de IA do Comandou e para que serve cada um (pedido do David, 0.269: "o mais barato para
 * o chat; para o resto, o que for melhor"). O Super Admin troca cada um em Tokens de IA › Chaves e
 * assistente; estes são os padrões e as reservas. Preços do OpenRouter (US$ por 1 milhão de
 * tokens, entrada / saída) conferidos em novembro de 2026.
 */

/**
 * Conversa (chat da equipe, IA do WhatsApp, modelo de impressão, texto da página): DeepSeek V4
 * Flash, US$ 0,05 / 0,45. Metade da entrada do Gemini 2.5 Flash Lite (0,10 / 0,40), e a conversa
 * gasta quase tudo em entrada (o guia do sistema vai em toda pergunta); a parte repetida ainda
 * sai pelo preço do cache.
 */
export const CHAT_MODEL = 'deepseek/deepseek-v4-flash';

/**
 * Reserva da conversa: outro provedor. Se o DeepSeek estiver fora do ar ou recusar, o OpenRouter
 * responde com este na mesma chamada (a pessoa nem percebe) e o uso fica com o nome dele.
 */
export const CHAT_FALLBACK_MODEL = 'google/gemini-2.5-flash-lite';

/** Refazer o fundo e criar a foto do item, pela API de imagens (~US$ 0,014 por foto). */
export const IMAGE_MODEL = 'openai/gpt-image-2';

/**
 * Ler o cardápio (PDF, foto, link) e achar o restaurante no Google: Gemini 3.5 Flash Lite
 * (0,30 / 2,50). Mais caro que o da conversa, mas é uma vez por restaurante e errar preço do
 * cardápio inteiro custa mais caro. Até a 0.323 era o Gemini 2.5 Flash, que o OpenRouter tirou
 * do ar em dezembro de 2026 (aí a criação pelo site parou de responder).
 */
export const IMPORT_MODEL = 'google/gemini-3.5-flash-lite';

/**
 * Ouvir o áudio do cliente no WhatsApp (0.304): GPT-4o Mini Transcribe, US$ 1,25 / 5 por milhão
 * (~US$ 0,003 por minuto de áudio), entende bem português falado e nota de voz em OGG/Opus.
 */
export const LISTEN_MODEL = 'openai/gpt-4o-mini-transcribe';

/**
 * Responder em áudio no WhatsApp (0.304): GPT-4o Mini TTS (~US$ 0,015 por minuto falado), voz
 * natural em português e aceita o jeito de falar (`instructions`).
 */
export const VOICE_MODEL = 'openai/gpt-4o-mini-tts-2025-12-15';
/** Voz da resposta em áudio (feminina, simpática; soa bem em português). */
export const VOICE_NAME = 'coral';

/** Modelos de reserva da conversa para o modelo escolhido (nenhum se já for a reserva). */
export function chatFallbacks(model: string): string[] {
  return model === CHAT_FALLBACK_MODEL ? [] : [CHAT_FALLBACK_MODEL];
}

/**
 * Reservas de quem lê cardápio, foto e PDF (criação pelo site, importar cardápio): o padrão de
 * leitura e outro Gemini atual. Se o modelo escolhido sair do OpenRouter ou cair, a mesma chamada
 * responde com um destes (0.324: o Gemini 2.5 Flash saiu e a criação parou inteira).
 */
export function readFallbacks(model: string): string[] {
  return [IMPORT_MODEL, READ_FALLBACK_MODEL].filter((m) => m !== model);
}

/** Segunda reserva de leitura: outro Gemini atual, barato, que também lê foto e PDF. */
export const READ_FALLBACK_MODEL = 'google/gemini-3.1-flash-lite';

/**
 * Preço de referência e o porquê de cada modelo padrão, para os cartões "Modelos em uso" do
 * Super Admin quando a lista do OpenRouter ainda não carregou (ou não traz o modelo de imagem).
 * US$ por 1 milhão de tokens, conferidos no OpenRouter em novembro de 2026.
 */
export const MODEL_NOTES: Record<
  string,
  {
    name: string;
    promptPerM?: number;
    completionPerM?: number;
    priceNote?: string;
    why: string;
  }
> = {
  [CHAT_MODEL]: {
    name: 'DeepSeek V4 Flash',
    promptPerM: 0.05,
    completionPerM: 0.45,
    why: 'O mais barato que conversa bem em português; a parte repetida da pergunta sai pelo preço do cache.',
  },
  [CHAT_FALLBACK_MODEL]: {
    name: 'Gemini 2.5 Flash Lite',
    promptPerM: 0.1,
    completionPerM: 0.4,
    why: 'Barato, rápido e de outro provedor: segura a conversa quando o principal cai, e lê foto.',
  },
  [IMAGE_MODEL]: {
    name: 'GPT Image 2',
    priceNote: '~US$ 0,014 por foto',
    why: 'Refaz o fundo e cria a foto do item com boa qualidade pelo menor preço por imagem.',
  },
  [LISTEN_MODEL]: {
    name: 'GPT-4o Mini Transcribe',
    promptPerM: 1.25,
    completionPerM: 5,
    priceNote: '~US$ 0,003 por minuto de áudio',
    why: 'Ouve o áudio que o cliente manda no WhatsApp para a IA responder; barato e bom em português.',
  },
  [VOICE_MODEL]: {
    name: 'GPT-4o Mini TTS',
    priceNote: '~US$ 0,015 por minuto falado',
    why: 'Fala a resposta da IA em áudio quando o cliente mandou áudio, com voz natural.',
  },
  [IMPORT_MODEL]: {
    name: 'Gemini 3.5 Flash Lite',
    promptPerM: 0.3,
    completionPerM: 2.5,
    why: 'Lê PDF, foto e link do cardápio com precisão; é uma vez por restaurante, então vale pagar mais.',
  },
};
