import { describe, expect, it } from 'vitest';
import { HERO_FRAMES, WORK_FRAMES, frameSrc } from './hero-frames';

describe('hero-frames', () => {
  it('кадры героя без пустых slug и подписей', () => {
    expect(HERO_FRAMES.length).toBeGreaterThan(0);
    for (const frame of HERO_FRAMES) {
      expect(frame.slug.length).toBeGreaterThan(0);
      expect(frame.caption.length).toBeGreaterThan(0);
    }
  });

  it('slug кадров героя уникальны: повторы наложились бы друг на друга в 3D-кольце', () => {
    const slugs = HERO_FRAMES.map((frame) => frame.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('slug кадров галереи уникальны', () => {
    const slugs = WORK_FRAMES.map((frame) => frame.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('frameSrc собирает путь к статике из public/works', () => {
    // База пустая (в тестах NEXT_PUBLIC_BASE_PATH не задан) — путь от корня сайта.
    expect(frameSrc('m-fade')).toBe('/works/m-fade.webp');
  });

  it('каждая категория кадра — из известного набора', () => {
    const allowed = new Set(['Мужские', 'Женские', 'Детские']);
    for (const frame of [...HERO_FRAMES, ...WORK_FRAMES]) {
      expect(allowed.has(frame.category)).toBe(true);
    }
  });
});
