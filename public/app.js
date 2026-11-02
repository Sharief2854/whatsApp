const socket = io();

let isConnected = false;
let isProcessing = false;
let allGroups = [];

// DOM Elements
const connectionStatusBadge = document.getElementById('connectionStatusBadge');
const headerLogoutBtn = document.getElementById('headerLogoutBtn');
const scannerView = document.getElementById('scannerView');
const dashboardView = document.getElementById('dashboardView');
const qrImage = document.getElementById('qrImage');
const qrSpinner = document.getElementById('qrSpinner');
const qrStatusText = document.getElementById('qrStatusText');
const logoutBtn = document.getElementById('logoutBtn');
const logBox = document.getElementById('logBox');
const progressBar = document.getElementById('progressBar');
const progressText = document.getElementById('progressText');
const progressPercent = document.getElementById('progressPercent');

// Tab 1 Elements: Add Members
const groupSelect = document.getElementById('groupSelect');
const groupSearchInput = document.getElementById('groupSearchInput');
const groupCountText = document.getElementById('groupCountText');
const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');

// Tab 2 Elements: Bulk Message
const targetRadioNumbers = document.getElementById('targetRadioNumbers');
const targetRadioGroups = document.getElementById('targetRadioGroups');
const msgNumbersSection = document.getElementById('msgNumbersSection');
const msgGroupsSection = document.getElementById('msgGroupsSection');
const msgGroupSearch = document.getElementById('msgGroupSearch');
const groupChecklist = document.getElementById('groupChecklist');
const selectedGroupsCount = document.getElementById('selectedGroupsCount');
const messageBody = document.getElementById('messageBody');
const sendBtn = document.getElementById('sendBtn');
const stopSendBtn = document.getElementById('stopSendBtn');

// Electron Auto-Updater notification handling
if (window.electronAPI && window.electronAPI.onUpdateAvailable) {
  window.electronAPI.onUpdateAvailable((version) => {
    const banner = document.getElementById('updateBanner');
    const bannerText = document.getElementById('updateBannerText');
    if (banner && bannerText) {
      bannerText.textContent = `A new version (v${version}) is available and is downloading in the background.`;
      banner.classList.remove('d-none');
    }
  });
}

// Logger helper
function appendLog(message, type = 'info') {
  const item = document.createElement('div');
  item.className = 'log-item';
  const timestamp = new Date().toLocaleTimeString();

  if (type === 'error') {
    item.className += ' text-danger';
  } else if (type === 'success') {
    item.className += ' text-success';
  } else if (type === 'warning') {
    item.className += ' text-warning';
  } else {
    item.className += ' text-info';
  }

  item.textContent = `[${timestamp}] ${message}`;
  logBox.appendChild(item);
  logBox.scrollTop = logBox.scrollHeight;
}

function clearLogs() {
  logBox.innerHTML = '';
}

// Socket Events
socket.on('connect', async () => {
  appendLog('Connected to backend server.', 'info');
  // Check initial WhatsApp connection status
  try {
    const res = await fetch('/api/status');
    const data = await res.json();
    if (data.connected) {
      setConnectedState();
    } else if (data.hasQr && data.qr) {
      setQrState(data.qr);
    } else {
      setWaitingState();
    }
  } catch (e) {
    console.error('Failed to fetch initial status:', e);
    setWaitingState();
  }
});

function setConnectedState() {
  isConnected = true;
  if (scannerView) scannerView.classList.add('d-none');
  if (dashboardView) dashboardView.classList.remove('d-none');
  if (headerLogoutBtn) headerLogoutBtn.classList.remove('d-none');
  
  if (qrImage) qrImage.style.display = 'none';
  if (qrSpinner) qrSpinner.style.display = 'none';
  if (connectionStatusBadge) {
    connectionStatusBadge.innerHTML = '<span class="badge bg-success px-3 py-2"><i class="bi bi-check-circle-fill me-1"></i> Connected</span>';
  }
  if (logoutBtn) logoutBtn.disabled = false;
  if (headerLogoutBtn) headerLogoutBtn.disabled = false;
  disableActions(false);
  fetchGroups();
}

