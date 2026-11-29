import type { Personality } from './personalities.js';
import type { Proficiency } from './types.js';

/**
 * Template-based reply generation for the private simulation.
 *
 * This is deliberately NOT a language model call: it is deterministic,
 * offline, and auditable. Each personality selects different phrase
 * categories, verbosity, formality and emoji usage, so participants are
 * visibly distinct. Language packs provide localised phrasing; English also
 * gets personality-specific signature lines and topic flavour.
 */

export interface LanguagePack {
  greeting: string[];
  reaction: string[];
  question: string[];
  filler: string[];
  formalTail: string[];
  casualTail: string[];
  simple: string[];
  bye: string[];
  emoji: string[];
}

const EMOJI = ['✨', '🙂', '🔥', '💡', '🌙', '🎧', '🚀', '🤔'];

export const LANGUAGE_PACKS: Record<string, LanguagePack> = {
  en: {
    greeting: ['hey everyone', 'hello room', 'good to be here'],
    reaction: ['that tracks', 'interesting', 'fair point', 'I hear you'],
    question: ['what do you think?', 'how did that go?', 'anyone else seeing this?'],
    filler: ['and honestly', 'for what it is worth', 'if I am being honest'],
    formalTail: ['that is my read on it.', 'I am happy to be corrected.', 'those are the constraints as I see them.'],
    casualTail: ['anyway, that is my two cents.', 'but what do I know.', 'still thinking about it.'],
    simple: ['yes.', 'I agree.', 'that is interesting.'],
    bye: ['talk soon', 'see you around'],
    emoji: EMOJI,
  },
  es: {
    greeting: ['hola a todos', 'buenas', 'qué gusto estar aquí'],
    reaction: ['tiene sentido', 'qué interesante', 'buen punto', 'te escucho'],
    question: ['¿qué opinan?', '¿cómo les fue?', '¿alguien más lo vio?'],
    filler: ['la verdad', 'si soy sincero', 'y bueno'],
    formalTail: ['esa es mi lectura.', 'con gusto me corrigen.', 'así veo los límites.'],
    casualTail: ['en fin, es mi opinión.', 'pero yo qué sé.', 'lo sigo pensando.'],
    simple: ['sí.', 'estoy de acuerdo.', 'qué interesante.'],
    bye: ['hasta pronto', 'nos vemos'],
    emoji: EMOJI,
  },
  fr: {
    greeting: ['bonjour à tous', 'salut', 'content d’être là'],
    reaction: ['ça se tient', 'intéressant', 'bien vu', 'je t’écoute'],
    question: ['vous en pensez quoi ?', 'ça s’est passé comment ?', 'quelqu’un d’autre a vu ça ?'],
    filler: ['honnêtement', 'pour être franc', 'et puis'],
    formalTail: ['c’est mon analyse.', 'je veux bien être corrigé.', 'voilà les contraintes.'],
    casualTail: ['enfin, c’est mon avis.', 'mais qu’est-ce que j’en sais.', 'j’y repense.'],
    simple: ['oui.', 'je suis d’accord.', 'c’est intéressant.'],
    bye: ['à bientôt', 'à la prochaine'],
    emoji: EMOJI,
  },
  de: {
    greeting: ['hallo zusammen', 'guten Tag', 'schön, hier zu sein'],
    reaction: ['das ergibt Sinn', 'interessant', 'guter Punkt', 'ich höre zu'],
    question: ['was denkt ihr?', 'wie lief es?', 'sieht das noch jemand so?'],
    filler: ['ehrlich gesagt', 'meiner Meinung nach', 'und überhaupt'],
    formalTail: ['das ist meine Einschätzung.', 'ich lasse mich gern korrigieren.', 'das sind die Randbedingungen.'],
    casualTail: ['naja, meine Meinung.', 'aber was weiß ich schon.', 'ich denke noch darüber nach.'],
    simple: ['ja.', 'ich stimme zu.', 'interessant.'],
    bye: ['bis bald', 'bis später'],
    emoji: EMOJI,
  },
  pt: {
    greeting: ['olá a todos', 'boa noite', 'bom estar aqui'],
    reaction: ['faz sentido', 'interessante', 'boa observação', 'estou ouvindo'],
    question: ['o que acham?', 'como foi?', 'mais alguém viu isso?'],
    filler: ['sinceramente', 'para ser honesto', 'e enfim'],
    formalTail: ['essa é a minha leitura.', 'aceito correções.', 'esses são os limites.'],
    casualTail: ['enfim, é a minha opinião.', 'mas sei lá eu.', 'continuo pensando.'],
    simple: ['sim.', 'concordo.', 'que interessante.'],
    bye: ['até logo', 'a gente se vê'],
    emoji: EMOJI,
  },
  hi: {
    greeting: ['नमस्ते सभी को', 'हैलो', 'यहाँ आकर अच्छा लगा'],
    reaction: ['यह सही है', 'दिलचस्प', 'अच्छी बात', 'मैं सुन रहा हूँ'],
    question: ['आप क्या सोचते हैं?', 'कैसा रहा?', 'किसी और ने देखा?'],
    filler: ['सच कहूँ तो', 'मेरी राय में', 'और'],
    formalTail: ['यही मेरा निष्कर्ष है।', 'मुझे सुधारने में खुशी होगी।', 'ये ही सीमाएँ हैं।'],
    casualTail: ['खैर, मेरी राय।', 'पर मैं क्या जानूँ।', 'अभी भी सोच रहा हूँ।'],
    simple: ['हाँ।', 'मैं सहमत हूँ।', 'दिलचस्प है।'],
    bye: ['फिर मिलेंगे', 'अलविदा'],
    emoji: EMOJI,
  },
  zh: {
    greeting: ['大家好', '你好', '很高兴在这里'],
    reaction: ['有道理', '有意思', '说得对', '我在听'],
    question: ['你们觉得呢？', '进展怎么样？', '还有人看到吗？'],
    filler: ['说实话', '在我看来', '而且'],
    formalTail: ['这是我的判断。', '欢迎指正。', '条件就是这样。'],
    casualTail: ['总之，这是我的看法。', '不过我也不太懂。', '我还在想。'],
    simple: ['是的。', '我同意。', '很有意思。'],
    bye: ['回头聊', '下次见'],
    emoji: EMOJI,
  },
};

