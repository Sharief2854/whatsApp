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
const groupComboboxInput = document.getElementById('groupComboboxInput');
const groupDropdownMenu = document.getElementById('groupDropdownMenu');
const groupDropdownList = document.getElementById('groupDropdownList');
const groupClearBtn = document.getElementById('groupClearBtn');
const groupToggleBtn = document.getElementById('groupToggleBtn');
const groupChevronIcon = document.getElementById('groupChevronIcon');
const groupCountText = document.getElementById('groupCountText');
const refreshGroupsBtn = document.getElementById('refreshGroupsBtn');
const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');

let selectedGroup = null;
let currentDropdownGroups = [];
let focusedGroupIndex = -1;

// Tab 2 Elements: Bulk Message
const targetRadioNumbers = document.getElementById('targetRadioNumbers');
const targetRadioGroups = document.getElementById('targetRadioGroups');
const msgNumbersSection = document.getElementById('msgNumbersSection');
const msgGroupsSection = document.getElementById('msgGroupsSection');
const msgGroupSearch = document.getElementById('msgGroupSearch');
const groupChecklist = document.getElementById('groupChecklist');
const selectedGroupsContainer = document.getElementById('selectedGroupsContainer');
const selectedGroupsCount = document.getElementById('selectedGroupsCount');
const selectedGroupsCountBadge = document.getElementById('selectedGroupsCountBadge');
const availableGroupsCountText = document.getElementById('availableGroupsCountText');
const clearAllSelectedGroupsBtn = document.getElementById('clearAllSelectedGroupsBtn');
const messageBody = document.getElementById('messageBody');
const msgAttachmentDropzone = document.getElementById('msgAttachmentDropzone');
const msgAttachmentInput = document.getElementById('msgAttachmentInput');
const msgAttachmentList = document.getElementById('msgAttachmentList');
const clearAttachmentsBtn = document.getElementById('clearAttachmentsBtn');
const msgAttachmentCountBadge = document.getElementById('msgAttachmentCountBadge');
const sendAsDocumentCheckbox = document.getElementById('sendAsDocumentCheckbox');
const taskStatusBadge = document.getElementById('taskStatusBadge');
const taskReportCard = document.getElementById('taskReportCard');
const reportCardTitle = document.getElementById('reportCardTitle');
const reportCardSubtitle = document.getElementById('reportCardSubtitle');
const reportSuccessPill = document.getElementById('reportSuccessPill');
const reportFailedPill = document.getElementById('reportFailedPill');
const downloadReportBtn = document.getElementById('downloadReportBtn');
const openSavedReportBtn = document.getElementById('openSavedReportBtn');
const viewReportBtn = document.getElementById('viewReportBtn');
const autoDownloadExcelCheckbox = document.getElementById('autoDownloadExcelCheckbox');
const restartNoticeBanner = document.getElementById('restartNoticeBanner');
const modalReportTitle = document.getElementById('modalReportTitle');
const modalReportMeta = document.getElementById('modalReportMeta');
const filterCountAll = document.getElementById('filterCountAll');
const filterCountSuccess = document.getElementById('filterCountSuccess');
const filterCountFailed = document.getElementById('filterCountFailed');
const reportTableBody = document.getElementById('reportTableBody');
const groupPresetsList = document.getElementById('groupPresetsList');
const numberPresetsList = document.getElementById('numberPresetsList');
const msgNumbersTextArea = document.getElementById('msgNumbersTextArea');
const msgNumbersCountText = document.getElementById('msgNumbersCountText');
const presetNameInput = document.getElementById('presetNameInput');
const presetNameError = document.getElementById('presetNameError');
const savePresetModalTitle = document.getElementById('savePresetModalTitle');
const savePresetModalDesc = document.getElementById('savePresetModalDesc');
const existingPresetNamesWrap = document.getElementById('existingPresetNamesWrap');
const existingPresetNamesHint = document.getElementById('existingPresetNamesHint');
const sendBtn = document.getElementById('sendBtn');
const stopSendBtn = document.getElementById('stopSendBtn');

const selectedMsgGroups = new Map(); // id -> { id, name, participantsCount }
let selectedAttachments = []; // Array of File objects
let attachmentPreviewUrls = []; // Track object URLs for cleanup
let latestTaskReport = null;
let currentReportFilter = 'all';
let lastSavedReportPath = null;
let lastAutoSavedReportId = null;
let savedGroupPresets = [];
let savedNumberPresets = [];
let pendingPresetMode = 'groups';
let pendingNumbersToSave = [];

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

async function safeJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (e) {
    if (text && text.trim().startsWith('<')) {
      throw new Error(`Backend server needs restart (HTTP ${res.status} HTML response). Close and reopen the app cleanly.`);
    }
    throw new Error(`Invalid server response (HTTP ${res.status}): ${text.slice(0, 120)}`);
  }
}