function setQrState(url) {
  isConnected = false;
  if (dashboardView) dashboardView.classList.add('d-none');
  if (scannerView) scannerView.classList.remove('d-none');
  if (headerLogoutBtn) headerLogoutBtn.classList.add('d-none');
  
  if (qrImage) {
    qrImage.src = url;
    qrImage.style.display = 'block';
  }
  if (qrSpinner) qrSpinner.style.display = 'none';
  if (qrStatusText) qrStatusText.textContent = 'Scan this QR code with WhatsApp';
  if (connectionStatusBadge) {
    connectionStatusBadge.innerHTML = '<span class="badge bg-warning text-dark px-3 py-2"><i class="bi bi-qr-code me-1"></i> Scan QR Code</span>';
  }
  if (logoutBtn) logoutBtn.disabled = true;
  disableActions(true);
}

function setWaitingState() {
  isConnected = false;
  if (dashboardView) dashboardView.classList.add('d-none');
  if (scannerView) scannerView.classList.remove('d-none');
  if (headerLogoutBtn) headerLogoutBtn.classList.add('d-none');
  
  if (qrImage) qrImage.style.display = 'none';
  if (qrSpinner) qrSpinner.style.display = 'block';
  if (qrStatusText) qrStatusText.textContent = 'Connecting to WhatsApp Web service...';
  if (connectionStatusBadge) {
    connectionStatusBadge.innerHTML = '<span class="badge bg-secondary px-3 py-2"><i class="bi bi-hourglass-split me-1"></i> Initializing...</span>';
  }
  if (logoutBtn) logoutBtn.disabled = true;
  disableActions(true);
}

socket.on('qr', (url) => {
  setQrState(url);
});

socket.on('ready', () => {
  setConnectedState();
  appendLog('WhatsApp client ready!', 'success');
});

socket.on('disconnected', (reason) => {
  setWaitingState();
  if (connectionStatusBadge) {
    connectionStatusBadge.innerHTML = '<span class="badge bg-danger px-3 py-2"><i class="bi bi-exclamation-triangle me-1"></i> Disconnected</span>';
  }
  if (qrStatusText) qrStatusText.textContent = 'Disconnected. Generating new QR code...';
  appendLog(`WhatsApp disconnected: ${reason}`, 'error');
});

socket.on('log', (data) => {
  appendLog(data.message, data.type || 'info');
});

socket.on('progress', (data) => {
  const current = data.current;
  const total = data.total;
  const percent = total > 0 ? Math.round((current / total) * 100) : 0;

  progressText.textContent = `${current} / ${total}`;
  progressPercent.textContent = `${percent}%`;
  progressBar.style.width = `${percent}%`;
});

socket.on('completed', () => {
  isProcessing = false;
  startBtn.disabled = !isConnected;
  sendBtn.disabled = !isConnected;
  stopBtn.disabled = true;
  stopSendBtn.disabled = true;
  appendLog('Task completed!', 'success');
});

function disableActions(disable) {
  groupSearchInput.disabled = disable;
  groupSelect.disabled = disable;
  startBtn.disabled = disable;
  sendBtn.disabled = disable;
}

// Fetch WhatsApp Groups
async function fetchGroups() {
  appendLog('Fetching WhatsApp groups...', 'info');
  try {
    const res = await fetch('/api/groups');
    const data = await res.json();
    if (data.success) {
      allGroups = data.groups;
      filterGroups();
      filterMsgGroupChecklist();
      const adminCount = allGroups.filter(g => g.isAdmin).length;
      appendLog(`Loaded ${allGroups.length} groups (${adminCount} where you are Admin).`, 'success');
    } else {
      appendLog(`Error fetching groups: ${data.error}`, 'error');
    }
  } catch (err) {
    appendLog(`Failed to communicate with server: ${err.message}`, 'error');
  }
}