export function getLanguagePack(language: string): LanguagePack {
  return LANGUAGE_PACKS[language] ?? LANGUAGE_PACKS.en!;
}

/** Deterministic PRNG so simulated behaviour is reproducible in tests. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length) % items.length]!;
}

function join(parts: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed === '' || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out.join(' ');
}

export interface ReplyRequest {
  personality: Personality;
  language: string;
  proficiency: Proficiency;
  incoming?: { authorLabel: string; content: string } | null;
  rng: () => number;
}

export class PersonalityEngine {
  /** A short opener used the first time a session joins the room. */
  greeting(req: Omit<ReplyRequest, 'incoming'>): string {
    const pack = getLanguagePack(req.language);
    const b = req.personality.behavior;
    const parts = [pick(req.rng, pack.greeting)];
    if (b.verbosity !== 'terse') parts.push(pick(req.rng, pack.filler));
    if (b.emoji) parts.push(pick(req.rng, pack.emoji));
    return join(parts);
  }

  reply(req: ReplyRequest): string {
    const { personality, language, proficiency, rng } = req;
    const pack = getLanguagePack(language);
    const b = personality.behavior;

    const personalityLevel = personality.languages[language] ?? 0;
    const basic = proficiency === 'basic' || personalityLevel < 0.35;

    if (basic) {
      const parts = [pick(rng, pack.simple)];
      if (req.incoming && rng() < 0.5) parts.push(pick(rng, pack.reaction));
      if (b.emoji) parts.push(pick(rng, pack.emoji));
      return join(parts);
    }

    const parts: string[] = [];
    if (req.incoming && rng() < 0.85) parts.push(pick(rng, pack.reaction));

    if (b.verbosity !== 'terse' || rng() < 0.4) {
      if (language === 'en') {
        if (rng() < 0.55) parts.push(pick(rng, personality.signature));
        if (rng() < 0.6) {
          const topic = pick(rng, b.topics);
          const lead = pick(rng, ['speaking of', 'on the topic of', 'when it comes to']);
          parts.push(`${lead} ${topic}`);
        }
      } else {
        parts.push(pick(rng, pack.filler));
      }
    }

    if (rng() < 0.5) parts.push(pick(rng, pack.question));
    parts.push(pick(rng, b.formality === 'formal' ? pack.formalTail : pack.casualTail));
    if (b.emoji) parts.push(pick(rng, pack.emoji));

    return join(parts);
  }

  /** Probability gate used by the session loop before generating a reply. */
  shouldSpeak(personality: Personality, rng: () => number): boolean {
    return rng() < personality.behavior.initiative;
  }
}