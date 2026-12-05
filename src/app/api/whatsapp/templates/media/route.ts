import { readFile } from 'node:fs/promises';
import { NextResponse } from 'next/server';
import {
  getTemplateMediaFilePath,
  verifyTemplateMediaSignature,
} from '@/lib/storage/template-media';
import { MEDIA_HEADER_SPECS } from '@/lib/whatsapp/media-header-types';

const MIME_BY_EXTENSION = new Map(
  Object.values(MEDIA_HEADER_SPECS).flatMap((spec) =>
    Object.entries(spec.extensions).map(([mimeType, extension]) => [
      extension.toLowerCase(),
      mimeType,
    ])
  )
);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const objectPath = url.searchParams.get('path') ?? '';
  const signature = url.searchParams.get('signature') ?? '';

  if (!verifyTemplateMediaSignature(objectPath, signature)) {
    return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  }

  try {
    const data = await readFile(getTemplateMediaFilePath(objectPath));
    const extension = objectPath.split('.').pop()?.toLowerCase() ?? '';
    const contentType = MIME_BY_EXTENSION.get(extension);
    if (!contentType) {
      return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    }

    return new NextResponse(data, {
      headers: {
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Disposition': 'inline',
        'Content-Length': String(data.byteLength),
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    }
    console.error('Failed to read template media:', error);
    return NextResponse.json(
      { error: 'Unable to read template media.' },
      { status: 500 }
    );
  }
}