// --- TAB 1: ADD MEMBERS LOGIC ---
function renderGroupOptions(groups) {
  const currentVal = groupSelect.value;
  groupSelect.innerHTML = '<option value="">-- Choose Target Group --</option>';

  // Sort so Admin groups appear first
  const sorted = [...groups].sort((a, b) => (b.isAdmin ? 1 : 0) - (a.isAdmin ? 1 : 0));

  sorted.forEach(group => {
    const opt = document.createElement('option');
    opt.value = group.id;
    const tag = group.isAdmin ? '👑 [Admin]' : '[Member]';
    opt.textContent = `${tag} ${group.name} (${group.participantsCount || 0} members)`;
    if (group.id === currentVal) opt.selected = true;
    groupSelect.appendChild(opt);
  });

  const adminOnly = document.getElementById('adminOnlyFilter')?.checked;
  const adminCount = allGroups.filter(g => g.isAdmin).length;

  if (adminOnly) {
    if (groups.length === 0 && allGroups.length > 0) {
      groupCountText.innerHTML = `<span class="text-warning">No Admin groups found among ${allGroups.length} groups. Uncheck "Admin Only" to view all.</span>`;
    } else {
      groupCountText.textContent = `Showing ${groups.length} Admin groups (Total: ${allGroups.length})`;
    }
  } else {
    groupCountText.textContent = `Showing ${groups.length} of ${allGroups.length} groups (${adminCount} Admin)`;
  }
}

function filterGroups() {
  const query = (groupSearchInput.value || '').toLowerCase().trim();
  const adminOnly = document.getElementById('adminOnlyFilter')?.checked;

  let filtered = allGroups;
  if (adminOnly) {
    filtered = filtered.filter(g => g.isAdmin);
  }
  if (query) {
    filtered = filtered.filter(g => (g.name || '').toLowerCase().includes(query));
  }
  renderGroupOptions(filtered);
}

async function extractNumbers(sourceType, textId, fileId, defaultCodeId) {
  const defaultCountryCode = document.getElementById(defaultCodeId).value.trim();
  let rawNumbers = [];

  if (sourceType === 'paste') {
    const text = document.getElementById(textId).value;
    rawNumbers = text.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);
  } else {
    const fileInput = document.getElementById(fileId);
    if (!fileInput.files.length) {
      alert('Please upload an Excel or CSV file.');
      return [];
    }
    const file = fileInput.files[0];
    const data = await file.arrayBuffer();
    const workbook = XLSX.read(data, { type: 'array' });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });

    rows.forEach(row => {
      if (Array.isArray(row)) {
        row.forEach(cell => {
          if (cell !== undefined && cell !== null) {
            const cellStr = cell.toString().trim();
            if (/\d{7,}/.test(cellStr)) rawNumbers.push(cellStr);
          }
        });
      }
    });
  }

  const cleaned = [];
  rawNumbers.forEach(n => {
    let digits = n.replace(/\D/g, '');
    if (!digits) return;
    if (digits.length === 10 && defaultCountryCode) digits = defaultCountryCode + digits;
    if (digits.length >= 10 && !cleaned.includes(digits)) cleaned.push(digits);
  });

  return cleaned;
}

