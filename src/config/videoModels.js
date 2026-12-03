export const VIDEO_ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'];
const VIDEO_DURATIONS_UP_TO_15 = [5, 10, 15];
const VIDEO_DURATIONS_UP_TO_30 = [...VIDEO_DURATIONS_UP_TO_15, 30];

export const VIDEO_MODEL_OPTIONS = [
  {
    value: 'video_h3',
    label: 'MiniMax H3',
    shortLabel: 'H3',
    displayName: 'MiniMax H3',
    capability: '视频 · 参考图',
    family: 'video',
    aspectRatios: VIDEO_ASPECT_RATIOS,
    resolutions: ['480p', '720p', '768p', '1080p'],
    durations: VIDEO_DURATIONS_UP_TO_15,
    maxReferenceImages: 9,
  },
  {
    value: 'video_seedance_2_fast',
    label: 'Seedance 2.0 Fast',
    shortLabel: 'Seedance Fast',
    displayName: 'Seedance 2.0 Fast',
    capability: '视频 · 快速生成',
    family: 'video',
    aspectRatios: VIDEO_ASPECT_RATIOS,
    resolutions: ['480p', '720p'],
    durations: VIDEO_DURATIONS_UP_TO_15,
    maxReferenceImages: 9,
  },
  {
    value: 'video_seedance_2',
    label: 'Seedance 2.0',
    shortLabel: 'Seedance 2.0',
    displayName: 'Seedance 2.0',
    capability: '视频 · 满血',
    family: 'video',
    aspectRatios: VIDEO_ASPECT_RATIOS,
    resolutions: ['480p', '720p'],
    durations: VIDEO_DURATIONS_UP_TO_15,
    maxReferenceImages: 9,
  },
  {
    value: 'video_seedance_2_5',
    label: 'Seedance 2.5',
    shortLabel: 'Seedance 2.5',
    displayName: 'Seedance 2.5',
    capability: '视频 · 满血参考',
    family: 'video',
    aspectRatios: VIDEO_ASPECT_RATIOS,
    resolutions: ['720p', '1080p'],
    durations: VIDEO_DURATIONS_UP_TO_30,
    maxReferenceImages: 9,
  },
  {
    value: 'video_wan_3',
    label: 'Wan 3.0',
    shortLabel: 'Wan 3.0',
    displayName: 'Wan 3.0',
    capability: '视频 · 480P/720P/1080P',
    family: 'video',
    aspectRatios: VIDEO_ASPECT_RATIOS,
    resolutions: ['480p', '720p', '1080p'],
    durations: VIDEO_DURATIONS_UP_TO_30,
    maxReferenceImages: 9,
  },
  {
    value: 'video_doubao_local',
    label: 'Seedance 2.0 Mini',
    shortLabel: 'Seedance Mini',
    displayName: 'Seedance 2.0 Mini',
    capability: '视频 · 本地测试',
    provider: 'doubao',
    legacyLabels: ['豆包 · Seedance 2.0 Mini', '豆包测试'],
    family: 'video',
    aspectRatios: VIDEO_ASPECT_RATIOS,
    resolutions: ['480p', '720p', '1080p'],
    durations: VIDEO_DURATIONS_UP_TO_15,
    maxReferenceImages: 9,
  },
  {
    value: 'video_doubao_seedance_2',
    label: 'Seedance 2.0',
    shortLabel: 'Seedance 2.0',
    displayName: 'Seedance 2.0',
    capability: '视频 · 本地满血',
    provider: 'doubao',
    legacyLabels: ['豆包 · Seedance 2.0', '豆包 2.0'],
    family: 'video',
    aspectRatios: [...VIDEO_ASPECT_RATIOS, '21:9'],
    resolutions: ['480p', '720p', '1080p'],
    durations: VIDEO_DURATIONS_UP_TO_15,
    maxReferenceImages: 8,
  },
  {
    value: 'video_doubao_seedance_2_fast',
    label: 'Seedance 2.0 Fast',
    shortLabel: 'Seedance Fast',
    displayName: 'Seedance 2.0 Fast',
    capability: '视频 · 本地快速生成',
    provider: 'doubao',
    legacyLabels: ['豆包 · Seedance 2.0 Fast', '豆包 Fast'],
    family: 'video',
    aspectRatios: [...VIDEO_ASPECT_RATIOS, '21:9'],
    resolutions: ['480p', '720p'],
    durations: VIDEO_DURATIONS_UP_TO_15,
    maxReferenceImages: 8,
  },
  {
    value: 'video_doubao_seedance_2_5',
    label: 'Seedance 2.5',
    shortLabel: 'Seedance 2.5',
    displayName: 'Seedance 2.5',
    capability: '视频 · 本地高级',
    provider: 'doubao',
    legacyLabels: ['豆包 · Seedance 2.5', '豆包 2.5'],
    family: 'video',
    aspectRatios: [...VIDEO_ASPECT_RATIOS, '21:9'],
    resolutions: ['720p', '1080p'],
    durations: VIDEO_DURATIONS_UP_TO_30,
    maxReferenceImages: 8,
  },
];

export const DEFAULT_VIDEO_MODEL = VIDEO_MODEL_OPTIONS[0].value;

export function getVideoModelConfig(model) {
  return VIDEO_MODEL_OPTIONS.find(option => option.value === model) || VIDEO_MODEL_OPTIONS[0];
}

export function getVideoModelDisplayName(model) {
  const value = String(model || '').trim();
  const option = VIDEO_MODEL_OPTIONS.find(item => (
    item.value === value || item.legacyLabels?.includes(value)
  ));
  return option?.displayName || option?.label || value;
}

export function isDoubaoVideoModel(model) {
  const value = String(model || '').trim();
  const option = VIDEO_MODEL_OPTIONS.find(item => (
    item.value === value || item.legacyLabels?.includes(value)
  ));
  return option?.provider === 'doubao' || /^video_doubao_/i.test(value);
}

export function isVideoModel(model) {
  return VIDEO_MODEL_OPTIONS.some(option => option.value === model)
    || VIDEO_MODEL_OPTIONS.some(option => option.legacyLabels?.includes(String(model || '').trim()))
    || String(model || '').startsWith('minimax_')
    || String(model || '').startsWith('video_');
}
