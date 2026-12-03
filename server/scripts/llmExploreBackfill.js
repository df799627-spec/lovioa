/**
 * Backfill the homepage's new explore category and subcategory metadata.
 *
 * Example:
 *   DEEPSEEK_API_KEY=your-api-key node scripts/llmExploreBackfill.js \
 *     --batch=10 --concurrency=2 --all --apply
 */

import {
  listPromptRowsForTagging,
  applyPromptExploreTaggingBatch,
  countPromptRowsForTagging,
} from '../db/promptsRepo.js';
import { classifyExplorePromptsInParallel } from '../services/exploreTaggingService.js';

function arg(name, fallback = '') {
  const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const hasExplicitLimit = process.argv.some((value) => value.startsWith('--limit='));
const pageSize = Math.max(1, Math.min(1000, Number(arg('limit', 1000))));
const initialOffset = Math.max(0, Number(arg('offset', 0)));
const batchSize = Number(arg('batch', 10));
const concurrency = Number(arg('concurrency', 2));
const includeTagged = process.argv.includes('--all');
const dryRun = process.argv.includes('--dry-run') || !process.argv.includes('--apply');
const category = arg('category', '');
const model = arg('model', process.env.DEEPSEEK_TAG_MODEL || 'deepseek-chat');

const totalCandidates = countPromptRowsForTagging({ includeTagged, category });
const processAllPages = includeTagged && !hasExplicitLimit;
const totalToProcess = Math.max(0, totalCandidates - initialOffset);

console.log(`[llmExploreBackfill] total candidates in scope: ${totalCandidates}`);
console.log(`[llmExploreBackfill] mode: ${dryRun ? 'DRY RUN' : 'APPLY'}`);
console.log(`[llmExploreBackfill] config: pageSize=${pageSize}, batch=${batchSize}, concurrency=${concurrency}, model=${model}`);

let offset = initialOffset;
let classifiedTotal = 0;
let updatedTotal = 0;
let page = 0;

while (true) {
  const candidates = listPromptRowsForTagging({
    limit: pageSize,
    offset,
    includeTagged,
    category,
  });
  if (!candidates.length) break;

  page += 1;
  console.log(`[llmExploreBackfill] page=${page} offset=${offset} candidates=${candidates.length}/${totalToProcess}`);
  const tagged = await classifyExplorePromptsInParallel(candidates, {
    batchSize,
    concurrency,
    model,
    apiKey: process.env.DEEPSEEK_API_KEY || '',
    baseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1',
  });

  let updated = 0;
  if (!dryRun) updated = applyPromptExploreTaggingBatch(tagged);
  classifiedTotal += tagged.length;
  updatedTotal += updated;

  for (const row of tagged.slice(0, page === 1 ? 12 : 0)) {
    console.log(`- ${row.id} | ${row.category} | ${row.exploreCategory}/${row.exploreSubcategory} | ${row.tags.slice(0, 5).join(', ')}`);
  }

  if (!processAllPages || candidates.length < pageSize) break;
  offset += candidates.length;
}

console.log(`[llmExploreBackfill] classified: ${classifiedTotal}, updated: ${updatedTotal}`);
