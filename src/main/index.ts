import { app, BrowserWindow, dialog, ipcMain, session } from 'electron'
import { join } from 'node:path'
import { is } from './env'
import {
  Workspace,
  clearProviderApiKey,
  getProviderStatus,
  getRecentWorkspaces,
  listAvailableProviders,
  setProviderApiKey,
  setSelectedModel,
  setSelectedProvider
} from './workspace'
import { IPC_CHANNELS } from '@shared/ipc'

let mainWindow: BrowserWindow | null = null
let activeWorkspace: Workspace | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function applyContentSecurityPolicy(): void {
  // The dev server's React Fast Refresh client needs 'unsafe-eval' and inline
  // scripts; the packaged production build never loads from a dev server and
  // gets the strict policy with no exceptions.
  const policy = is.dev
    ? "default-src 'self' http://localhost:5173 ws://localhost:5173; script-src 'self' 'unsafe-inline' 'unsafe-eval' http://localhost:5173; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' http://localhost:5173 ws://localhost:5173;"
    : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self';"

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [policy]
      }
    })
  })
}

function requireWorkspace(): Workspace {
  if (!activeWorkspace) throw new Error('No workspace is open.')
  return activeWorkspace
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.pickWorkspaceDirectory, async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle(IPC_CHANNELS.createWorkspace, async (_event, dirPath: string) => {
    activeWorkspace?.close()
    activeWorkspace = await Workspace.create(dirPath)
    return activeWorkspace.info()
  })

  ipcMain.handle(IPC_CHANNELS.openWorkspace, async (_event, dirPath: string) => {
    activeWorkspace?.close()
    activeWorkspace = await Workspace.open(dirPath)
    return activeWorkspace.info()
  })

  ipcMain.handle(IPC_CHANNELS.getRecentWorkspaces, async () => getRecentWorkspaces())

  ipcMain.handle(IPC_CHANNELS.exportWorkspace, async () => {
    const workspace = requireWorkspace()
    const result = await dialog.showSaveDialog({
      defaultPath: `${workspace.info().name}-backup.zip`,
      filters: [{ name: 'ProductOS backup', extensions: ['zip'] }]
    })
    if (result.canceled || !result.filePath) return null
    await workspace.exportToArchive(result.filePath)
    return result.filePath
  })

  ipcMain.handle(IPC_CHANNELS.importWorkspace, async () => {
    const archiveResult = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'ProductOS backup', extensions: ['zip'] }]
    })
    if (archiveResult.canceled || archiveResult.filePaths.length === 0) return null

    const destinationResult = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Choose an empty folder to restore into'
    })
    if (destinationResult.canceled || destinationResult.filePaths.length === 0) return null

    activeWorkspace?.close()
    activeWorkspace = await Workspace.importFromArchive(archiveResult.filePaths[0], destinationResult.filePaths[0])
    return activeWorkspace.info()
  })

  ipcMain.handle(IPC_CHANNELS.pickSourcePaths, async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'openDirectory', 'multiSelections']
    })
    if (result.canceled) return []
    return result.filePaths
  })

  ipcMain.handle(IPC_CHANNELS.addSources, async (_event, paths: string[]) => requireWorkspace().addSources(paths))

  ipcMain.handle(IPC_CHANNELS.listSources, async () => requireWorkspace().listSources())

  ipcMain.handle(IPC_CHANNELS.removeSource, async (_event, sourceId: string) =>
    requireWorkspace().removeSource(sourceId)
  )

  ipcMain.handle(IPC_CHANNELS.rescan, async () => requireWorkspace().rescan())

  ipcMain.handle(IPC_CHANNELS.search, async (_event, query: string, limit?: number) =>
    requireWorkspace().search(query, limit)
  )

  ipcMain.handle(IPC_CHANNELS.getProviderStatus, async () => getProviderStatus())

  ipcMain.handle(IPC_CHANNELS.listProviders, async () => listAvailableProviders())

  ipcMain.handle(IPC_CHANNELS.setSelectedProvider, async (_event, providerId: string) =>
    setSelectedProvider(providerId)
  )

  ipcMain.handle(IPC_CHANNELS.setSelectedModel, async (_event, model: string) => setSelectedModel(model))

  ipcMain.handle(IPC_CHANNELS.setApiKey, async (_event, apiKey: string) => setProviderApiKey(apiKey))

  ipcMain.handle(IPC_CHANNELS.clearApiKey, async () => clearProviderApiKey())

  ipcMain.handle(IPC_CHANNELS.ask, async (_event, question: string, chunkIds: string[]) =>
    requireWorkspace().ask(question, chunkIds)
  )

  ipcMain.handle(IPC_CHANNELS.listArtifactTypes, async () => requireWorkspace().listArtifactTypes())

  ipcMain.handle(IPC_CHANNELS.generateArtifact, async (_event, type: string, topic: string, chunkIds: string[]) =>
    requireWorkspace().generateArtifact(type, topic, chunkIds)
  )

  ipcMain.handle(IPC_CHANNELS.saveArtifact, async (_event, input) => requireWorkspace().saveArtifact(input))

  ipcMain.handle(IPC_CHANNELS.listArtifacts, async () => requireWorkspace().listArtifacts())

  ipcMain.handle(IPC_CHANNELS.readArtifact, async (_event, id: string) => requireWorkspace().readArtifact(id))
}

app.whenReady().then(() => {
  applyContentSecurityPolicy()
  registerIpcHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  activeWorkspace?.close()
  if (process.platform !== 'darwin') app.quit()
})

// Never let dropped-file or window navigation take the renderer outside the
// app itself; the spec requires we never execute imported content.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (navEvent) => navEvent.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})
