import {
  Bell,
  Bot,
  ClipboardList,
  FileText,
  GitBranch,
  History,
  LayoutDashboard,
  MessageSquare,
  Pencil,
  Plus,
  Radio,
  Settings,
  Users,
  Workflow,
  Zap,
  type LucideIcon,
} from 'lucide-react';

export interface SidebarMenuItem {
  href: string;
  labelKey: string;
  label: string;
  icon: LucideIcon;
  beta?: boolean;
  children?: SidebarMenuItem[];
}

export const SIDEBAR_MAIN_ITEMS: SidebarMenuItem[] = [
  {
    href: '/dashboard',
    labelKey: 'dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
  },
  { href: '/inbox', labelKey: 'inbox', label: 'Inbox', icon: MessageSquare },
  {
    href: '/notifications',
    labelKey: 'notifications',
    label: 'Notifications',
    icon: Bell,
  },
  { href: '/contacts', labelKey: 'contacts', label: 'Contacts', icon: Users },
  {
    href: '/pipelines',
    labelKey: 'pipelines',
    label: 'Pipelines',
    icon: GitBranch,
  },
  {
    href: '/broadcasts',
    labelKey: 'broadcasts',
    label: 'Broadcasts',
    icon: Radio,
    children: [
      {
        href: '/broadcasts/new',
        labelKey: 'broadcasts',
        label: 'Create broadcast',
        icon: Plus,
      },
      {
        href: '/broadcasts/[id]',
        labelKey: 'broadcasts',
        label: 'Broadcast details',
        icon: FileText,
      },
    ],
  },
  {
    href: '/automations',
    labelKey: 'automations',
    label: 'Automations',
    icon: Zap,
    children: [
      {
        href: '/automations/new',
        labelKey: 'automations',
        label: 'Create automation',
        icon: Plus,
      },
      {
        href: '/automations/[id]/edit',
        labelKey: 'automations',
        label: 'Edit automation',
        icon: Pencil,
      },
      {
        href: '/automations/[id]/logs',
        labelKey: 'automations',
        label: 'Automation logs',
        icon: History,
      },
    ],
  },
  {
    href: '/flows',
    labelKey: 'flows',
    label: 'Flows',
    icon: Workflow,
    beta: true,
    children: [
      {
        href: '/flows/[id]',
        labelKey: 'flows',
        label: 'Flow editor',
        icon: Pencil,
      },
      {
        href: '/flows/[id]/runs',
        labelKey: 'flows',
        label: 'Flow run history',
        icon: ClipboardList,
      },
    ],
  },
  { href: '/agents', labelKey: 'aiAgents', label: 'AI Agents', icon: Bot },
];

export const SIDEBAR_BOTTOM_ITEMS: SidebarMenuItem[] = [
  {
    href: '/settings',
    labelKey: 'settings',
    label: 'Settings',
    icon: Settings,
    children: [
      {
        href: '/settings?tab=overview',
        labelKey: 'settings',
        label: 'Overview',
        icon: LayoutDashboard,
      },
      {
        href: '/settings?tab=profile',
        labelKey: 'settings',
        label: 'Your profile',
        icon: Users,
      },
      {
        href: '/settings?tab=security',
        labelKey: 'settings',
        label: 'Login & security',
        icon: Settings,
      },
      {
        href: '/settings?tab=appearance',
        labelKey: 'settings',
        label: 'Appearance',
        icon: Settings,
      },
      {
        href: '/settings?tab=whatsapp',
        labelKey: 'settings',
        label: 'WhatsApp',
        icon: MessageSquare,
      },
      {
        href: '/settings?tab=templates',
        labelKey: 'settings',
        label: 'Templates',
        icon: FileText,
      },
      {
        href: '/settings?tab=quick-replies',
        labelKey: 'settings',
        label: 'Quick replies',
        icon: MessageSquare,
      },
      {
        href: '/settings?tab=fields',
        labelKey: 'settings',
        label: 'Fields & tags',
        icon: ClipboardList,
      },
      {
        href: '/settings?tab=deals',
        labelKey: 'settings',
        label: 'Deals & currency',
        icon: GitBranch,
      },
      {
        href: '/settings?tab=members',
        labelKey: 'settings',
        label: 'Team members',
        icon: Users,
      },
      {
        href: '/settings?tab=api',
        labelKey: 'settings',
        label: 'API keys',
        icon: ClipboardList,
      },
      {
        href: '/settings?tab=menu-visibility',
        labelKey: 'settings',
        label: 'Menu Visibility',
        icon: Settings,
      },
    ],
  },
];

