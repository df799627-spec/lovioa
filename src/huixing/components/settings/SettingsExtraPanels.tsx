import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  CircleHelp,
  Cloud,
  Coins,
  Command,
  Download,
  ExternalLink,
  ImagePlus,
  Keyboard,
  Link2,
  Laptop,
  Loader2,
  Monitor,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import api, { COMIC_V2, resolveMediaUrl } from '../../api/client';
import { useAuthStore } from '../../store/useAuthStore';
import { clearAppLocalStorage } from '../../lib/clearAppStorage';
import { runtime } from '../../lib/runtime';
import { isPaletteName, THEME_PALETTES } from '../../lib/themePalettes';
import {
  GLASS_BACKGROUND_PRESETS,
  getSavedGlassBackgrounds,
  saveGlassBackgrounds,
  type GlassBackgroundPreset,
  type SavedGlassBackground,
} from '../../lib/glassBackgrounds';
import {
  formatShortcutLabel,
  getAppPreferences,
  normalizeShortcutKey,
  resetShortcuts,
  saveAppPreferences,
  SHORTCUT_DEFINITIONS,
  useSettingsPreferences,
  type ShortcutId,
} from '../../lib/appPreferences';
import {
  getGlassBackgroundImage,
  getGlassTextColors,
  setGlassBackgroundImage as persistGlassBackgroundImage,
  setGlassTextColors as persistGlassTextColors,
  GLASS_TEXT_COLORS_CHANGE_EVENT,
  type ThemePreference,
  type GlassTextColorKey,
  type GlassTextColors,
} from '../../lib/theme';
import type { SettingsSection } from './SettingsPopover';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

interface SettingsPanelProps {
  scope: string;
  onNavigate: (section: SettingsSection) => void;
}

