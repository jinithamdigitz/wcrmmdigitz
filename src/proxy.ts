import { NextResponse, type NextRequest } from 'next/server';
import { findMenuRequirementsForApiRoute } from '@/lib/sidebar-navigation';

const SESSION_COOKIE = 'wcrm_session';

function matchesPath(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

export function proxy(request: NextRequest) {
  const sessionCookie = request.cookies.get(SESSION_COOKIE)?.value;
  const hasSessionCookie = Boolean(
    sessionCookie && sessionCookie.length <= 128
  );
  const pathname = request.nextUrl.pathname;

  // Cookie presence is only a routing hint; the dashboard and APIs validate
  // the session against MySQL before exposing account data or performing work.
  const protectedPaths = [
    '/dashboard',
    '/inbox',
    '/contacts',
    '/pipelines',
    '/broadcasts',
    '/automations',
    '/settings',
  ];

  if (
    !hasSessionCookie &&
    protectedPaths.some((path) => matchesPath(pathname, path))
  ) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }

  // Protect WhatsApp API routes, excluding webhooks.
  const isWhatsAppWebhook = matchesPath(pathname, '/api/whatsapp/webhook');
  if (
    !hasSessionCookie &&
    matchesPath(pathname, '/api/whatsapp') &&
    !isWhatsAppWebhook
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete('x-wcrm-app-route');
  requestHeaders.delete('x-wcrm-required-menus');
  requestHeaders.set(
    'x-wcrm-app-route',
    `${request.nextUrl.pathname}${request.nextUrl.search}`
  );
  const isEffectiveMenuVisibilityRead =
    pathname === '/api/account/menu-visibility' &&
    request.method === 'GET' &&
    request.nextUrl.searchParams.get('effective') === '1';
  const requiredMenus = isEffectiveMenuVisibilityRead
    ? null
    : findMenuRequirementsForApiRoute(pathname, request.method);
  if (requiredMenus) {
    requestHeaders.set('x-wcrm-required-menus', requiredMenus.join(','));
  }
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
