// Minimal hand-rolled test harness, deliberately not a framework: everything
// else that verifies this codebase (eval/, bench/) is already a small
// purpose-built script rather than a dependency, and these tests need
// nothing a framework buys you (parallelism, watch mode, snapshots) --
// just "run every registered test, report pass/fail, exit non-zero on any
// failure" under the same ELECTRON_RUN_AS_NODE launch eval/bench already use.

type TestFn = () => void | Promise<void>

interface RegisteredTest {
  file: string
  name: string
  fn: TestFn
}

const registered: RegisteredTest[] = []
let currentFile = '(unknown)'

export function describe(file: string, fn: () => void): void {
  const previous = currentFile
  currentFile = file
  fn()
  currentFile = previous
}

export function test(name: string, fn: TestFn): void {
  registered.push({ file: currentFile, name, fn })
}

export async function runAll(): Promise<void> {
  let passed = 0
  let failed = 0
  for (const { file, name, fn } of registered) {
    try {
      await fn()
      passed++
      console.log(`  ok   ${file} > ${name}`)
    } catch (err) {
      failed++
      console.error(`  FAIL ${file} > ${name}`)
      console.error(err instanceof Error ? err.stack ?? err.message : err)
    }
  }
  console.log(`\n${passed} passed, ${failed} failed, ${passed + failed} total`)
  if (failed > 0) process.exitCode = 1
}
