const TEXT_KEYS = [
  'title',
  'name',
  'label',
  'question',
  'summary',
  'description',
  'text',
  'prompt',
  'content',
  'message',
  'script',
  'body',
  'caption',
  'result',
  'response',
  'answer',
  'output_preview',
  'final_response',
  'value',
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function decodeLooseString(raw: string): string {
  let result = '';
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (char !== '\\' || index + 1 >= raw.length) {
      result += char;
      continue;
    }
    const next = raw[++index];
    switch (next) {
      case 'n': result += '\n'; break;
      case 'r': result += '\r'; break;
      case 't': result += '\t'; break;
      case 'b': result += '\b'; break;
      case 'f': result += '\f'; break;
      case 'v': result += '\v'; break;
      case 'u': {
        const hex = raw.slice(index + 1, index + 5);
        if (/^[0-9a-f]{4}$/i.test(hex)) {
          result += String.fromCharCode(Number.parseInt(hex, 16));
          index += 4;
        } else {
          result += next;
        }
        break;
      }
      case 'x': {
        const hex = raw.slice(index + 1, index + 3);
        if (/^[0-9a-f]{2}$/i.test(hex)) {
          result += String.fromCharCode(Number.parseInt(hex, 16));
          index += 2;
        } else {
          result += next;
        }
        break;
      }
      default:
        result += next;
        break;
    }
  }
  return result;
}

class LooseStructuredParser {
  private index = 0;
  private readonly source: string;

  constructor(source: string) {
    this.source = source;
  }

  parse(): unknown {
    const value = this.parseValue(0);
    this.skipWhitespace();
    return this.index === this.source.length ? value : undefined;
  }

  private skipWhitespace() {
    while (/\s/.test(this.source[this.index] || '')) this.index += 1;
  }

  private parseValue(depth: number): unknown {
    if (depth > 80) return undefined;
    this.skipWhitespace();
    const char = this.source[this.index];
    if (char === '[') return this.parseArray(depth + 1);
    if (char === '{') return this.parseObject(depth + 1);
    if (char === '"' || char === "'") return this.parseString(char);

    const start = this.index;
    while (this.index < this.source.length && !/[\s,[\]{}:]/.test(this.source[this.index])) {
      this.index += 1;
    }
    const token = this.source.slice(start, this.index);
    if (token === 'True' || token === 'true') return true;
    if (token === 'False' || token === 'false') return false;
    if (token === 'None' || token === 'null') return null;
    if (/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) return Number(token);
    return token || undefined;
  }

  private parseString(quote: '"' | "'"): string | undefined {
    this.index += 1;
    let raw = '';
    while (this.index < this.source.length) {
      const char = this.source[this.index++];
      if (char === quote) return decodeLooseString(raw);
      if (char === '\\' && this.index < this.source.length) {
        raw += char + this.source[this.index++];
      } else {
        raw += char;
      }
    }
    return undefined;
  }

  private parseArray(depth: number): unknown[] | undefined {
    this.index += 1;
    const result: unknown[] = [];
    this.skipWhitespace();
    if (this.source[this.index] === ']') {
      this.index += 1;
      return result;
    }
    while (this.index < this.source.length) {
      const value = this.parseValue(depth);
      if (value === undefined) return undefined;
      result.push(value);
      this.skipWhitespace();
      if (this.source[this.index] === ']') {
        this.index += 1;
        return result;
      }
      if (this.source[this.index] !== ',') return undefined;
      this.index += 1;
      this.skipWhitespace();
      if (this.source[this.index] === ']') {
        this.index += 1;
        return result;
      }
    }
    return undefined;
  }

  private parseObject(depth: number): Record<string, unknown> | undefined {
    this.index += 1;
    const result: Record<string, unknown> = {};
    this.skipWhitespace();
    if (this.source[this.index] === '}') {
      this.index += 1;
      return result;
    }
    while (this.index < this.source.length) {
      const key = this.parseValue(depth);
      if (typeof key !== 'string') return undefined;
      this.skipWhitespace();
      if (this.source[this.index] !== ':') return undefined;
      this.index += 1;
      const value = this.parseValue(depth);
      if (value === undefined) return undefined;
      result[key] = value;
      this.skipWhitespace();
      if (this.source[this.index] === '}') {
        this.index += 1;
        return result;
      }
      if (this.source[this.index] !== ',') return undefined;
      this.index += 1;
      this.skipWhitespace();
      if (this.source[this.index] === '}') {
        this.index += 1;
        return result;
      }
    }
    return undefined;
  }
}

function tryParseJsonLikeString(value: string): unknown {
  const trimmed = value.trim();
  if (!trimmed) return value;
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}'))
    || (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        const parsed = new LooseStructuredParser(trimmed).parse();
        return parsed === undefined ? value : parsed;
      }
    }
  }
  return value;
}

function extractTextFromObject(value: Record<string, unknown>, seen: WeakSet<object>): string {
  const blockType = typeof value.type === 'string' ? value.type.toLowerCase() : '';
  if (['tool_use', 'tool-call', 'tool_call', 'tool_result', 'tool-result'].includes(blockType)) {
    return '';
  }
  if (blockType === 'reasoning' || blockType === 'thinking' || blockType === 'text') {
    return toDisplayText(value.text ?? value.content, seen);
  }

  for (const key of TEXT_KEYS) {
    const candidate = value[key];
    const text = toDisplayText(candidate, seen);
    if (text) return text;
  }

  const orderedKeys = Object.keys(value).filter((key) => !key.startsWith('_'));
  for (const key of orderedKeys) {
    const text = toDisplayText(value[key], seen);
    if (text) return text;
  }

  return '';
}

function formatArrayItem(item: unknown, seen: WeakSet<object>): string {
  if (typeof item === 'string') return item;
  if (typeof item === 'number' || typeof item === 'boolean' || typeof item === 'bigint') {
    return String(item);
  }
  if (isPlainObject(item)) {
    return extractTextFromObject(item, seen);
  }
  return '';
}

export function toDisplayText(value: unknown, seen = new WeakSet<object>()): string {
  if (typeof value === 'string') {
    const parsed = tryParseJsonLikeString(value);
    if (parsed !== value) {
      return toDisplayText(parsed, seen);
    }
    return value;
  }
  if (value == null) return '';
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => formatArrayItem(item, seen))
      .filter(Boolean)
      .join('\n');
  }
  if (typeof value === 'object') {
    if (seen.has(value)) return '';
    seen.add(value);
    return extractTextFromObject(value as Record<string, unknown>, seen);
  }
  return '';
}

export function toDisplayTextOrFallback(value: unknown, fallback = ''): string {
  const text = toDisplayText(value);
  return text.trim() || fallback;
}
