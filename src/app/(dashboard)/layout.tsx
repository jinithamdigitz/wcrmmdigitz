import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { DashboardShell } from './dashboard-shell';
import {
  getCurrentAccount,
  requireMenuVisibility,
  UnauthorizedError,
} from '@/lib/auth/mysql-account';
import { MenuVisibilityNotFoundError } from '@/lib/menu-visibility-store';
import { findMenuForRoute } from '@/lib/sidebar-navigation';

// Server layout whose only job is to declare "do not index" metadata
// for the authed app. robots.ts already disallows these paths at the
// crawler-level and middleware redirects unauthenticated visitors, so
// this is belt-and-suspenders — but SEO-critical if a URL ever leaks
// via a link shared externally.
export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const requestHeaders = await headers();
  const requestedRoute = requestHeaders.get('x-wcrm-app-route');

  if (requestedRoute) {
    const url = new URL(requestedRoute, 'http://wcrm.local');
    const menu = findMenuForRoute(url.pathname, url.search);
    if (menu) {
      try {
        const account = await getCurrentAccount();
        if (
          menu.href === '/settings?tab=menu-visibility' &&
          account.role !== 'owner'
        ) {
          notFound();
        }
        await requireMenuVisibility(account, [menu.href]);
      } catch (error) {
        if (error instanceof UnauthorizedError) redirect('/login');
        if (error instanceof MenuVisibilityNotFoundError) notFound();
        throw error;
      }
    }
  }

  return <DashboardShell>{children}</DashboardShell>;
}