async function startBulkAdd() {
  const groupId = groupSelect.value;
  if (!groupId) return alert('Please select a target WhatsApp group.');

  const selectedGroup = allGroups.find(g => g.id === groupId);
  if (selectedGroup && selectedGroup.isAdmin === false) {
    const proceed = confirm(`Notice: You do not appear to be an Admin of "${selectedGroup.name}".\n\nWhatsApp will reject adding members directly if you do not have Admin permissions.\n\nDo you want to proceed anyway?`);
    if (!proceed) return;
  }

  const isPasteActive = document.querySelector('#addInputTabs .nav-link.active').getAttribute('data-bs-target') === '#add-paste-pill';
  const numbers = await extractNumbers(isPasteActive ? 'paste' : 'file', 'numbersTextArea', 'fileInput', 'defaultCountryCode');

  if (!numbers.length) return alert('No valid phone numbers found.');

  const delaySeconds = parseInt(document.getElementById('delaySeconds').value) || 10;

  isProcessing = true;
  startBtn.disabled = true;
  stopBtn.disabled = false;

  appendLog(`Queued ${numbers.length} numbers to add with ${delaySeconds}s delay.`, 'info');

  try {
    const res = await fetch('/api/start-add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId, numbers, delaySeconds })
    });
    const result = await res.json();
    if (!result.success) {
      appendLog(`Failed to start: ${result.error}`, 'error');
      isProcessing = false;
      startBtn.disabled = false;
      stopBtn.disabled = true;
    }
  } catch (err) {
    appendLog(`Request error: ${err.message}`, 'error');
    isProcessing = false;
    startBtn.disabled = false;
    stopBtn.disabled = true;
  }
}

async function stopBulkAdd() {
  try {
    await fetch('/api/stop-add', { method: 'POST' });
    appendLog('Stopping add process requested...', 'warning');
    stopBtn.disabled = true;
  } catch (err) {
    appendLog(`Stop error: ${err.message}`, 'error');
  }
}

// --- TAB 2: BULK MESSAGING LOGIC ---
function selectMsgType(type) {
  if (type === 'numbers') {
    targetRadioNumbers.checked = true;
  } else {
    targetRadioGroups.checked = true;
  }
  toggleMsgTargetType();
}

function toggleMsgTargetType() {
  const cardNumbers = document.getElementById('cardRadioNumbers');
  const cardGroups = document.getElementById('cardRadioGroups');
  const stepTitle = document.getElementById('recipientStepTitle');
  const countryCodeCol = document.getElementById('msgCountryCodeCol');

  if (targetRadioNumbers.checked) {
    msgNumbersSection.style.display = 'block';
    msgGroupsSection.style.display = 'none';
    if (cardNumbers) cardNumbers.classList.add('selected');
    if (cardGroups) cardGroups.classList.remove('selected');
    if (stepTitle) stepTitle.textContent = 'Input Phone Numbers';
    if (countryCodeCol) countryCodeCol.style.display = 'block';
  } else {
    msgNumbersSection.style.display = 'none';
    msgGroupsSection.style.display = 'block';
    if (cardNumbers) cardNumbers.classList.remove('selected');
    if (cardGroups) cardGroups.classList.add('selected');
    if (stepTitle) stepTitle.textContent = 'Select Groups to Broadcast to';
    if (countryCodeCol) countryCodeCol.style.display = 'none';
    filterMsgGroupChecklist();
  }
}

function renderGroupChecklist(groups) {
  if (!groups.length) {
    groupChecklist.innerHTML = '<div class="text-muted small p-2">No matching groups found</div>';
    updateSelectedGroupsCount();
    return;
  }

  // Sort so Admin groups appear first
  const sorted = [...groups].sort((a, b) => (b.isAdmin ? 1 : 0) - (a.isAdmin ? 1 : 0));

  let html = '';
  sorted.forEach(g => {
    const adminBadge = g.isAdmin 
      ? '<span class="badge bg-success bg-opacity-10 text-success border border-success border-opacity-25 ms-1" style="font-size:0.68rem;"><i class="bi bi-shield-check"></i> Admin</span>' 
      : '<span class="badge bg-secondary bg-opacity-10 text-secondary border border-secondary border-opacity-25 ms-1" style="font-size:0.68rem;">Member</span>';
    html += `
      <div class="form-check py-1">
        <input class="form-check-input group-checkbox" type="checkbox" value="${g.id}" data-name="${g.name}" id="chk_${g.id}" onchange="updateSelectedGroupsCount()">
        <label class="form-check-label small" for="chk_${g.id}">
          ${g.name} <span class="text-muted">(${g.participantsCount || 0} members)</span> ${adminBadge}
        </label>
      </div>
    `;
  });
  groupChecklist.innerHTML = html;
  updateSelectedGroupsCount();
}

