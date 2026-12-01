const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
} catch (err) {
  console.warn('Auto-updater unavailable:', err.message);
}

let mainWindow = null;
let serverModule = null;

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1340,
    height: 860,
    minWidth: 960,
    minHeight: 650,
    title: 'WhatsApp Automation Hub - Developed by Sharief',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    autoHideMenuBar: true
  });

  // Load the running Express application on whichever port was bound
  mainWindow.loadURL(`http://localhost:${port}`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Check for updates once window is ready in production
  if (app.isPackaged && autoUpdater) {
    autoUpdater.checkForUpdatesAndNotify().catch((err) => {
      console.warn('Auto-updater check error:', err.message);
    });
  }
}

// Auto-updater event handling
if (autoUpdater) {
  autoUpdater.on('update-available', (info) => {
    if (mainWindow) {
      mainWindow.webContents.send('update-available', info.version);
    }
  });

  autoUpdater.on('update-downloaded', (info) => {
    dialog
      .showMessageBox({
        type: 'info',
        title: 'Update Ready',
        message: `Version ${info.version} has been downloaded. Restart now to install?`,
        buttons: ['Restart Now', 'Later']
      })
      .then((result) => {
        if (result.response === 0) {
          autoUpdater.quitAndInstall();
        }
      });
  });
}

let activePort = 3000;

function getUniqueFilePath(dir, filename) {
  const ext = path.extname(filename);
  const base = path.basename(filename, ext);
  let candidate = path.join(dir, filename);
  let counter = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${counter})${ext}`);
    counter++;
  }
  return candidate;
}

ipcMain.handle('save-excel-report', async (_event, { filename, base64Data, autoSave }) => {
  try {
    const downloadsDir = app.getPath('downloads');
    const safeName = (filename || 'WhatsApp_Report.xlsx').replace(/[<>:"/\\|?*]+/g, '_');
    const buffer = Buffer.from(base64Data, 'base64');

    if (autoSave) {
      const targetPath = getUniqueFilePath(downloadsDir, safeName);
      fs.writeFileSync(targetPath, buffer);
      return { success: true, filePath: targetPath };
    }

    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Excel Report',
      defaultPath: path.join(downloadsDir, safeName),
      filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }]
    });

    if (result.canceled || !result.filePath) {
      return { success: false, canceled: true };
    }

    fs.writeFileSync(result.filePath, buffer);
    return { success: true, filePath: result.filePath };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('open-report-file', async (_event, filePath) => {
  if (!filePath || !fs.existsSync(filePath)) {
    return { success: false, error: 'Report file not found' };
  }
  const errStr = await shell.openPath(filePath);
  if (errStr) return { success: false, error: errStr };
  return { success: true };
});

app.whenReady().then(async () => {
  try {
    // Store WhatsApp auth & cache inside writable userData when running packaged installer
    if (app.isPackaged) {
      process.env.WA_DATA_DIR = app.getPath('userData');
    }
    serverModule = require('./server.js');
    activePort = await serverModule.startServer(3000);
    console.log(`Electron launched server on port ${activePort}`);
    createWindow(activePort);
  } catch (err) {
    console.error('Failed to start internal server:', err);
    dialog.showErrorBox('Server Error', `Could not start internal server: ${err.message}`);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(activePort);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', async () => {
  if (serverModule && typeof serverModule.shutdownServer === 'function') {
    try {
      await serverModule.shutdownServer();
    } catch (e) {
      console.warn('Shutdown cleanup error:', e.message);
    }
  }
});
