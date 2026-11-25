import { BlobReader, ZipReader, type Entry } from '@zip.js/zip.js'

export class ArchiveSizeError extends Error {}

async function readEntry(entries: Entry[], path: string, limit: number) {
  const matches = entries.filter(entry => entry.filename === path)
  const entry = matches[0]
  if (matches.length !== 1 || !entry || entry.directory || entry.encrypted) {
    throw new Error('Invalid ZIP entry')
  }
  if (entry.uncompressedSize > limit) throw new ArchiveSizeError()

  const chunks: BlobPart[] = []
  let size = 0
  await entry.getData(new WritableStream<Uint8Array>({
    write(chunk) {
      size += chunk.byteLength
      if (size > limit) throw new ArchiveSizeError()
      chunks.push(new Uint8Array(chunk))
    },
  }), { checkSignature: true })
  return new Blob(chunks)
}

export async function extractScore(file: File, limit: number) {
  const zip = new ZipReader(new BlobReader(file), { useWebWorkers: false })
  try {
    const entries = await zip.getEntries()
    const manifest = await readEntry(entries, 'META-INF/container.xml', limit)
    const xml = await manifest.text()
    if (/<!ENTITY\b|<!DOCTYPE[^>]*\[/i.test(xml)) throw new Error('Invalid container declaration')
    const container = new DOMParser().parseFromString(xml, 'application/xml')
    if (container.getElementsByTagName('parsererror').length) throw new Error('Invalid container XML')
    const path = container.querySelector(':root > rootfiles > rootfile')?.getAttribute('full-path')
    if (container.documentElement.localName !== 'container') throw new Error('Invalid container root')
    if (!path || path.includes('\\') || path.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error('Invalid score path')
    }
    const score = await readEntry(entries, path, limit)
    return new File([score], file.name.replace(/\.mxl$/i, '.musicxml'), { type: 'application/xml' })
  } finally {
    await zip.close()
  }
}
