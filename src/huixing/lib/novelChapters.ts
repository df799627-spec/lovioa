export interface NovelChapter {
  id: string;
  title: string;
  content: string;
  number?: number;
}

const CHAPTER_NUMBER = '0-9０-９零〇一二三四五六七八九十百千万两';
const CHAPTER_LINE_PATTERN = new RegExp(
  `^(?:#{1,6}\\s*)?(?:` +
    `(?:第\\s*)?[${CHAPTER_NUMBER}]+\\s*[章节回卷部]` +
    `|序章|楔子|引子|尾声|终章|后记` +
    `|番外(?:\\s*[${CHAPTER_NUMBER}]+)?` +
    `|(?:chapter|prologue|epilogue)\\s*[${CHAPTER_NUMBER}]+` +
  `)(?:\\s*(?:[:：、.．\\-—|｜]\\s*|\\s+).*)?$`,
  'iu',
);

export function isNovelChapterHeadingLine(value: string): boolean {
  return CHAPTER_LINE_PATTERN.test(value.trim());
}

export interface NovelChapterRange extends NovelChapter {
  start: number;
  headingEnd: number;
  contentStart: number;
  end: number;
  explicit: boolean;
}

export interface NovelChapterParseOptions {
  /**
   * Some generated manuscript records store the first sentence directly
   * after `第001章：` instead of putting it on the next line. Keep this
   * opt-in so previews and outline documents retain their existing meaning.
   */
  inlineChapterBody?: boolean;
  /**
   * In the immersive editor, short inline text after a plain chapter marker
   * is usually a chapter title rather than the first prose sentence.
   */
  inferInlineTitle?: boolean;
  /**
   * Legacy immersive drafts may have a bare chapter heading followed by a
   * short title paragraph. Promote that paragraph into the chapter heading.
   */
  inferLeadingTitle?: boolean;
}

interface ChapterHeading {
  start: number;
  end: number;
  title: string;
  contentStart: number;
}

