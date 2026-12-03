import Select from '../ui/Select.tsx';
import { useState, useEffect } from 'react';
import { X, Upload, Plus, User, Palette, Shirt, Pencil, Trash2 } from 'lucide-react';
import api from '../../api/client';
import type {
  CharacterLibraryItem,
  CharacterRole,
  CharacterStageLibraryItem,
} from '../../types';
import ConfirmDialog from '../ConfirmDialog';
import { StudioAICoreIcon } from '../icons/WorkspaceIcons';

interface CharacterLibraryProps {
  projectId: string;
  onCharacterSelect?: (character: CharacterLibraryItem) => void;
  selectedCharacterIds?: string[];
  fallbackCharacters?: CharacterLibraryItem[];
}

const ROLE_LABELS: Record<CharacterRole, string> = {
  protagonist: '主角',
  antagonist: '反派',
  supporting: '配角',
};

const ROLE_COLORS: Record<CharacterRole, string> = {
  protagonist: 'bg-[var(--color-info)]',
  antagonist: 'bg-[var(--color-danger)]',
  supporting: 'bg-[var(--color-text-tertiary)]',
};

export function CharacterLibrary({
  projectId,
  onCharacterSelect,
  selectedCharacterIds = [],
  fallbackCharacters = [],
}: CharacterLibraryProps) {
  const [characters, setCharacters] = useState<CharacterLibraryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingCharacter, setEditingCharacter] = useState<CharacterLibraryItem | null>(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [formData, setFormData] = useState<Partial<CharacterLibraryItem>>({
    name: '',
    description: '',
    role: 'supporting',
    traits: [],
    artStyle: '',
    colorPalette: [],
    clothingStyle: '',
  });
  const [traitInput, setTraitInput] = useState('');
  const [colorInput, setColorInput] = useState('#000000');
  const [stageCharacter, setStageCharacter] = useState<CharacterLibraryItem | null>(null);
  const [stageForm, setStageForm] = useState({
    name: '',
    stageKey: '',
    description: '',
    age: '',
    appearance: '',
    clothingStyle: '',
    ornaments: '',
    chapterStart: '',
    chapterEnd: '',
  });
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'character'; character: CharacterLibraryItem }
    | { kind: 'stage'; character: CharacterLibraryItem; stage: CharacterStageLibraryItem }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    loadCharacters();
  }, [projectId]);

  const loadCharacters = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listCharacters(projectId);
      if (res.code === 0 && Array.isArray(res.data)) {
        const normalized = res.data.map((c: any) => ({
          id: c.id,
          projectId: c.projectId ?? c.project_id ?? projectId,
          name: c.name || '',
          description: c.description || '',
          role: c.role || 'supporting',
          traits: Array.isArray(c.traits) ? c.traits : [],
          imageUrl: c.imageUrl || c.image_url || '',
          confirmed: c.confirmed || false,
          referenceImageIds: Array.isArray(c.referenceImageIds) ? c.referenceImageIds : [],
          artStyle: c.artStyle || c.art_style || '',
          colorPalette: Array.isArray(c.colorPalette) ? c.colorPalette : [],
          clothingStyle: c.clothingStyle || c.clothing_style || '',
          createdAt: c.createdAt ? new Date(c.createdAt).getTime() : Date.now(),
          updatedAt: c.updatedAt ? new Date(c.updatedAt).getTime() : undefined,
        }));
        const withStages = await Promise.all(
          normalized.map(async (character: CharacterLibraryItem) => {
            try {
              const stageRes = await api.listCharacterStages(projectId, character.id);
              const stages = stageRes.code === 0 && Array.isArray(stageRes.data)
                ? stageRes.data.map(normalizeStage)
                : [];
              return { ...character, stages };
            } catch {
              return { ...character, stages: [] };
            }
          }),
        );
        setCharacters(withStages);
      } else {
        setError(res.message || '加载角色列表失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载角色列表失败');
    } finally {
      setLoading(false);
    }
  };

  const normalizeStage = (stage: any): CharacterStageLibraryItem => ({
    id: String(stage.id),
    projectId: stage.projectId ?? stage.project_id ?? projectId,
    characterId: String(stage.characterId ?? stage.character_id ?? ''),
    name: stage.name || stage.stageKey || '未命名阶段',
    stageKey: stage.stageKey ?? stage.stage_key ?? '',
    description: stage.description || '',
    age: stage.age || '',
    appearance: stage.appearance || '',
    clothingStyle: stage.clothingStyle ?? stage.clothing_style ?? '',
    ornaments: Array.isArray(stage.ornaments) ? stage.ornaments : [],
    chapterIds: Array.isArray(stage.chapterIds) ? stage.chapterIds.map(String) : [],
    chapterStart: stage.chapterStart ?? stage.chapter_start,
    chapterEnd: stage.chapterEnd ?? stage.chapter_end,
    imageUrl: stage.imageUrl ?? stage.image_url ?? '',
    confirmed: Boolean(stage.confirmed),
    referenceImageIds: Array.isArray(stage.referenceImageIds) ? stage.referenceImageIds : [],
    createdAt: stage.createdAt ? new Date(stage.createdAt).getTime() : Date.now(),
    updatedAt: stage.updatedAt ? new Date(stage.updatedAt).getTime() : undefined,
  });

  const visibleCharacters = characters.length > 0 ? characters : fallbackCharacters;

  const handleCreate = async () => {
    if (!formData.name?.trim()) {
      setError('角色名称不能为空');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await api.createCharacter(projectId, {
        name: formData.name,
        description: formData.description,
        role: formData.role,
        traits: formData.traits,
        artStyle: formData.artStyle,
        colorPalette: formData.colorPalette,
        clothingStyle: formData.clothingStyle,
        confirmed: false,
      });

      if (res.code === 0 && res.data) {
        const newChar: CharacterLibraryItem = {
          id: res.data.id,
          projectId: res.data.projectId ?? projectId,
          name: res.data.name || '',
          description: res.data.description || '',
          role: res.data.role || 'supporting',
          traits: Array.isArray(res.data.traits) ? res.data.traits : [],
          imageUrl: res.data.imageUrl || '',
          confirmed: res.data.confirmed || false,
          referenceImageIds: Array.isArray(res.data.referenceImageIds) ? res.data.referenceImageIds : [],
          artStyle: res.data.artStyle || '',
          colorPalette: Array.isArray(res.data.colorPalette) ? res.data.colorPalette : [],
          clothingStyle: res.data.clothingStyle || '',
          createdAt: res.data.createdAt ? new Date(res.data.createdAt).getTime() : Date.now(),
        };
        setCharacters([newChar, ...characters]);
        setShowCreateDialog(false);
        resetFormData();
      } else {
        setError(res.message || '创建角色失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建角色失败');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdate = async () => {
    if (!editingCharacter || !formData.name?.trim()) {
      setError('角色名称不能为空');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await api.updateCharacter(projectId, editingCharacter.id, {
        name: formData.name,
        description: formData.description,
        role: formData.role,
        traits: formData.traits,
        artStyle: formData.artStyle,
        colorPalette: formData.colorPalette,
        clothingStyle: formData.clothingStyle,
      });

      if (res.code === 0 && res.data) {
        const updatedChar: CharacterLibraryItem = {
          ...editingCharacter,
          name: res.data.name || '',
          description: res.data.description || '',
          role: res.data.role || 'supporting',
          traits: Array.isArray(res.data.traits) ? res.data.traits : [],
          artStyle: res.data.artStyle || '',
          colorPalette: Array.isArray(res.data.colorPalette) ? res.data.colorPalette : [],
          clothingStyle: res.data.clothingStyle || '',
          updatedAt: Date.now(),
        };
        setCharacters(characters.map(c => c.id === editingCharacter.id ? updatedChar : c));
        setEditingCharacter(null);
        resetFormData();
      } else {
        setError(res.message || '更新角色失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新角色失败');
    } finally {
      setLoading(false);
    }
  };

  const requestDelete = (characterId: string) => {
    const character = characters.find((item) => item.id === characterId);
    if (character) setDeleteTarget({ kind: 'character', character });
  };

  const handleDelete = async () => {
    if (deleteTarget?.kind !== 'character') return;
    const characterId = deleteTarget.character.id;
    setDeleting(true);
    setLoading(true);
    setError(null);
    try {
      const res = await api.deleteCharacter(projectId, characterId);
      if (res.code === 0) {
        setCharacters(characters.filter(c => c.id !== characterId));
      } else {
        setError(res.message || '删除角色失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除角色失败');
    } finally {
      setLoading(false);
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const resetStageForm = () => {
    setStageForm({
      name: '',
      stageKey: '',
      description: '',
      age: '',
      appearance: '',
      clothingStyle: '',
      ornaments: '',
      chapterStart: '',
      chapterEnd: '',
    });
  };

  const openStageDialog = (character: CharacterLibraryItem) => {
    setStageCharacter(character);
    resetStageForm();
  };

  const handleCreateStage = async () => {
    if (!stageCharacter || !stageForm.name.trim()) {
      setError('阶段名称不能为空');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.createCharacterStage(projectId, stageCharacter.id, {
        name: stageForm.name,
        stageKey: stageForm.stageKey || stageForm.name,
        description: stageForm.description,
        age: stageForm.age,
        appearance: stageForm.appearance,
        clothingStyle: stageForm.clothingStyle,
        ornaments: stageForm.ornaments.split(/[,，、]/).map(item => item.trim()).filter(Boolean),
        chapterStart: stageForm.chapterStart === '' ? undefined : Number(stageForm.chapterStart),
        chapterEnd: stageForm.chapterEnd === '' ? undefined : Number(stageForm.chapterEnd),
        confirmed: false,
      });
      if (res.code !== 0 || !res.data) {
        setError(res.message || '创建阶段人物失败');
        return;
      }
      const stage = normalizeStage(res.data);
      setCharacters(current => current.map(character => (
        character.id === stageCharacter.id
          ? { ...character, stages: [...(character.stages || []), stage] }
          : character
      )));
      setStageCharacter(null);
      resetStageForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建阶段人物失败');
    } finally {
      setLoading(false);
    }
  };

  const requestDeleteStage = (character: CharacterLibraryItem, stage: CharacterStageLibraryItem) => {
    setDeleteTarget({ kind: 'stage', character, stage });
  };

  const handleDeleteStage = async () => {
    if (deleteTarget?.kind !== 'stage') return;
    const { character, stage } = deleteTarget;
    setDeleting(true);
    setLoading(true);
    setError(null);
    try {
      const res = await api.deleteCharacterStage(projectId, character.id, stage.id);
      if (res.code !== 0) {
        setError(res.message || '删除阶段人物失败');
        return;
      }
      setCharacters(current => current.map(item => (
        item.id === character.id
          ? { ...item, stages: (item.stages || []).filter(candidate => candidate.id !== stage.id) }
          : item
      )));
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除阶段人物失败');
    } finally {
      setLoading(false);
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const handleUploadReference = async (characterId: string, file: File) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.uploadCharacterReference(projectId, characterId, file);
      if (res.code === 0 && res.data) {
        const updatedChar = res.data.character;
        if (updatedChar) {
          setCharacters(characters.map(c =>
            c.id === characterId
              ? {
                  ...c,
                  referenceImageIds: Array.isArray(updatedChar.referenceImageIds) ? updatedChar.referenceImageIds : [],
                }
              : c
          ));
        }
      } else {
        setError(res.message || '上传参考图失败');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传参考图失败');
    } finally {
      setLoading(false);
    }
  };

  const resetFormData = () => {
    setFormData({
      name: '',
      description: '',
      role: 'supporting',
      traits: [],
      artStyle: '',
      colorPalette: [],
      clothingStyle: '',
    });
    setTraitInput('');
    setColorInput('#000000');
    setError(null);
  };

  const openEditDialog = (character: CharacterLibraryItem) => {
    setEditingCharacter(character);
    setFormData({
      name: character.name,
      description: character.description || '',
      role: character.role,
      traits: character.traits || [],
      artStyle: character.artStyle || '',
      colorPalette: character.colorPalette || [],
      clothingStyle: character.clothingStyle || '',
    });
  };

  const addTrait = () => {
    if (traitInput.trim() && !formData.traits?.includes(traitInput.trim())) {
      setFormData({
        ...formData,
        traits: [...(formData.traits || []), traitInput.trim()],
      });
      setTraitInput('');
    }
  };

  const removeTrait = (trait: string) => {
    setFormData({
      ...formData,
      traits: formData.traits?.filter(t => t !== trait) || [],
    });
  };

  const addColor = () => {
    if (!formData.colorPalette?.includes(colorInput)) {
      setFormData({
        ...formData,
        colorPalette: [...(formData.colorPalette || []), colorInput],
      });
    }
  };

  const removeColor = (color: string) => {
    setFormData({
      ...formData,
      colorPalette: formData.colorPalette?.filter(c => c !== color) || [],
    });
  };

  const renderDialog = () => {
    if (!showCreateDialog && !editingCharacter) return null;

    const isEdit = !!editingCharacter;
    const title = isEdit ? '编辑角色' : '创建角色';

    return (
      <div className="fixed inset-0 bg-[var(--color-overlay-soft)] flex items-center justify-center z-50">
        <div className="bg-[var(--color-bg-primary)] rounded-[var(--r-sm)] w-full max-w-2xl max-h-[90vh] overflow-y-auto">
          <div className="flex items-center justify-between p-4 border-b border-[var(--color-border-default)]">
            <h2 className="text-xl font-semibold text-[var(--color-text-primary)]">{title}</h2>
            <button
              onClick={() => {
                setShowCreateDialog(false);
                setEditingCharacter(null);
                resetFormData();
              }}
              className="p-1 hover:bg-[var(--color-bg-hover)] rounded-[var(--r-sm)]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-4 space-y-4">
            {error && (
              <div className="bg-[var(--color-danger-muted)] text-[var(--color-danger)] p-3 rounded-[var(--r-sm)]">
                {error}
              </div>
            )}

            <div>
              <label className="block text-base font-medium text-[var(--color-text-secondary)] mb-1">
                角色名称 *
              </label>
              <input
                type="text"
                value={formData.name || ''}
                onChange={e => setFormData({ ...formData, name: e.target.value })}
                className="ui-form-field w-full px-3 py-2 rounded-[var(--r-sm)] text-[var(--color-text-primary)]"
                placeholder="输入角色名称"
              />
            </div>

            <div>
              <label className="block text-base font-medium text-[var(--color-text-secondary)] mb-1">
                角色类型
              </label>
              <Select
                value={formData.role || 'supporting'}
                onChange={e => setFormData({ ...formData, role: e.target.value as CharacterRole })}
                className="ui-form-field w-full px-3 py-2 rounded-[var(--r-sm)] text-[var(--color-text-primary)]"
              >
                <option value="protagonist">主角</option>
                <option value="antagonist">反派</option>
                <option value="supporting">配角</option>
              </Select>
            </div>

            <div>
              <label className="block text-base font-medium text-[var(--color-text-secondary)] mb-1">
                角色描述
              </label>
              <textarea
                value={formData.description || ''}
                onChange={e => setFormData({ ...formData, description: e.target.value })}
                className="ui-form-field w-full px-3 py-2 rounded-[var(--r-sm)] text-[var(--color-text-primary)] min-h-[80px]"
                placeholder="描述角色的外貌、性格等"
              />
            </div>

            <div>
              <label className="block text-base font-medium text-[var(--color-text-secondary)] mb-1">
                性格特征
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={traitInput}
                  onChange={e => setTraitInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addTrait())}
                  className="ui-form-field flex-1 px-3 py-2 rounded-[var(--r-sm)] text-[var(--color-text-primary)]"
                  placeholder="添加性格特征"
                />
                <button
                  type="button"
                  onClick={addTrait}
                  className="px-4 py-2 bg-[var(--color-info)] text-[var(--color-on-solid)] rounded-[var(--r-sm)] hover:bg-[var(--color-action-hover)]"
                >
                  添加
                </button>
              </div>
              <div className="flex flex-wrap gap-2 mt-2">
                {formData.traits?.map((trait, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 px-2 py-1 bg-[var(--color-accent-muted)] text-[var(--color-text-secondary)] rounded-[var(--r-full)] text-base"
                  >
                    {trait}
                    <button
                      type="button"
                      onClick={() => removeTrait(trait)}
                      className="hover:bg-[var(--color-bg-hover)] rounded-[var(--r-full)] p-0.5"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-base font-medium text-[var(--color-text-secondary)] mb-1">
                <Palette className="w-4 h-4 inline mr-1" />
                色彩方案
              </label>
              <div className="flex gap-2">
                <input
                  type="color"
                  value={colorInput}
                  onChange={e => setColorInput(e.target.value)}
                  className="w-12 h-10 border border-[var(--color-border-default)] rounded-[var(--r-sm)] cursor-pointer"
                />
                <button
                  type="button"
                  onClick={addColor}
                  className="px-4 py-2 bg-[var(--color-bg-secondary)] text-[var(--color-text-secondary)] rounded-[var(--r-sm)] hover:bg-[var(--color-bg-hover)]"
                >
                  添加颜色
                </button>
              </div>
              <div className="flex flex-wrap gap-2 mt-2">
                {formData.colorPalette?.map((color, idx) => (
                  <div key={idx} className="relative">
                    <div
                      className="w-8 h-8 rounded-[var(--r-sm)] border border-[var(--color-border-default)] cursor-pointer"
                      style={{ backgroundColor: color }}
                      title={color}
                    />
                    <button
                      type="button"
                      onClick={() => removeColor(color)}
                      className="absolute -top-1 -right-1 w-4 h-4 bg-[var(--color-danger)] text-[var(--color-danger-contrast)] rounded-[var(--r-full)] flex items-center justify-center hover:bg-[var(--color-danger-hover)]"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-base font-medium text-[var(--color-text-secondary)] mb-1">
                <StudioAICoreIcon size={16} className="inline mr-1" />
                艺术风格
              </label>
              <input
                type="text"
                value={formData.artStyle || ''}
                onChange={e => setFormData({ ...formData, artStyle: e.target.value })}
                className="ui-form-field w-full px-3 py-2 rounded-[var(--r-sm)] text-[var(--color-text-primary)]"
                placeholder="例如：动漫、写实、赛璐璐风格"
              />
            </div>

            <div>
              <label className="block text-base font-medium text-[var(--color-text-secondary)] mb-1">
                <Shirt className="w-4 h-4 inline mr-1" />
                服装风格
              </label>
              <input
                type="text"
                value={formData.clothingStyle || ''}
                onChange={e => setFormData({ ...formData, clothingStyle: e.target.value })}
                className="ui-form-field w-full px-3 py-2 rounded-[var(--r-sm)] text-[var(--color-text-primary)]"
                placeholder="描述角色的典型服装"
              />
            </div>

            {isEdit && editingCharacter && (
              <div>
                <label className="block text-base font-medium text-[var(--color-text-secondary)] mb-1">
                  参考图
                </label>
                <div className="flex flex-wrap gap-2 mb-2">
                  {editingCharacter.referenceImageIds?.map((assetId, idx) => (
                    <div key={idx} className="text-base text-[var(--color-text-tertiary)]">
                      资产 ID: {assetId}
                    </div>
                  ))}
                </div>
                <label className="flex items-center gap-2 px-4 py-2 bg-[var(--color-bg-secondary)] rounded-[var(--r-sm)] cursor-pointer hover:bg-[var(--color-bg-hover)] w-fit">
                  <Upload className="w-4 h-4" />
                  <span>上传参考图</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) handleUploadReference(editingCharacter.id, file);
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 p-4 border-t border-[var(--color-border-default)]">
            <button
              onClick={() => {
                setShowCreateDialog(false);
                setEditingCharacter(null);
                resetFormData();
              }}
              className="px-4 py-2 border border-[var(--color-border-default)] rounded-[var(--r-sm)] hover:bg-[var(--color-bg-hover)] text-[var(--color-text-primary)]"
            >
              取消
            </button>
            <button
              onClick={isEdit ? handleUpdate : handleCreate}
              disabled={loading}
              className="px-4 py-2 bg-[var(--color-action-primary)] text-[var(--color-on-solid)] rounded-[var(--r-sm)] hover:bg-[var(--color-action-hover)] disabled:opacity-50"
            >
              {loading ? '处理中...' : (isEdit ? '保存' : '创建')}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderStageDialog = () => {
    if (!stageCharacter) return null;
    const fields: Array<[keyof typeof stageForm, string, string]> = [
      ['name', '阶段名称 *', '例如：二十周年当前阶段'],
      ['stageKey', '阶段标识', '例如：anniversary_current'],
      ['age', '年龄表现', '例如：四十多岁但武者外貌年轻'],
      ['appearance', '阶段外貌', '例如：成熟、温柔、眼神沉静'],
      ['clothingStyle', '阶段服装', '例如：纪念日晚餐正装'],
      ['ornaments', '外貌装饰', '婚戒、耳饰，用逗号分隔'],
      ['chapterStart', '起始章节', '支持 0-based 或 1-based 章节号'],
      ['chapterEnd', '结束章节', '留空表示不设上限'],
    ];
    return (
      <div className="fixed inset-0 bg-[var(--color-overlay-soft)] flex items-center justify-center z-50">
        <div className="bg-[var(--color-bg-primary)] rounded-[var(--r-sm)] w-full max-w-xl max-h-[90vh] overflow-y-auto">
          <div className="flex items-center justify-between p-4 border-b border-[var(--color-border-default)]">
            <div>
              <h2 className="text-xl font-semibold text-[var(--color-text-primary)]">新增阶段人物</h2>
              <p className="text-base text-[var(--color-text-tertiary)] mt-1">
                原始人物：{stageCharacter.name}，阶段卡只描述剧情阶段变化
              </p>
            </div>
            <button onClick={() => setStageCharacter(null)} className="p-1 hover:bg-[var(--color-bg-hover)] rounded-[var(--r-sm)]">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="p-4 grid grid-cols-2 gap-3">
            {fields.map(([key, label, placeholder]) => (
              <label key={key} className={key === 'appearance' || key === 'clothingStyle' ? 'col-span-2' : ''}>
                <span className="block text-base text-[var(--color-text-secondary)] mb-1">{label}</span>
                <input
                  value={stageForm[key]}
                  onChange={event => setStageForm(current => ({ ...current, [key]: event.target.value }))}
                  placeholder={placeholder}
                  className="ui-form-field w-full px-3 py-2 rounded-[var(--r-sm)] text-[var(--color-text-primary)]"
                />
              </label>
            ))}
            <label className="col-span-2">
              <span className="block text-base text-[var(--color-text-secondary)] mb-1">阶段描述</span>
              <textarea
                value={stageForm.description}
                onChange={event => setStageForm(current => ({ ...current, description: event.target.value }))}
                className="ui-form-field w-full px-3 py-2 rounded-[var(--r-sm)] text-[var(--color-text-primary)] min-h-[70px]"
                placeholder="描述这一阶段的剧情状态或整体造型"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 p-4 border-t border-[var(--color-border-default)]">
            <button onClick={() => setStageCharacter(null)} className="px-4 py-2 border border-[var(--color-border-default)] rounded-[var(--r-sm)]">
              取消
            </button>
            <button
              onClick={handleCreateStage}
              disabled={loading}
              className="px-4 py-2 bg-[var(--color-action-primary)] text-[var(--color-on-solid)] rounded-[var(--r-sm)] disabled:opacity-50"
            >
              {loading ? '处理中...' : '创建阶段卡'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="left-library-panel h-full flex flex-col">
      <div className="left-library-header flex items-center justify-between px-1 pb-3">
        <div className="flex items-center gap-2">
          <User className="h-4 w-4 text-[var(--color-canvas-accent)]" />
          <h2 className="text-xs font-bold tracking-wide text-[var(--color-text-secondary)]">角色库</h2>
          <span className="left-library-count rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] px-1.5 py-0.5 text-xs leading-none text-[var(--color-text-tertiary)]">
            {visibleCharacters.length}
          </span>
        </div>
        <button
          onClick={() => setShowCreateDialog(true)}
          className="left-library-create flex items-center gap-1 rounded-[var(--r-sm)] border border-[var(--color-workspace-border)] px-2 py-1 text-xs text-[var(--color-text-secondary)] transition hover:border-[var(--color-canvas-accent)] hover:bg-[var(--color-workspace-hover)]"
        >
          <Plus className="h-3 w-3" />
          新建
        </button>
      </div>

      {error && (
        <div className="left-library-error mb-3 rounded-[var(--r-sm)] border border-[var(--color-danger)]/20 bg-[var(--color-danger-muted)] p-2.5 text-xs text-[var(--color-danger)]">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        {loading && visibleCharacters.length === 0 ? (
          <div className="left-library-loading flex items-center justify-center h-32 text-[var(--color-text-tertiary)]">
            加载中...
          </div>
        ) : visibleCharacters.length === 0 ? (
          <div className="left-library-empty flex flex-col items-center justify-center h-32 text-[var(--color-text-tertiary)]">
            <User className="w-12 h-12 mb-2 opacity-50" />
            <p>暂无角色</p>
          </div>
        ) : (
          <div className="left-library-index-list">
            {visibleCharacters.map((character, index) => (
              <div
                key={character.id}
                className={`left-library-index-row ${selectedCharacterIds.includes(character.id) ? 'is-selected' : ''}`}
              >
                <button
                  type="button"
                  className="left-library-index-media"
                  onClick={() => onCharacterSelect?.(character)}
                  title={`选择角色 ${character.name}`}
                >
                  {character.imageUrl ? (
                    <img
                      src={character.imageUrl}
                      alt=""
                    />
                  ) : (
                    <User className="h-4 w-4 text-[var(--color-text-tertiary)]" />
                  )}
                </button>
                <div className="left-library-index-body">
                  <div className="left-library-index-line">
                    <strong>{character.name || `角色 ${index + 1}`}</strong>
                    <span className={`left-library-index-badge ${ROLE_COLORS[character.role]}`}>
                      {ROLE_LABELS[character.role] || '配角'}
                    </span>
                    {character.confirmed && <span className="left-library-index-confirmed">已确认</span>}
                  </div>
                  <div className="left-library-index-description">
                    {character.description || character.traits?.slice(0, 3).join(' · ') || '暂无角色描述'}
                  </div>
                  <div className="left-library-index-meta">
                    {character.stages?.length ? `${character.stages.length} 个阶段` : '基础角色'}
                    {' · '}
                    {character.referenceImageIds?.length || 0} 张参考图
                  </div>
                  <div className="left-library-index-actions">
                    <button
                      type="button"
                      aria-label={`为 ${character.name} 新增阶段`}
                      title="新增阶段"
                      onClick={event => {
                        event.stopPropagation();
                        openStageDialog(character);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`编辑角色 ${character.name}`}
                      title="编辑角色"
                      onClick={event => {
                        event.stopPropagation();
                        openEditDialog(character);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`删除角色 ${character.name}`}
                      title="删除角色"
                      onClick={event => {
                        event.stopPropagation();
                        requestDelete(character.id);
                      }}
                      className="is-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {character.stages?.length ? (
                  <div className="left-library-index-sublist">
                    {character.stages.map(stage => (
                      <div key={stage.id} className="left-library-index-subrow">
                        {stage.imageUrl ? (
                          <img src={stage.imageUrl} alt="" />
                        ) : (
                          <Shirt className="h-3 w-3 shrink-0 text-[var(--color-text-tertiary)]" />
                        )}
                        <span className="truncate">{stage.name}</span>
                        <small>{[stage.age, stage.clothingStyle].filter(Boolean).join(' · ') || '待填写阶段造型'}</small>
                        <button
                          type="button"
                          aria-label={`删除阶段 ${stage.name}`}
                          title="删除阶段"
                          onClick={event => {
                            event.stopPropagation();
                            requestDeleteStage(character, stage);
                          }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      {renderDialog()}
      {renderStageDialog()}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.kind === 'stage' ? '删除阶段人物' : '删除角色'}
        message={
          deleteTarget?.kind === 'stage'
            ? `确定删除阶段人物“${deleteTarget.stage.name}”吗？`
            : deleteTarget?.kind === 'character'
              ? `确定删除角色“${deleteTarget.character.name}”吗？角色资料和关联引用可能会受到影响。`
              : ''
        }
        confirmLabel="删除"
        loading={deleting}
        onConfirm={() => {
          if (deleteTarget?.kind === 'stage') void handleDeleteStage();
          else if (deleteTarget?.kind === 'character') void handleDelete();
        }}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
}

export default CharacterLibrary;