// Socket Events
socket.on('connect', async () => {
  appendLog('Connected to backend server.', 'info');
  // Check initial WhatsApp connection status
  try {
    const res = await fetch('/api/status');
    const data = await safeJson(res);
    if (!data.supportsAttachments || !data.supportsReports || !data.supportsPresets) {
      if (restartNoticeBanner) restartNoticeBanner.classList.remove('d-none');
      appendLog('Notice: Backend server is outdated and needs restart to enable attachments, Excel reports & saved batches. Please close and reopen the app.', 'warning');
    } else if (restartNoticeBanner) {
      restartNoticeBanner.classList.add('d-none');
    }
    fetchPresets();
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

function setTaskStatus(status) {
  if (!taskStatusBadge) return;
  if (status === 'running') {
    taskStatusBadge.className = 'badge bg-warning-subtle text-warning-emphasis border border-warning-subtle';
    taskStatusBadge.textContent = 'Running';
  } else if (status === 'completed') {
    taskStatusBadge.className = 'badge bg-success-subtle text-success border border-success-subtle';
    taskStatusBadge.textContent = 'Completed';
  } else {
    taskStatusBadge.className = 'badge bg-secondary-subtle text-secondary border border-secondary-subtle';
    taskStatusBadge.textContent = 'Idle';
  }
}

socket.on('progress', (data) => {
  const current = data.current;
  const total = data.total;
  const percent = total > 0 ? Math.round((current / total) * 100) : 0;

  progressText.textContent = `${current} / ${total}`;
  progressPercent.textContent = `${percent}%`;
  progressBar.style.width = `${percent}%`;
  setTaskStatus('running');
});

socket.on('task_report', (report) => {
  if (report) applyTaskReport(report, false);
});

socket.on('completed', (report) => {
  isProcessing = false;
  startBtn.disabled = !isConnected;
  sendBtn.disabled = !isConnected;
  stopBtn.disabled = true;
  stopSendBtn.disabled = true;
  setTaskStatus('completed');
  if (report) {
    applyTaskReport(report, true);
    appendLog(`Task completed! (${report.successCount} OK, ${report.failedCount} Failed) — Excel report ready.`, 'success');
  } else {
    appendLog('Task completed!', 'success');
  }
});

function hideTaskReportCard() {
  if (taskReportCard) taskReportCard.classList.add('d-none');
  if (openSavedReportBtn) openSavedReportBtn.classList.add('d-none');
  lastSavedReportPath = null;
}

function applyTaskReport(report, triggerAutoSave = false) {
  latestTaskReport = report;
  if (!report || !Array.isArray(report.results)) return;

  if (reportCardTitle) reportCardTitle.textContent = report.taskLabel || 'Task Execution Report';
  if (reportCardSubtitle) {
    reportCardSubtitle.textContent = `Total: ${report.total} • Finished: ${report.finishedAt || ''}`;
  }
  if (reportSuccessPill) reportSuccessPill.textContent = `${report.successCount} OK`;
  if (reportFailedPill) reportFailedPill.textContent = `${report.failedCount} Failed`;
  if (openSavedReportBtn && !lastSavedReportPath) {
    openSavedReportBtn.classList.add('d-none');
  }
  if (taskReportCard) taskReportCard.classList.remove('d-none');

  if (
    triggerAutoSave &&
    autoDownloadExcelCheckbox &&
    autoDownloadExcelCheckbox.checked &&
    report.results.length > 0 &&
    lastAutoSavedReportId !== report.id
  ) {
    lastAutoSavedReportId = report.id;
    downloadTaskReportExcel(true);
  }
}

function openReportModal() {
  if (!latestTaskReport) return;
  currentReportFilter = 'all';

  if (modalReportTitle) modalReportTitle.textContent = latestTaskReport.taskLabel || 'Task Execution Report';
  if (modalReportMeta) {
    modalReportMeta.textContent = `Started: ${latestTaskReport.startedAt} • Finished: ${latestTaskReport.finishedAt} • Total: ${latestTaskReport.total}`;
  }
  if (filterCountAll) filterCountAll.textContent = latestTaskReport.results.length;
  if (filterCountSuccess) filterCountSuccess.textContent = latestTaskReport.successCount;
  if (filterCountFailed) filterCountFailed.textContent = latestTaskReport.failedCount;

  setReportFilter('all');

  const modalEl = document.getElementById('taskReportModal');
  if (modalEl && window.bootstrap) {
    const modal = window.bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();
  }
}

function setReportFilter(filter) {
  currentReportFilter = filter;
  const tabs = document.querySelectorAll('#reportFilterTabs .nav-link');
  tabs.forEach((btn) => {
    if (btn.getAttribute('data-filter') === filter) btn.classList.add('active');
    else btn.classList.remove('active');
  });
  renderReportTable();
}

function renderReportTable() {
  if (!reportTableBody || !latestTaskReport) return;

  const rows = latestTaskReport.results.filter((r) => {
    if (currentReportFilter === 'all') return true;
    return r.status === currentReportFilter;
  });

  if (!rows.length) {
    reportTableBody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-4 small">No matching records in this category.</td></tr>';
    return;
  }

  let html = '';
  rows.forEach((r) => {
    const isSuccess = r.status === 'Success';
    const badgeHtml = isSuccess
      ? '<span class="badge bg-success-subtle text-success border border-success-subtle"><i class="bi bi-check-circle-fill me-1"></i>Success</span>'
      : '<span class="badge bg-danger-subtle text-danger border border-danger-subtle"><i class="bi bi-x-circle-fill me-1"></i>Failed</span>';
    html += `
      <tr>
        <td class="text-muted small">${r.index}</td>
        <td class="fw-semibold small text-dark">${escapeHtml(r.recipient)}</td>
        <td>${badgeHtml}</td>
        <td class="small ${isSuccess ? 'text-success' : 'text-danger'}">${escapeHtml(r.reason || '')}</td>
        <td class="text-muted" style="font-size: 0.75rem;">${escapeHtml(r.timestamp || '')}</td>
      </tr>
    `;
  });
  reportTableBody.innerHTML = html;
}

function buildLocalWorkbookData(report) {
  if (typeof XLSX === 'undefined') {
    throw new Error('Excel export library unavailable.');
  }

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

  const allRows = report.results.map(mapRow);
  const successRows = report.results.filter((x) => x.status === 'Success').map(mapRow);
  const failedRows = report.results.filter((x) => x.status !== 'Success').map(mapRow);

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

  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const prefix = report.taskType === 'add_members' ? 'WhatsApp_Group_Add_Report' : 'WhatsApp_Bulk_Message_Report';
  const filename = `${prefix}_${stamp}.xlsx`;
  const base64Data = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  return { filename, base64Data, wb };
}

async function getReportPayloadForExport() {
  try {
    const res = await fetch('/api/export-report?format=base64');
    if (res.ok) {
      const data = await safeJson(res);
      if (data.success && data.base64Data) {
        return { filename: data.filename, base64Data: data.base64Data };
      }
    }
  } catch (e) {
    // Fall through to client-side SheetJS build
  }
  return buildLocalWorkbookData(latestTaskReport);
}

async function downloadTaskReportExcel(autoSave = false) {
  if (!latestTaskReport || !Array.isArray(latestTaskReport.results) || !latestTaskReport.results.length) {
    if (!autoSave) alert('No completed task report is available to download yet.');
    return;
  }

  try {
    if (window.electronAPI && window.electronAPI.saveExcelReport) {
      const payload = await getReportPayloadForExport();
      const saveResult = await window.electronAPI.saveExcelReport({
        filename: payload.filename,
        base64Data: payload.base64Data,
        autoSave: !!autoSave
      });
      if (saveResult && saveResult.success) {
        lastSavedReportPath = saveResult.filePath;
        if (openSavedReportBtn) openSavedReportBtn.classList.remove('d-none');
        if (reportCardSubtitle) {
          const shortName = saveResult.filePath.split(/[\\/]/).pop();
          reportCardSubtitle.textContent = `Saved: ${shortName}`;
          reportCardSubtitle.title = saveResult.filePath;
        }
        appendLog(`Excel report saved to: ${saveResult.filePath}`, 'success');
      } else if (saveResult && !saveResult.canceled && saveResult.error) {
        appendLog(`Could not save Excel report: ${saveResult.error}`, 'error');
        if (!autoSave) alert(`Could not save Excel file: ${saveResult.error}`);
      }
      return;
    }

    // Standard web browser download via backend endpoint
    const link = document.createElement('a');
    link.href = `/api/export-report?t=${Date.now()}`;
    link.download = '';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch (err) {
    appendLog(`Excel export error: ${err.message}`, 'error');
    if (!autoSave) alert(`Excel export error: ${err.message}`);
  }
}

async function openSavedReportFile() {
  if (!lastSavedReportPath) {
    return downloadTaskReportExcel(false);
  }
  if (window.electronAPI && window.electronAPI.openReportFile) {
    const res = await window.electronAPI.openReportFile(lastSavedReportPath);
    if (res && !res.success) {
      alert(`Could not open file: ${res.error || 'Unknown error'}`);
    }
  }
}

function disableActions(disable) {
  if (groupComboboxInput) groupComboboxInput.disabled = disable;
  if (groupToggleBtn) groupToggleBtn.disabled = disable;
  if (groupClearBtn) groupClearBtn.disabled = disable;
  if (groupSelect) groupSelect.disabled = disable;
  startBtn.disabled = disable;
  sendBtn.disabled = disable;
}

// Fetch WhatsApp Groups
async function fetchGroups() {
  appendLog('Fetching WhatsApp groups...', 'info');
  try {
    const res = await fetch('/api/groups');
    const data = await safeJson(res);
    if (data.success) {
      allGroups = data.groups;
      // Retain existing selection if still present in updated group list
      if (selectedGroup) {
        const found = allGroups.find(g => g.id === selectedGroup.id);
        if (found) {
          selectedGroup = found;
        }
      }
      filterGroups();
      renderGroupChecklist(allGroups);
      renderSelectedMsgGroups();
      appendLog(`Loaded ${allGroups.length} groups.`, 'success');
    } else {
      appendLog(`Error fetching groups: ${data.error}`, 'error');
    }
  } catch (err) {
    appendLog(`Failed to communicate with server: ${err.message}`, 'error');
  }
}

// --- TAB 1: UNIFIED SEARCHABLE GROUP COMBOBOX ---

function openGroupDropdown() {
  if (!groupDropdownMenu) return;
  groupDropdownMenu.classList.add('show');
  if (groupChevronIcon) {
    groupChevronIcon.classList.remove('bi-chevron-down');
    groupChevronIcon.classList.add('bi-chevron-up');
  }
}

function closeGroupDropdown() {
  if (!groupDropdownMenu) return;
  groupDropdownMenu.classList.remove('show');
  if (groupChevronIcon) {
    groupChevronIcon.classList.remove('bi-chevron-up');
    groupChevronIcon.classList.add('bi-chevron-down');
  }
  focusedGroupIndex = -1;
}

function isGroupDropdownOpen() {
  return groupDropdownMenu && groupDropdownMenu.classList.contains('show');
}

function selectGroup(group) {
  selectedGroup = group;
  if (group) {
    groupSelect.value = group.id;
    groupComboboxInput.value = group.name;
    if (groupClearBtn) groupClearBtn.classList.remove('d-none');
  } else {
    groupSelect.value = '';
    groupComboboxInput.value = '';
    if (groupClearBtn) groupClearBtn.classList.add('d-none');
  }

  // Update Tab 1 Right Display Card
  const tab1SelectedGroupName = document.getElementById('tab1SelectedGroupName');
  const tab1SelectedGroupMembers = document.getElementById('tab1SelectedGroupMembers');
  const tab1GroupSelectedInfo = document.getElementById('tab1GroupSelectedInfo');
  const tab1NoGroupSelected = document.getElementById('tab1NoGroupSelected');

  if (group) {
    if (tab1SelectedGroupName) tab1SelectedGroupName.textContent = group.name;
    if (tab1SelectedGroupMembers) tab1SelectedGroupMembers.textContent = `${group.participantsCount || 0} total members`;
    if (tab1GroupSelectedInfo) tab1GroupSelectedInfo.classList.remove('d-none');
    if (tab1NoGroupSelected) tab1NoGroupSelected.classList.add('d-none');
  } else {
    if (tab1GroupSelectedInfo) tab1GroupSelectedInfo.classList.add('d-none');
    if (tab1NoGroupSelected) tab1NoGroupSelected.classList.remove('d-none');
  }

  // Update item selection state in list
  if (groupDropdownList) {
    const items = groupDropdownList.querySelectorAll('.group-combobox-item');
    items.forEach(el => {
      if (group && el.getAttribute('data-id') === group.id) {
        el.classList.add('selected');
      } else {
        el.classList.remove('selected');
      }
    });
  }

  closeGroupDropdown();
}

function renderGroupDropdown(groups) {
  currentDropdownGroups = groups || [];
  focusedGroupIndex = -1;

  // Keep native select in sync for any callers
  groupSelect.innerHTML = '<option value="">-- Choose Target Group --</option>';
  allGroups.forEach(g => {
    const opt = document.createElement('option');
    opt.value = g.id;
    opt.textContent = `${g.name} (${g.participantsCount || 0} members)`;
    if (selectedGroup && selectedGroup.id === g.id) opt.selected = true;
    groupSelect.appendChild(opt);
  });
  if (selectedGroup) {
    groupSelect.value = selectedGroup.id;
  }

  if (groupCountText) {
    groupCountText.textContent = `Showing ${groups.length} of ${allGroups.length} groups`;
  }

  if (!groupDropdownList) return;
  groupDropdownList.innerHTML = '';

  if (groups.length === 0) {
    const emptyDiv = document.createElement('div');
    emptyDiv.className = 'p-3 text-center text-muted small';
    emptyDiv.innerHTML = '<i class="bi bi-search me-1"></i> No matching groups found';
    groupDropdownList.appendChild(emptyDiv);
    return;
  }

  groups.forEach((group, index) => {
    const item = document.createElement('div');
    const isSelected = selectedGroup && selectedGroup.id === group.id;
    item.className = `group-combobox-item ${isSelected ? 'selected' : ''}`;
    item.setAttribute('data-id', group.id);
    item.setAttribute('data-index', index);

    item.innerHTML = `
      <div class="group-item-info">
        <div class="group-item-avatar">
          <i class="bi bi-people"></i>
        </div>
        <div class="group-item-name" title="${escapeHtml(group.name)}">
          ${escapeHtml(group.name)}
        </div>
      </div>
      <span class="group-item-count">
        <i class="bi bi-person me-1"></i>${group.participantsCount || 0}
      </span>
    `;

    item.addEventListener('click', (e) => {
      e.stopPropagation();
      selectGroup(group);
    });

    groupDropdownList.appendChild(item);
  });
}

function filterGroups() {
  const query = (groupComboboxInput.value || '').toLowerCase().trim();
  if (!query) {
    renderGroupDropdown(allGroups);
    return;
  }
  const filtered = allGroups.filter(g => (g.name || '').toLowerCase().includes(query));
  renderGroupDropdown(filtered);
}

function updateFocusedItem(items) {
  items.forEach((item, idx) => {
    if (idx === focusedGroupIndex) {
      item.classList.add('focused');
      item.scrollIntoView({ block: 'nearest' });
    } else {
      item.classList.remove('focused');
    }
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>"']/g, m => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[m]);
}

// Combobox Event Listeners
if (groupComboboxInput) {
  // Focus opens and shows list
  groupComboboxInput.addEventListener('focus', () => {
    if (selectedGroup && groupComboboxInput.value === selectedGroup.name) {
      groupComboboxInput.select();
    }
    filterGroups();
    openGroupDropdown();
  });

  groupComboboxInput.addEventListener('input', () => {
    filterGroups();
    openGroupDropdown();
    // If text was modified away from current selection, clear the ID
    if (selectedGroup && groupComboboxInput.value !== selectedGroup.name) {
      selectedGroup = null;
      groupSelect.value = '';
      const infoEl = document.getElementById('tab1GroupSelectedInfo');
      const emptyEl = document.getElementById('tab1NoGroupSelected');
      if (infoEl) infoEl.classList.add('d-none');
      if (emptyEl) emptyEl.classList.remove('d-none');
    }
    if (groupComboboxInput.value.length > 0) {
      if (groupClearBtn) groupClearBtn.classList.remove('d-none');
    } else {
      if (groupClearBtn && !selectedGroup) groupClearBtn.classList.add('d-none');
    }
  });

  // Keyboard navigation
  groupComboboxInput.addEventListener('keydown', (e) => {
    if (!isGroupDropdownOpen()) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        openGroupDropdown();
        return;
      }
    }

    const items = groupDropdownList ? groupDropdownList.querySelectorAll('.group-combobox-item') : [];
    if (!items.length) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusedGroupIndex = (focusedGroupIndex + 1) % items.length;
      updateFocusedItem(items);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusedGroupIndex = (focusedGroupIndex - 1 + items.length) % items.length;
      updateFocusedItem(items);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (focusedGroupIndex >= 0 && focusedGroupIndex < currentDropdownGroups.length) {
        selectGroup(currentDropdownGroups[focusedGroupIndex]);
      } else if (currentDropdownGroups.length > 0) {
        selectGroup(currentDropdownGroups[0]);
      }
    } else if (e.key === 'Escape') {
      closeGroupDropdown();
      if (selectedGroup) {
        groupComboboxInput.value = selectedGroup.name;
      } else {
        groupComboboxInput.value = '';
      }
    }
  });
}

if (groupToggleBtn) {
  groupToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isGroupDropdownOpen()) {
      closeGroupDropdown();
    } else {
      filterGroups();
      openGroupDropdown();
      groupComboboxInput.focus();
    }
  });
}

