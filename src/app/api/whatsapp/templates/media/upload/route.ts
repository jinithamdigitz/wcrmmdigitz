import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/mysql-account';
import { buildMediaPath } from '@/lib/storage/upload-media';
import {
  createTemplateMediaPublicUrl,
  getTemplateMediaFilePath,
} from '@/lib/storage/template-media';
import {
  MEDIA_HEADER_SPECS,
  type MediaHeaderSpec,
} from '@/lib/whatsapp/media-header-types';

const MEDIA_SPEC_BY_MIME = new Map<string, MediaHeaderSpec>(
  Object.values(MEDIA_HEADER_SPECS).flatMap((spec) =>
    spec.mimeTypes.map((mimeType) => [mimeType, spec])
  )
);

export async function POST(request: Request) {
  try {
    const { accountId } = await requireRole('admin');
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No file provided.' }, { status: 400 });
    }

    const spec = MEDIA_SPEC_BY_MIME.get(file.type);
    if (!spec) {
      return NextResponse.json(
        { error: 'Unsupported template media format.' },
        { status: 415 }
      );
    }
    if (file.size === 0 || file.size > spec.maxBytes) {
      return NextResponse.json(
        {
          error: `Template media must be between 1 byte and ${spec.maxBytes} bytes.`,
        },
        { status: 413 }
      );
    }

    const extension = spec.extensions[file.type];
    const objectPath = buildMediaPath(
      accountId,
      `${randomUUID()}.${extension}`,
      null,
      'template-headers'
    );
    const publicUrl = createTemplateMediaPublicUrl(objectPath);
    const target = getTemplateMediaFilePath(objectPath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(await file.arrayBuffer()), {
      flag: 'wx',
    });

    return NextResponse.json(
      { path: objectPath, publicUrl },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