export function findMenuForRoute(
  pathname: string,
  search: string
): SidebarMenuItem | null {
  const query = new URLSearchParams(search);
  if (pathname === '/settings') {
    const requestedTab = query.get('tab') ?? 'overview';
    const tab =
      requestedTab === 'tags' || requestedTab === 'custom-fields'
        ? 'fields'
        : requestedTab;
    const settings = SIDEBAR_BOTTOM_ITEMS[0];
    return (
      settings.children?.find((item) => item.href === `/settings?tab=${tab}`) ??
      settings.children?.find(
        (item) => item.href === '/settings?tab=overview'
      ) ??
      null
    );
  }

  const candidates = [...SIDEBAR_MAIN_ITEMS, ...SIDEBAR_BOTTOM_ITEMS].flatMap(
    flattenMenuItems
  );
  return (
    candidates.find((item) => matchesMenuRoute(item.href, pathname)) ??
    candidates
      .filter((item) => matchesMenuPrefix(item.href, pathname))
      .sort((left, right) => right.href.length - left.href.length)[0] ??
    null
  );
}

export function getMenuRouteAccessIds(menuHref: string): string[] {
  const findPath = (
    item: SidebarMenuItem,
    ancestors: string[]
  ): string[] | null => {
    const path = [...ancestors, item.href];
    if (item.href === menuHref) return path;
    for (const child of item.children ?? []) {
      const found = findPath(child, path);
      if (found) return found;
    }
    return null;
  };

  for (const item of [...SIDEBAR_MAIN_ITEMS, ...SIDEBAR_BOTTOM_ITEMS]) {
    const found = findPath(item, []);
    if (found) return found;
  }
  return [menuHref];
}

export function findMenuRequirementsForApiRoute(
  pathname: string,
  method: string
): readonly string[] | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  const verb = method.toUpperCase();
  const routeIs = (route: string) =>
    path === route || path.startsWith(`${route}/`);

  if (path === '/api/v1/broadcasts' || path === '/api/whatsapp/broadcast') {
    return verb === 'POST' ? ['/broadcasts/new'] : ['/broadcasts'];
  }
  if (
    /^\/api\/v1\/broadcasts\/[^/]+(?:\/.*)?$/.test(path) ||
    /^\/api\/whatsapp\/broadcast\/[^/]+(?:\/.*)?$/.test(path)
  ) {
    return ['/broadcasts/[id]'];
  }
  if (routeIs('/api/v1/contacts') || routeIs('/api/contacts')) {
    return ['/contacts'];
  }
  if (
    routeIs('/api/v1/conversations') ||
    routeIs('/api/v1/messages') ||
    routeIs('/api/whatsapp/send') ||
    routeIs('/api/whatsapp/react') ||
    routeIs('/api/whatsapp/media') ||
    routeIs('/api/ai/draft') ||
    routeIs('/api/ai/autoreply')
  ) {
    return ['/inbox'];
  }
  if (routeIs('/api/v1/webhooks')) return ['/settings?tab=api'];
  if (routeIs('/api/pipelines')) return ['/pipelines'];
  if (
    path.startsWith('/api/automations/') &&
    !routeIs('/api/automations/cron') &&
    !routeIs('/api/automations/engine')
  ) {
    if (path.endsWith('/logs')) return ['/automations/[id]/logs'];
    if (/^\/api\/automations\/[^/]+$/.test(path)) {
      return ['/automations/[id]/edit'];
    }
    return ['/automations'];
  }
  if (
    routeIs('/api/automations') &&
    !routeIs('/api/automations/cron') &&
    !routeIs('/api/automations/engine')
  ) {
    if (path === '/api/automations' && verb === 'POST') {
      return ['/automations/new'];
    }
    return ['/automations'];
  }
  if (path.startsWith('/api/flows/') && !routeIs('/api/flows/cron')) {
    if (/^\/api\/flows\/[^/]+\/runs$/.test(path)) {
      return ['/flows/[id]/runs'];
    }
    if (/^\/api\/flows\/[^/]+(?:\/activate)?$/.test(path)) {
      return ['/flows/[id]'];
    }
    return ['/flows'];
  }
  if (routeIs('/api/flows') && !routeIs('/api/flows/cron')) {
    return ['/flows'];
  }
  if (routeIs('/api/agents') || routeIs('/api/ai')) {
    if (routeIs('/api/ai/draft') || routeIs('/api/ai/autoreply'))
      return ['/inbox'];
    return ['/agents'];
  }
  if (routeIs('/api/notifications')) return ['/notifications'];

  if (routeIs('/api/auth/profile')) return ['/settings?tab=profile'];
  if (
    routeIs('/api/auth/password') ||
    routeIs('/api/auth/sessions') ||
    routeIs('/api/auth/email-change')
  ) {
    return ['/settings?tab=security'];
  }
  if (routeIs('/api/account/menu-visibility')) {
    return ['/settings?tab=menu-visibility'];
  }
  if (
    routeIs('/api/account/members') ||
    routeIs('/api/account/invitations') ||
    routeIs('/api/account/transfer-ownership')
  ) {
    return ['/settings?tab=members'];
  }
  if (routeIs('/api/account/api-keys')) return ['/settings?tab=api'];
  if (routeIs('/api/account')) return ['/settings?tab=overview'];

  if (routeIs('/api/whatsapp/config')) {
    return verb === 'GET'
      ? ['/settings?tab=whatsapp', '/settings?tab=overview']
      : ['/settings?tab=whatsapp'];
  }
  if (routeIs('/api/whatsapp/templates')) return ['/settings?tab=templates'];
  if (routeIs('/api/quick-replies')) {
    return ['/inbox', '/settings?tab=quick-replies'];
  }
  if (routeIs('/api/tags')) return ['/flows', '/settings?tab=fields'];
  return null;
}

