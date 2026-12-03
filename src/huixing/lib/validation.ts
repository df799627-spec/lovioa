import { useCallback, useState } from 'react';
import { z, type ZodSchema, type ZodError } from 'zod';

/** Convert a ZodError into a flat record of Chinese error messages keyed by field path. */
function formatZodErrors(error: ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.');
    if (!result[key]) {
      result[key] = issue.message;
    }
  }
  return result;
}

// ── Pre-built schemas ──

export const emailSchema = z
  .string()
  .min(1, '请输入邮箱地址')
  .email('邮箱格式不正确');

export const passwordSchema = z
  .string()
  .min(6, '密码至少 6 位')
  .max(128, '密码不能超过 128 位');

export const projectTitleSchema = z
  .string()
  .min(1, '请输入项目标题')
  .max(100, '项目标题不能超过 100 个字符');

export const urlSchema = z
  .string()
  .url('请输入有效的 URL 地址')
  .or(z.literal(''));

// ── Composite schemas ──

export const loginSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

export const registerSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, '请确认密码'),
    nickname: z.string().max(50, '昵称不能超过 50 个字符').optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: '两次密码不一致',
    path: ['confirmPassword'],
  });

export const forgotPasswordStep1Schema = z.object({
  email: emailSchema,
});

export const forgotPasswordStep2Schema = z
  .object({
    code: z.string().min(1, '请输入验证码'),
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, '请确认密码'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: '两次密码不一致',
    path: ['confirmPassword'],
  });

export const profileSchema = z.object({
  nickname: z.string().min(1, '请输入昵称').max(50, '昵称不能超过 50 个字符'),
  avatarUrl: urlSchema,
});

export const changePasswordSchema = z
  .object({
    oldPassword: z.string().min(1, '请输入当前密码'),
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, '请确认密码'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: '两次密码不一致',
    path: ['confirmPassword'],
  });

// ── Hook ──

export function useFormValidation() {
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validate = useCallback(<T>(schema: ZodSchema<T>, data: unknown): data is T => {
    const result = schema.safeParse(data);
    if (result.success) {
      setErrors({});
      return true;
    }
    setErrors(formatZodErrors(result.error));
    return false;
  }, []);

  const clearErrors = useCallback(() => setErrors({}), []);

  const clearFieldError = useCallback((field: string) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  return { errors, validate, clearErrors, clearFieldError };
}

// ── Standalone validator (no hook, for one-off use) ──

export function validateSchema<T>(schema: ZodSchema<T>, data: unknown): { valid: boolean; errors: Record<string, string> } {
  const result = schema.safeParse(data);
  if (result.success) {
    return { valid: true, errors: {} };
  }
  return { valid: false, errors: formatZodErrors(result.error) };
}