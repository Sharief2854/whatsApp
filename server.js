const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const XLSX = require('xlsx');

const dataBaseDir = process.env.WA_DATA_DIR || __dirname;
const authDataPath = path.join(dataBaseDir, '.wwebjs_auth');
const cacheDataPath = path.join(dataBaseDir, '.wwebjs_cache');
const presetsFilePath = path.join(dataBaseDir, 'saved_presets.json');

function readSavedPresets() {
  try {
    if (!fs.existsSync(presetsFilePath)) {
      return { groupPresets: [], numberPresets: [] };
    }
    const raw = fs.readFileSync(presetsFilePath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      groupPresets: Array.isArray(parsed.groupPresets) ? parsed.groupPresets : [],
      numberPresets: Array.isArray(parsed.numberPresets) ? parsed.numberPresets : []
    };
  } catch (err) {
    console.warn('Error reading saved presets:', err.message);
    return { groupPresets: [], numberPresets: [] };
  }
}

function writeSavedPresets(data) {
  fs.mkdirSync(dataBaseDir, { recursive: true });
  fs.writeFileSync(presetsFilePath, JSON.stringify(data, null, 2), 'utf8');
}

function resolveBrowserExecutablePath() {
  if (process.env.PUPPETEER_EXECUTABLE_PATH && fs.existsSync(process.env.PUPPETEER_EXECUTABLE_PATH)) {
    return process.env.PUPPETEER_EXECUTABLE_PATH;
  }

  try {
    const puppeteer = require('puppeteer');
    if (puppeteer && typeof puppeteer.executablePath === 'function') {
      const pupPath = puppeteer.executablePath();
      if (pupPath && fs.existsSync(pupPath)) {
        return pupPath;
      }
    }
  } catch (e) {}

  const candidates = [];
  if (process.platform === 'win32') {
    const pf = process.env.PROGRAMFILES || 'C:\\Program Files';
    const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    const localAppData = process.env.LOCALAPPDATA || '';
    candidates.push(
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      localAppData ? path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      localAppData ? path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : '',
      path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      localAppData ? path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') : ''
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
    );
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  }

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 64 * 1024 * 1024 } // 64 MB max per file
});

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.3gp': 'video/3gpp',
  '.avi': 'video/x-msvideo',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.zip': 'application/zip',
  '.rar': 'application/vnd.rar',
  '.7z': 'application/x-7z-compressed',
  '.apk': 'application/vnd.android.package-archive'
};

