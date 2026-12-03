function readText(value) {
  return typeof value === 'string' ? value.trim() : String(value ?? '').trim();
}

function getMediaUrl(item) {
  return readText(item?.src || item?.videoUrl || item?.video?.url || item?.url);
}

function normalizeMentionPart(value) {
  return readText(value)
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export const STORYBOARD_CONTINUITY_MODES = Object.freeze({
  STRICT_FIRST_FRAME: 'strict_first_frame',
  FIRST_REFERENCE: 'first_reference',
});

export function getStoryboardContinuityMode(videoCapabilities = {}) {
  return videoCapabilities?.mode === 'first_last'
    ? STORYBOARD_CONTINUITY_MODES.STRICT_FIRST_FRAME
    : STORYBOARD_CONTINUITY_MODES.FIRST_REFERENCE;
}

export function getStoryboardTailFrameAlias(shot = {}) {
  const scene = normalizeMentionPart(shot?.scene);
  const shotId = normalizeMentionPart(shot?.id);
  return `上一分镜尾帧-${scene || shotId || 'previous'}`;
}

export function getStoryboardTailFrameMention(shot = {}) {
  return `@${getStoryboardTailFrameAlias(shot)}`;
}

export function buildStoryboardTailFrameBinding({
  shot,
  video,
  url,
  mode = STORYBOARD_CONTINUITY_MODES.FIRST_REFERENCE,
} = {}) {
  const tailFrameUrl = readText(url);
  const sourceShotId = readText(shot?.id);
  if (!tailFrameUrl || !sourceShotId) return null;
  return {
    id: `tail-frame:${sourceShotId}`,
    mention: getStoryboardTailFrameMention(shot),
    role: 'previous_shot_tail_frame',
    mode,
    sourceShotId,
    sourceShotScene: readText(shot?.scene),
    sourceVideoId: readText(video?.id),
    sourceVideoUrl: getMediaUrl(video),
    url: tailFrameUrl,
  };
}

export function ensureStoryboardTailFrameMention(prompt, mention) {
  const text = readText(prompt);
  const token = readText(mention);
  if (!token || text.includes(token)) return text;
  return text ? `${token}\n${text}` : token;
}

export function removeStoryboardTailFrameMention(prompt, mention) {
  const text = readText(prompt);
  const token = readText(mention);
  if (!text || !token) return text;
  return text
    .split('\n')
    .filter(line => line.trim() !== token)
    .join('\n')
    .trim();
}

export function getPreviousStoryboardShot(shots, shotId) {
  const list = Array.isArray(shots) ? shots : [];
  const index = list.findIndex(shot => readText(shot?.id) === readText(shotId));
  return index > 0 ? list[index - 1] : null;
}

export function getStoryboardVideoAsset(shot, { videos = [], outputs = [] } = {}) {
  const shotId = readText(shot?.id);
  if (!shotId) return null;

  const shotUrl = getMediaUrl(shot);
  if (shotUrl) {
    return {
      id: readText(shot?.videoId) || `shot-video-${shotId}`,
      shotId,
      src: shotUrl,
      title: readText(shot?.title),
    };
  }

  return [...(Array.isArray(videos) ? videos : []), ...(Array.isArray(outputs) ? outputs : [])]
    .find(video => (
      readText(video?.shotId || video?.storyboardShotId) === shotId
      && getMediaUrl(video)
    )) || null;
}

export function getStoryboardTailFrameImage(images, {
  sourceShotId = '',
  sourceVideoId = '',
  sourceVideoUrl = '',
} = {}) {
  const normalizedShotId = readText(sourceShotId);
  const normalizedVideoId = readText(sourceVideoId);
  const normalizedVideoUrl = readText(sourceVideoUrl);
  if (!normalizedShotId && !normalizedVideoId && !normalizedVideoUrl) return null;

  return (Array.isArray(images) ? images : []).find(image => {
    if (readText(image?.sourceType).toLowerCase() !== 'tailframe') return false;
    const imageShotId = readText(image?.sourceShotId || image?.storyboardShotId);
    const imageVideoId = readText(image?.sourceVideoId);
    const imageVideoUrl = readText(image?.sourceVideoUrl);
    if (normalizedVideoUrl) return imageVideoUrl === normalizedVideoUrl;
    if (normalizedVideoId) return imageVideoId === normalizedVideoId;
    return Boolean(normalizedShotId && imageShotId && imageShotId === normalizedShotId);
  }) || null;
}

export function getStoryboardContinuityContext({
  shots,
  shot,
  videos,
  outputs,
  images,
  enabled = true,
  mode = STORYBOARD_CONTINUITY_MODES.FIRST_REFERENCE,
} = {}) {
  const previousShot = getPreviousStoryboardShot(shots, shot?.id);
  const previousVideo = previousShot
    ? getStoryboardVideoAsset(previousShot, { videos, outputs })
    : null;
  const previousVideoUrl = getMediaUrl(previousVideo);
  const tailFrame = getStoryboardTailFrameImage(images, {
    sourceShotId: previousShot?.id,
    sourceVideoId: previousVideo?.id,
    sourceVideoUrl: previousVideoUrl,
  });
  const tailFrameUrl = getMediaUrl(tailFrame);

  return {
    enabled: Boolean(enabled),
    isFirstShot: !previousShot,
    previousShot,
    previousVideo,
    previousVideoUrl,
    tailFrame,
    tailFrameUrl,
    tailFrameAlias: previousShot ? getStoryboardTailFrameAlias(previousShot) : '',
    tailFrameMention: previousShot ? getStoryboardTailFrameMention(previousShot) : '',
    mode,
    tailFrameBinding: buildStoryboardTailFrameBinding({
      shot: previousShot,
      video: previousVideo,
      url: tailFrameUrl,
      mode,
    }),
    available: Boolean(previousVideoUrl),
    ready: Boolean(tailFrameUrl),
  };
}
