import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OfficeParser } from 'officeparser';
import { isStorageConfigured, uploadBuffer } from './cloudStorage.js';

const UPLOADS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads');
const MAX_AGENT_TEXT_LENGTH = 200000;

const PLAIN_TEXT_EXTENSIONS = new Set([
  '.txt', '.json', '.tsv', '.js', '.jsx', '.ts', '.tsx', '.css', '.scss',
  '.yaml', '.yml', '.py', '.java', '.go', '.rs', '.sql', '.log', '.env',
  '.sh', '.xml', '.ini', '.toml',
]);

const OFFICE_PARSE_TYPES = new Map([
  ['.docx', 'docx'],
  ['.xlsx', 'xlsx'],
  ['.pptx', 'pptx'],
  ['.odt', 'odt'],
  ['.ods', 'ods'],
  ['.odp', 'odp'],
  ['.odg', 'odg'],
  ['.pdf', 'pdf'],
  ['.rtf', 'rtf'],
  ['.md', 'md'],
  ['.markdown', 'md'],
  ['.html', 'html'],
  ['.htm', 'html'],
  ['.csv', 'csv'],
  ['.epub', 'epub'],
  ['.tex', 'tex'],
]);

const GENERATED_OFFICE_TYPES = new Map([
  ['.docx', ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']],
  ['.xlsx', ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']],
  ['.pptx', ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation']],
  ['.odt', ['odt', 'application/vnd.oasis.opendocument.text']],
  ['.ods', ['ods', 'application/vnd.oasis.opendocument.spreadsheet']],
  ['.odp', ['odp', 'application/vnd.oasis.opendocument.presentation']],
  ['.rtf', ['rtf', 'application/rtf']],
  ['.pdf', ['pdf', 'application/pdf']],
  ['.epub', ['epub', 'application/epub+zip']],
]);
const UNSUPPORTED_BINARY_EXTENSIONS = new Set([
  '.doc', '.xls', '.ppt', '.odg', '.zip', '.png', '.jpg', '.jpeg', '.gif', '.webp',
  '.mp3', '.wav', '.mp4', '.mov', '.avi', '.mkv',
]);
const TEXT_MIME_TYPES = new Set([
  'application/json',
  'application/javascript',
  'application/xml',
  'application/x-yaml',
]);
const EXTENSION_MIME_TYPES = new Map([
  ['.txt', 'text/plain'],
  ['.md', 'text/markdown'],
  ['.markdown', 'text/markdown'],
  ['.csv', 'text/csv'],
  ['.tsv', 'text/tab-separated-values'],
  ['.html', 'text/html'],
  ['.htm', 'text/html'],
  ['.css', 'text/css'],
  ['.scss', 'text/x-scss'],
  ['.xml', 'application/xml'],
  ['.json', 'application/json'],
  ['.js', 'application/javascript'],
  ['.jsx', 'text/javascript'],
  ['.ts', 'text/typescript'],
  ['.tsx', 'text/typescript'],
  ['.yaml', 'application/x-yaml'],
  ['.yml', 'application/x-yaml'],
  ['.tex', 'text/x-tex'],
]);

function getExtension(filename) {
  return path.extname(String(filename || '')).toLowerCase();
}

function normalizeWorkspaceSegment(value) {
  const normalized = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 96);
  return normalized || 'default';
}

function normalizeWorkspaceRelativePath(value) {
  const raw = String(value || '').trim().replace(/\\/g, '/');
  if (!raw) throw new Error('文件路径不能为空。');
  if (raw.startsWith('/') || /^[a-zA-Z]:\//.test(raw)) {
    throw new Error('文件路径必须位于当前工作区内，不能使用绝对路径。');
  }
  const normalized = path.posix.normalize(raw);
  if (
    normalized === '.'
    || normalized === '..'
    || normalized.startsWith('../')
    || normalized.includes('/../')
  ) {
    throw new Error('文件路径不能离开当前工作区。');
  }
  return normalized;
}

function decodeUtf8(buffer) {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder('utf-16le', { fatal: true }).decode(buffer.subarray(2));
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder('utf-16be', { fatal: true }).decode(buffer.subarray(2));
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
}

function finalizeReadableText(value) {
  const text = String(value ?? '');
  const partial = text.length > MAX_AGENT_TEXT_LENGTH;
  let textContent = text.slice(0, MAX_AGENT_TEXT_LENGTH);
  if (/[\uD800-\uDBFF]$/.test(textContent)) textContent = textContent.slice(0, -1);
  return {
    textContent,
    readStatus: partial ? 'partial' : 'readable',
    readError: partial ? `文件内容超过 ${MAX_AGENT_TEXT_LENGTH} 个字符，只向 Agent 提供了前 ${MAX_AGENT_TEXT_LENGTH} 个字符。` : '',
  };
}

async function extractOfficeText(buffer, fileType) {
  const document = await OfficeParser.parseOffice(buffer, { fileType });
  const result = await document.to('text', {
    includeImages: false,
    textConfig: { preserveLayout: false, renderNotes: true },
  });
  return String(result?.value ?? '');
}

function unsupportedFileMessage(extension) {
  const label = extension || '无扩展名';
  return `暂不支持读取 ${label} 文件内容。可读取常见文本、PDF、DOCX、XLSX、PPTX、ODF、RTF、Markdown、HTML、CSV、EPUB 和 TeX 文件。`;
}

function isPlainTextFile(extension, mimeType) {
  return PLAIN_TEXT_EXTENSIONS.has(extension)
    || mimeType.startsWith('text/')
    || TEXT_MIME_TYPES.has(mimeType);
}

export async function inspectAgentUpload(file) {
  const mimeType = String(file?.mimetype || 'application/octet-stream').toLowerCase();
  const extension = getExtension(file?.originalname || file?.filename || file?.path);
  const metadata = {
    readable: false,
    readStatus: 'unreadable',
    readError: '',
    textContent: '',
  };

  if (mimeType.startsWith('image/') || mimeType.startsWith('video/')) {
    return {
      ...metadata,
      readStatus: 'media_only',
      readError: '文件已保留为素材；当前文本 Agent 不能直接识别图片或视频画面。',
    };
  }

  let buffer;
  try {
    buffer = file?.buffer || (file?.path ? await readFile(file.path) : null);
  } catch (error) {
    return {
      ...metadata,
      readError: `无法读取上传文件：${String(error?.message || error).slice(0, 240)}`,
    };
  }
  if (!buffer) {
    return { ...metadata, readError: '上传文件没有可读取的数据。' };
  }

  try {
    let text;
    if (isPlainTextFile(extension, mimeType)) {
      text = decodeUtf8(buffer);
    } else {
      const fileType = OFFICE_PARSE_TYPES.get(extension);
      if (!fileType) return { ...metadata, readError: unsupportedFileMessage(extension) };
      text = await extractOfficeText(buffer, fileType);
    }

    if (!text.trim() && extension === '.pdf') {
      return {
        ...metadata,
        readError: 'PDF 中没有提取到文字；它可能是扫描件，当前没有可用的 OCR 识别结果。',
      };
    }
    if (!text.trim() && !isPlainTextFile(extension, mimeType)) {
      return { ...metadata, readError: '文件中没有提取到可读取的文字内容。' };
    }
    return { ...finalizeReadableText(text), readable: true };
  } catch (error) {
    return {
      ...metadata,
      readError: `文件解析失败：${String(error?.message || error).slice(0, 240)}`,
    };
  }
}

export async function writeAgentFile({
  filename,
  mimeType,
  content,
  sourceFileId = '',
  version = 1,
  workspaceId = '',
  workspaceRoot = '',
}) {
  const relativePath = normalizeWorkspaceRelativePath(filename);
  const safeName = path.posix.basename(relativePath).trim();
  const extension = getExtension(safeName);
  if (!safeName || safeName === '.' || safeName === '..') {
    throw new Error('写入文件需要有效的文件名。');
  }

  let buffer = Buffer.from(String(content ?? ''), 'utf8');
  const requestedMimeType = String(mimeType || '').trim();
  let outputMimeType = requestedMimeType && requestedMimeType !== 'application/octet-stream'
    ? requestedMimeType
    : EXTENSION_MIME_TYPES.get(extension) || requestedMimeType || 'text/plain';
  const officeType = GENERATED_OFFICE_TYPES.get(extension);
  if (officeType) {
    const markdown = await OfficeParser.parseOffice(buffer, { fileType: 'md' });
    const generated = await markdown.to(officeType[0]);
    if (typeof generated?.value === 'string') {
      buffer = Buffer.from(generated.value, 'utf8');
    } else if (generated?.value instanceof Uint8Array) {
      buffer = Buffer.from(generated.value);
    } else {
      throw new Error(`无法生成 ${extension} 文件：文档转换器没有返回有效文件数据。`);
    }
    outputMimeType = officeType[1];
  } else if (
    UNSUPPORTED_BINARY_EXTENSIONS.has(extension)
    || outputMimeType.startsWith('image/')
    || outputMimeType.startsWith('video/')
    || outputMimeType === 'application/pdf'
    || outputMimeType.includes('officedocument')
    || outputMimeType.includes('opendocument')
  ) {
    throw new Error(`暂不支持生成 ${extension || outputMimeType} 格式，未创建文件。`);
  }

  const id = `agent-file-${randomUUID()}`;
  const storageName = `${id}${extension}`;
  const workspaceSegment = normalizeWorkspaceSegment(workspaceId);
  const url = isStorageConfigured()
    ? await uploadBuffer(
      buffer,
      `uploads/agent-files/${workspaceSegment}/${storageName}`,
      outputMimeType,
    )
    : await writeLocalAgentFile(buffer, storageName, workspaceSegment);
  const text = finalizeReadableText(String(content ?? ''));

  return {
    id,
    sourceFileId: String(sourceFileId || ''),
    version: Math.max(1, Number(version) || 1),
    operation: sourceFileId ? 'updated' : 'created',
    filename: safeName,
    name: safeName,
    title: safeName,
    path: relativePath,
    relativePath,
    directory: path.posix.dirname(relativePath) === '.' ? '' : path.posix.dirname(relativePath),
    workspaceId: String(workspaceId || '').trim() || 'default',
    workspaceRoot: String(workspaceRoot || '').trim() || `workspace/${workspaceSegment}`,
    mimeType: outputMimeType,
    size: buffer.length,
    url,
    src: url,
    ...text,
    readable: true,
    sourceType: 'agent',
    createdAt: new Date().toISOString(),
  };
}

async function writeLocalAgentFile(buffer, filename, workspaceSegment) {
  const relativeStoragePath = path.join('agent-files', workspaceSegment, filename);
  const targetPath = path.join(UPLOADS_DIR, relativeStoragePath);
  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, buffer, { flag: 'wx' });
  return `/uploads/${relativeStoragePath.split(path.sep).join('/')}`;
}
