import { NextResponse } from 'next/server';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  getCurrentAccount,
  requireMenuVisibility,
  toErrorResponse,
} from '@/lib/auth/mysql-account';
import { findMenuRequirementsForStorageBucket } from '@/lib/sidebar-navigation';

function safeRelative(value: string) {
  const clean = value.replace(/\\/g, '/').split('/').filter(Boolean).join('/');
  if (clean.includes('..')) throw new Error('Invalid path');
  return clean;
}
export async function POST(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const form = await request.formData();
    const file = form.get('file');
    const bucket = String(form.get('bucket') || 'chat-media');
    const relative = String(form.get('path') || '');
    if (!(file instanceof File))
      return NextResponse.json({ error: 'No file provided' }, { status: 400 });
    if (!bucket.match(/^[a-z0-9_-]+$/i))
      return NextResponse.json({ error: 'Invalid bucket' }, { status: 400 });
    const requiredMenus = findMenuRequirementsForStorageBucket(bucket);
    if (!requiredMenus)
      return NextResponse.json({ error: 'Not Found' }, { status: 404 });
    await requireMenuVisibility(ctx, requiredMenus);
    if (
      relative &&
      !relative.startsWith(`account-${ctx.accountId}/`) &&
      !relative.startsWith(`${ctx.userId}/`)
    )
      return NextResponse.json(
        { error: 'Account path mismatch' },
        { status: 403 }
      );
    const clean = safeRelative(
      relative || `${ctx.accountId}/${Date.now()}-${file.name}`
    );
    const root = path.resolve(process.cwd(), 'public', 'uploads', bucket);
    const target = path.resolve(root, ...clean.split('/'));
    if (!target.startsWith(`${root}${path.sep}`))
      return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({
      path: clean,
      publicUrl: `/api/storage/file?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(clean)}`,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
export async function DELETE(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const body = await request.json();
    const bucket = String(body.bucket || '');
    const paths = Array.isArray(body.paths) ? body.paths.map(String) : [];
    if (!bucket.match(/^[a-z0-9_-]+$/i))
      return NextResponse.json({ error: 'Invalid bucket' }, { status: 400 });
    const requiredMenus = findMenuRequirementsForStorageBucket(bucket);
    if (!requiredMenus)
      return NextResponse.json({ error: 'Not Found' }, { status: 404 });
    await requireMenuVisibility(ctx, requiredMenus);
    for (const p of paths) {
      const clean = safeRelative(p);
      if (
        !clean.startsWith(`account-${ctx.accountId}/`) &&
        !clean.startsWith(`${ctx.accountId}/`) &&
        !clean.startsWith(`${ctx.userId}/`)
      )
        continue;
      await rm(path.join(process.cwd(), 'public', 'uploads', bucket, clean), {
        force: true,
      });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
