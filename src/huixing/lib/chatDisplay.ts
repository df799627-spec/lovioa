import { toDisplayText } from './textContent';

function extractHumanMessage(value: unknown): string {
  if (Array.isArray(value)) {
    return value.every((item) => typeof item === 'string')
      ? value.join('\n').trim()
      : '';
  }
  if (!value || typeof value !== 'object') return '';
  const record = value as Record<string, unknown>;
  const message = record.message ?? record.summary ?? record.text;
  return typeof message === 'string' ? message.trim() : '';
}

function isStructuredPayloadPrefix(value: string): boolean {
  const normalized = value
    .replace(/^```(?:json)?\s*/i, '')
    .trimStart();
  if (!normalized.startsWith('{') && !normalized.startsWith('[')) return false;

  // A complete JSON value is handled by the parser below. For an incomplete
  // value, only suppress shapes that look like a protocol/object payload so
  // ordinary prose such as "{note}" is not hidden while it streams.
  if (normalized === '{' || normalized === '[') return true;
  return /^\{\s*["']|^\[\s*(?:\{|["'])/.test(normalized);
}

const SERIALIZED_CONTENT_KEY = /['"](?:type|text|content|reasoning|thinking|tool_use|tool_call|input|name|role|personality|arc)['"]\s*:/g;

function stripSerializedContentFragment(text: string): string {
  const matches = text.match(SERIALIZED_CONTENT_KEY);
  if (!matches || matches.length < 2) return text;
  const firstMarker = text.search(SERIALIZED_CONTENT_KEY);
  if (firstMarker < 0) return text;
  const prefix = text.slice(0, firstMarker).trim();
  if (prefix === '[' || prefix === '[{' || prefix === '{') return text;
  return prefix;
}

function stripStructuredSuffix(text: string): string {
  const separator = text.search(/(?:\s+\|\s*|[：:]\s*)(?=\{|\[)/);
  if (separator >= 0) {
    const suffix = text.slice(separator).replace(/^(?:\s+\|\s*|[：:]\s*)/, '').trim();
    try {
      JSON.parse(suffix);
      return text.slice(0, separator).replace(/[：:]\s*$/, '').trim();
    } catch {
      if (isStructuredPayloadPrefix(suffix)) {
        return text.slice(0, separator).replace(/[：:]\s*$/, '').trim();
      }
      // Keep ordinary prose containing an unmatched brace.
    }
  }
  return text;
}

/**
 * Keep only text intended for ordinary users. Runtime/card protocol payloads
 * may still exist in the persisted model history, but never in chat bubbles.
 */
export function sanitizeChatDisplayText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') {
    const raw = value.trim();
    if (
      (raw.startsWith('{') && raw.endsWith('}'))
      || (raw.startsWith('[') && raw.endsWith(']'))
    ) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        const humanMessage = extractHumanMessage(parsed);
        if (!humanMessage) return '';
        value = humanMessage;
      } catch {
        // Keep malformed JSON-like prose available for the normal sanitizer.
      }
    }
  }
  let text = toDisplayText(value)
    .replace(/\[ERROR:[^\]]+\]\s*/g, '提示：')
    .replace(/\[提示:[^\]]+\]\s*/g, '提示：')
    .trim();
  if (!text) return '';

  if (/^用户已提交需求[，,:：]/.test(text)) {
    return '需求已提交';
  }
  if (/^用户已更新任务状态[，,:：]/.test(text)) {
    return '任务状态已更新，我会继续处理。';
  }

  text = stripStructuredSuffix(text);
  const normalized = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (
    (normalized.startsWith('{') && normalized.endsWith('}'))
    || (normalized.startsWith('[') && normalized.endsWith(']'))
  ) {
    try {
      return extractHumanMessage(JSON.parse(normalized));
    } catch {
      return '';
    }
  }

  return text;
}

const INTERNAL_REASONING_LINE = /内部上下文|internal[_ -]?context|cache[_ -]?hit|命中率|(?:prompt|completion|uncached|cache[_ -]?read)[_\s-]?tokens?|request[_ -]?prefix|prefix[_ -]?hash|provider|模型缓存|原始\s*json|工具参数|工具调用|shell|bash|input\s*\/\s*output/i;

function removeInternalDisplayLines(value: unknown): string {
  const text = sanitizeChatDisplayText(value);
  if (!text) return '';

  return text
    .split(/\r?\n/)
    .filter((line) => !line.trim() || !INTERNAL_REASONING_LINE.test(line))
    .filter((line) => {
      if (!line.trim()) return true;
      const normalized = line
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      if (!normalized) return false;
      if (
        (normalized.startsWith('{') && normalized.endsWith('}'))
        || (normalized.startsWith('[') && normalized.endsWith(']'))
      ) {
        return false;
      }
      return true;
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Assistant surface text is stricter than generic text. Runtime diagnostics
 * belong in logs, never in the conversational surface.
 */
export function sanitizeAssistantDisplayText(value: unknown): string {
  if (typeof value === 'string') {
    const fragment = stripSerializedContentFragment(value);
    if (fragment !== value) {
      return removeInternalDisplayLines(fragment);
    }
  }
  if (typeof value === 'string' && isStructuredPayloadPrefix(value)) {
    const normalized = value.replace(/^```(?:json)?\s*/i, '').trim();
    const projected = toDisplayText(normalized);
    if (projected !== normalized) {
      return removeInternalDisplayLines(projected);
    }
    // Do not expose a partial protocol payload while it is still streaming.
    return '';
  }
  return removeInternalDisplayLines(value);
}

/**
 * Think is user-facing prose, not a second channel for runtime diagnostics.
 * Keep ordinary reasoning readable while dropping lines that accidentally
 * contain transport, cache, token, or command details.
 */
export function sanitizeReasoningDisplayText(value: unknown): string {
  return removeInternalDisplayLines(value);
}

/**
 * Convert transport/provider failures into a small user-facing message.
 * The original error should remain in application logs, not in the chat UI.
 */
export function toUserFacingChatError(value: unknown): string {
  const text = toDisplayText(value).trim();
  if (!text) return '发送消息失败，请稍后重试';

  if (/模型鉴权|模型配置|模型 API Key|model api key/i.test(text)) {
    return '当前模型配置无效，请联系管理员检查模型 API Key';
  }
  if (/登录|未登录|token|令牌|认证|授权|forbidden|unauthorized|401|403/i.test(text)) {
    return '登录状态已失效，请重新登录后继续';
  }
  if (/积分|额度|配额|quota|rate.?limit|余额|insufficient/i.test(text)) {
    return '当前额度不足，请稍后再试';
  }
  if (/超时|timeout|连接中断|网络|network|流式响应提前结束/i.test(text)) {
    return '连接暂时不稳定，请稍后重试';
  }
  if (/traceback|stack trace|exception|internal server|provider|cache[_ -]?hit|request[_ -]?prefix|prefix[_ -]?hash|raw\s*json|原始\s*json|tool[_ -]?(call|result)|工具参数|工具调用/i.test(text)) {
    return '请求处理失败，请稍后重试';
  }

  return sanitizeChatDisplayText(text) || '发送消息失败，请稍后重试';
}
