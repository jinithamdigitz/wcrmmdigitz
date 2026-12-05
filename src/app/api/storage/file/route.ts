import { NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  getCurrentAccount,
  requireMenuVisibility,
  toErrorResponse,
} from '@/lib/auth/mysql-account';
import { findMenuRequirementsForStorageBucket } from '@/lib/sidebar-navigation';

export async function GET(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const u = new URL(request.url);
    const bucket = u.searchParams.get('bucket') || '';
    const relative = u.searchParams.get('path') || '';
    if (!bucket.match(/^[a-z0-9_-]+$/i))
      return NextResponse.json({ error: 'Invalid bucket' }, { status: 400 });
    const requiredMenus = findMenuRequirementsForStorageBucket(bucket);
    if (!requiredMenus)
      return NextResponse.json({ error: 'Not Found' }, { status: 404 });
    await requireMenuVisibility(ctx, requiredMenus);
    if (
      relative.includes('..') ||
      (!relative.startsWith(`account-${ctx.accountId}/`) &&
        !relative.startsWith(`${ctx.userId}/`) &&
        !relative.startsWith(`${ctx.accountId}/`))
    )
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const data = await readFile(
      path.join(
        process.cwd(),
        'public',
        'uploads',
        bucket,
        ...relative.split('/')
      )
    );
    return new NextResponse(data, {
      headers: { 'Cache-Control': 'private, max-age=3600' },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
