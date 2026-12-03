import {
  DEFAULT_IMAGE_MODEL,
  VISIBLE_IMAGE_MODEL_OPTIONS,
} from '../../config/imageModels';
import {
  DEFAULT_VIDEO_MODEL,
  VIDEO_MODEL_OPTIONS,
} from '../../config/videoModels';
import type { ModelSlotConfig, ProviderConfigData, ProviderTaskKey } from '../types';

const DEFAULT_TEXT_MODEL = 'deepseek-v4.1-flash';

function slot(modelOptions: string[], modelName: string): ModelSlotConfig {
  return {
    provider_id: 'lovioa-runtime',
    base_url: null,
    api_key: null,
    model_name: modelName,
    model_options: modelOptions,
    selected_models: [modelName],
  };
}

function task(modelName: string): ModelSlotConfig {
  return slot([modelName], modelName);
}

export function getBuiltInCanvasProviderConfig(): ProviderConfigData {
  const imageModels = VISIBLE_IMAGE_MODEL_OPTIONS.map((model) => model.value);
  const videoModels = VIDEO_MODEL_OPTIONS.map((model) => model.value);
  const tasks: Partial<Record<ProviderTaskKey, ModelSlotConfig>> = {
    chat_orchestrator: task(DEFAULT_TEXT_MODEL),
    visual_prompt_generation: task(DEFAULT_TEXT_MODEL),
    image_generation: task(DEFAULT_IMAGE_MODEL),
    video_generation: task(DEFAULT_VIDEO_MODEL),
  };

  return {
    text: slot([DEFAULT_TEXT_MODEL], DEFAULT_TEXT_MODEL),
    image: slot(imageModels, DEFAULT_IMAGE_MODEL),
    video: slot(videoModels, DEFAULT_VIDEO_MODEL),
    sources: [
      {
        id: 'lovioa-image-models',
        name: 'Lovioa 图片模型',
        provider_id: 'lovioa-runtime',
        base_url: null,
        api_key: null,
        capability: 'image',
        model_options: imageModels,
      },
      {
        id: 'lovioa-video-models',
        name: 'Lovioa 视频模型',
        provider_id: 'lovioa-runtime',
        base_url: null,
        api_key: null,
        capability: 'video',
        model_options: videoModels,
      },
    ],
    defaults: {
      text: DEFAULT_TEXT_MODEL,
      image: DEFAULT_IMAGE_MODEL,
      video: DEFAULT_VIDEO_MODEL,
    },
    tasks,
  };
}

export function isUsableCanvasProviderConfig(value: unknown): value is ProviderConfigData {
  if (!value || typeof value !== 'object') return false;
  const config = value as Partial<ProviderConfigData>;
  return Boolean(
    config.text
    && config.image
    && config.video
    && Array.isArray(config.sources)
    && config.tasks
    && typeof config.tasks === 'object',
  );
}
