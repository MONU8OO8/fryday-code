/**
 * Checks an agent's structured answer against its role's JSON schema (the same schemas Claude
 * Code is given with --json-schema). Only the keywords FryDay's schemas use: type, properties,
 * required, additionalProperties, items, enum, min/maxItems, min/maxLength, minimum, maximum,
 * anyOf. Anything else is ignored. Returns the problems, each with where it is; empty when valid.
 */

export type JsonSchema = Record<string, unknown>;

const typeOf = (v: unknown): string =>
  v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v;

const fits = (actual: string, wanted: string) => actual === wanted || (wanted === 'number' && actual === 'integer');

export function schemaProblems(value: unknown, schema: JsonSchema, at = '$', out: string[] = []): string[] {
  if (out.length >= 20) return out;
  if (Array.isArray(schema['anyOf'])) {
    const options = schema['anyOf'] as JsonSchema[];
    if (!options.some((s) => schemaProblems(value, s, at).length === 0)) out.push(`${at}: matches none of the allowed shapes`);
    return out;
  }
  const type = schema['type'];
  const actual = typeOf(value);
  if (type !== undefined) {
    const wanted = Array.isArray(type) ? (type as string[]) : [type as string];
    if (!wanted.some((w) => fits(actual, w))) { out.push(`${at}: should be ${wanted.join(' or ')}, is ${actual}`); return out; }
  }
  if (Array.isArray(schema['enum']) && !(schema['enum'] as unknown[]).some((e) => e === value)) {
    out.push(`${at}: should be one of ${(schema['enum'] as unknown[]).map((e) => JSON.stringify(e)).join(', ')}`);
  }
  if (actual === 'string') {
    const s = value as string;
    if (typeof schema['minLength'] === 'number' && s.length < schema['minLength']) out.push(`${at}: too short`);
    if (typeof schema['maxLength'] === 'number' && s.length > schema['maxLength']) out.push(`${at}: longer than ${schema['maxLength']} characters`);
  }
  if (actual === 'number' || actual === 'integer') {
    const n = value as number;
    if (typeof schema['minimum'] === 'number' && n < schema['minimum']) out.push(`${at}: less than ${schema['minimum']}`);
    if (typeof schema['maximum'] === 'number' && n > schema['maximum']) out.push(`${at}: more than ${schema['maximum']}`);
  }
  if (actual === 'array') {
    const a = value as unknown[];
    if (typeof schema['minItems'] === 'number' && a.length < schema['minItems']) out.push(`${at}: needs at least ${schema['minItems']} items`);
    if (typeof schema['maxItems'] === 'number' && a.length > schema['maxItems']) out.push(`${at}: at most ${schema['maxItems']} items`);
    const items = schema['items'];
    if (items && typeof items === 'object') a.forEach((v, i) => schemaProblems(v, items as JsonSchema, `${at}[${i}]`, out));
  }
  if (actual === 'object') {
    const o = value as Record<string, unknown>;
    const props = (schema['properties'] ?? {}) as Record<string, JsonSchema>;
    for (const k of (schema['required'] ?? []) as string[]) if (!(k in o)) out.push(`${at}.${k}: missing`);
    for (const [k, v] of Object.entries(o)) {
      if (props[k]) schemaProblems(v, props[k]!, `${at}.${k}`, out);
      else if (schema['additionalProperties'] === false) out.push(`${at}.${k}: not allowed`);
      else if (schema['additionalProperties'] && typeof schema['additionalProperties'] === 'object') schemaProblems(v, schema['additionalProperties'] as JsonSchema, `${at}.${k}`, out);
    }
  }
  return out;
}
