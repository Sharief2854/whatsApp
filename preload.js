const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  onUpdateAvailable: (callback) => ipcRenderer.on('update-available', (_event, value) => callback(value)),
  saveExcelReport: (payload) => ipcRenderer.invoke('save-excel-report', payload),
  openReportFile: (filePath) => ipcRenderer.invoke('open-report-file', filePath)
});
