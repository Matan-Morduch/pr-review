import path from 'node:path'
import { DATA_DIR, HttpError, readJson, writeJson } from './store.ts'
import { isSecureAddress } from '../src/lib/secureAddress.ts'

const FILE = path.join(DATA_DIR, 'https-address.json')

export const secureAddress = async (): Promise<{ url: string | null }> => {
  const url = ((await readJson(FILE)) as { url?: unknown } | null)?.url
  return { url: isSecureAddress(url) ? url : null }
}

export const saveSecureAddress = async (body: Record<string, unknown>): Promise<{ url: string | null }> => {
  if (body.url !== null && !isSecureAddress(body.url)) throw new HttpError(400, 'The address must look like https://my-server.tailnet-name.ts.net')
  await writeJson(FILE, { url: body.url })
  return secureAddress()
}
