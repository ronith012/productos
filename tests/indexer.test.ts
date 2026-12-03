import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classifyType, extractAndChunk, isSupported } from '../src/main/indexer'
import { describe, test } from './harness'

function withTempFile(name: string, content: string): { path: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'productos-test-'))
  const path = join(dir, name)
  writeFileSync(path, content, 'utf-8')
  return { path, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

describe('indexer', () => {
  test('isSupported/classifyType recognize the supported extensions and reject others', () => {
    assert.equal(isSupported('/x/doc.md'), true)
    assert.equal(isSupported('/x/doc.MARKDOWN'), true)
    assert.equal(isSupported('/x/doc.txt'), true)
    assert.equal(isSupported('/x/doc.pdf'), true)
    assert.equal(isSupported('/x/doc.docx'), false)
    assert.equal(isSupported('/x/doc'), false)

    assert.equal(classifyType('/x/doc.md'), 'markdown')
    assert.equal(classifyType('/x/doc.txt'), 'text')
    assert.equal(classifyType('/x/doc.pdf'), 'pdf')
    assert.equal(classifyType('/x/doc.docx'), 'unknown')
  })

  test('markdown is split into one chunk per heading section, tagged with that heading as location', async () => {
    const { path, cleanup } = withTempFile(
      'doc.md',
      `# Onboarding friction\n\n## Problem\nUsers drop off during signup.\n\n## Evidence\nSupport tickets confirm it.\n`
    )
    try {
      const chunks = await extractAndChunk(path)
      assert.equal(chunks.length, 2)
      assert.equal(chunks[0].location, 'Problem')
      assert.equal(chunks[1].location, 'Evidence')
      // Title is folded into the indexed text of every chunk (so a
      // title-only query still finds the doc), even though it isn't the
      // chunk's citation location.
      assert.match(chunks[0].text, /Onboarding friction/)
      assert.match(chunks[0].text, /Users drop off during signup/)
      cleanup()
    } catch (err) {
      cleanup()
      throw err
    }
  })

  test('plain text paragraphs with no heading are joined into one unlocated chunk, under the char limit', async () => {
    const { path, cleanup } = withTempFile('doc.txt', 'First paragraph.\n\nSecond paragraph.\n')
    try {
      const chunks = await extractAndChunk(path)
      assert.equal(chunks.length, 1)
      assert.equal(chunks[0].location, null)
      assert.equal(chunks[0].text, 'First paragraph.\n\nSecond paragraph.')
      cleanup()
    } catch (err) {
      cleanup()
      throw err
    }
  })

  test('chunk sequence numbers are assigned in document order starting at 0', async () => {
    const { path, cleanup } = withTempFile(
      'doc.md',
      '## First\nA.\n\n## Second\nB.\n\n## Third\nC.\n'
    )
    try {
      const chunks = await extractAndChunk(path)
      assert.deepEqual(
        chunks.map((c) => c.seq),
        [0, 1, 2]
      )
      assert.deepEqual(
        chunks.map((c) => c.location),
        ['First', 'Second', 'Third']
      )
      cleanup()
    } catch (err) {
      cleanup()
      throw err
    }
  })

  test('a section whose paragraphs together exceed MAX_CHUNK_CHARS is split into multiple chunks under the same heading', async () => {
    // 10 paragraphs of ~240 chars each, all under one heading: individually
    // tiny, but their running total crosses the 1500-char limit partway
    // through, which is exactly the "mid-section overflow" case the chunker
    // has to flush on rather than growing one unbounded chunk.
    const paragraph = 'lorem '.repeat(40).trim()
    const body = Array.from({ length: 10 }, () => paragraph).join('\n\n')
    const { path, cleanup } = withTempFile('doc.md', `## Long section\n${body}\n`)
    try {
      const chunks = await extractAndChunk(path)
      assert.ok(chunks.length > 1, `expected the section to split into multiple chunks, got ${chunks.length}`)
      for (const chunk of chunks) {
        assert.ok(chunk.text.length <= 1600, `chunk text unexpectedly large: ${chunk.text.length} chars`)
        assert.equal(chunk.location, 'Long section')
      }
      cleanup()
    } catch (err) {
      cleanup()
      throw err
    }
  })

  test('an empty document produces no chunks rather than one empty chunk', async () => {
    const { path, cleanup } = withTempFile('doc.txt', '   \n\n   \n')
    try {
      const chunks = await extractAndChunk(path)
      assert.deepEqual(chunks, [])
      cleanup()
    } catch (err) {
      cleanup()
      throw err
    }
  })
})