if (groupClearBtn) {
  groupClearBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    selectGroup(null);
    filterGroups();
    groupComboboxInput.focus();
  });
}

// Close combobox when clicking outside
document.addEventListener('click', (e) => {
  const wrapper = document.getElementById('groupComboboxWrapper');
  if (wrapper && !wrapper.contains(e.target)) {
    if (isGroupDropdownOpen()) {
      closeGroupDropdown();
      if (selectedGroup) {
        groupComboboxInput.value = selectedGroup.name;
      } else {
        groupComboboxInput.value = '';
        if (groupClearBtn) groupClearBtn.classList.add('d-none');
      }
    }
  }
});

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
    const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, raw: false });

    rows.forEach(row => {
      if (Array.isArray(row)) {
        row.forEach(cell => {
          if (cell !== undefined && cell !== null) {
            const cellStr = cell.toString().trim();
            const cellDigits = cellStr.replace(/\D/g, '');
            if (cellDigits.length >= 10 && cellDigits.length <= 15) {
              rawNumbers.push(cellStr);
            }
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

  const isPasteActive = document.querySelector('#addInputTabs .nav-link.active').getAttribute('data-bs-target') === '#add-paste-pill';
  const numbers = await extractNumbers(isPasteActive ? 'paste' : 'file', 'numbersTextArea', 'fileInput', 'defaultCountryCode');

  if (!numbers.length) return alert('No valid phone numbers found.');

  const delaySeconds = parseInt(document.getElementById('delaySeconds').value) || 10;

  isProcessing = true;
  startBtn.disabled = true;
  stopBtn.disabled = false;
  setTaskStatus('running');
  hideTaskReportCard();

  appendLog(`Queued ${numbers.length} numbers to add with ${delaySeconds}s delay.`, 'info');

  try {
    const res = await fetch('/api/start-add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId, numbers, delaySeconds })
    });
    const result = await safeJson(res);
    if (!result.success) {
      appendLog(`Failed to start: ${result.error}`, 'error');
      isProcessing = false;
      startBtn.disabled = false;
      stopBtn.disabled = true;
      setTaskStatus('idle');
    }
  } catch (err) {
    appendLog(`Request error: ${err.message}`, 'error');
    isProcessing = false;
    startBtn.disabled = false;
    stopBtn.disabled = true;
    setTaskStatus('idle');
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
    renderGroupChecklist(allGroups);
    renderSelectedMsgGroups();
  }
}

function renderGroupChecklist(groups) {
  if (!groupChecklist) return;

  if (availableGroupsCountText) {
    availableGroupsCountText.textContent = `${(groups || []).length} of ${allGroups.length} groups`;
  }

  if (!groups || !groups.length) {
    groupChecklist.innerHTML = '<div class="text-muted small p-3 text-center"><i class="bi bi-search me-1"></i>No matching groups found</div>';
    return;
  }

  let html = '';
  groups.forEach(g => {
    const isChecked = selectedMsgGroups.has(g.id);
    html += `
      <div class="bulk-group-row ${isChecked ? 'selected' : ''}" data-id="${g.id}">
        <div class="form-check m-0 d-flex align-items-center gap-2 min-w-0" style="flex: 1; overflow: hidden;">
          <input class="form-check-input group-checkbox m-0 flex-shrink-0" type="checkbox" value="${g.id}" id="chk_${g.id}" ${isChecked ? 'checked' : ''}>
          <span class="form-check-label small fw-semibold text-dark text-truncate" style="cursor: pointer;" title="${escapeHtml(g.name)}">
            ${escapeHtml(g.name)}
          </span>
        </div>
        <span class="badge bg-light text-secondary border font-monospace ms-2 flex-shrink-0" style="font-size: 0.72rem;">
          <i class="bi bi-people me-1"></i>${g.participantsCount || 0}
        </span>
      </div>
    `;
  });
  groupChecklist.innerHTML = html;

  // Add click handlers on row to toggle selection smoothly
  groupChecklist.querySelectorAll('.bulk-group-row').forEach(row => {
    row.addEventListener('click', (e) => {
      const chk = row.querySelector('.group-checkbox');
      const gId = row.getAttribute('data-id');
      const group = allGroups.find(x => x.id === gId);
      if (!group) return;

      if (e.target !== chk) {
        chk.checked = !chk.checked;
      }
      if (chk.checked) {
        selectedMsgGroups.set(group.id, group);
        row.classList.add('selected');
      } else {
        selectedMsgGroups.delete(group.id);
        row.classList.remove('selected');
      }
      renderSelectedMsgGroups();
    });
  });
}

function renderSelectedMsgGroups() {
  if (!selectedGroupsContainer) return;

  const count = selectedMsgGroups.size;
  if (selectedGroupsCountBadge) selectedGroupsCountBadge.textContent = count;
  if (selectedGroupsCount) selectedGroupsCount.textContent = `${count} group${count === 1 ? '' : 's'} selected`;
  if (clearAllSelectedGroupsBtn) {
    if (count > 0) clearAllSelectedGroupsBtn.classList.remove('d-none');
    else clearAllSelectedGroupsBtn.classList.add('d-none');
  }

  if (count === 0) {
    selectedGroupsContainer.innerHTML = `
      <div class="text-center text-muted py-4 small">
        <i class="bi bi-inbox fs-3 d-block text-secondary mb-1"></i>
        No groups selected yet.<br>Check groups on the left.
      </div>
    `;
    return;
  }

  let html = '';
  selectedMsgGroups.forEach(group => {
    html += `
      <div class="bulk-selected-item" data-id="${group.id}">
        <div class="d-flex align-items-center gap-2 min-w-0" style="overflow: hidden;">
          <i class="bi bi-check-circle-fill text-success" style="font-size: 0.85rem;"></i>
          <span class="small fw-semibold text-dark text-truncate" title="${escapeHtml(group.name)}">
            ${escapeHtml(group.name)}
          </span>
          <span class="badge bg-light text-muted border font-monospace flex-shrink-0" style="font-size: 0.68rem;">
            ${group.participantsCount || 0}
          </span>
        </div>
        <button type="button" class="bulk-remove-btn" title="Remove group" onclick="removeSelectedMsgGroup('${group.id}')">
          <i class="bi bi-x"></i>
        </button>
      </div>
    `;
  });
  selectedGroupsContainer.innerHTML = html;
}

function removeSelectedMsgGroup(groupId) {
  selectedMsgGroups.delete(groupId);
  // Update checkbox on the left if currently visible in the DOM
  const chk = document.getElementById(`chk_${groupId}`);
  if (chk) {
    chk.checked = false;
    const row = chk.closest('.bulk-group-row');
    if (row) row.classList.remove('selected');
  }
  renderSelectedMsgGroups();
}

function filterMsgGroupChecklist() {
  const query = (msgGroupSearch.value || '').toLowerCase().trim();
  if (!query) {
    renderGroupChecklist(allGroups);
    return;
  }
  const filtered = allGroups.filter(g => (g.name || '').toLowerCase().includes(query));
  renderGroupChecklist(filtered);
}

function selectAllMsgGroups(check) {
  const query = (msgGroupSearch && msgGroupSearch.value ? msgGroupSearch.value.trim().toLowerCase() : '');
  const activeList = query ? allGroups.filter(g => (g.name || '').toLowerCase().includes(query)) : allGroups;

  if (check) {
    activeList.forEach(g => selectedMsgGroups.set(g.id, g));
  } else {
    if (query) {
      activeList.forEach(g => selectedMsgGroups.delete(g.id));
    } else {
      selectedMsgGroups.clear();
    }
  }

  renderGroupChecklist(activeList);
  renderSelectedMsgGroups();
}

// --- SAVED GROUP BATCHES & CONTACT NUMBER LISTS ---
async function fetchPresets() {
  try {
    const res = await fetch('/api/presets');
    if (!res.ok) return;
    const data = await safeJson(res);
    if (data.success) {
      savedGroupPresets = Array.isArray(data.groupPresets) ? data.groupPresets : [];
      savedNumberPresets = Array.isArray(data.numberPresets) ? data.numberPresets : [];
      renderGroupPresets();
      renderNumberPresets();
    }
  } catch (err) {
    console.warn('Could not load saved presets:', err.message);
  }
}

function renderPresetBar(containerEl, list, emptyMsg, type) {
  if (!containerEl) return;
  if (!list.length) {
    containerEl.innerHTML = `<small class="text-muted" style="font-size: 0.75rem;">${escapeHtml(emptyMsg)}</small>`;
    return;
  }

  containerEl.innerHTML = '';
  const iconClass = type === 'groups' ? 'bi-people-fill' : 'bi-telephone-fill';
  const unit = type === 'groups' ? 'groups' : 'nums';

  list.forEach((preset) => {
    const count = type === 'groups' ? (preset.groups || []).length : (preset.numbers || []).length;
    const chip = document.createElement('div');
    chip.className = 'preset-chip';

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'preset-chip-btn';
    mainBtn.title = type === 'groups'
      ? `Click to add "${preset.name}" (${count} groups) to Selected Groups`
      : `Click to add "${preset.name}" (${count} numbers) to recipient list`;
    mainBtn.innerHTML = `<i class="bi ${iconClass}"></i> <span>${escapeHtml(preset.name)}</span> <span class="badge bg-success-subtle text-success rounded-pill">${count} ${unit}</span>`;
    mainBtn.addEventListener('click', () => {
      if (type === 'groups') applyGroupPreset(preset.id);
      else applyNumberPreset(preset.id);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'preset-chip-del';
    delBtn.title = `Delete "${preset.name}"`;
    delBtn.innerHTML = '<i class="bi bi-x-lg"></i>';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deletePreset(type, preset.id, preset.name);
    });

    chip.appendChild(mainBtn);
    chip.appendChild(delBtn);
    containerEl.appendChild(chip);
  });
}

function renderGroupPresets() {
  renderPresetBar(
    groupPresetsList,
    savedGroupPresets,
    'No saved batches yet (e.g. PFS). Select groups below and click Save Selected as Batch.',
    'groups'
  );
}

function renderNumberPresets() {
  renderPresetBar(
    numberPresetsList,
    savedNumberPresets,
    'No saved number lists yet. Add numbers below and click Save Numbers.',
    'numbers'
  );
}

function applyGroupPreset(presetId) {
  const preset = savedGroupPresets.find((p) => p.id === presetId);
  if (!preset || !Array.isArray(preset.groups)) return;

  let addedCount = 0;
  preset.groups.forEach((savedGroup) => {
    const liveGroup = allGroups.find((g) => g.id === savedGroup.id);
    const groupObj = liveGroup || savedGroup;
    if (!selectedMsgGroups.has(groupObj.id)) {
      addedCount++;
    }
    selectedMsgGroups.set(groupObj.id, groupObj);
  });

  filterMsgGroupChecklist();
  renderSelectedMsgGroups();
  appendLog(`Added "${preset.name}" batch (${preset.groups.length} group(s), ${addedCount} newly added) to selection.`, 'success');
}

function applyNumberPreset(presetId) {
  const preset = savedNumberPresets.find((p) => p.id === presetId);
  if (!preset || !Array.isArray(preset.numbers) || !msgNumbersTextArea) return;

  // Switch to Paste Numbers pill so loaded numbers are visible & editable
  const pasteTabEl = document.getElementById('msg-paste-tab');
  if (pasteTabEl && window.bootstrap) {
    window.bootstrap.Tab.getOrCreateInstance(pasteTabEl).show();
  }

  const existingRaw = msgNumbersTextArea.value.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
  const existingSet = new Set(existingRaw.map((n) => n.replace(/\D/g, '')).filter(Boolean));
  const merged = [...existingRaw];
  let newlyAdded = 0;

  preset.numbers.forEach((num) => {
    const clean = String(num).replace(/\D/g, '');
    if (clean && !existingSet.has(clean)) {
      existingSet.add(clean);
      merged.push(clean);
      newlyAdded++;
    }
  });

  msgNumbersTextArea.value = merged.join('\n');
  updateMsgNumbersCount();
  appendLog(`Loaded saved list "${preset.name}" (${preset.numbers.length} numbers, ${newlyAdded} newly added).`, 'success');
}

function updateMsgNumbersCount() {
  if (!msgNumbersTextArea || !msgNumbersCountText) return;
  const nums = msgNumbersTextArea.value
    .split(/[\n,;]+/)
    .map((s) => s.replace(/\D/g, ''))
    .filter((d) => d.length >= 10);
  const uniqueCount = new Set(nums).size;
  msgNumbersCountText.textContent = `${uniqueCount} valid number${uniqueCount === 1 ? '' : 's'} entered`;
}

function clearMsgNumbers() {
  if (msgNumbersTextArea) msgNumbersTextArea.value = '';
  updateMsgNumbersCount();
}

async function openSavePresetModal(mode) {
  pendingPresetMode = mode;
  pendingNumbersToSave = [];
  if (presetNameError) {
    presetNameError.textContent = '';
    presetNameError.classList.add('d-none');
  }
  if (presetNameInput) presetNameInput.value = '';

  let existingList = [];
  if (mode === 'groups') {
    if (selectedMsgGroups.size === 0) {
      return alert('Please select at least one group first before saving a batch.');
    }
    if (savePresetModalTitle) savePresetModalTitle.textContent = 'Save Group Batch';
    if (savePresetModalDesc) {
      savePresetModalDesc.textContent = `Save ${selectedMsgGroups.size} selected group(s) as a reusable batch (e.g. "PFS").`;
    }
    existingList = savedGroupPresets;
  } else {
    const activeTabEl = document.querySelector('#msgNumbersTabs .nav-link.active');
    const isPasteActive = !activeTabEl || activeTabEl.getAttribute('data-bs-target') === '#msg-paste-pill';
    const nums = await extractNumbers(isPasteActive ? 'paste' : 'file', 'msgNumbersTextArea', 'msgFileInput', 'msgDefaultCountryCode');
    if (!nums.length) {
      return alert('Please enter or upload at least one valid phone number first.');
    }
    pendingNumbersToSave = nums;
    if (savePresetModalTitle) savePresetModalTitle.textContent = 'Save Phone Number List';
    if (savePresetModalDesc) {
      savePresetModalDesc.textContent = `Save ${nums.length} valid phone number(s) inside the app for 1-click reuse.`;
    }
    existingList = savedNumberPresets;
  }

  if (existingPresetNamesWrap && existingPresetNamesHint) {
    existingPresetNamesHint.innerHTML = '';
    if (existingList.length > 0) {
      existingList.forEach((p) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-outline-secondary btn-sm py-0 px-2';
        btn.style.fontSize = '0.73rem';
        btn.textContent = p.name;
        btn.addEventListener('click', () => {
          if (presetNameInput) presetNameInput.value = p.name;
        });
        existingPresetNamesHint.appendChild(btn);
      });
      existingPresetNamesWrap.classList.remove('d-none');
    } else {
      existingPresetNamesWrap.classList.add('d-none');
    }
  }

  const modalEl = document.getElementById('savePresetModal');
  if (modalEl && window.bootstrap) {
    const modal = window.bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();
    setTimeout(() => {
      if (presetNameInput) presetNameInput.focus();
    }, 200);
  }
}

async function confirmSavePreset() {
  const name = presetNameInput ? presetNameInput.value.trim() : '';
  if (!name) {
    if (presetNameError) {
      presetNameError.textContent = 'Please enter a name (e.g. PFS).';
      presetNameError.classList.remove('d-none');
    }
    return;
  }

  try {
    let url = '/api/presets/groups';
    let body = {};
    if (pendingPresetMode === 'groups') {
      body = {
        name,
        groups: Array.from(selectedMsgGroups.values()).map((g) => ({
          id: g.id,
          name: g.name,
          participantsCount: g.participantsCount || 0
        }))
      };
    } else {
      url = '/api/presets/numbers';
      body = { name, numbers: pendingNumbersToSave };
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await safeJson(res);
    if (!data.success) {
      if (presetNameError) {
        presetNameError.textContent = data.error || 'Could not save preset.';
        presetNameError.classList.remove('d-none');
      }
      return;
    }

    if (pendingPresetMode === 'groups') {
      savedGroupPresets = data.groupPresets || [];
      renderGroupPresets();
      appendLog(`Saved group batch "${name}" (${body.groups.length} groups).`, 'success');
    } else {
      savedNumberPresets = data.numberPresets || [];
      renderNumberPresets();
      appendLog(`Saved number list "${name}" (${body.numbers.length} numbers).`, 'success');
    }

    const modalEl = document.getElementById('savePresetModal');
    if (modalEl && window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).hide();
    }
  } catch (err) {
    if (presetNameError) {
      presetNameError.textContent = err.message;
      presetNameError.classList.remove('d-none');
    }
  }
}

async function deletePreset(type, id, name) {
  if (!confirm(`Delete saved ${type === 'groups' ? 'group batch' : 'number list'} "${name}"?`)) {
    return;
  }
  try {
    const res = await fetch(`/api/presets/${type}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const data = await safeJson(res);
    if (data.success) {
      if (type === 'groups') {
        savedGroupPresets = data.groupPresets || [];
        renderGroupPresets();
      } else {
        savedNumberPresets = data.numberPresets || [];
        renderNumberPresets();
      }
      appendLog(`Deleted saved ${type === 'groups' ? 'batch' : 'list'} "${name}".`, 'info');
    }
  } catch (err) {
    appendLog(`Failed to delete preset: ${err.message}`, 'error');
  }
}

if (presetNameInput) {
  presetNameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      confirmSavePreset();
    }
  });
}

// --- ATTACHMENT HANDLING (Tab 2) ---
function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileTypeMeta(file) {
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(name)) {
    return { icon: 'bi-image-fill', colorClass: 'text-success', tag: 'IMAGE', tagClass: 'bg-success-subtle text-success' };
  }
  if (type === 'application/pdf' || name.endsWith('.pdf')) {
    return { icon: 'bi-file-earmark-pdf-fill', colorClass: 'text-danger', tag: 'PDF', tagClass: 'bg-danger-subtle text-danger' };
  }
  if (type.startsWith('video/') || /\.(mp4|mov|avi|mkv|webm|3gp)$/.test(name)) {
    return { icon: 'bi-film', colorClass: 'text-primary', tag: 'VIDEO', tagClass: 'bg-primary-subtle text-primary' };
  }
  if (type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac)$/.test(name)) {
    return { icon: 'bi-music-note-beamed', colorClass: 'text-info', tag: 'AUDIO', tagClass: 'bg-info-subtle text-info-emphasis' };
  }
  if (/\.(xlsx|xls|csv)$/.test(name)) {
    return { icon: 'bi-file-earmark-spreadsheet-fill', colorClass: 'text-success', tag: 'SHEET', tagClass: 'bg-success-subtle text-success' };
  }
  if (/\.(doc|docx)$/.test(name)) {
    return { icon: 'bi-file-earmark-word-fill', colorClass: 'text-primary', tag: 'DOC', tagClass: 'bg-primary-subtle text-primary' };
  }
  if (/\.(zip|rar|7z)$/.test(name)) {
    return { icon: 'bi-file-earmark-zip-fill', colorClass: 'text-warning', tag: 'ZIP', tagClass: 'bg-warning-subtle text-warning-emphasis' };
  }
  return { icon: 'bi-file-earmark-fill', colorClass: 'text-secondary', tag: 'FILE', tagClass: 'bg-secondary-subtle text-secondary' };
}

function addAttachmentFiles(fileList) {
  const maxFiles = 10;
  const maxSizeBytes = 64 * 1024 * 1024; // 64 MB

  for (const file of Array.from(fileList)) {
    if (selectedAttachments.length >= maxFiles) {
      alert(`Maximum ${maxFiles} files can be attached at once.`);
      break;
    }
    if (file.size > maxSizeBytes) {
      alert(`"${file.name}" exceeds the 64 MB file size limit and was skipped.`);
      continue;
    }
    const alreadyExists = selectedAttachments.some(
      (f) => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified
    );
    if (!alreadyExists) {
      selectedAttachments.push(file);
    }
  }
  renderAttachmentList();
}

function removeAttachment(index) {
  selectedAttachments.splice(index, 1);
  renderAttachmentList();
}

function clearAttachments() {
  selectedAttachments = [];
  if (msgAttachmentInput) msgAttachmentInput.value = '';
  renderAttachmentList();
}

function renderAttachmentList() {
  if (!msgAttachmentList) return;

  attachmentPreviewUrls.forEach((url) => URL.revokeObjectURL(url));
  attachmentPreviewUrls = [];
  msgAttachmentList.innerHTML = '';

  const count = selectedAttachments.length;
  if (clearAttachmentsBtn) {
    if (count > 0) clearAttachmentsBtn.classList.remove('d-none');
    else clearAttachmentsBtn.classList.add('d-none');
  }
  if (msgAttachmentCountBadge) {
    if (count > 0) {
      msgAttachmentCountBadge.textContent = `${count} file${count === 1 ? '' : 's'} attached`;
      msgAttachmentCountBadge.classList.remove('d-none');
    } else {
      msgAttachmentCountBadge.classList.add('d-none');
    }
  }

  selectedAttachments.forEach((file, idx) => {
    const item = document.createElement('div');
    item.className = 'attachment-item';
    const meta = getFileTypeMeta(file);

    let previewHtml = '';
    if ((file.type || '').startsWith('image/')) {
      const objUrl = URL.createObjectURL(file);
      attachmentPreviewUrls.push(objUrl);
      previewHtml = `<img src="${objUrl}" alt="${escapeHtml(file.name)}" class="attachment-thumb">`;
    } else {
      previewHtml = `<div class="attachment-icon-box"><i class="bi ${meta.icon} ${meta.colorClass}"></i></div>`;
    }

    item.innerHTML = `
      <div class="d-flex align-items-center gap-2 min-w-0" style="overflow: hidden; flex: 1;">
        ${previewHtml}
        <div class="min-w-0" style="overflow: hidden;">
          <div class="small fw-semibold text-dark text-truncate" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</div>
          <div class="d-flex align-items-center gap-2 mt-1">
            <span class="badge ${meta.tagClass}" style="font-size: 0.65rem;">${meta.tag}</span>
            <small class="text-muted" style="font-size: 0.72rem;">${formatFileSize(file.size)}</small>
          </div>
        </div>
      </div>
      <button type="button" class="bulk-remove-btn" title="Remove file" onclick="removeAttachment(${idx})">
        <i class="bi bi-x-lg" style="font-size: 0.9rem;"></i>
      </button>
    `;
    msgAttachmentList.appendChild(item);
  });
}

// Prevent accidental Electron window navigation if a dropped file misses the dropzone
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

if (msgAttachmentDropzone && msgAttachmentInput) {
  msgAttachmentDropzone.addEventListener('click', () => {
    msgAttachmentInput.click();
  });

  msgAttachmentInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length) {
      addAttachmentFiles(e.target.files);
      msgAttachmentInput.value = '';
    }
  });

  msgAttachmentDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    msgAttachmentDropzone.classList.add('dragover');
  });

  msgAttachmentDropzone.addEventListener('dragleave', () => {
    msgAttachmentDropzone.classList.remove('dragover');
  });

  msgAttachmentDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    msgAttachmentDropzone.classList.remove('dragover');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      addAttachmentFiles(e.dataTransfer.files);
    }
  });
}

async function startBulkSend() {
  const message = messageBody.value.trim();
  if (!message && selectedAttachments.length === 0) {
    return alert('Please enter a message or attach at least one file.');
  }

  let targets = [];
  const targetType = targetRadioGroups.checked ? 'groups' : 'numbers';

  if (targetType === 'groups') {
    if (selectedMsgGroups.size === 0) return alert('Please select at least one group to message.');
    targets = Array.from(selectedMsgGroups.values()).map(g => ({
      id: g.id,
      name: g.name
    }));
  } else {
    const isPasteActive = document.querySelector('#msgNumbersTabs .nav-link.active').getAttribute('data-bs-target') === '#msg-paste-pill';
    targets = await extractNumbers(isPasteActive ? 'paste' : 'file', 'msgNumbersTextArea', 'msgFileInput', 'msgDefaultCountryCode');
    if (!targets.length) return alert('Please provide phone numbers to send to.');
  }

  const delaySeconds = parseInt(document.getElementById('msgDelaySeconds').value) || 6;
  const sendAsDocument = !!(sendAsDocumentCheckbox && sendAsDocumentCheckbox.checked);

  isProcessing = true;
  sendBtn.disabled = true;
  stopSendBtn.disabled = false;
  setTaskStatus('running');
  hideTaskReportCard();

  const attachLabel = selectedAttachments.length ? ` with ${selectedAttachments.length} attachment(s)` : '';
  appendLog(`Sending bulk message${attachLabel} to ${targets.length} ${targetType} with ${delaySeconds}s delay...`, 'info');

  try {
    const formData = new FormData();
    formData.append('targetType', targetType);
    formData.append('targets', JSON.stringify(targets));
    formData.append('message', message);
    formData.append('delaySeconds', delaySeconds);
    formData.append('sendAsDocument', sendAsDocument ? 'true' : 'false');
    selectedAttachments.forEach((file) => {
      formData.append('attachments', file, file.name);
    });

    const res = await fetch('/api/send-bulk', {
      method: 'POST',
      body: formData
    });
    const result = await safeJson(res);
    if (!result.success) {
      appendLog(`Failed to start: ${result.error}`, 'error');
      isProcessing = false;
      sendBtn.disabled = false;
      stopSendBtn.disabled = true;
      setTaskStatus('idle');
    }
  } catch (err) {
    appendLog(`Request error: ${err.message}`, 'error');
    isProcessing = false;
    sendBtn.disabled = false;
    stopSendBtn.disabled = true;
    setTaskStatus('idle');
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
      const data = await safeJson(res);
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
