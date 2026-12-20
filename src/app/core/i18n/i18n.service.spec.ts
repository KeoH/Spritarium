// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { I18nService, LANGUAGE_STORAGE_KEY } from './i18n.service';
import { EN_TRANSLATIONS } from './translations.en';
import { ES_TRANSLATIONS } from './translations.es';

function extractPlaceholders(value: string): string[] {
  const matches = value.match(/\{([a-zA-Z0-9_]+)\}/g) ?? [];
  return Array.from(new Set(matches)).sort();
}

describe('I18nService & translation dictionaries', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = '';
  });

  it('defaults to English ("en") when localStorage is empty or invalid', () => {
    const svc = new I18nService();
    expect(svc.language()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(svc.t('menu.file')).toBe('File');

    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'fr');
    const svcInvalid = new I18nService();
    expect(svcInvalid.language()).toBe('en');
  });

  it('loads persisted Spanish ("es") language from localStorage on startup', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'es');
    const svc = new I18nService();
    expect(svc.language()).toBe('es');
    expect(document.documentElement.lang).toBe('es');
    expect(svc.t('menu.file')).toBe('Archivo');
  });

  it('switches language reactively, persists to localStorage, and updates document lang', () => {
    const svc = new I18nService();
    expect(svc.t('settings.title')).toBe('Settings');

    svc.setLanguage('es');
    expect(svc.language()).toBe('es');
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('es');
    expect(document.documentElement.lang).toBe('es');
    expect(svc.t('settings.title')).toBe('Ajustes');

    svc.setLanguage('en');
    expect(svc.language()).toBe('en');
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(svc.t('settings.title')).toBe('Settings');
  });

  it('interpolates {param} tokens for string and number values', () => {
    const svc = new I18nService();
    expect(svc.t('canvas.pixelCoords', { x: 12, y: 7 })).toBe('X: 12, Y: 7');
    expect(
      svc.t('modals.recoveryBanner', { name: 'Hero', width: 32, height: 32 })
    ).toBe('Unsaved autosave found for "Hero" (32x32).');

    svc.setLanguage('es');
    expect(
      svc.t('modals.recoveryBanner', { name: 'Hero', width: 32, height: 32 })
    ).toBe('Se encontró un autoguardado sin guardar de "Hero" (32x32).');

    // Unprovided tokens stay intact
    expect(svc.t('timeline.frameCount', { current: 2 })).toBe('Frame 2 / {total}');
  });

  it('falls back to English or the key itself when missing', () => {
    const svc = new I18nService();
    expect(svc.t('nonexistent.key.example')).toBe('nonexistent.key.example');

    svc.setLanguage('es');
    expect(svc.t('nonexistent.key.example')).toBe('nonexistent.key.example');
  });

  it('maintains strict 1:1 key parity, non-empty values, and matching placeholders between EN and ES', () => {
    const enKeys = Object.keys(EN_TRANSLATIONS).sort();
    const esKeys = Object.keys(ES_TRANSLATIONS).sort();

    expect(enKeys.length).toBeGreaterThan(150);
    expect(esKeys).toEqual(enKeys);

    for (const key of enKeys) {
      const enVal = EN_TRANSLATIONS[key];
      const esVal = ES_TRANSLATIONS[key];
      expect(enVal.trim().length, `EN key "${key}" should be non-empty`).toBeGreaterThan(0);
      expect(esVal.trim().length, `ES key "${key}" should be non-empty`).toBeGreaterThan(0);
      expect(
        extractPlaceholders(esVal),
        `Placeholders mismatch for key "${key}"`
      ).toEqual(extractPlaceholders(enVal));
    }
  });
});
