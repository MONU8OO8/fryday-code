/**
 * Text as the words it is searched by. Code says `applyDiscount`, `apply_discount` and
 * `HTTPClient`; a person says "apply discount" and "http client". Both the index and the query go
 * through here, so each name is kept whole and also in its parts.
 */

/** The parts of one name: "parseHTTPHeaders2" → parse, HTTP, Headers2. */
export function partsOf(name: string): string[] {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[_\s]+/).filter(Boolean);
}

/** Every word of a text, with the parts of compound names after each name. */
export function wordsOf(text: string): string {
  const out: string[] = [];
  for (const raw of text.match(/[\p{L}_][\p{L}\p{N}_]*/gu) ?? []) {
    const whole = raw.replace(/_/g, '');
    if (whole) out.push(whole);
    const parts = partsOf(raw);
    if (parts.length > 1) out.push(...parts);
  }
  return out.join(' ');
}
