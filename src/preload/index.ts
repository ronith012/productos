import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS, type ProductOSApi } from '@shared/ipc'

// This is the entire surface the renderer can reach into main with — no
// generic ipcRenderer passthrough, so a compromised renderer can't invoke
// arbitrary channels.
const api: ProductOSApi = {
  pickWorkspaceDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.pickWorkspaceDirectory),
  createWorkspace: (dirPath) => ipcRenderer.invoke(IPC_CHANNELS.createWorkspace, dirPath),
  openWorkspace: (dirPath) => ipcRenderer.invoke(IPC_CHANNELS.openWorkspace, dirPath),
  getRecentWorkspaces: () => ipcRenderer.invoke(IPC_CHANNELS.getRecentWorkspaces),
  exportWorkspace: () => ipcRenderer.invoke(IPC_CHANNELS.exportWorkspace),
  importWorkspace: () => ipcRenderer.invoke(IPC_CHANNELS.importWorkspace),

  pickSourcePaths: () => ipcRenderer.invoke(IPC_CHANNELS.pickSourcePaths),
  addSources: (paths) => ipcRenderer.invoke(IPC_CHANNELS.addSources, paths),
  listSources: () => ipcRenderer.invoke(IPC_CHANNELS.listSources),
  removeSource: (sourceId) => ipcRenderer.invoke(IPC_CHANNELS.removeSource, sourceId),
  rescan: () => ipcRenderer.invoke(IPC_CHANNELS.rescan),

  search: (query, limit) => ipcRenderer.invoke(IPC_CHANNELS.search, query, limit),

  getProviderStatus: () => ipcRenderer.invoke(IPC_CHANNELS.getProviderStatus),
  listProviders: () => ipcRenderer.invoke(IPC_CHANNELS.listProviders),
  setSelectedProvider: (providerId) => ipcRenderer.invoke(IPC_CHANNELS.setSelectedProvider, providerId),
  setSelectedModel: (model) => ipcRenderer.invoke(IPC_CHANNELS.setSelectedModel, model),
  setApiKey: (apiKey) => ipcRenderer.invoke(IPC_CHANNELS.setApiKey, apiKey),
  clearApiKey: () => ipcRenderer.invoke(IPC_CHANNELS.clearApiKey),
  ask: (question, chunkIds) => ipcRenderer.invoke(IPC_CHANNELS.ask, question, chunkIds),

  listArtifactTypes: () => ipcRenderer.invoke(IPC_CHANNELS.listArtifactTypes),
  generateArtifact: (type, topic, chunkIds) =>
    ipcRenderer.invoke(IPC_CHANNELS.generateArtifact, type, topic, chunkIds),
  saveArtifact: (input) => ipcRenderer.invoke(IPC_CHANNELS.saveArtifact, input),
  listArtifacts: () => ipcRenderer.invoke(IPC_CHANNELS.listArtifacts),
  readArtifact: (id) => ipcRenderer.invoke(IPC_CHANNELS.readArtifact, id)
}

contextBridge.exposeInMainWorld('productOS', api)
