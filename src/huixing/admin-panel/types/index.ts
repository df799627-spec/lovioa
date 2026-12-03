export interface AdminUser {
  id: string;
  email: string;
  nickname?: string;
  role: 'user' | 'admin' | 'superadmin';
  status: 'active' | 'disabled' | 'banned';
  credits?: number;
  subscriptionTier?: string;
  avatarUrl?: string;
  createdAt: number;
  updatedAt: number;
  projectCount?: number;
}

export interface AdminProject {
  id: string;
  title: string;
  owner?: { userId: string; nickname: string; email: string };
  ownerId?: string;
  status: string;
  visibilityStatus?: 'public' | 'unpublished' | 'blocked';
  visibilityReason?: string;
  visibilityUpdatedAt?: number;
  visibilityUpdatedBy?: string;
  coverUrl?: string;
  chapterCount?: number;
  shotCount?: number;
  createdAt: number;
  updatedAt: number;
  chapters?: ChapterInfo[];
}

export interface ChapterInfo {
  id: string;
  index: number;
  title: string;
  shotCount?: number;
}

export interface AdminStats {
  totalUsers: number;
  activeUsers: number;
  totalProjects: number;
  totalShots: number;
  totalChats: number;
  weeklyNewUsers: number;
  projectsCreatedToday: number;
  creditsUsedToday: number;
  creditsUsedThisWeek: number;
  dau: number;
  wau: number;
  mau: number;
}

export interface AuditLogItem {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  detail: string;
  createdAt: number;
}

export interface InviteCode {
  id: string;
  code: string;
  createdAt: number;
  expiresAt: number;
  usedBy?: string;
  usedAt?: number;
  status: 'active' | 'used' | 'expired';
}

export interface ReviewItemData {
  id: string;
  itemType: string;
  itemId: string;
  projectId: string;
  userId: string;
  status: 'pending' | 'approved' | 'rejected' | 'flagged';
  reviewerId?: string;
  reviewNote?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
  itemName?: string;
  createdAt: number;
  reviewedAt?: number;
  uploader?: { id: string; nickname: string; email: string };
}

export interface AdminSettings {
  default_text_model: string;
  default_image_model: string;
  default_video_model: string;
  default_agent_model: string;
  registration_mode: 'open' | 'invite' | 'closed';
  max_upload_size_mb: number;
  [key: string]: unknown;
}

export interface CreditTransaction {
  id: string;
  userId: string;
  amount: number;
  balance: number;
  reason: string;
  adminId?: string;
  user?: { id: string; email: string; nickname?: string };
  admin?: { id: string; email: string };
  createdAt: number;
}

export interface PageData<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AdminResponse<T> {
  ok: boolean;
  data: T;
  error?: string;
}
