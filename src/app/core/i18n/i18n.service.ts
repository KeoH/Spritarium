import { inject, Injectable, Pipe, PipeTransform, signal } from '@angular/core';
import { EN_TRANSLATIONS } from './translations.en';
import { ES_TRANSLATIONS } from './translations.es';

export type AppLanguage = 'en' | 'es';

export const LANGUAGE_STORAGE_KEY = 'spritarium.language';

const DICTIONARIES: Record<AppLanguage, Record<string, string>> = {
  en: EN_TRANSLATIONS,
  es: ES_TRANSLATIONS,
};

function loadInitialLanguage(): AppLanguage {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (saved === 'en' || saved === 'es') {
        return saved;
      }
    }
  } catch {
    // Ignore storage access errors in restricted/SSR environments
  }
  return 'en';
}

function applyDocumentLang(lang: AppLanguage): void {
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = lang;
    }
  } catch {
    // Ignore DOM access errors in headless/SSR environments
  }
}

@Injectable({ providedIn: 'root' })
export class I18nService {
  readonly language = signal<AppLanguage>(loadInitialLanguage());

  constructor() {
    applyDocumentLang(this.language());
  }

  setLanguage(lang: AppLanguage): void {
    this.language.set(lang);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
      }
    } catch {
      // Ignore storage persistence errors
    }
    applyDocumentLang(lang);
  }

  t(key: string, params?: Record<string, string | number>): string {
    const lang = this.language();
    const activeDict = DICTIONARIES[lang] ?? EN_TRANSLATIONS;
    let text = activeDict[key] ?? EN_TRANSLATIONS[key] ?? key;

    if (params) {
      text = text.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token: string) => {
        if (Object.prototype.hasOwnProperty.call(params, token)) {
          return String(params[token]);
        }
        return match;
      });
    }

    return text;
  }
}

@Pipe({
  name: 't',
  standalone: true,
  pure: false,
})
export class TPipe implements PipeTransform {
  private readonly i18n = inject(I18nService);

  transform(key: string, params?: Record<string, string | number>): string {
    return this.i18n.t(key, params);
  }
}
