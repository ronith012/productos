// Launches the retrieval eval under Electron's bundled Node (via
// ELECTRON_RUN_AS_NODE) instead of the system Node. better-sqlite3 is a
// native addon rebuilt for Electron's Node ABI (see package.json's
// postinstall), so running the eval under a plain `tsx`/system-node
// invocation fails with a NODE_MODULE_VERSION mismatch. Using Electron's
// own Node avoids needing a second native rebuild just to run this script.
//
// Plain .cjs (not .ts) so this launcher itself needs no transpilation step.
const { spawnSync } = require('node:child_process')
const path = require('node:path')

const electronBin = require('electron')
// tsx's package.json "exports" map doesn't expose ./dist/cli.mjs to
// require.resolve directly; resolve the package root instead and join its
// own declared "bin" path.
const tsxPkg = require('tsx/package.json')
const tsxCli = path.join(path.dirname(require.resolve('tsx/package.json')), tsxPkg.bin)
const target = path.join(__dirname, 'run-retrieval-eval.ts')

const result = spawnSync(electronBin, [tsxCli, target], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
})

process.exit(result.status ?? 1)
