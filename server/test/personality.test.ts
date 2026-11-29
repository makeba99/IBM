import { describe, expect, it } from 'vitest';
import { PersonalityEngine, hashSeed, mulberry32 } from '../src/personality-engine.js';
import { PERSONALITIES, getPersonality } from '../src/personalities.js';

describe('PersonalityEngine', () => {
  it('produces different voices for different personalities', () => {
    const engine = new PersonalityEngine();
    const outputs = PERSONALITIES.map((personality) =>
      engine.reply({
        personality,
        language: 'en',
        proficiency: 'fluent',
        incoming: { authorLabel: 'Room Guest', content: 'what do you think?' },
        rng: mulberry32(hashSeed('same-seed')),
      }),
    );

    expect(new Set(outputs).size).toBeGreaterThan(3);
    for (const output of outputs) expect(output.length).toBeGreaterThan(0);
  });

  it('is deterministic for a given account seed', () => {
    const engine = new PersonalityEngine();
    const run = () =>
      engine.reply({
        personality: getPersonality('nova'),
        language: 'en',
        proficiency: 'fluent',
        rng: mulberry32(hashSeed('acc_123')),
      });
    expect(run()).toBe(run());
  });

  it('adapts to language and proficiency', () => {
    const engine = new PersonalityEngine();
    const spanish = Array.from({ length: 40 }, (_, seed) =>
      engine.reply({
        personality: getPersonality('echo'),
        language: 'es',
        proficiency: 'fluent',
        rng: mulberry32(seed),
      }),
    );
    expect(spanish.some((line) => /[áéíóúñ¿¡]/i.test(line))).toBe(true);
    expect(spanish.every((line) => line.length > 0)).toBe(true);

    const basic = engine.reply({
      personality: getPersonality('atlas'),
      language: 'en',
      proficiency: 'basic',
      rng: mulberry32(11),
    });
    expect(basic.split(' ').length).toBeLessThanOrEqual(4);
  });

  it('respects the initiative gate', () => {
    const engine = new PersonalityEngine();
    const personality = getPersonality('atlas');
    expect(engine.shouldSpeak(personality, () => 0)).toBe(true);
    expect(engine.shouldSpeak(personality, () => 0.999)).toBe(false);
  });

  it('exposes independent behaviour per personality', () => {
    const byId = new Map(PERSONALITIES.map((p) => [p.id, p]));
    expect(byId.get('nova')!.behavior.emoji).toBe(true);
    expect(byId.get('atlas')!.behavior.emoji).toBe(false);
    expect(byId.get('atlas')!.behavior.formality).toBe('formal');
    expect(byId.get('byte')!.behavior.maxMessagesPerMinute).toBeGreaterThan(
      byId.get('sage')!.behavior.maxMessagesPerMinute,
    );
  });
});