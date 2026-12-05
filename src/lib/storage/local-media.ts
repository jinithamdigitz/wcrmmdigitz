import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

function assertSafeObjectPath(accountId: string, value: string): string {
  const normalized = value.replace(/\\/g, '/')
  const segments = normalized.split('/')
  if (
    !normalized.startsWith(`account-${accountId}/`) ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new Error('Invalid account media path')
  }
  return normalized
}

export function createLocalMediaStorage(accountId: string) {
  return {
    from(bucket: string) {
      if (!/^[a-z0-9_-]+$/i.test(bucket)) {
        throw new Error('Invalid media bucket')
      }

      return {
        async upload(
          objectPath: string,
          body: Uint8Array | Buffer,
          options: {
            contentType: string
            cacheControl: string
            upsert: boolean
          },
        ) {
          const safePath = assertSafeObjectPath(accountId, objectPath)
          const root = path.resolve(process.cwd(), 'public', 'uploads', bucket)
          const target = path.resolve(root, ...safePath.split('/'))
          const relative = path.relative(root, target)
          if (relative.startsWith('..') || path.isAbsolute(relative)) {
            throw new Error('Invalid account media path')
          }

          await mkdir(path.dirname(target), { recursive: true })
          await writeFile(target, body, { flag: options.upsert ? 'w' : 'wx' })
          return { error: null }
        },
        getPublicUrl(objectPath: string) {
          const safePath = assertSafeObjectPath(accountId, objectPath)
          const query = new URLSearchParams({ bucket, path: safePath })
          return {
            data: { publicUrl: `/api/storage/file?${query.toString()}` },
          }
        },
      }
    },
  }
}
