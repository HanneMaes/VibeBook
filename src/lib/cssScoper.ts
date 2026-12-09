import { compile, serialize, stringify } from 'stylis';

/**
 * Safely scopes user-authored book CSS to `.vibebook-canvas-scope` using Stylis
 * so custom photobook styles never leak into the surrounding studio interface.
 */
export function scopeBookCss(rawCss: string, scopeSelector = '.vibebook-canvas-scope'): string {
  if (!rawCss || !rawCss.trim()) return '';
  try {
    const wrapped = `${scopeSelector} {\n${rawCss}\n}`;
    return serialize(compile(wrapped), stringify);
  } catch {
    return '';
  }
}