function resolveMimeType(filename, rawMime) {
  const cleanMime = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (cleanMime && cleanMime !== 'application/octet-stream') {
    return cleanMime;
  }
  const ext = path.extname(filename || '').toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

const INLINE_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const INLINE_VIDEO_MIMES = new Set(['video/mp4', 'video/3gpp', 'video/quicktime']);
const INLINE_AUDIO_MIMES = new Set(['audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/mp4', 'audio/aac']);
const MAX_INLINE_MEDIA_BYTES = 16 * 1024 * 1024; // WhatsApp inline media cap (~16MB); larger or other files must be sent as documents

function shouldSendAsDocument(mimetype, sizeBytes, forceAsDocument) {
  if (forceAsDocument) return true;
  if (INLINE_IMAGE_MIMES.has(mimetype) && sizeBytes <= MAX_INLINE_MEDIA_BYTES) return false;
  if (INLINE_VIDEO_MIMES.has(mimetype) && sizeBytes <= MAX_INLINE_MEDIA_BYTES) return false;
  if (INLINE_AUDIO_MIMES.has(mimetype) && sizeBytes <= MAX_INLINE_MEDIA_BYTES) return false;
  return true;
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let client = null;
let isAddingActive = false;
let shouldStopAdding = false;
let latestQrDataUrl = null;
let isClientReady = false;
let latestTaskReport = null;

// Initialize WhatsApp Web Client
function initWhatsAppClient() {
  isClientReady = false;
  latestQrDataUrl = null;

  if (client) {
    try {
      client.destroy();
    } catch (e) {
      console.error('Error destroying client:', e);
    }
  }

  io.emit('log', { message: 'Initializing WhatsApp Web engine (Chromium)...', type: 'info' });

  const puppeteerOptions = {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--no-first-run',
      '--no-zygote',
      '--disable-gpu'
    ]
  };

  if (process.env.PUPPETEER_EXECUTABLE_PATH) {
    puppeteerOptions.executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
  } else {
    const resolvedBrowser = resolveBrowserExecutablePath();
    if (resolvedBrowser) {
      puppeteerOptions.executablePath = resolvedBrowser;
      console.log('Using browser executable:', resolvedBrowser);
    } else {
      const msg = 'No Chrome or Microsoft Edge installation was found. Please install Google Chrome or Microsoft Edge.';
      console.error(msg);
      io.emit('log', { message: msg, type: 'error' });
    }
  }

  fs.mkdirSync(authDataPath, { recursive: true });
  fs.mkdirSync(cacheDataPath, { recursive: true });

  client = new Client({
    authStrategy: new LocalAuth({ dataPath: authDataPath }),
    webVersionCache: {
      type: 'local',
      path: cacheDataPath
    },
    puppeteer: puppeteerOptions
  });

  client.on('qr', async (qr) => {
    try {
      console.log('Received QR event from WhatsApp Web');
      latestQrDataUrl = await qrcode.toDataURL(qr);
      isClientReady = false;
      io.emit('qr', latestQrDataUrl);
      io.emit('log', { message: 'New QR Code generated. Scan from your phone.', type: 'info' });
    } catch (err) {
      console.error('QR code generation error:', err);
    }
  });

  client.on('loading_screen', (percent, message) => {
    console.log(`Loading WhatsApp Web: ${percent}% - ${message}`);
    io.emit('log', { message: `Loading session: ${percent}% - ${message}`, type: 'info' });
  });

  client.on('change_state', (state) => {
    console.log('WhatsApp state changed:', state);
    io.emit('log', { message: `State changed: ${state}`, type: 'info' });
  });

  client.on('ready', () => {
    console.log('WhatsApp Web Client is ready!');
    isClientReady = true;
    latestQrDataUrl = null;
    io.emit('ready');
    io.emit('log', { message: 'WhatsApp session connected successfully!', type: 'success' });
  });

  client.on('authenticated', () => {
    console.log('WhatsApp session authenticated');
    io.emit('log', { message: 'Session authenticated.', type: 'info' });
  });

  client.on('auth_failure', (msg) => {
    console.error('WhatsApp Auth failure:', msg);
    isClientReady = false;
    io.emit('disconnected', msg);
    io.emit('log', { message: `Authentication failure: ${msg}`, type: 'error' });
  });

  client.on('disconnected', (reason) => {
    console.warn('WhatsApp Disconnected:', reason);
    isClientReady = false;
    io.emit('disconnected', reason);
    io.emit('log', { message: `Disconnected: ${reason}`, type: 'error' });
  });

  console.log('Starting client.initialize()...');
  client.initialize().catch((err) => {
    console.error('Initialization error:', err);
    io.emit('log', { message: `Client init error: ${err.message}`, type: 'error' });
  });
}

// REST Endpoints
app.get('/api/groups', async (req, res) => {
  if (!client || !client.pupPage) {
    return res.status(400).json({ success: false, error: 'WhatsApp client is still initializing. Please wait a moment.' });
  }

  try {
    const groups = await client.pupPage.evaluate(() => {
      try {
        if (!window.require) return null;
        const collections = window.require('WAWebCollections');
        if (!collections || !collections.Chat) return null;
        const models = collections.Chat.getModelsArray();
        return models
          .filter((c) => {
            if (!c) return false;
            const cid = c.id ? (c.id._serialized || c.id.$1) : '';
            return c.isGroup || (cid && cid.endsWith('@g.us'));
          })
          .map((c) => ({
            id: c.id ? (c.id._serialized || c.id.$1 || '') : '',
            name: c.formattedTitle || c.name || (c.contact ? c.contact.name : 'Unnamed Group'),
            participantsCount: c.groupMetadata && c.groupMetadata.participants ? c.groupMetadata.participants.length : 0
          }))
          .filter((g) => g.id);
      } catch (innerErr) {
        return null;
      }
    });

    if (!groups) {
      return res.status(503).json({ success: false, error: 'WhatsApp Web is still loading chat data. Please retry in a few seconds.' });
    }

    res.json({ success: true, groups });
  } catch (err) {
    console.error('Error fetching groups:', err);
    res.status(500).json({ success: false, error: err.message || err.toString() });
  }
});

app.post('/api/start-add', async (req, res) => {
  const { groupId, numbers, delaySeconds = 8, batchSize = 1 } = req.body;

  if (!client || !isClientReady) {
    return res.status(400).json({ success: false, error: 'WhatsApp client is not connected yet' });
  }
  if (isAddingActive) {
    return res.status(400).json({ success: false, error: 'An addition task is already running' });
  }
  if (!groupId || !numbers || !numbers.length) {
    return res.status(400).json({ success: false, error: 'Invalid parameters provided' });
  }

  isAddingActive = true;
  shouldStopAdding = false;
  res.json({ success: true, message: 'Process started' });

  // Execute background addition process
  (async () => {
    const startedAt = new Date().toLocaleString();
    const reportResults = [];
    let groupName = 'WhatsApp Group';
    let successCount = 0;
    let failedCount = 0;
    const total = numbers.length;
    let processed = 0;

    try {
      // 1. Get group basic info directly without triggering getChatById/getChatModel serialization
      const groupInfo = await client.pupPage.evaluate((gId) => {
        try {
          const chatCollection = window.require('WAWebCollections').Chat;
          const chat = chatCollection ? chatCollection.get(gId) : null;
          return {
            name: chat ? (chat.formattedTitle || chat.name || 'WhatsApp Group') : 'WhatsApp Group',
            isAdmin: chat && chat.iAmAdmin ? chat.iAmAdmin() : true
          };
        } catch (e) {
          return { name: 'WhatsApp Group', isAdmin: true };
        }
      }, groupId);
      groupName = groupInfo.name || 'WhatsApp Group';

      io.emit('progress', { current: 0, total });
      io.emit('log', { message: `Target group: "${groupName}". Total numbers: ${total}`, type: 'info' });

      for (let i = 0; i < total; i += batchSize) {
        if (shouldStopAdding) {
          io.emit('log', { message: 'Process was manually stopped by user.', type: 'warning' });
          break;
        }

        const batch = numbers.slice(i, i + batchSize);

        for (const rawNumber of batch) {
          if (shouldStopAdding) break;

          const cleanNum = rawNumber.replace(/\D/g, '');
          const participantId = `${cleanNum}@c.us`;

          io.emit('log', { message: `Adding +${cleanNum}...`, type: 'info' });

          let itemStatus = 'Failed';
          let itemReason = 'Unknown error';
          let itemCode = 500;

          try {
            // Direct participant add via WhatsApp internal RPC
            const result = await client.pupPage.evaluate(async (gId, pId) => {
              try {
                const groupWid = window.require('WAWebWidFactory').createWid(gId);
                const participantWid = window.require('WAWebWidFactory').createWid(pId);

                // Check if user exists on WhatsApp
                const exists = await window.require('WAWebQueryExistsJob').queryWidExists(participantWid);
                if (!exists || !exists.wid) {
                  return { code: 404, message: 'Number is not registered on WhatsApp' };
                }

                // Call the add RPC
                const rpc = await window.WWebJS.getAddParticipantsRpcResult(groupWid, participantWid);
                const code = rpc ? rpc.code : 400;

                const codeMessages = {
                  200: 'Added to group successfully',
                  403: 'Privacy settings restrict direct add (Invite link sent)',
                  404: 'Phone number is not registered on WhatsApp',
                  408: 'Recently left the group; cannot add directly',
                  409: 'Already a group member',
                  417: 'Cannot be added to community directly',
                  419: 'Group is full'
                };

                return {
                  code: code || 200,
                  message: codeMessages[code] || (code === 200 ? 'Added to group successfully' : `Result code ${code}`)
                };
              } catch (evalErr) {
                return { code: 500, message: evalErr.message || evalErr.toString() };
              }
            }, groupId, participantId);

            itemCode = result.code;
            itemReason = result.message;

            if (result.code === 200) {
              itemStatus = 'Success';
              successCount++;
              io.emit('log', { message: `+${cleanNum}: Successfully added to group!`, type: 'success' });
            } else {
              itemStatus = 'Failed';
              failedCount++;
              if (result.code === 403) {
                io.emit('log', { message: `+${cleanNum}: Privacy restricted. Sent group invite.`, type: 'warning' });
              } else if (result.code === 409) {
                io.emit('log', { message: `+${cleanNum}: Already a group member.`, type: 'info' });
              } else if (result.code === 404) {
                io.emit('log', { message: `+${cleanNum}: Not registered on WhatsApp.`, type: 'error' });
              } else {
                io.emit('log', { message: `+${cleanNum}: ${result.message}`, type: 'warning' });
              }
            }
          } catch (numErr) {
            itemStatus = 'Failed';
            itemCode = 500;
            itemReason = numErr.message || String(numErr);
            failedCount++;
            io.emit('log', { message: `+${cleanNum} failed: ${itemReason}`, type: 'error' });
          }

          reportResults.push({
            index: reportResults.length + 1,
            recipient: `+${cleanNum}`,
            identifier: cleanNum,
            type: 'Phone Number',
            targetGroup: groupName,
            status: itemStatus,
            reason: itemReason,
            code: itemCode,
            timestamp: new Date().toLocaleString()
          });

          processed++;
          io.emit('progress', { current: processed, total });

          // Inter-number pacing
          if (processed < total && !shouldStopAdding) {
            io.emit('log', { message: `Waiting ${delaySeconds}s (anti-ban pacing)...`, type: 'info' });
            await new Promise((r) => setTimeout(r, delaySeconds * 1000));
          }
        }
      }

      // Include unprocessed numbers if stopped early so full batch accounts cleanly
      if (shouldStopAdding && reportResults.length < total) {
        for (let k = reportResults.length; k < total; k++) {
          const cleanNum = String(numbers[k]).replace(/\D/g, '');
          failedCount++;
          reportResults.push({
            index: reportResults.length + 1,
            recipient: `+${cleanNum}`,
            identifier: cleanNum,
            type: 'Phone Number',
            targetGroup: groupName,
            status: 'Failed',
            reason: 'Stopped by user before processing',
            code: 0,
            timestamp: new Date().toLocaleString()
          });
        }
      }

      latestTaskReport = {
        id: Date.now(),
        taskType: 'add_members',
        taskLabel: `Add Members to "${groupName}"`,
        targetSummary: groupName,
        startedAt,
        finishedAt: new Date().toLocaleString(),
        stoppedEarly: shouldStopAdding,
        total,
        processed,
        successCount,
        failedCount,
        results: reportResults
      };

      io.emit('log', {
        message: `Add Members finished: ${successCount} successful, ${failedCount} unsuccessful.`,
        type: successCount > 0 ? 'success' : 'warning'
      });
      io.emit('task_report', latestTaskReport);
    } catch (err) {
      console.error('Fatal execution error:', err);
      io.emit('log', { message: `Fatal execution error: ${err.message || err.toString()}`, type: 'error' });
      if (reportResults.length > 0) {
        latestTaskReport = {
          id: Date.now(),
          taskType: 'add_members',
          taskLabel: `Add Members to "${groupName}"`,
          targetSummary: groupName,
          startedAt,
          finishedAt: new Date().toLocaleString(),
          stoppedEarly: true,
          total,
          processed,
          successCount,
          failedCount,
          results: reportResults
        };
        io.emit('task_report', latestTaskReport);
      }
    } finally {
      isAddingActive = false;
      shouldStopAdding = false;
      io.emit('completed', latestTaskReport);
    }
  })();
});

app.post('/api/stop-add', (req, res) => {
  shouldStopAdding = true;
  res.json({ success: true, message: 'Stop signal sent' });
});

let isMessagingActive = false;
let shouldStopMessaging = false;

const handleBulkUpload = (req, res, next) => {
  upload.array('attachments', 10)(req, res, (err) => {
    if (err) {
      return res.status(400).json({ success: false, error: `File upload error: ${err.message}` });
    }
    next();
  });
};

app.post('/api/send-bulk', handleBulkUpload, async (req, res) => {
  if (!client || !isClientReady) {
    return res.status(400).json({ success: false, error: 'WhatsApp client is not connected yet' });
  }

  const targetType = req.body.targetType;
  let targets = req.body.targets;
  if (typeof targets === 'string') {
    try {
      targets = JSON.parse(targets);
    } catch (e) {
      return res.status(400).json({ success: false, error: 'Invalid targets format' });
    }
  }
  const message = (req.body.message || '').trim();
  const delaySeconds = parseInt(req.body.delaySeconds, 10) || 6;
  const forceAsDocument = req.body.sendAsDocument === 'true' || req.body.sendAsDocument === true;
  const files = req.files || [];

  if (isMessagingActive) {
    return res.status(400).json({ success: false, error: 'A messaging task is already running' });
  }
  if (!Array.isArray(targets) || !targets.length) {
    return res.status(400).json({ success: false, error: 'No recipients provided' });
  }
  if (!message && files.length === 0) {
    return res.status(400).json({ success: false, error: 'Please provide a message or attach at least one file' });
  }

  // Pre-build MessageMedia objects once before iterating recipients
  const mediaItems = files.map((file) => {
    const mimetype = resolveMimeType(file.originalname, file.mimetype);
    const asDocument = shouldSendAsDocument(mimetype, file.size, forceAsDocument);
    const base64Data = file.buffer.toString('base64');
    return {
      media: new MessageMedia(mimetype, base64Data, file.originalname, file.size),
      filename: file.originalname,
      mimetype,
      asDocument
    };
  });

  isMessagingActive = true;
  shouldStopMessaging = false;
  res.json({ success: true, message: 'Bulk messaging started' });

  (async () => {
    const startedAt = new Date().toLocaleString();
    const reportResults = [];
    const total = targets.length;
    const attachmentNames = mediaItems.length ? mediaItems.map((m) => m.filename).join(', ') : 'None';
    let sentCount = 0;
    let failedCount = 0;
    let processed = 0;

    try {
      io.emit('progress', { current: 0, total });
      const attachSummary = mediaItems.length
        ? ` with ${mediaItems.length} file(s): ${attachmentNames}`
        : '';
      io.emit('log', { message: `Started sending messages${attachSummary} to ${total} ${targetType === 'groups' ? 'groups' : 'numbers'}...`, type: 'info' });

      for (let i = 0; i < total; i++) {
        if (shouldStopMessaging) {
          io.emit('log', { message: 'Messaging process stopped by user.', type: 'warning' });
          break;
        }

        const target = targets[i];
        let chatId = '';
        let displayName = '';
        let identifier = '';

        if (targetType === 'groups') {
          chatId = target.id;
          displayName = target.name || target.id;
          identifier = target.id;
        } else {
          const cleanNum = String(target).replace(/\D/g, '');
          chatId = `${cleanNum}@c.us`;
          displayName = `+${cleanNum}`;
          identifier = cleanNum;
        }

        let itemStatus = 'Failed';
        let itemReason = 'Unknown error';

        try {
          // Verify individual phone number exists on WhatsApp & resolve canonical WID
          if (targetType !== 'groups') {
            try {
              const wid = await client.getNumberId(chatId);
              if (!wid) {
                throw new Error('Number is not registered on WhatsApp');
              }
              const resolvedChatId =
                wid._serialized ||
                wid.$1 ||
                (wid.user && wid.server ? `${wid.user}@${wid.server}` : '');
              if (resolvedChatId) {
                chatId = resolvedChatId;
              }
            } catch (widErr) {
              if (widErr.message === 'Number is not registered on WhatsApp') {
                throw widErr;
              }
              // Proceed with constructed chatId if lookup itself errored transiently
            }
          }

          io.emit('log', { message: `Sending to ${displayName}...`, type: 'info' });
          if (mediaItems.length === 0) {
            const sent = await client.sendMessage(chatId, message, { sendSeen: false });
            if (!sent) throw new Error('Chat could not be opened on WhatsApp');
          } else {
            let textSentSeparately = false;
            for (let mIdx = 0; mIdx < mediaItems.length; mIdx++) {
              const item = mediaItems[mIdx];
              const isInlineAudio = item.mimetype.startsWith('audio/') && !item.asDocument;
              const sendOpts = {
                sendSeen: false,
                sendMediaAsDocument: item.asDocument
              };
              if (mIdx === 0 && message && !isInlineAudio) {
                sendOpts.caption = message;
              }
              io.emit('log', {
                message: `  → Uploading ${item.filename}${item.asDocument ? ' (Document)' : ''} to ${displayName}...`,
                type: 'info'
              });
              const sentMedia = await client.sendMessage(chatId, item.media, sendOpts);
              if (!sentMedia) throw new Error(`Failed to send attachment "${item.filename}"`);

              if (mIdx === 0 && message && isInlineAudio && !textSentSeparately) {
                await new Promise((r) => setTimeout(r, 400));
                await client.sendMessage(chatId, message, { sendSeen: false });
                textSentSeparately = true;
              }
              if (mIdx + 1 < mediaItems.length) {
                await new Promise((r) => setTimeout(r, 500));
              }
            }
          }
          io.emit('log', { message: `Message delivered to ${displayName}`, type: 'success' });
          itemStatus = 'Success';
          itemReason = mediaItems.length
            ? `Delivered message & ${mediaItems.length} attachment(s)`
            : 'Delivered successfully';
          sentCount++;
        } catch (sendErr) {
          itemStatus = 'Failed';
          itemReason = sendErr.message || String(sendErr);
          failedCount++;
          io.emit('log', { message: `Failed for ${displayName}: ${itemReason}`, type: 'error' });
        }

        reportResults.push({
          index: reportResults.length + 1,
          recipient: displayName,
          identifier,
          type: targetType === 'groups' ? 'Group' : 'Phone Number',
          attachments: attachmentNames,
          status: itemStatus,
          reason: itemReason,
          timestamp: new Date().toLocaleString()
        });

        processed++;
        io.emit('progress', { current: processed, total });

        // Safe pacing between messages
        if (i + 1 < total && !shouldStopMessaging) {
          io.emit('log', { message: `Waiting ${delaySeconds}s before next message...`, type: 'info' });
          await new Promise((r) => setTimeout(r, delaySeconds * 1000));
        }
      }

      // Include unprocessed targets if user stopped mid-run
      if (shouldStopMessaging && reportResults.length < total) {
        for (let k = reportResults.length; k < total; k++) {
          const target = targets[k];
          const isGroup = targetType === 'groups';
          const cleanNum = isGroup ? '' : String(target).replace(/\D/g, '');
          failedCount++;
          reportResults.push({
            index: reportResults.length + 1,
            recipient: isGroup ? (target.name || target.id) : `+${cleanNum}`,
            identifier: isGroup ? target.id : cleanNum,
            type: isGroup ? 'Group' : 'Phone Number',
            attachments: attachmentNames,
            status: 'Failed',
            reason: 'Stopped by user before sending',
            timestamp: new Date().toLocaleString()
          });
        }
      }

      latestTaskReport = {
        id: Date.now(),
        taskType: 'bulk_message',
        taskLabel: `Bulk Message (${targetType === 'groups' ? 'WhatsApp Groups' : 'Phone Numbers'})`,
        targetSummary: `${total} ${targetType === 'groups' ? 'Groups' : 'Numbers'}`,
        attachments: attachmentNames,
        startedAt,
        finishedAt: new Date().toLocaleString(),
        stoppedEarly: shouldStopMessaging,
        total,
        processed,
        successCount: sentCount,
        failedCount,
        results: reportResults
      };

      io.emit('log', {
        message: `Bulk message run finished: ${sentCount} successful, ${failedCount} unsuccessful.`,
        type: sentCount > 0 ? 'success' : 'warning'
      });
      io.emit('task_report', latestTaskReport);
    } catch (err) {
      console.error('Fatal messaging error:', err);
      io.emit('log', { message: `Fatal messaging error: ${err.message || String(err)}`, type: 'error' });
      if (reportResults.length > 0) {
        latestTaskReport = {
          id: Date.now(),
          taskType: 'bulk_message',
          taskLabel: `Bulk Message (${targetType === 'groups' ? 'WhatsApp Groups' : 'Phone Numbers'})`,
          targetSummary: `${total} ${targetType === 'groups' ? 'Groups' : 'Numbers'}`,
          attachments: attachmentNames,
          startedAt,
          finishedAt: new Date().toLocaleString(),
          stoppedEarly: true,
          total,
          processed,
          successCount: sentCount,
          failedCount,
          results: reportResults
        };
        io.emit('task_report', latestTaskReport);
      }
    } finally {
      isMessagingActive = false;
      shouldStopMessaging = false;
      io.emit('completed', latestTaskReport);
    }
  })();
});

app.post('/api/stop-send', (req, res) => {
  shouldStopMessaging = true;
  res.json({ success: true, message: 'Stop messaging signal sent' });
});

app.post('/api/restart', (req, res) => {
  initWhatsAppClient();
  res.json({ success: true, message: 'Client restarting' });
});

app.post('/api/logout', async (req, res) => {
  try {
    io.emit('log', { message: 'Logging out and resetting session...', type: 'warning' });
    if (client) {
      try {
        await client.logout();
      } catch (logoutErr) {
        console.warn('client.logout() notice:', logoutErr.message);
      }
      try {
        await client.destroy();
      } catch (destroyErr) {
        console.warn('client.destroy() notice:', destroyErr.message);
      }
      client = null;
    }

    // Clear saved auth directory
    if (fs.existsSync(authDataPath)) {
      fs.rmSync(authDataPath, { recursive: true, force: true });
    }

    io.emit('disconnected', 'Logged out successfully');
    io.emit('log', { message: 'Logged out. Initializing fresh QR session...', type: 'info' });

    // Re-initialize to prompt a clean QR code
    initWhatsAppClient();
    res.json({ success: true, message: 'Logged out successfully' });
  } catch (err) {
    console.error('Logout error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

function buildReportFilename(report) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const prefix = report && report.taskType === 'add_members'
    ? 'WhatsApp_Group_Add_Report'
    : 'WhatsApp_Bulk_Message_Report';
  return `${prefix}_${stamp}.xlsx`;
}

function buildReportWorkbookBuffer(report) {
  const mapRow = (item) => {
    const row = {
      '#': item.index,
      'Recipient / Phone': item.recipient,
      'Type': item.type || 'Phone Number',
      'Status': item.status === 'Success' ? 'Successful' : 'Unsuccessful',
      'Reason / Details': item.reason || ''
    };
    if (report.taskType === 'add_members') {
      row['Target Group'] = item.targetGroup || report.targetSummary || '';
    } else if (item.attachments && item.attachments !== 'None') {
      row['Attachments'] = item.attachments;
    }
    row['Timestamp'] = item.timestamp || '';
    return row;
  };

  const results = Array.isArray(report.results) ? report.results : [];
  const allRows = results.map(mapRow);
  const successRows = results.filter((x) => x.status === 'Success').map(mapRow);
  const failedRows = results.filter((x) => x.status !== 'Success').map(mapRow);

  const summaryRows = [
    { Field: 'Task', Value: report.taskLabel || report.taskType },
    { Field: 'Target', Value: report.targetSummary || '' },
    { Field: 'Started At', Value: report.startedAt || '' },
    { Field: 'Finished At', Value: report.finishedAt || '' },
    { Field: 'Stopped Early', Value: report.stoppedEarly ? 'Yes' : 'No' },
    { Field: 'Total Items', Value: report.total },
    { Field: 'Successful Count', Value: report.successCount },
    { Field: 'Unsuccessful Count', Value: report.failedCount }
  ];
  if (report.attachments) {
    summaryRows.push({ Field: 'Attachments', Value: report.attachments });
  }

  const wb = XLSX.utils.book_new();
  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 22 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Summary');

  const appendResultSheet = (rows, sheetName, emptyMessage) => {
    const ws = rows.length
      ? XLSX.utils.json_to_sheet(rows)
      : XLSX.utils.json_to_sheet([{ Info: emptyMessage }]);
    ws['!cols'] = [{ wch: 6 }, { wch: 26 }, { wch: 15 }, { wch: 16 }, { wch: 48 }, { wch: 28 }, { wch: 24 }];
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  };

  appendResultSheet(successRows, 'Successful', 'No successful entries in this run.');
  appendResultSheet(failedRows, 'Unsuccessful', 'No failed or error entries in this run!');
  appendResultSheet(allRows, 'All Results', 'No records found.');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

app.get('/api/status', (req, res) => {
  res.json({
    connected: isClientReady,
    hasQr: !!latestQrDataUrl,
    qr: latestQrDataUrl,
    supportsAttachments: true,
    supportsReports: true,
    supportsPresets: true,
    hasReport: !!latestTaskReport
  });
});

// Saved Group Batches & Number Lists (persistent in WA_DATA_DIR/saved_presets.json)
function upsertPresetItem(key, idPrefix, name, payloadBuilder) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new Error('Preset name is required');
  }
  const presets = readSavedPresets();
  const list = presets[key];
  const existingIdx = list.findIndex((p) => (p.name || '').toLowerCase() === cleanName.toLowerCase());
  const nowIso = new Date().toISOString();

  const item = {
    id: existingIdx >= 0 ? list[existingIdx].id : `${idPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    ...payloadBuilder(),
    updatedAt: nowIso
  };

  if (existingIdx >= 0) {
    list[existingIdx] = item;
  } else {
    list.unshift(item);
  }
  writeSavedPresets(presets);
  return { item, list };
}

function deletePresetItem(key, id) {
  const presets = readSavedPresets();
  presets[key] = presets[key].filter((p) => p.id !== id);
  writeSavedPresets(presets);
  return presets[key];
}

app.get('/api/presets', (req, res) => {
  const presets = readSavedPresets();
  res.json({
    success: true,
    groupPresets: presets.groupPresets,
    numberPresets: presets.numberPresets
  });
});

app.post('/api/presets/groups', (req, res) => {
  try {
    const { name, groups } = req.body || {};
    if (!Array.isArray(groups) || groups.length === 0) {
      return res.status(400).json({ success: false, error: 'Select at least one group to save' });
    }
    const dedupMap = new Map();
    groups.forEach((g) => {
      if (g && g.id) {
        dedupMap.set(g.id, {
          id: String(g.id),
          name: String(g.name || g.id),
          participantsCount: Number(g.participantsCount) || 0
        });
      }
    });
    const cleanGroups = Array.from(dedupMap.values());
    if (!cleanGroups.length) {
      return res.status(400).json({ success: false, error: 'No valid groups provided' });
    }
    const { item, list } = upsertPresetItem('groupPresets', 'gp', name, () => ({ groups: cleanGroups }));
    res.json({ success: true, preset: item, groupPresets: list });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.delete('/api/presets/groups/:id', (req, res) => {
  const list = deletePresetItem('groupPresets', req.params.id);
  res.json({ success: true, groupPresets: list });
});

app.post('/api/presets/numbers', (req, res) => {
  try {
    const { name, numbers } = req.body || {};
    if (!Array.isArray(numbers) || numbers.length === 0) {
      return res.status(400).json({ success: false, error: 'Provide at least one phone number to save' });
    }
    const cleanedSet = new Set();
    numbers.forEach((n) => {
      const digits = String(n).replace(/\D/g, '');
      if (digits.length >= 10) cleanedSet.add(digits);
    });
    const cleanNumbers = Array.from(cleanedSet);
    if (!cleanNumbers.length) {
      return res.status(400).json({ success: false, error: 'No valid phone numbers found to save' });
    }
    const { item, list } = upsertPresetItem('numberPresets', 'np', name, () => ({ numbers: cleanNumbers }));
    res.json({ success: true, preset: item, numberPresets: list });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.delete('/api/presets/numbers/:id', (req, res) => {
  const list = deletePresetItem('numberPresets', req.params.id);
  res.json({ success: true, numberPresets: list });
});

app.get('/api/last-report', (req, res) => {
  res.json({
    success: true,
    report: latestTaskReport
  });
});

app.get('/api/export-report', (req, res) => {
  if (!latestTaskReport || !Array.isArray(latestTaskReport.results)) {
    return res.status(404).json({ success: false, error: 'No task report available to export yet' });
  }
  const filename = buildReportFilename(latestTaskReport);
  const buffer = buildReportWorkbookBuffer(latestTaskReport);

  if (req.query.format === 'base64') {
    return res.json({
      success: true,
      filename,
      base64Data: buffer.toString('base64')
    });
  }

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buffer);
});

// Ensure /api/* routes always return JSON even on 404 or unexpected errors
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

app.use((err, req, res, next) => {
  console.error('Unhandled API error:', err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({
    success: false,
    error: err.message || 'Internal server error'
  });
});

io.on('connection', (socket) => {
  if (isClientReady) {
    socket.emit('ready');
  } else if (latestQrDataUrl) {
    socket.emit('qr', latestQrDataUrl);
  }
  if (latestTaskReport) {
    socket.emit('task_report', latestTaskReport);
  }
});

function startServer(preferredPort = 3000) {
  return new Promise((resolve, reject) => {
    let port = preferredPort;

    const tryListen = () => {
      const s = server.listen(port, () => {
        console.log(`Server listening on http://localhost:${port}`);
        initWhatsAppClient();
        resolve(port);
      });

      s.once('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          console.warn(`Port ${port} in use, trying port ${port + 1}...`);
          port++;
          tryListen();
        } else {
          reject(err);
        }
      });
    };

    tryListen();
  });
}

// If run directly via node server.js
if (require.main === module) {
  const defaultPort = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
  startServer(defaultPort).catch(console.error);
}

async function shutdownServer() {
  if (client) {
    try {
      await client.destroy();
    } catch (e) {}
    client = null;
  }
  if (server && server.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
}

module.exports = { startServer, shutdownServer };
