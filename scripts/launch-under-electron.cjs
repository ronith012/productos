// Shared by eval/run-eval.cjs and bench/run-bench.cjs: launches a .ts
// script under Electron's bundled Node (via ELECTRON_RUN_AS_NODE) instead
// of the system Node. better-sqlite3 is a native addon rebuilt for
// Electron's Node ABI (see package.json's postinstall), so running a
// script that touches the database directly under a plain `tsx`/system-node
// invocation fails with a NODE_MODULE_VERSION mismatch.
//
// Plain .cjs (not .ts) so this launcher itself needs no transpilation step.
const { spawnSync } = require('node:child_process')
const path = require('node:path')

function launchUnderElectron(targetScriptPath) {
  const electronBin = require('electron')
  // tsx's package.json "exports" map doesn't expose ./dist/cli.mjs to
  // require.resolve directly; resolve the package root instead and join its
  // own declared "bin" path.
  const tsxPkg = require('tsx/package.json')
  const tsxCli = path.join(path.dirname(require.resolve('tsx/package.json')), tsxPkg.bin)

  const result = spawnSync(electronBin, [tsxCli, targetScriptPath], {
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  })

  process.exit(result.status ?? 1)
}

module.exports = { launchUnderElectron }