function PanelIntro({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="settings-panel-intro">
      <div className="settings-panel-intro-icon">{icon}</div>
      <div className="settings-panel-intro-copy">
        <h4>{title}</h4>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}

function ToggleRow({
  icon,
  title,
  description,
  checked,
  onChange,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="settings-toggle-row">
      <div className="settings-toggle-icon">{icon}</div>
      <div className="settings-toggle-copy">
        <strong>{title}</strong>
        <span>{description}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        className={`settings-switch${checked ? ' is-on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span />
      </button>
    </div>
  );
}

function isSameBackgroundUrl(left: string, right: string): boolean {
  if (!left || !right) return false;
  return left === right || resolveMediaUrl(left) === resolveMediaUrl(right);
}

export function SettingsPreferencesPanel({ scope }: SettingsPanelProps) {
  const [preferences, updatePreferences] = useSettingsPreferences(scope);
  const [cleared, setCleared] = useState(false);
  const [glassBackgroundImage, setGlassBackgroundImage] = useState(() => getGlassBackgroundImage());
  const [savedGlassBackgrounds, setSavedGlassBackgrounds] = useState<SavedGlassBackground[]>(
    () => getSavedGlassBackgrounds(),
  );
  const [selectedDefaultId, setSelectedDefaultId] = useState<string | null>(null);
  const [selectedBackgroundId, setSelectedBackgroundId] = useState<string | null>(null);
  const [glassBackgroundUrl, setGlassBackgroundUrl] = useState('');
  const [glassBackgroundError, setGlassBackgroundError] = useState('');
  const [generatingPresetId, setGeneratingPresetId] = useState<string | null>(null);
  const [customPrompt, setCustomPrompt] = useState('');
  const [glassTextColors, setGlassTextColors] = useState<GlassTextColors>(() => getGlassTextColors());
  const isGlassTheme = preferences.theme === 'dark-glass';
  const isGeneratingGlassBackground = Boolean(generatingPresetId);
  const selectedSavedBackground = savedGlassBackgrounds.find(
    (item) => item.id === selectedBackgroundId,
  );
  const selectedDefaultBackground = GLASS_BACKGROUND_PRESETS.find(
    (item) => item.id === selectedDefaultId,
  );
  const currentBackgroundLabel = selectedDefaultBackground?.label
    || selectedSavedBackground?.label
    || (glassBackgroundImage ? '已设置自定义背景' : '暂未设置背景图');

  useEffect(() => {
    if (selectedDefaultId || selectedBackgroundId || !glassBackgroundImage) return;
    const activeDefault = GLASS_BACKGROUND_PRESETS.find((item) =>
      isSameBackgroundUrl(item.defaultImage, glassBackgroundImage),
    );
    if (activeDefault) {
      setSelectedDefaultId(activeDefault.id);
      return;
    }
    const activeBackground = savedGlassBackgrounds.find((item) =>
      isSameBackgroundUrl(item.imageUrl, glassBackgroundImage),
    );
    if (activeBackground) setSelectedBackgroundId(activeBackground.id);
  }, [glassBackgroundImage, savedGlassBackgrounds, selectedBackgroundId, selectedDefaultId]);

  useEffect(() => {
    const syncGlassTextColors = () => setGlassTextColors(getGlassTextColors());
    window.addEventListener(GLASS_TEXT_COLORS_CHANGE_EVENT, syncGlassTextColors);
    return () => window.removeEventListener(GLASS_TEXT_COLORS_CHANGE_EVENT, syncGlassTextColors);
  }, []);

  const updateGlassTextColor = (key: GlassTextColorKey, value: string) => {
    const next = { ...glassTextColors, [key]: value };
    if (persistGlassTextColors(next)) setGlassTextColors(next);
  };

  const resetGlassTextColors = () => {
    if (!persistGlassTextColors(null)) return;
    setGlassTextColors(getGlassTextColors());
  };

  const applyGlassBackground = (value: string) => {
    if (!persistGlassBackgroundImage(value)) {
      setGlassBackgroundError('背景图地址不可用，请使用 http(s) 图片地址或直接上传图片。');
      return;
    }
    setGlassBackgroundImage(value);
    setGlassBackgroundUrl('');
    setGlassBackgroundError('');
  };

  const applySavedGlassBackground = (background: SavedGlassBackground) => {
    const resolvedUrl = resolveMediaUrl(background.imageUrl);
    applyGlassBackground(resolvedUrl);
    setSelectedDefaultId(null);
    setSelectedBackgroundId(background.id);
  };

  const applyDefaultGlassBackground = (preset: GlassBackgroundPreset) => {
    applyGlassBackground(resolveMediaUrl(preset.defaultImage));
    setSelectedDefaultId(preset.id);
    setSelectedBackgroundId(null);
  };

  const handleGlassBackgroundFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setGlassBackgroundError('这里只能上传图片。');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setGlassBackgroundError('图片不能超过 3MB，避免占满浏览器本地空间。');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      applyGlassBackground(result);
      setSelectedDefaultId(null);
      setSelectedBackgroundId(null);
    };
    reader.onerror = () => setGlassBackgroundError('图片读取失败，请换一张图片。');
    reader.readAsDataURL(file);
  };

  const requestGlassBackground = async (
    preset: GlassBackgroundPreset,
    selectAfterGenerate: boolean,
  ): Promise<SavedGlassBackground> => {
    let imageUrl = '';
    let streamError = '';
    const nodeId = `glass-background-${preset.id}-${Date.now()}`;

    await api.sse<{
      type: string;
      imageUrl?: string;
      imageUrls?: string[];
      data?: Record<string, unknown>;
      content?: string;
    }>(
      `${COMIC_V2}/actions/generate`,
      {
        actionId: 'gen_scene',
        nodeData: [{
          id: nodeId,
          type: 'imageNode',
          data: {
            prompt: preset.prompt,
            scene: preset.label,
            description: preset.subtitle,
            aspectRatio: '16:9',
          },
        }],
        generationOptions: {
          quality: '标准画质',
          resolution: '2K',
          ratio: '16:9',
          count: '1',
          sceneLayout: 'single',
        },
      },
      (chunk) => {
        const data = chunk.data && typeof chunk.data === 'object' ? chunk.data : {};
        const candidate = chunk.imageUrl
          || (Array.isArray(chunk.imageUrls) ? chunk.imageUrls[0] : '')
          || (typeof data.imageUrl === 'string' ? data.imageUrl : '')
          || (
            Array.isArray(data.imageUrls) && typeof data.imageUrls[0] === 'string'
              ? data.imageUrls[0]
              : ''
          );
        if (candidate) imageUrl = candidate;
        if (chunk.type === 'error') {
          streamError = chunk.content || '图片生成失败';
        }
      },
    );

    if (streamError) throw new Error(streamError);
    if (!imageUrl) throw new Error('图片服务未返回图片，请重新生成。');

    const nextBackground: SavedGlassBackground = {
      id: `${preset.id}-${Date.now()}`,
      presetId: preset.id,
      label: preset.label,
      subtitle: preset.subtitle,
      imageUrl,
      createdAt: Date.now(),
      prompt: preset.prompt,
    };
    const currentLibrary = getSavedGlassBackgrounds();
    const nextLibrary = [
      nextBackground,
      ...(preset.id === 'custom'
        ? currentLibrary
        : currentLibrary.filter((item) => item.presetId !== preset.id)),
    ];
    setSavedGlassBackgrounds(nextLibrary);
    saveGlassBackgrounds(nextLibrary);

    if (selectAfterGenerate) {
      applySavedGlassBackground(nextBackground);
    }
    return nextBackground;
  };

  const generateCustomGlassBackground = async () => {
    const prompt = customPrompt.trim();
    if (isGeneratingGlassBackground) return;
    if (!prompt) {
      setGlassBackgroundError('请填写背景氛围');
      return;
    }

    setGeneratingPresetId('__custom__');
    setGlassBackgroundError('');
    try {
      await requestGlassBackground({
        id: 'custom',
        label: '自定义背景',
        subtitle: prompt.slice(0, 30),
        prompt,
        fallback: '#556b7a',
        defaultImage: '',
      }, true);
    } catch (error) {
      setGlassBackgroundError(error instanceof Error ? error.message : '图片生成失败，请稍后重试。');
    } finally {
      setGeneratingPresetId(null);
    }
  };

  const clearLocalData = () => {
    if (!window.confirm('只清除本机的收藏、引导和临时偏好，不会删除云端项目。继续吗？')) return;
    clearAppLocalStorage();
    setCleared(true);
    window.setTimeout(() => setCleared(false), 1800);
  };

  return (
    <div className="settings-extra-panel">
      <PanelIntro
        icon={<StudioAICoreIcon size={20} />}
        title="创作偏好"
        description="仅保存在当前设备 · 不影响项目内容"
      />

      <section className="settings-section-block">
        <div className="settings-section-heading">
          <div>
            <h5>外观</h5>
            <p>8 套浅色 · 9 套深色 · 幻境玻璃支持背景图</p>
          </div>
        </div>
        <div className="settings-theme-grid">
          {[
            { value: 'system', label: '跟随系统', description: '按设备的浅色或深色设置切换', icon: <Monitor size={16} /> },
            { value: 'light-mist', label: '暖雾', description: '暖灰底色，柔和耐看', icon: <Cloud size={16} /> },
            { value: 'light-stone', label: '冷石', description: '浅蓝灰底色，清爽克制', icon: <Monitor size={16} /> },
            { value: 'light-sandstone', label: '砂岩橄榄', description: '沙色、橄榄绿和深棕，自然纪录片气质', icon: <Cloud size={16} /> },
            { value: 'light-mica', label: '云母银', description: '银灰、浅蓝和石墨色，专业工具感', icon: <Monitor size={16} /> },
            { value: 'light-xuan', label: '白宣纸', description: '纸白、墨黑和朱砂红，适合沉浸写作', icon: <Cloud size={16} /> },
            { value: 'light-jade-paper', label: '玉版纸', description: '浅青纸色和墨绿，安静耐看', icon: <Monitor size={16} /> },
            { value: 'light-manuscript', label: '宣纸墨稿', description: '宣纸正文、墨黑目录和朱砂强调，适合小说编辑', icon: <Cloud size={16} /> },
            { value: 'light-lilac', label: '云紫', description: '明亮留白、淡紫边界，清爽轻盈', icon: <Cloud size={16} /> },
            { value: 'dark-graphite', label: '石墨', description: '暖中性色底，安静耐用', icon: <Laptop size={16} /> },
            { value: 'dark-midnight', label: '午夜', description: '深蓝底色，沉浸专注', icon: <Cloud size={16} /> },
            { value: 'dark-ink', label: '墨朱', description: '暖黑、宣纸灰和朱砂红，东方编辑感', icon: <Laptop size={16} /> },
            { value: 'dark-violet', label: '午夜紫灰', description: '深灰蓝、灰紫和冷粉，实验创意气质', icon: <Cloud size={16} /> },
            { value: 'dark-pine', label: '松烟金', description: '松烟黑、墨绿和旧金，适合长篇夜读', icon: <Laptop size={16} /> },
            { value: 'dark-lantern', label: '青灯古卷', description: '深棕、古卷色和灯芯金，古典沉浸感', icon: <Cloud size={16} /> },
            { value: 'dark-glass', label: '幻境玻璃', description: '透明玻璃层，可配仙侠、鬼神和山水背景', icon: <ImagePlus size={16} /> },
            { value: 'dark-neon', label: '霓光', description: '近黑工作台和荧光点缀，适合创作流程', icon: <Laptop size={16} /> },
            { value: 'dark-aqua', label: '潮汐', description: '深色冷灰与青绿强调，稳重清晰', icon: <Cloud size={16} /> },
          ].map((item) => {
            const paletteName = isPaletteName(item.value) ? item.value : null;
            const palette = paletteName ? THEME_PALETTES[paletteName] : null;
            const isSelected = preferences.theme === item.value
              || (paletteName === 'light-mist' && preferences.theme === 'light')
              || (paletteName === 'dark-graphite' && preferences.theme === 'dark');

            return (
              <button
                type="button"
                key={item.value}
                className={`settings-theme-option${isSelected ? ' is-selected' : ''}${palette ? ' is-palette' : ''}${item.value === 'system' ? ' settings-theme-option--system' : ''}`}
                onClick={() => updatePreferences({ theme: item.value as ThemePreference })}
              >
                {palette && (
                  <span
                    className={`settings-theme-swatch${palette.mode === 'dark' ? ' settings-theme-swatch--dark' : ''}`}
                    style={{ background: palette.page }}
                    aria-hidden="true"
                  />
                )}
                {item.icon}
                <span className="settings-theme-copy">
                  <strong>{item.label}</strong>
                  {'description' in item && <small>{item.description}</small>}
                </span>
                {isSelected && <Check size={14} />}
              </button>
            );
          })}
        </div>
      </section>

      {isGlassTheme && (
        <section className="settings-section-block settings-glass-text-colors">
          <div className="settings-section-heading">
            <div>
              <h5>镜面文字配色</h5>
              <p>背景越亮，越需要把正文和辅助文字调到更清晰的层级。</p>
            </div>
            <Palette size={16} aria-hidden="true" />
          </div>

          <div
            className="settings-glass-text-preview"
            style={glassBackgroundImage
              ? { backgroundImage: `url(${JSON.stringify(glassBackgroundImage)})` }
              : undefined}
          >
            <div className="settings-glass-text-preview-copy">
              <span className="settings-glass-text-preview-label">MIRROR READING / 阅读预览</span>
              <strong style={{ color: glassTextColors.primary }}>让文字在背景里保持清晰。</strong>
              <p style={{ color: glassTextColors.secondary }}>
                这是正文和辅助说明的对比预览，<em style={{ color: glassTextColors.accent }}>强调色</em> 用于链接、选中和主要操作。
              </p>
              <small style={{ color: glassTextColors.tertiary }}>背景变化时，可以优先调正文，再微调辅助文字。</small>
            </div>
          </div>

          <div className="settings-glass-text-controls">
            {[
              { key: 'primary' as const, label: '正文', description: '标题、正文和主要内容' },
              { key: 'secondary' as const, label: '辅助', description: '说明、导航和次要信息' },
              { key: 'tertiary' as const, label: '弱化', description: '占位、时间和低优先级提示' },
              { key: 'accent' as const, label: '强调', description: '链接、选中和主要操作' },
            ].map((item) => (
              <label className="settings-glass-text-control" key={item.key}>
                <span className="settings-glass-text-control-copy">
                  <strong>{item.label}</strong>
                  <small>{item.description}</small>
                </span>
                <span className="settings-glass-text-control-value">
                  <input
                    type="color"
                    value={glassTextColors[item.key]}
                    onChange={(event) => updateGlassTextColor(item.key, event.target.value)}
                    aria-label={`设置${item.label}文字颜色`}
                  />
                  <code>{glassTextColors[item.key]}</code>
                </span>
              </label>
            ))}
          </div>

          <div className="settings-glass-text-footer">
            <span>只对“幻境玻璃”主题生效，换回其他主题不会丢失这组配置。</span>
            <button
              type="button"
              className="settings-outline-button"
              onClick={resetGlassTextColors}
            >
              <RotateCcw size={14} />
              恢复默认
            </button>
          </div>
        </section>
      )}

      {isGlassTheme && (
        <section className="settings-section-block settings-glass-background">
          <div className="settings-section-heading">
            <div>
              <h5>玻璃背景</h5>
              <p>先从默认背景里直接选择，需要特殊氛围时再进入自定义生成。</p>
            </div>
          </div>

          <div
            className={`settings-glass-background-preview${glassBackgroundImage ? ' has-image' : ''}`}
            style={glassBackgroundImage
              ? { backgroundImage: `url(${JSON.stringify(glassBackgroundImage)})` }
              : undefined}
          >
            <div className="settings-glass-background-preview-overlay">
              <ImagePlus size={18} />
              <strong>{currentBackgroundLabel}</strong>
              <span>{glassBackgroundImage ? '玻璃层会自动压低图片对文字的干扰' : '没有图片时使用默认的玻璃背景'}</span>
            </div>
          </div>

          <div className="settings-glass-background-library-header">
            <div>
              <strong>默认背景</strong>
              <span>内置背景随时可用，不调用生图接口。</span>
            </div>
            <span className="settings-glass-background-badge">直接应用</span>
          </div>

          <div className="settings-glass-background-grid">
            {GLASS_BACKGROUND_PRESETS.map((preset) => {
              const isSelected = selectedDefaultId === preset.id;
              const previewUrl = resolveMediaUrl(preset.defaultImage);

              return (
                <article
                  className={`settings-glass-background-card${isSelected ? ' is-selected' : ''}`}
                  key={preset.id}
                >
                  <div
                    className="settings-glass-background-card-media"
                    style={{ backgroundImage: `url(${JSON.stringify(previewUrl)})` }}
                    aria-label={`${preset.label}背景预览`}
                  >
                    <span>{preset.label}</span>
                    <small>默认</small>
                  </div>
                  <div className="settings-glass-background-card-copy">
                    <strong>{preset.label}</strong>
                    <span>{preset.subtitle}</span>
                  </div>
                  <div className="settings-glass-background-card-actions settings-glass-background-card-actions--single">
                    <button
                      type="button"
                      className="settings-glass-background-apply"
                      onClick={() => applyDefaultGlassBackground(preset)}
                      disabled={isGeneratingGlassBackground}
                    >
                      {isSelected ? '当前使用' : '应用背景'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="settings-glass-background-custom">
            <div className="settings-glass-background-library-header">
              <div>
                <strong>自定义背景</strong>
                <span>描述你想要的场景，生图接口只会在你点击后调用。</span>
              </div>
            </div>
            <div className="settings-glass-background-prompt">
              <label htmlFor="glass-background-custom-prompt">背景描述</label>
              <textarea
                id="glass-background-custom-prompt"
                value={customPrompt}
                onChange={(event) => setCustomPrompt(event.target.value)}
                placeholder="例如：雨夜旧城的玻璃街巷，远处有暖黄色灯光，低对比度，适合长篇文字阅读"
                rows={3}
                maxLength={600}
              />
              <div className="settings-glass-background-prompt-presets" aria-label="快速填充题材">
                {GLASS_BACKGROUND_PRESETS.filter((_, index) => index % 4 === 0).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setCustomPrompt(preset.prompt)}
                    disabled={isGeneratingGlassBackground}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="settings-glass-background-prompt-footer">
                <span>生成后会保存在当前设备，可反复应用。</span>
                <button
                  type="button"
                  className="settings-primary-button"
                  onClick={() => void generateCustomGlassBackground()}
                  disabled={isGeneratingGlassBackground || !customPrompt.trim()}
                >
                  {generatingPresetId === '__custom__' && <Loader2 size={14} className="animate-spin" />}
                  {generatingPresetId === '__custom__' ? '生成中…' : '生成自定义背景'}
                </button>
              </div>
            </div>
          </div>

          {savedGlassBackgrounds.length > 0 && (
            <div className="settings-glass-background-saved">
              <div className="settings-glass-background-library-header">
                <div>
                  <strong>我的生成背景</strong>
                  <span>你生成过的背景只保存在当前设备。</span>
                </div>
              </div>
              <div className="settings-glass-background-grid">
                {savedGlassBackgrounds.map((background) => {
                  const previewUrl = resolveMediaUrl(background.imageUrl);
                  const preset = GLASS_BACKGROUND_PRESETS.find((item) => item.id === background.presetId);
                  const isSelected = selectedBackgroundId === background.id;

                  return (
                    <article
                      className={`settings-glass-background-card${isSelected ? ' is-selected' : ''}`}
                      key={background.id}
                    >
                      <div
                        className="settings-glass-background-card-media"
                        style={previewUrl
                          ? { backgroundImage: `url(${JSON.stringify(previewUrl)})` }
                          : { background: preset?.fallback || '#556b7a' }}
                        aria-label={`${background.label}背景预览`}
                      >
                        <span>{background.label}</span>
                        <small>{background.presetId === 'custom' ? '我的生成' : '已生成'}</small>
                      </div>
                      <div className="settings-glass-background-card-copy">
                        <strong>{background.label}</strong>
                        <span>{background.subtitle}</span>
                      </div>
                      <div className="settings-glass-background-card-actions settings-glass-background-card-actions--single">
                        <button
                          type="button"
                          className="settings-glass-background-apply"
                          onClick={() => applySavedGlassBackground(background)}
                          disabled={isGeneratingGlassBackground}
                        >
                          {isSelected ? '当前使用' : '应用背景'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          <div className="settings-glass-background-actions">
            <label className="settings-outline-button settings-glass-background-upload">
              <ImagePlus size={14} />
              上传图片
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleGlassBackgroundFile}
              />
            </label>
            <button
              type="button"
              className="settings-outline-button"
              onClick={() => {
                persistGlassBackgroundImage(null);
                setGlassBackgroundImage('');
                setSelectedDefaultId(null);
                setSelectedBackgroundId(null);
                setGlassBackgroundError('');
              }}
              disabled={!glassBackgroundImage}
            >
              <Trash2 size={14} />
              清除背景
            </button>
          </div>

          <div className="settings-glass-background-url">
            <Link2 size={15} />
            <input
              type="url"
              value={glassBackgroundUrl}
              onChange={(event) => setGlassBackgroundUrl(event.target.value)}
              placeholder="也可以粘贴图片地址，例如 https://..."
              aria-label="玻璃主题背景图地址"
            />
            <button
              type="button"
              className="settings-primary-button"
              onClick={() => applyGlassBackground(glassBackgroundUrl)}
              disabled={!glassBackgroundUrl.trim()}
            >
              应用地址
            </button>
          </div>

          {glassBackgroundError && <div className="settings-inline-error">{glassBackgroundError}</div>}
        </section>
      )}

      <section className="settings-section-block">
        <div className="settings-section-heading">
          <div>
            <h5>工作方式</h5>
            <p>生成提示 · 编辑器密度</p>
          </div>
        </div>
        <div className="settings-toggle-list">
          <ToggleRow
            icon={<Cloud size={16} />}
            title="自动保存"
            description="编辑项目后自动同步，降低意外丢失风险"
            checked={preferences.autoSave}
            onChange={(value) => updatePreferences({ autoSave: value })}
          />
          <ToggleRow
            icon={<Zap size={16} />}
            title="声音反馈"
            description="生成完成或任务异常时播放轻提示音"
            checked={preferences.soundEffects}
            onChange={(value) => updatePreferences({ soundEffects: value })}
          />
          <ToggleRow
            icon={<Command size={16} />}
            title="紧凑编辑器"
            description="减少画布与列表间距，适合小屏或高密度工作"
            checked={preferences.compactMode}
            onChange={(value) => updatePreferences({ compactMode: value })}
          />
          <ToggleRow
            icon={<CircleHelp size={16} />}
            title="减少动效"
            description="降低页面过渡与生成动画，优先保证阅读稳定"
            checked={preferences.reducedMotion}
            onChange={(value) => updatePreferences({ reducedMotion: value })}
          />
        </div>
      </section>

      <section className="settings-section-block">
        <div className="settings-section-heading">
          <div>
            <h5>通知</h5>
          <p>通知中心 · 右上角铃铛</p>
          </div>
        </div>
        <ToggleRow
          icon={<ShieldCheck size={16} />}
          title="接收任务通知"
          description="接收生成完成、失败和系统公告提醒"
          checked={preferences.notifications}
          onChange={(value) => updatePreferences({ notifications: value })}
        />
      </section>

      <section className="settings-danger-zone">
        <div>
          <h5>清除本机数据</h5>
          <p>清理本地收藏、引导和临时状态 · 不影响云端项目</p>
        </div>
        <button type="button" className="settings-outline-button is-danger" onClick={clearLocalData}>
          <Trash2 size={14} />
          {cleared ? '已清除' : '清除'}
        </button>
      </section>
    </div>
  );
}

export function SettingsShortcutsPanel({ scope }: SettingsPanelProps) {
  const [shortcuts, setShortcuts] = useState(() => getAppPreferences(scope).shortcuts);
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    setShortcuts(getAppPreferences(scope).shortcuts);
  }, [scope]);

  const saveShortcut = (id: ShortcutId, value: string) => {
    const next = { ...shortcuts, [id]: value };
    setShortcuts(next);
    saveAppPreferences({ shortcuts: next }, scope);
  };

  const handleShortcutKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, id: ShortcutId) => {
    event.preventDefault();
    if (event.key === 'Escape') {
      setRecording(null);
      return;
    }
    const value = normalizeShortcutKey(event.nativeEvent);
    if (!value || ['Mod', 'Shift', 'Alt'].includes(value)) return;
    const conflict = SHORTCUT_DEFINITIONS.find(
      (item) => item.id !== id && shortcuts[item.id] === value,
    );
    if (conflict) {
      setMessage(`“${conflict.description}”已经使用 ${formatShortcutLabel(value)}`);
      return;
    }
    saveShortcut(id, value);
    setRecording(null);
    setMessage('快捷键已保存');
    window.setTimeout(() => setMessage(''), 1800);
  };

  const restoreDefaults = () => {
    const next = resetShortcuts(scope).shortcuts;
    setShortcuts(next);
    setMessage('已恢复默认快捷键');
    window.setTimeout(() => setMessage(''), 1800);
  };

  return (
    <div className="settings-extra-panel">
      <PanelIntro
        icon={<Keyboard size={20} />}
        title="键盘快捷键"
        description="选择快捷键 · 按下新组合键"
        action={
          <button type="button" className="settings-outline-button" onClick={restoreDefaults}>
            <RotateCcw size={14} />
            恢复默认
          </button>
        }
      />
      {message && <div className="settings-inline-message">{message}</div>}
      <div className="settings-shortcut-list">
        {SHORTCUT_DEFINITIONS.map((shortcut) => (
          <div className="settings-shortcut-row" key={shortcut.id}>
            <div>
              <span className="settings-shortcut-group">{shortcut.group}</span>
              <strong>{shortcut.description}</strong>
            </div>
            <button
              type="button"
              className={`settings-key-capture${recording === shortcut.id ? ' is-recording' : ''}`}
              onClick={() => {
                setMessage('');
                setRecording(shortcut.id);
              }}
              onKeyDown={(event) => handleShortcutKeyDown(event, shortcut.id)}
              aria-label={`设置${shortcut.description}快捷键`}
            >
              {recording === shortcut.id ? '请按下组合键…' : formatShortcutLabel(shortcuts[shortcut.id])}
            </button>
          </div>
        ))}
      </div>
      <div className="settings-shortcut-tip">
        <Keyboard size={14} />
        <span>输入框外生效 · 冲突组合拦截</span>
      </div>
    </div>
  );
}

interface MembershipInfo {
  level_key?: string;
  level_name?: string;
  expire_at?: number | string | null;
  is_active?: boolean;
}

export function SettingsMembershipPanel({ onNavigate }: SettingsPanelProps) {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const [membership, setMembership] = useState<MembershipInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [membershipError, setMembershipError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMembershipError('');
    api.get<MembershipInfo>('/comic/v2/members/current')
      .then((response) => {
        if (cancelled) return;
        if (response.code === 0 || response.ok === true) {
          setMembership(response.data);
        } else {
          setMembershipError(response.message || '会员状态暂时无法加载');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const tier = membership?.level_name || membership?.level_key || '基础版';
  const expireTimestamp = membership?.expire_at == null ? 0 : Number(membership.expire_at);
  const expireAt = membership?.expire_at
    ? new Date(Number.isFinite(expireTimestamp) && expireTimestamp < 100000000000 ? expireTimestamp * 1000 : expireTimestamp).toLocaleDateString('zh-CN')
    : '长期有效';

  return (
    <div className="settings-extra-panel">
      <PanelIntro
        icon={<Coins size={20} />}
        title="会员与额度"
        description="会员状态 · 积分 · 套餐"
        action={
          <button type="button" className="settings-primary-button" onClick={() => navigate('/vip')}>
            <StudioAICoreIcon size={14} />
            管理会员
          </button>
        }
        />
      {membershipError && (
        <div className="settings-inline-error">
          <span>{membershipError}</span>
          <button type="button" onClick={() => setReloadToken((value) => value + 1)}>重试</button>
        </div>
      )}
      <div className="settings-membership-card">
        <div className="settings-membership-topline">
          <span className="settings-membership-badge"><StudioAICoreIcon size={14} /> 当前计划</span>
          <span className="settings-membership-status">
            <span />
            {membership?.is_active === false && membership?.level_key !== 'free' ? '已过期' : '生效中'}
          </span>
        </div>
        <div className="settings-membership-main">
          <div>
            <span className="settings-membership-label">会员等级</span>
            <strong>{loading ? '读取中…' : tier}</strong>
            <small>有效期：{loading ? '—' : expireAt}</small>
          </div>
          <div className="settings-credit-number">
            <span>可用积分</span>
            <strong>{(user?.credits ?? 0).toLocaleString()}</strong>
          </div>
        </div>
        <div className="settings-membership-actions">
          <button type="button" className="settings-primary-button" onClick={() => navigate('/vip')}>
            查看套餐与充值
          </button>
          <button type="button" className="settings-outline-button" onClick={() => onNavigate('profile')}>
            账户资料
          </button>
        </div>
      </div>
      <div className="settings-info-list">
        <div><CheckCircle2 size={14} /><span>会员权益和套餐价格以会员中心实时数据为准</span></div>
        <div><Zap size={14} /><span>积分消耗取决于模型、分辨率和生成时长</span></div>
        <div><Cloud size={14} /><span>积分和会员状态与账号绑定，换设备后仍可使用</span></div>
      </div>
    </div>
  );
}

const APP_VERSION = import.meta.env.VITE_APP_VERSION || '2.1.0';

interface VersionManifest {
  version?: string;
  latestVersion?: string;
  url?: string;
  releaseNotes?: string;
}

function compareVersions(left: string, right: string): number {
  const a = left.split('.').map((value) => Number(value) || 0);
  const b = right.split('.').map((value) => Number(value) || 0);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if ((a[index] || 0) !== (b[index] || 0)) return (a[index] || 0) > (b[index] || 0) ? 1 : -1;
  }
  return 0;
}

export function SettingsAboutPanel(_props: SettingsPanelProps) {
  const [checking, setChecking] = useState(false);
  const [updateState, setUpdateState] = useState<'idle' | 'current' | 'available' | 'unavailable' | 'error'>('idle');
  const [manifest, setManifest] = useState<VersionManifest | null>(null);

  const checkForUpdates = async () => {
    setChecking(true);
    setUpdateState('idle');
    setManifest(null);
    try {
      const response = await fetch('/version.json', { cache: 'no-store' });
      if (response.status === 404) {
        setUpdateState('unavailable');
        return;
      }
      if (!response.ok) throw new Error('version manifest unavailable');
      if (!response.headers.get('content-type')?.includes('application/json')) {
        setUpdateState('unavailable');
        return;
      }
      const next = await response.json() as VersionManifest;
      const latest = next.latestVersion || next.version || APP_VERSION;
      setManifest(next);
      setUpdateState(compareVersions(latest, APP_VERSION) > 0 ? 'available' : 'current');
    } catch {
      setUpdateState('error');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="settings-extra-panel">
      <PanelIntro
        icon={<Download size={20} />}
        title="关于与更新"
        description="版本信息 · 检查更新"
        action={
          <button type="button" className="settings-outline-button" onClick={() => void checkForUpdates()} disabled={checking}>
            {checking ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            {checking ? '检查中…' : '检查更新'}
          </button>
        }
      />
      <div className="settings-version-card">
        <div className="settings-version-mark">绘</div>
        <div className="settings-version-copy">
          <strong>绘星 AI 视频创作</strong>
          <span>当前版本 {APP_VERSION}{runtime.isDesktop ? ' · 桌面端' : ' · Web 端'}</span>
        </div>
        <span className="settings-version-state"><CheckCircle2 size={14} /> 已安装</span>
      </div>

      {updateState !== 'idle' && (
        <div className={`settings-update-result is-${updateState}`}>
          {updateState === 'current' && <><CheckCircle2 size={16} /><span>已是最新版本</span></>}
          {updateState === 'available' && (
            <>
              <Download size={16} />
              <span>发现新版本 {manifest?.latestVersion || manifest?.version}。</span>
              {manifest?.url && <a href={manifest.url} target="_blank" rel="noreferrer">查看更新 <ExternalLink size={14} /> </a>}
            </>
          )}
          {updateState === 'unavailable' && <><CircleHelp size={16} /><span>暂无远程版本清单 · 刷新或重启</span></>}
          {updateState === 'error' && <><CircleHelp size={16} /><span>检查失败 · 确认网络后重试</span></>}
        </div>
      )}

      <div className="settings-about-list">
        <div><span>数据模式</span><strong>{runtime.isDesktop ? '本地设备存储' : '云端账户存储'}</strong></div>
        <div><span>服务状态</span><strong className="is-online"><span />正常运行</strong></div>
        <div><span>帮助与反馈</span><button type="button" onClick={() => window.dispatchEvent(new CustomEvent('feedback:open'))}>提交反馈</button></div>
      </div>
      <p className="settings-about-footnote">反馈会帮助我们持续改进剧本、分镜和生成工作流。</p>
    </div>
  );
}
