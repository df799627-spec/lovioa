import type { RequirementOption } from './RequirementCard';
import type { ConfirmCardOption } from './ConfirmCard';

export const FIXED_CUSTOM_OPTION_ID = 'custom';

const CUSTOM_OPTION_LABEL = '自定义';

function isCustomOption(option: { id?: string; label?: string; allow_custom?: boolean }): boolean {
  return option.id === FIXED_CUSTOM_OPTION_ID
    || option.label?.trim() === CUSTOM_OPTION_LABEL
    || option.allow_custom === true;
}

export function ensureRequirementCustomOption(
  options: RequirementOption[] | undefined,
): RequirementOption[] {
  const safeOptions = Array.isArray(options) ? options : [];
  const existing = safeOptions.find(isCustomOption);
  if (existing) {
    return safeOptions.map((option) => option === existing
      ? {
          ...option,
          id: option.id || FIXED_CUSTOM_OPTION_ID,
          label: option.label || CUSTOM_OPTION_LABEL,
          allow_custom: true,
          custom_placeholder: option.custom_placeholder || '请输入你的想法...',
        }
      : option);
  }
  return [
    ...safeOptions,
    {
      id: FIXED_CUSTOM_OPTION_ID,
      label: CUSTOM_OPTION_LABEL,
      description: '不满足以上选项时，直接告诉我你的要求',
      allow_custom: true,
      custom_placeholder: '请输入你的想法...',
    },
  ];
}

export function ensureConfirmCustomOption(
  options: ConfirmCardOption[] | undefined,
): ConfirmCardOption[] {
  const safeOptions = Array.isArray(options) ? options : [];
  if (safeOptions.some(isCustomOption)) return safeOptions;
  return [
    ...safeOptions,
    {
      id: FIXED_CUSTOM_OPTION_ID,
      label: CUSTOM_OPTION_LABEL,
      description: '不满足以上选项时，直接告诉我你的要求',
      variant: 'secondary',
    },
  ];
}
