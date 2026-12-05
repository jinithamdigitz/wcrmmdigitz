import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  mkdir: vi.fn(),
  writeFile: vi.fn(),
}))

vi.mock('node:fs/promises', () => ({
  mkdir: mocks.mkdir,
  writeFile: mocks.writeFile,
}))

import { createLocalMediaStorage } from './local-media'

const ACCOUNT_ID = '11111111-2222-3333-4444-555555555555'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('createLocalMediaStorage', () => {
  it('writes mirrored media beneath the configured persistent uploads directory', async () => {
    const storage = createLocalMediaStorage(ACCOUNT_ID)
    const objectPath = `account-${ACCOUNT_ID}/inbound/media.jpg`
    const bytes = Buffer.from('mock-media')

    const result = await storage.from('chat-media').upload(objectPath, bytes, {
      contentType: 'image/jpeg',
      cacheControl: '3600',
      upsert: true,
    })
    const root = path.resolve(process.cwd(), 'public', 'uploads', 'chat-media')

    expect(result).toEqual({ error: null })
    expect(mocks.mkdir).toHaveBeenCalledWith(
      path.join(root, `account-${ACCOUNT_ID}`, 'inbound'),
      { recursive: true },
    )
    expect(mocks.writeFile).toHaveBeenCalledWith(
      path.join(root, `account-${ACCOUNT_ID}`, 'inbound', 'media.jpg'),
      bytes,
      { flag: 'w' },
    )
    expect(storage.from('chat-media').getPublicUrl(objectPath).data.publicUrl).toBe(
      `/api/storage/file?bucket=chat-media&path=${encodeURIComponent(objectPath)}`,
    )
  })

  it('rejects paths outside the account folder before writing anything', async () => {
    const storage = createLocalMediaStorage(ACCOUNT_ID)

    await expect(
      storage.from('chat-media').upload(
        'account-another-account/inbound/media.jpg',
        Buffer.from('mock-media'),
        { contentType: 'image/jpeg', cacheControl: '3600', upsert: true },
      ),
    ).rejects.toThrow('Invalid account media path')

    expect(mocks.mkdir).not.toHaveBeenCalled()
    expect(mocks.writeFile).not.toHaveBeenCalled()
  })

  it('rejects traversal segments before writing anything', async () => {
    const storage = createLocalMediaStorage(ACCOUNT_ID)

    await expect(
      storage.from('chat-media').upload(
        `account-${ACCOUNT_ID}/inbound/../outside.jpg`,
        Buffer.from('mock-media'),
        { contentType: 'image/jpeg', cacheControl: '3600', upsert: true },
      ),
    ).rejects.toThrow('Invalid account media path')

    expect(mocks.mkdir).not.toHaveBeenCalled()
    expect(mocks.writeFile).not.toHaveBeenCalled()
  })
})
