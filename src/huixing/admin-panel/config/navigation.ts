import {
  Activity,
  Bell,
  BookOpenCheck,
  Boxes,
  ClipboardCheck,
  CircleDollarSign,
  Cpu,
  FileText,
  Gauge,
  HardDrive,
  HeartHandshake,
  LayoutDashboard,
  type LucideIcon,
  Megaphone,
  Receipt,
  ServerCog,
  ScrollText,
  Settings,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  Ticket,
  Users,
  Wallet,
  Wand2,
} from 'lucide-react';

export type AdminRole = 'user' | 'admin' | 'superadmin';

export interface AdminRouteMeta {
  /** 绝对路径，与 router basename `/admin` 对应 */
  path: string;
  label: string;
  icon: LucideIcon;
  /** 允许访问的角色；superadmin 隐式拥有全部权限 */
  roles?: AdminRole[];
  /** 页面标题（document.title），缺省用 label */
  title?: string;
  /** 侧边栏/面包屑中的简短描述 */
  description?: string;
  /** 不在侧边栏显示（如详情页） */
  hidden?: boolean;
}

export interface AdminNavGroup {
  id: string;
  label: string;
  icon: LucideIcon;
  /** 分组是否需要全部子项的可见性来收敛 */
  items: AdminRouteMeta[];
}

/**
 * 侧边栏导航分组 —— 多级菜单的唯一数据源。
 * 新增页面只需要在这里加一条，路由表 / 侧边栏 / 面包屑 / 命令面板
 * / document.title 都会自动同步。
 */
export const ADMIN_NAV: AdminNavGroup[] = [
  {
    id: 'overview',
    label: '工作台',
    icon: Gauge,
    items: [
      {
        path: '/',
        label: '仪表盘',
        icon: LayoutDashboard,
        title: '仪表盘',
        description: '平台核心指标与待办事项',
      },
      {
        path: '/monitor',
        label: '平台健康',
        icon: Activity,
        title: '模型监控',
        description: '模型调用量、成功率与异常明细',
      },
    ],
  },
  {
    id: 'users',
    label: '用户与工单',
    icon: Users,
    items: [
      {
        path: '/users',
        label: '用户管理',
        icon: Users,
        title: '用户管理',
        description: '账号、角色、状态与积分',
        roles: ['admin', 'superadmin'],
      },
      {
        path: '/projects',
        label: '项目与作品',
        icon: Boxes,
        title: '项目管理',
        description: '项目列表与展示状态',
        roles: ['admin', 'superadmin'],
      },
      {
        path: '/feedback',
        label: '用户反馈',
        icon: HeartHandshake,
        title: '用户反馈',
        description: '反馈工单与回复',
        roles: ['admin', 'superadmin'],
      },
      {
        path: '/review',
        label: '内容审核',
        icon: ClipboardCheck,
        title: '内容审核',
        description: '待审核素材与项目展示审批',
        roles: ['admin', 'superadmin'],
      },
    ],
  },
  {
    id: 'content',
    label: '内容运营',
    icon: Megaphone,
    items: [
      {
        path: '/announcements',
        label: '公告管理',
        icon: Megaphone,
        title: '公告管理',
        description: '站内公告的撰写与发布',
        roles: ['admin', 'superadmin'],
      },
      {
        path: '/notifications',
        label: '通知与触达',
        icon: Bell,
        title: '通知管理',
        description: '向用户推送通知与投递记录',
        roles: ['admin', 'superadmin'],
      },
    ],
  },
  {
    id: 'billing',
    label: '交易与积分',
    icon: CircleDollarSign,
    items: [
      {
        path: '/credits',
        label: '积分管理',
        icon: Wallet,
        title: '积分管理',
        description: '积分流水、手动调整与计费单价',
        roles: ['admin', 'superadmin'],
      },
      {
        path: '/recharge',
        label: '订单管理',
        icon: Receipt,
        title: '订单管理',
        description: '充值订单确认、取消与过期处理',
        roles: ['admin', 'superadmin'],
      },
      {
        path: '/invites',
        label: '邀请与增长',
        icon: Ticket,
        title: '邀请管理',
        description: '邀请码生成与使用情况',
        roles: ['superadmin'],
      },
    ],
  },
  {
    id: 'platform',
    label: 'AI 平台',
    icon: Sparkles,
    items: [
      {
        path: '/model-center',
        label: '模型中心',
        icon: Sparkles,
        title: '模型中心',
        description: '渠道、模型与任务分发策略',
        roles: ['admin', 'superadmin'],
      },
      {
        path: '/storage',
        label: '存储与配额',
        icon: HardDrive,
        title: '存储管理',
        description: '存储用量、配额与垃圾文件清理',
        roles: ['admin', 'superadmin'],
      },
      {
        path: '/admin-users',
        label: '管理员与权限',
        icon: ShieldCheck,
        title: '管理员管理',
        description: '后台账号的授权与回收',
        roles: ['superadmin'],
      },
    ],
  },
  {
    id: 'operations',
    label: '运维与审计',
    icon: ServerCog,
    items: [
      {
        path: '/system',
        label: '系统运维',
        icon: Cpu,
        title: '系统运维',
        description: '服务健康度与运行时信息',
        roles: ['admin', 'superadmin'],
      },
      {
        path: '/audit-logs',
        label: '操作审计',
        icon: ScrollText,
        title: '操作日志',
        description: '后台操作的完整审计轨迹',
        roles: ['admin', 'superadmin'],
      },
      {
        path: '/prompts',
        label: '系统提示词',
        icon: FileText,
        title: '系统提示词',
        description: '覆盖各链路内置提示词',
        roles: ['admin', 'superadmin'],
      },
    ],
  },
  {
    id: 'skills',
    label: '能力资产',
    icon: Wand2,
    items: [
      {
        path: '/skills',
        label: 'Skill 管理',
        icon: Wand2,
        title: 'Skill 管理',
        description: '智能体技能的定义与上下架',
        roles: ['admin', 'superadmin'],
      },
    ],
  },
  {
    id: 'security',
    label: '安全控制',
    icon: ShieldAlert,
    items: [
      {
        path: '/settings',
        label: '系统设置',
        icon: Settings,
        title: '系统设置',
        description: '注册策略、默认模型与平台参数',
        roles: ['superadmin'],
      },
    ],
  },
];

