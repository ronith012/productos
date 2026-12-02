const path = require('node:path')
const { launchUnderElectron } = require('../scripts/launch-under-electron.cjs')

launchUnderElectron(path.join(__dirname, 'run-retrieval-eval.ts'))