export function findMenuRequirementsForStorageBucket(
  bucket: string
): readonly string[] | null {
  switch (bucket) {
    case 'avatars':
      return ['/settings?tab=profile'];
    case 'chat-media':
      return ['/inbox'];
    case 'flow-media':
      return ['/flows/[id]'];
    default:
      return null;
  }
}

export function findMenuRequirementsForQueryTable(
  table: string
): readonly string[] | null {
  switch (table) {
    case 'accounts':
      return ['/settings?tab=overview'];
    case 'contacts':
    case 'contact_tags':
      return ['/contacts'];
    case 'contact_custom_values':
    case 'custom_fields':
    case 'custom_field_values':
      return ['/settings?tab=fields', '/contacts'];
    case 'contact_notes':
    case 'conversations':
    case 'messages':
      return ['/inbox'];
    case 'pipelines':
    case 'pipeline_stages':
    case 'deals':
      return ['/pipelines'];
    case 'automation_logs':
      return ['/automations/[id]/logs'];
    case 'automation_steps':
      return ['/automations/[id]/edit'];
    case 'automations':
      return ['/automations'];
    case 'flows':
      return ['/flows'];
    case 'flow_runs':
      return ['/flows/[id]/runs'];
    case 'broadcasts':
    case 'broadcast_recipients':
      return ['/broadcasts'];
    case 'notifications':
      return ['/notifications'];
    case 'tags':
      return ['/flows', '/settings?tab=fields'];
    case 'quick_replies':
      return ['/inbox', '/settings?tab=quick-replies'];
    case 'ai_configs':
    case 'ai_knowledge_documents':
    case 'ai_knowledge_chunks':
    case 'ai_usage_log':
      return ['/agents'];
    case 'message_templates':
    case 'whatsapp_templates':
      return ['/settings?tab=templates'];
    case 'whatsapp_config':
      return ['/settings?tab=whatsapp', '/settings?tab=overview'];
    case 'account_invitations':
      return ['/settings?tab=members'];
    case 'api_keys':
    case 'webhook_endpoints':
      return ['/settings?tab=api'];
    case 'profiles':
    case 'auth_sessions':
      return ['/settings?tab=profile', '/settings?tab=security'];
    default:
      return null;
  }
}

export function findMenuRequirementsForRpc(
  name: string
): readonly string[] | null {
  switch (name) {
    case 'claim_ai_reply_slot':
    case 'bump_conversation_on_inbound':
      return ['/inbox'];
    case 'increment_flow_execution_count':
      return ['/flows'];
    case 'increment_automation_execution_count':
      return ['/automations'];
    case 'record_webhook_failure':
      return ['/settings?tab=api'];
    case 'match_ai_knowledge_fts':
    case 'match_ai_knowledge_semantic':
      return ['/agents'];
    case 'filter_contacts_by_tags':
      return ['/contacts'];
    default:
      return null;
  }
}

function flattenMenuItems(item: SidebarMenuItem): SidebarMenuItem[] {
  return [item, ...(item.children ?? []).flatMap(flattenMenuItems)];
}

function matchesMenuRoute(menuHref: string, pathname: string): boolean {
  if (menuHref.includes('?')) return false;
  const routeParts = menuHref.split('/');
  const pathParts = pathname.split('/');
  return (
    routeParts.length === pathParts.length &&
    routeParts.every((part, index) =>
      /^\[[^\]]+\]$/.test(part)
        ? pathParts[index].length > 0
        : part === pathParts[index]
    )
  );
}

function matchesMenuPrefix(menuHref: string, pathname: string): boolean {
  if (menuHref.includes('?')) return false;
  const routeParts = menuHref.split('/').filter(Boolean);
  const pathParts = pathname.split('/').filter(Boolean);
  return (
    routeParts.length < pathParts.length &&
    routeParts.every((part, index) =>
      /^\[[^\]]+\]$/.test(part)
        ? pathParts[index].length > 0
        : part === pathParts[index]
    )
  );
}