function chapterNumberFromTitle(title: string): number | undefined {
  const match = title.match(
    new RegExp(`^(?:第\\s*)?([0-9０-９零〇一二三四五六七八九十百千万两]+)\\s*章`, 'iu'),
  );
  if (!match) return undefined;

  const raw = match[1].replace(/[０-９]/g, (char) => String(char.charCodeAt(0) - 0xff10));
  if (/^\d+$/.test(raw)) return Number(raw);

  const digits: Record<string, number> = {
    零: 0,
    〇: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  const units: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
  let total = 0;
  let section = 0;
  let current = 0;
  for (const char of raw) {
    if (char in digits) {
      current = digits[char];
    } else if (char in units) {
      const unit = units[char];
      section += (current || 1) * unit;
      current = 0;
      if (unit === 10000) {
        total += section;
        section = 0;
      }
    } else {
      return undefined;
    }
  }
  return total + section + current;
}

function looksLikeInlineTitle(value: string): boolean {
  const text = value.trim();
  return Boolean(
    text
    && text.length <= 48
    && !/[。！？!?；;……]$/.test(text),
  );
}

function findChapterHeadings(
  text: string,
  inlineChapterBody: boolean,
  inferInlineTitle: boolean,
): ChapterHeading[] {
  const headings: ChapterHeading[] = [];
  let offset = 0;

  for (const line of text.split('\n')) {
    const lineEnd = offset + line.length;
    if (CHAPTER_LINE_PATTERN.test(line)) {
      // Markdown chapter headings use the text after the colon as the
      // chapter title. Only plain generated markers use inline prose.
      const markdownHeading = /^#{1,6}\s*/.test(line);
      const inlineBody = inlineChapterBody && !markdownHeading
        ? line.match(
          /^(?:#{1,6}\s*)?((?:第\s*[0-9０-９零〇一二三四五六七八九十百千万两]+\s*[章节回卷部]|序章|楔子|引子|尾声|终章|后记|番外(?:\s*[0-9０-９零〇一二三四五六七八九十百千万两]+)?|(?:chapter|prologue|epilogue)\s*[0-9０-９零〇一二三四五六七八九十百千万两]+)\s*)[:：]\s*(\S.*)$/iu,
        )
        : null;
      const inlineContent = inlineBody?.[2]?.trim() || '';
      const inlineTitle = inlineContent && inferInlineTitle && looksLikeInlineTitle(inlineContent)
        ? inlineContent
        : '';
      const inlineContentStart = inlineContent
        ? line.indexOf(inlineContent, (inlineBody?.[1]?.length || 0))
        : -1;
      headings.push({
        start: offset,
        end: lineEnd + (lineEnd < text.length ? 1 : 0),
        title: inlineTitle
          ? `${inlineBody?.[1]?.trim() || ''}：${inlineTitle}`
          : inlineBody?.[1]?.trim() || line.replace(/^#{1,6}\s*/, '').trim(),
        contentStart: inlineTitle
          ? lineEnd + (lineEnd < text.length ? 1 : 0)
          : inlineContentStart >= 0
            ? offset + inlineContentStart
            : lineEnd + (lineEnd < text.length ? 1 : 0),
      });
    }
    offset = lineEnd + 1;
  }

  return headings;
}

function findDocumentTitleHeading(text: string): { start: number; end: number; title: string } | null {
  const headings = [...text.matchAll(/^#{1,6}\s+(.+)$/gm)];
  const firstLine = text.match(/^#\s+(.+)$/m);
  const heading = headings.length === 1
    ? headings[0]
    : firstLine?.index === 0
      ? firstLine
      : null;
  if (!heading) return null;
  const start = heading.index ?? 0;
  return {
    start,
    end: start + heading[0].length + (start + heading[0].length < text.length ? 1 : 0),
    title: heading[1].trim(),
  };
}

function isBareChapterTitle(title: string): boolean {
  return /^(?:第\s*[0-9０-９零〇一二三四五六七八九十百千万两]+\s*章|序章|楔子|引子|尾声|终章|后记|番外(?:\s*[0-9０-９零〇一二三四五六七八九十百千万两]+)?)$/iu.test(
    title.trim(),
  );
}

function inferredLeadingTitle(
  text: string,
  start: number,
  end: number,
): { title: string; contentStart: number } | null {
  const body = text.slice(start, end);
  const match = body.match(/^([^\n]+)\n(?:\s*\n)+/);
  if (!match) return null;
  const candidate = match[1].trim();
  if (
    !candidate
    || candidate.length > 48
    || /[。！？!?；;……]$/.test(candidate)
    || !text.slice(start + match[0].length, end).trim()
  ) {
    return null;
  }
  return {
    title: candidate,
    contentStart: start + match[0].length,
  };
}

export function getNovelChapterRanges(
  novel: string,
  options: NovelChapterParseOptions = {},
): NovelChapterRange[] {
  // TXT files exported by Windows editors may start with a UTF-8 BOM.
  const normalized = novel
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^\uFEFF/, '');
  if (!normalized.trim()) return [];

  const headings = findChapterHeadings(
    normalized,
    options.inlineChapterBody === true,
    options.inferInlineTitle === true,
  );
  if (headings.length > 0) {
    return headings.map((match, index) => {
      const end = headings[index + 1]?.start ?? normalized.length;
      let title = match.title || `第${index + 1}章`;
      let contentStart = match.contentStart;
      if (options.inferLeadingTitle === true && isBareChapterTitle(title)) {
        const inferred = inferredLeadingTitle(normalized, contentStart, end);
        if (inferred) {
          title = `${title}：${inferred.title}`;
          contentStart = inferred.contentStart;
        }
      }
      return {
        id: `chapter-${index + 1}`,
        title,
        content: normalized.slice(contentStart, end).trim(),
        number: chapterNumberFromTitle(title) ?? index + 1,
        start: match.start,
        headingEnd: match.end,
        contentStart,
        end,
        explicit: true,
      };
    });
  }

  const documentHeading = findDocumentTitleHeading(normalized);
  if (documentHeading) {
    return [{
      id: 'chapter-1',
      title: documentHeading.title,
      content: normalized.slice(documentHeading.end).trim(),
      number: 1,
      start: documentHeading.start,
      headingEnd: documentHeading.end,
      contentStart: documentHeading.end,
      end: normalized.length,
      explicit: false,
    }];
  }

  return [{
    id: 'chapter-1',
    title: '',
    content: normalized,
    number: 1,
    start: 0,
    headingEnd: 0,
    contentStart: 0,
    end: normalized.length,
    explicit: false,
  }];
}

export function splitNovelChapters(novel: string, outlineTitles: string[] = []): NovelChapter[] {
  const normalized = novel.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const ranges = getNovelChapterRanges(normalized);
  if (ranges.length > 0) {
    return ranges.map((chapter, index) => ({
      id: chapter.id,
      number: chapter.number ?? index + 1,
      title: chapter.title || outlineTitles[index] || `第${index + 1}章`,
      content: chapter.content,
    }));
  }

  const documentTitle = normalized.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return [{
    id: 'chapter-1',
    title: documentTitle || outlineTitles[0] || '正文',
    content: normalized,
  }];
}
