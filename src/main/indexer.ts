import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import pdfParse from 'pdf-parse'

export interface Chunk {
  id: string
  seq: number
  location: string | null
  text: string
}

const SUPPORTED_EXTENSIONS = new Set(['.md', '.markdown', '.txt', '.pdf'])
const MAX_CHUNK_CHARS = 1500

export function isSupported(path: string): boolean {
  return SUPPORTED_EXTENSIONS.has(extname(path).toLowerCase())
}

export function classifyType(path: string): string {
  const ext = extname(path).toLowerCase()
  if (ext === '.md' || ext === '.markdown') return 'markdown'
  if (ext === '.txt') return 'text'
  if (ext === '.pdf') return 'pdf'
  return 'unknown'
}

// Extracts text and splits it into chunks that preserve structural boundaries
// (markdown headings, paragraphs, PDF pages) rather than cutting mid-section,
// per the spec's "avoid mixing unrelated sections" requirement.
export async function extractAndChunk(path: string): Promise<Chunk[]> {
  const type = classifyType(path)

  if (type === 'pdf') {
    const paragraphs = await extractPdfParagraphs(path)
    return groupIntoChunks(paragraphs, null)
  }

  const raw = await readFile(path, 'utf-8')
  const paragraphs = type === 'markdown' ? splitMarkdown(raw) : splitPlainText(raw)
  // A document's title (its first heading) often carries the words a search
  // would use, even when no section under it literally repeats them (e.g. a
  // "# Onboarding friction" title over sections titled "Problem"/"Evidence").
  // Fold it into every chunk so title-only matches still surface the doc.
  const title = type === 'markdown' ? findTitle(raw) : null
  return groupIntoChunks(paragraphs, title)
}

// Tags each paragraph with its page number so search results cite "Page N"
// for PDFs, same as a heading would for markdown — PDFs have no heading
// structure extractable this way, but page is the one locator a user can
// always cross-check against the original document.
async function extractPdfParagraphs(path: string): Promise<Paragraph[]> {
  const buffer = await readFile(path)
  const pages: string[] = []
  await pdfParse(buffer, {
    pagerender: async (pageData: { getTextContent: () => Promise<{ items: Array<{ str: string }> }> }) => {
      const content = await pageData.getTextContent()
      const text = content.items.map((item) => item.str).join(' ')
      pages.push(text)
      return text
    }
  })

  const paragraphs: Paragraph[] = []
  pages.forEach((pageText, i) => {
    const pageNumber = i + 1
    const heading = `Page ${pageNumber}`
    // A PDF page rarely has reliable paragraph breaks once text items are
    // joined, so split on blank-ish gaps where possible and fall back to
    // the whole page as one paragraph.
    const parts = pageText
      .split(/\s{4,}/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0)
    if (parts.length === 0) return
    for (const part of parts) paragraphs.push({ heading, text: part })
  })
  return paragraphs
}

function findTitle(raw: string): string | null {
  const match = raw.match(/^#{1,6}\s+(.*)$/m)
  return match ? match[1].trim() : null
}

interface Paragraph {
  heading: string | null
  text: string
}

function splitMarkdown(raw: string): Paragraph[] {
  const lines = raw.split(/\r?\n/)
  const paragraphs: Paragraph[] = []
  let currentHeading: string | null = null
  let buffer: string[] = []

  const flush = (): void => {
    const text = buffer.join('\n').trim()
    if (text.length > 0) paragraphs.push({ heading: currentHeading, text })
    buffer = []
  }

  for (const line of lines) {
    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/)
    if (headingMatch) {
      flush()
      currentHeading = headingMatch[2].trim()
      continue
    }
    if (line.trim() === '') {
      flush()
      continue
    }
    buffer.push(line)
  }
  flush()
  return paragraphs
}

function splitPlainText(raw: string): Paragraph[] {
  return raw
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .map((text) => ({ heading: null, text }))
}

function groupIntoChunks(paragraphs: Paragraph[], title?: string | null): Chunk[] {
  const chunks: Chunk[] = []
  let seq = 0
  let currentHeading: string | null | undefined = undefined
  let buffer: string[] = []

  const flush = (): void => {
    if (buffer.length === 0) return
    // Fold the section heading (and document title) into the indexed text
    // too, not just the citation location: otherwise a query matching only
    // heading/title words (e.g. "Onboarding friction" with no literal
    // body-text match) finds nothing, even though that's exactly the section
    // or document it should surface.
    const headingPrefix = Array.from(new Set([title, currentHeading].filter((h): h is string => Boolean(h))))
    const text =
      headingPrefix.length > 0 ? `${headingPrefix.join(' — ')}\n\n${buffer.join('\n\n')}` : buffer.join('\n\n')
    chunks.push({
      id: randomUUID(),
      seq: seq++,
      location: currentHeading ?? null,
      text
    })
    buffer = []
  }

  for (const para of paragraphs) {
    const sameSection = currentHeading === para.heading
    const wouldOverflow = buffer.join('\n\n').length + para.text.length > MAX_CHUNK_CHARS

    if (!sameSection || wouldOverflow) {
      flush()
      currentHeading = para.heading
    }
    buffer.push(para.text)
  }
  flush()

  if (chunks.length === 0) return []
  return chunks
}