/** 扁平化后的路由元数据，供路由表与查找使用 */
export const ADMIN_ROUTES: AdminRouteMeta[] = ADMIN_NAV.flatMap((group) => group.items);

/** 隐藏路由（详情页等），同样纳入 title / 面包屑体系 */
export const ADMIN_HIDDEN_ROUTES: AdminRouteMeta[] = [
  {
    path: '/users/:uid',
    label: '用户详情',
    icon: Users,
    title: '用户详情',
    roles: ['admin', 'superadmin'],
    hidden: true,
  },
  {
    path: '/projects/:pid',
    label: '项目详情',
    icon: BookOpenCheck,
    title: '项目详情',
    roles: ['admin', 'superadmin'],
    hidden: true,
  },
  {
    path: '/skills/new',
    label: '新建 Skill',
    icon: Wand2,
    title: '新建 Skill',
    roles: ['admin', 'superadmin'],
    hidden: true,
  },
  {
    path: '/skills/:skillId',
    label: 'Skill 详情',
    icon: Wand2,
    title: 'Skill 详情',
    roles: ['admin', 'superadmin'],
    hidden: true,
  },
  {
    path: '/skills/:skillId/edit',
    label: '编辑 Skill',
    icon: Wand2,
    title: '编辑 Skill',
    roles: ['admin', 'superadmin'],
    hidden: true,
  },
];

export function roleCanAccess(role: string, meta: Pick<AdminRouteMeta, 'roles'>): boolean {
  if (role === 'superadmin') return true;
  if (!meta.roles || meta.roles.length === 0) return true;
  return meta.roles.includes(role as AdminRole);
}

/** 按角色过滤出可见的导航分组；空分组自动隐藏 */
export function visibleNavGroups(role: string): AdminNavGroup[] {
  return ADMIN_NAV
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => roleCanAccess(role, item)),
    }))
    .filter((group) => group.items.length > 0);
}

/** 根据 pathname 找到最匹配的导航项（支持详情页回退到父级） */
export function findNavItem(pathname: string): AdminRouteMeta | undefined {
  const direct = ADMIN_ROUTES.find((item) => item.path === pathname);
  if (direct) return direct;

  // 详情页回退：/users/123 -> /users
  const segments = pathname.split('/').filter(Boolean);
  while (segments.length > 0) {
    segments.pop();
    const candidate = `/${segments.join('/')}`;
    const match = ADMIN_ROUTES.find((item) => item.path === candidate);
    if (match) return match;
    if (segments.length === 0) break;
  }
  return undefined;
}

/** 当前页面所属的分组 id */
export function findNavGroupId(pathname: string): string | undefined {
  return ADMIN_NAV.find((group) =>
    group.items.some((item) => item.path === pathname || (item.path !== '/' && pathname.startsWith(`${item.path}/`))),
  )?.id;
}