function filterMsgGroupChecklist() {
  const query = (msgGroupSearch?.value || '').toLowerCase().trim();
  const adminOnly = document.getElementById('msgAdminOnlyFilter')?.checked;

  let filtered = allGroups;
  if (adminOnly) {
    filtered = filtered.filter(g => g.isAdmin);
  }
  if (query) {
    filtered = filtered.filter(g => (g.name || '').toLowerCase().includes(query));
  }
  renderGroupChecklist(filtered);
}

function selectAllMsgGroups(check) {
  document.querySelectorAll('.group-checkbox').forEach(cb => cb.checked = check);
  updateSelectedGroupsCount();
}

function updateSelectedGroupsCount() {
  const count = document.querySelectorAll('.group-checkbox:checked').length;
  selectedGroupsCount.textContent = `${count} groups selected`;
}

async function startBulkSend() {
  const message = messageBody.value.trim();
  if (!message) return alert('Please enter message content.');

  let targets = [];
  const targetType = targetRadioGroups.checked ? 'groups' : 'numbers';

  if (targetType === 'groups') {
    const checked = document.querySelectorAll('.group-checkbox:checked');
    if (!checked.length) return alert('Please select at least one group to message.');
    checked.forEach(cb => {
      targets.push({ id: cb.value, name: cb.getAttribute('data-name') });
    });
  } else {
    const isPasteActive = document.querySelector('#pane-msg .nav-pills .nav-link.active').getAttribute('data-bs-target') === '#msg-paste-pill';
    targets = await extractNumbers(isPasteActive ? 'paste' : 'file', 'msgNumbersTextArea', 'msgFileInput', 'msgDefaultCountryCode');
    if (!targets.length) return alert('Please provide phone numbers to send to.');
  }

  const delaySeconds = parseInt(document.getElementById('msgDelaySeconds').value) || 6;

  isProcessing = true;
  sendBtn.disabled = true;
  stopSendBtn.disabled = false;

  appendLog(`Sending bulk message to ${targets.length} ${targetType} with ${delaySeconds}s delay...`, 'info');

  try {
    const res = await fetch('/api/send-bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetType, targets, message, delaySeconds })
    });
    const result = await res.json();
    if (!result.success) {
      appendLog(`Failed to start: ${result.error}`, 'error');
      isProcessing = false;
      sendBtn.disabled = false;
      stopSendBtn.disabled = true;
    }
  } catch (err) {
    appendLog(`Request error: ${err.message}`, 'error');
    isProcessing = false;
    sendBtn.disabled = false;
    stopSendBtn.disabled = true;
  }
}

async function stopBulkSend() {
  try {
    await fetch('/api/stop-send', { method: 'POST' });
    appendLog('Stopping bulk send requested...', 'warning');
    stopSendBtn.disabled = true;
  } catch (err) {
    appendLog(`Stop error: ${err.message}`, 'error');
  }
}

// Session Helpers
async function restartSession() {
  if (confirm('Reconnect WhatsApp session?')) {
    appendLog('Reconnecting session...', 'warning');
    await fetch('/api/restart', { method: 'POST' });
  }
}

async function logoutSession() {
  if (confirm('Are you sure you want to logout?')) {
    appendLog('Logging out from WhatsApp...', 'warning');
    if (logoutBtn) logoutBtn.disabled = true;
    if (headerLogoutBtn) headerLogoutBtn.disabled = true;
    try {
      const res = await fetch('/api/logout', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        appendLog('Logged out. Ready for new QR scan.', 'info');
        setWaitingState();
      } else {
        appendLog(`Logout error: ${data.error}`, 'error');
        if (logoutBtn) logoutBtn.disabled = false;
        if (headerLogoutBtn) headerLogoutBtn.disabled = false;
      }
    } catch (err) {
      appendLog(`Logout request failed: ${err.message}`, 'error');
      if (logoutBtn) logoutBtn.disabled = false;
      if (headerLogoutBtn) headerLogoutBtn.disabled = false;
    }
  }
}
