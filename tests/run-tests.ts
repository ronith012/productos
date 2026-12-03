// Importing each *.test.ts file registers its tests (via tests/harness.ts)
// as a side effect of module load; runAll() then executes everything that
// was registered. Run via `npm test` (tests/run-tests.cjs), under the same
// ELECTRON_RUN_AS_NODE launch eval/ and bench/ use, for the same reason:
// db.test.ts touches better-sqlite3, a native module built for Electron's
// Node ABI (see package.json's postinstall).
import './adapter-permission-audit.test'
import './ai-adapters.test'
import './db.test'
import './indexer.test'
import './workspace-lifecycle.test'
import './workspace.test'
import { runAll } from './harness'

runAll()
