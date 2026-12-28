/**
 * public/app.js — WAudience Frontend Application Controller
 * -------------------------------------------------------------------------
 * Modernised with themed Glassmorphism Toasts and Modal Dialogs.
 */

(() => {
  'use strict';

  // API Base & State
  const API_URL = '';
  let token = localStorage.getItem('wa_token') || null;
  let currentUser = null;
  let pollInterval = null;

  // Cache
  let rawGroups = [];
  let mergedContacts = [];
  let filterResults = { active: [], business: [], inactive: [] };

  // Live Diagnostic Logs State
  let serverLogs = [];
  let logPollInterval = null;
  let currentLogLevelFilter = 'all';
  let currentLogSearch = '';

  // DOM Elements Helper
  const $ = (id) => document.getElementById(id);

  // ------------------------------------------------------------- Modern Dialogs & Toast Helpers
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function showToast(message, type = 'info', title = '', duration = 4000) {
    const container = $('toastContainer');
    if (!container) return;

    const icons = {
      success: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`,
      error: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`,
      warning: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`,
      info: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`
    };

    const defaultTitles = {
      success: 'Success',
      error: 'Notice',
      warning: 'Attention',
      info: 'Notification'
    };

    const toast = document.createElement('div');
    toast.className = `toast-item toast-${type}`;
    toast.innerHTML = `
      <div class="toast-icon">${icons[type] || icons.info}</div>
      <div class="toast-body">
        <div class="toast-title">${title || defaultTitles[type] || 'Notification'}</div>
        <div class="toast-msg">${escapeHtml(message || '')}</div>
      </div>
      <button type="button" class="toast-close" aria-label="Close">&times;</button>
    `;

    function closeToast() {
      toast.classList.add('toast-hide');
      setTimeout(() => {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 250);
    }

    toast.querySelector('.toast-close').addEventListener('click', closeToast);
    container.appendChild(toast);

    if (duration > 0) {
      setTimeout(closeToast, duration);
    }
  }

  let confirmModalResolver = null;
  function showConfirm({ title = 'Confirm Action', message = 'Are you sure?', confirmText = 'Confirm', cancelText = 'Cancel', isDanger = false }) {
    return new Promise((resolve) => {
      confirmModalResolver = resolve;
      $('confirmModalTitle').textContent = title;
      $('confirmModalMsg').textContent = message;

      const confirmBtn = $('btnConfirmModalAction');
      confirmBtn.textContent = confirmText;
      if (isDanger) {
        confirmBtn.className = 'btn btn-danger btn-sm';
      } else {
        confirmBtn.className = 'btn btn-primary btn-sm';
      }

      $('btnCancelConfirmModal').textContent = cancelText;
      $('customConfirmModal').classList.remove('hidden');
    });
  }

  function closeConfirmModal(result) {
    $('customConfirmModal').classList.add('hidden');
    if (confirmModalResolver) {
      const fn = confirmModalResolver;
      confirmModalResolver = null;
      fn(result);
    }
  }

  let promptModalResolver = null;
  function showPrompt({ title = 'Custom Input', message = 'Please provide input:', defaultValue = '', placeholder = '', confirmText = 'Apply' }) {
    return new Promise((resolve) => {
      promptModalResolver = resolve;
      $('promptModalTitle').textContent = title;
      $('promptModalMsg').textContent = message;
      const input = $('promptModalInput');
      input.value = defaultValue;
      input.placeholder = placeholder;
      $('btnPromptModalSubmit').textContent = confirmText;
      $('customPromptModal').classList.remove('hidden');
      setTimeout(() => {
        input.focus();
        input.select();
      }, 60);
    });
  }

  function closePromptModal(result) {
    $('customPromptModal').classList.add('hidden');
    if (promptModalResolver) {
      const fn = promptModalResolver;
      promptModalResolver = null;
      fn(result);
    }
  }

  const openConfirmModal = showConfirm;
  const openPromptModal = showPrompt;

  // ------------------------------------------------------------- App Init
  async function init() {
    bindEvents();
    const isAdminRoute = window.location.pathname.includes('/admin') || window.location.hash.includes('admin');

    if (token) {
      await fetchCurrentUser();
      if (isAdminRoute && currentUser?.role === 'admin') {
        switchTab('admin');
      }
    } else {
      showAuthSection();
      if (isAdminRoute) {
        $('loginIdentifier').value = '24shubham02@gmail.com';
      }
    }
  }

  // ------------------------------------------------------ Auth Management
  async function fetchCurrentUser() {
    try {
      const res = await fetch(`${API_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.ok && data.user) {
        currentUser = data.user;
        renderLoggedInUser(data.impersonatedBy || null);
      } else {
        logout();
      }
    } catch (_) {
      logout();
    }
  }

  function renderLoggedInUser(impersonatedBy = null) {
    $('authSection')?.classList.add('hidden');
    $('navTabs')?.classList.remove('hidden');
    $('btnOpenAuth')?.classList.add('hidden');
    $('userProfilePill')?.classList.remove('hidden');

    const hasAdminBackup = Boolean(localStorage.getItem('wa_admin_token'));
    if (impersonatedBy || hasAdminBackup) {
      $('impersonationBanner')?.classList.remove('hidden');
      if ($('impersonatedUserLabel')) {
        $('impersonatedUserLabel').textContent = `${currentUser.name} (${currentUser.email})`;
      }
    } else {
      $('impersonationBanner')?.classList.add('hidden');
    }
    if ($('userNameText')) {
      $('userNameText').textContent = currentUser.name || currentUser.email || currentUser.phone;
    }

    if ($('userProfilePill')) {
      $('userProfilePill').title = currentUser.phone ? `${currentUser.name || 'Account'} (${currentUser.phone})` : '';
    }

    if ($('hubRegisteredPhone')) {
      $('hubRegisteredPhone').textContent = `Registered: ${currentUser.phone}`;
    }

    if (currentUser.role === 'admin') {
      $('tabBtnAdmin')?.classList.remove('hidden');
      $('btnOpenLogs')?.classList.remove('hidden');
      $('btnInspectSelectedGroup')?.classList.remove('hidden');
    } else {
      $('tabBtnAdmin')?.classList.add('hidden');
      $('btnOpenLogs')?.classList.add('hidden');
      $('btnInspectSelectedGroup')?.classList.add('hidden');
    }

    const isAdminRoute = window.location.pathname.includes('/admin') || window.location.hash.includes('admin');
    const hash = (window.location.hash || '').toLowerCase();
    if (isAdminRoute && currentUser?.role === 'admin') {
      switchTab('admin');
    } else if (hash === '#filter') {
      switchTab('filter');
    } else if (hash === '#biz') {
      switchTab('biz');
    } else {
      switchTab('groups');
    }
    resetGroupSelectionState();
    rawGroups = [];
    checkWhatsAppStatus();
  }

  function resetGroupSelectionState() {
    selectedGroupId = null;
    mergedContacts = [];

    const banner = $('selectedGroupBanner');
    if (banner) {
      banner.classList.add('hidden');
    }
    if ($('selectedGroupName')) $('selectedGroupName').textContent = '—';
    if ($('selectedGroupSize')) $('selectedGroupSize').textContent = '0';

    if ($('dedupeSummaryText')) {
      $('dedupeSummaryText').innerHTML = '<span>Click a group on the left to extract audience.</span>';
    }
    const tbody = $('contactsTableBody');
    if (tbody) {
      tbody.innerHTML = '<tr class="empty-table-row"><td colspan="5">Select a group from the left to view members.</td></tr>';
    }
    if ($('filteredContactsCountBadge')) {
      $('filteredContactsCountBadge').textContent = 'Showing 0 contacts';
    }

    if ($('btnExportVcf')) $('btnExportVcf').disabled = true;
    if ($('btnExportExcel')) $('btnExportExcel').disabled = true;
    if ($('btnExportCsv')) $('btnExportCsv').disabled = true;
    if ($('btnExportMetaAds')) $('btnExportMetaAds').disabled = true;
    if ($('btnRefreshSelectedGroup')) $('btnRefreshSelectedGroup').disabled = true;
    if ($('btnInspectSelectedGroup')) $('btnInspectSelectedGroup').disabled = true;

    document.querySelectorAll('.group-item-card').forEach((c) => c.classList.remove('selected'));
  }

  function logout(notify = false) {
    token = null;
    currentUser = null;
    localStorage.removeItem('wa_token');
    localStorage.removeItem('wa_admin_token');
    $('impersonationBanner')?.classList.add('hidden');
    if (pollInterval) clearInterval(pollInterval);

    resetGroupSelectionState();
    rawGroups = [];
    if ($('groupsListContainer')) {
      $('groupsListContainer').innerHTML = '<div class="empty-state"><p>Connect your WhatsApp to automatically load your groups.</p></div>';
    }

    $('authSection')?.classList.remove('hidden');
    $('navTabs')?.classList.add('hidden');
    $('btnOpenAuth')?.classList.remove('hidden');
    $('userProfilePill')?.classList.add('hidden');
    $('tabBtnAdmin')?.classList.add('hidden');
    $('btnOpenLogs')?.classList.add('hidden');
    $('btnInspectSelectedGroup')?.classList.add('hidden');
    closeLogsModal();

    $('groupsTabSection')?.classList.add('hidden');
    $('filterTabSection')?.classList.add('hidden');
    $('bizTabSection')?.classList.add('hidden');
    $('adminTabSection')?.classList.add('hidden');

    setWaStatus('disconnected', 'WhatsApp Offline');
    if (notify) {
      showToast('You have been safely signed out.', 'info', 'Logged Out');
    }
  }

  function showAuthSection() {
    $('authSection').classList.remove('hidden');
    $('navTabs').classList.add('hidden');
  }

  // ------------------------------------------------------------ Tab Switch
  function switchTab(tabName) {
    document.querySelectorAll('.nav-tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.dashboard-tab').forEach((s) => s.classList.add('hidden'));

    if (tabName === 'groups') {
      $('tabBtnGroups').classList.add('active');
      $('groupsTabSection').classList.remove('hidden');
    } else if (tabName === 'filter') {
      $('tabBtnFilter').classList.add('active');
      $('filterTabSection').classList.remove('hidden');
      loadTaskHistory();
    } else if (tabName === 'biz') {
      $('tabBtnBiz').classList.add('active');
      $('bizTabSection').classList.remove('hidden');
      loadBizTaskHistory();
    } else if (tabName === 'admin' && currentUser?.role === 'admin') {
      $('tabBtnAdmin').classList.add('active');
      $('adminTabSection').classList.remove('hidden');
      loadAdminData();
    }
  }

  // ------------------------------------------------ WhatsApp Connection Hub
  async function checkWhatsAppStatus() {
    if (!token) return;
    try {
      const res = await fetch(`${API_URL}/api/whatsapp/session/status`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.ok) {
        if (data.status === 'connected') {
          setWaStatus('connected', `Connected (${data.phone || currentUser.phone})`);
          if ($('btnConnectWa')) $('btnConnectWa').classList.add('hidden');
          if ($('btnDisconnectWa')) $('btnDisconnectWa').classList.add('hidden');
          loadGroups();
        } else {
          setWaStatus('disconnected', '🔴 Connect WhatsApp');
          if ($('btnConnectWa')) $('btnConnectWa').classList.remove('hidden');
          if ($('btnDisconnectWa')) $('btnDisconnectWa').classList.add('hidden');
          // Auto prompt to connect when disconnected
          if ($('qrModal')?.classList.contains('hidden') !== false) {
            openQrModal();
          }
        }
      }
    } catch (_) {}
  }

  function setWaStatus(kind, text) {
    const badge = $('waStatusBadge');
    if (!badge) return;
    badge.className = `status-badge ${kind}`;
    badge.classList.remove('hidden');
    $('waStatusText').textContent = text;
    if ($('hubStatusTag')) {
      $('hubStatusTag').textContent = text;
      $('hubStatusTag').className = `tag ${kind === 'connected' ? 'tag-status-ok' : 'tag-status'}`;
    }
  }

  async function openQrModal() {
    $('qrModal')?.classList.remove('hidden');
    if ($('qrRegisteredNumberSpan')) $('qrRegisteredNumberSpan').textContent = currentUser?.phone || '';
    if ($('qrImage')) $('qrImage').src = '';
    if ($('qrLoader')) {
      $('qrLoader').textContent = 'Connecting to WhatsApp gateway…';
      $('qrLoader').classList.remove('hidden');
    }

    try {
      const res = await fetch(`${API_URL}/api/whatsapp/session/start`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();

      if (data.status === 'connected') {
        $('qrModal').classList.add('hidden');
        checkWhatsAppStatus();
        showToast('WhatsApp is already linked and ready!', 'success', 'WhatsApp Connected');
        return;
      }

      if (data.qr) {
        $('qrImage').src = data.qr;
        $('qrLoader').classList.add('hidden');
      }

      // Start polling for scan completion
      if (pollInterval) clearInterval(pollInterval);
      pollInterval = setInterval(async () => {
        const sRes = await fetch(`${API_URL}/api/whatsapp/session/status`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const sData = await sRes.json();

        if (sData.qr && sData.status === 'scan_required') {
          $('qrImage').src = sData.qr;
          $('qrLoader').classList.add('hidden');
        }

        if (sData.status === 'connected') {
          clearInterval(pollInterval);
          $('qrModal').classList.add('hidden');
          checkWhatsAppStatus();
          showToast('WhatsApp connected successfully!', 'success', 'WhatsApp Linked');
        }

        if (sData.status === 'rejected') {
          clearInterval(pollInterval);
          $('qrModal').classList.add('hidden');
          showToast(sData.error || 'Connection rejected: mismatched phone number.', 'error', 'Connection Rejected');
        }
      }, 2000);
    } catch (e) {
      $('qrLoader').textContent = `Error: ${e.message}`;
      showToast(e.message, 'error', 'Gateway Error');
    }
  }

  // ---------------------------------------------------- Group Intelligence
  let selectedGroupId = null;

  async function loadGroups(forceRefresh = false) {
    resetGroupSelectionState();
    rawGroups = [];

    const container = $('groupsListContainer');
    container.innerHTML = '<div class="empty-state"><p>Fetching groups from WhatsApp...</p></div>';

    try {
      const url = forceRefresh ? `${API_URL}/api/whatsapp/groups?refresh=1` : `${API_URL}/api/whatsapp/groups`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();

      if (!data.ok || !data.groups || data.groups.length === 0) {
        rawGroups = [];
        container.innerHTML = '<div class="empty-state"><p>No groups found for this account.</p></div>';
        return;
      }

      rawGroups = data.groups;
      renderGroupsList();
    } catch (err) {
      container.innerHTML = `<div class="empty-state"><p>Failed to load groups: ${err.message}</p></div>`;
      showToast(`Failed to load groups: ${err.message}`, 'error', 'Sync Failed');
    }
  }

  function renderGroupsList() {
    const container = $('groupsListContainer');
    if (!container) return;
    container.innerHTML = '';

    if (!rawGroups || rawGroups.length === 0) {
      container.innerHTML = '<div class="empty-state"><p>No groups found for this account.</p></div>';
      return;
    }

    const searchQuery = ($('groupSearchInput')?.value || '').trim().toLowerCase();
    const sortMode = $('groupSortSelect')?.value || 'members-desc';
    const filterMode = $('groupFilterSelect')?.value || 'all';

    // 1. Filter groups
    let list = rawGroups.filter((g) => {
      if (searchQuery && !g.subject.toLowerCase().includes(searchQuery)) {
        return false;
      }
      if (filterMode === 'standard') return !g.isChannel;
      if (filterMode === 'channel') return g.isChannel;
      if (filterMode === 'large') return g.size >= 100;
      if (filterMode === 'small') return g.size < 50;
      return true;
    });

    // 2. Sort groups
    list.sort((a, b) => {
      if (sortMode === 'members-desc') return b.size - a.size;
      if (sortMode === 'members-asc') return a.size - b.size;
      if (sortMode === 'name-asc') return a.subject.localeCompare(b.subject);
      if (sortMode === 'name-desc') return b.subject.localeCompare(a.subject);
      if (sortMode === 'newest') return (b.creation || 0) - (a.creation || 0);
      return 0;
    });

    if (list.length === 0) {
      container.innerHTML = '<div class="empty-state"><p>No groups match your search or filter.</p></div>';
      return;
    }

    list.forEach((g) => {
      const card = document.createElement('div');
      const isSelected = g.id === selectedGroupId;
      card.className = 'group-item-card' + (isSelected ? ' selected' : '') + (g.isChannel ? ' group-channel-card' : '');
      card.dataset.groupId = g.id;

      let badgeHtml = '';
      if (g.isChannel) {
        badgeHtml = `<span class="tag-channel" title="WhatsApp Channel / Community: Phone numbers are hidden by WhatsApp privacy policy">🔒 Channel (Hidden)</span>`;
      } else if (g.extractableCount !== undefined) {
        badgeHtml = `<span class="tag-extractable">${g.extractableCount} numbers</span>`;
      }

      card.innerHTML = `
        <div class="group-radio-indicator"></div>
        <div class="group-info-col">
          <div class="group-title" title="${escapeHtml(g.subject)}">${escapeHtml(g.subject)}</div>
          <div class="group-meta">
            <span>${g.size} members</span>
            ${badgeHtml}
          </div>
        </div>
      `;

      card.addEventListener('click', () => {
        selectAndExtractGroup(g.id);
      });

      container.appendChild(card);
    });
  }

  async function selectAndExtractGroup(groupId) {
    selectedGroupId = groupId;
    let g = rawGroups.find((item) => item.id === groupId);
    if (!g) return;

    // Highlight card
    document.querySelectorAll('.group-item-card').forEach((c) => {
      c.classList.toggle('selected', c.dataset.groupId === groupId);
    });

    // Update banner
    const banner = $('selectedGroupBanner');
    if (banner) {
      banner.classList.remove('hidden');
      $('selectedGroupName').textContent = g.subject;
      $('selectedGroupSize').textContent = g.size;
    }
    if ($('btnRefreshSelectedGroup')) $('btnRefreshSelectedGroup').disabled = false;
    if ($('btnInspectSelectedGroup')) $('btnInspectSelectedGroup').disabled = false;

    // On mobile, scroll smoothly to extracted audience panel
    if (window.innerWidth <= 768) {
      setTimeout(() => {
        $('extractedAudiencePanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }

    // Show interactive loading status while querying WhatsApp
    $('dedupeSummaryText').innerHTML = `<span>⏳ Extracting participants from WhatsApp for <strong>${escapeHtml(g.subject)}</strong>…</span>`;
    const tbody = $('extractedContactsTableBody');
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="5" class="table-empty" style="padding:2.5rem 1rem; color:var(--text-muted);"><div style="font-size:1.5rem; margin-bottom:0.5rem;">⚡</div>Fetching full member phone numbers from WhatsApp gateway…</td></tr>`;
    }

    try {
      const res = await fetch(`${API_URL}/api/whatsapp/groups/${encodeURIComponent(groupId)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.ok && data.group) {
        g = data.group;
        // Update in rawGroups cache
        const idx = rawGroups.findIndex((item) => item.id === groupId);
        if (idx !== -1) rawGroups[idx] = g;

        // Update card in sidebar
        const card = document.querySelector(`.group-item-card[data-group-id="${groupId}"]`);
        if (card) {
          const badgeEl = card.querySelector('.group-meta span:last-child');
          if (badgeEl) {
            badgeEl.className = 'tag-extractable';
            badgeEl.textContent = `${g.extractableCount} numbers`;
          }
        }
      }
    } catch (_) {
      // Fallback to local group metadata if offline
    }

    // Extract participants
    if (g.isChannel) {
      mergedContacts = [];
      $('dedupeSummaryText').innerHTML = `<span style="color:#d97706;font-weight:600;">⚠️ "${escapeHtml(g.subject)}" is a WhatsApp Channel / Community. Phone numbers are hidden by WhatsApp privacy policy.</span>`;
      showToast('WhatsApp Channels hide member phone numbers for privacy. Only standard groups disclose numbers.', 'warning', 'Channel Numbers Hidden');
    } else {
      const validParticipants = (g.participants || []).filter((p) => Boolean(p.phone));
      mergedContacts = validParticipants.map((p) => ({
        id: p.id,
        phone: p.phone,
        name: p.name || '',
        isAdmin: p.isAdmin,
        isSuperAdmin: p.isSuperAdmin,
        groups: [g.subject],
        groupsDisplay: g.subject
      }));

      $('dedupeSummaryText').innerHTML = `Selected: <strong>${escapeHtml(g.subject)}</strong> — <strong>${mergedContacts.length}</strong> Extractable Phone Numbers (${g.size} total members).`;
      showToast(`Extracted ${mergedContacts.length} phone numbers from "${g.subject}".`, 'success', 'Extraction Complete');
    }

    renderContactsTable();
    $('btnExportVcf').disabled = mergedContacts.length === 0;
    $('btnExportMetaAds').disabled = mergedContacts.length === 0;
    $('btnExportExcel').disabled = mergedContacts.length === 0;
    if ($('btnExportCsv')) $('btnExportCsv').disabled = mergedContacts.length === 0;
  }

  function getFilteredContacts() {
    let list = [...mergedContacts];
    const skipAdmins = $('chkSkipAdmins')?.checked;
    const skipSaved = $('chkSkipSaved')?.checked;
    const query = ($('contactSearchInput')?.value || '').trim().toLowerCase();
    const country = $('countryFilterSelect')?.value || 'ALL';

    // 1. Skip Admins
    if (skipAdmins) {
      list = list.filter((c) => !c.isAdmin);
    }

    // 2. Skip Saved Contacts (Keep only cold, unsaved numbers)
    if (skipSaved) {
      list = list.filter((c) => {
        const name = (c.name || '').trim();
        // A contact is considered "saved" if they have an address book name that is not empty, not equal to their phone, and not '(Unsaved)'
        const isSaved = name && name !== c.phone && name !== '(Unsaved)' && !name.startsWith('~');
        return !isSaved;
      });
    }

    // 3. Country Filter
    if (country !== 'ALL') {
      list = list.filter((c) => {
        const digits = String(c.phone || '').replace(/\D/g, '');
        return digits.startsWith(country);
      });
    }

    // 4. Search Filter
    if (query) {
      list = list.filter((c) => {
        const phone = String(c.phone || '').toLowerCase();
        const grp = String(c.groupsDisplay || '').toLowerCase();
        const name = String(c.name || '').toLowerCase();
        return phone.includes(query) || grp.includes(query) || name.includes(query);
      });
    }

    return list;
  }

  function renderContactsTable() {
    const tbody = $('contactsTableBody');
    tbody.innerHTML = '';

    const filtered = getFilteredContacts();
    const badge = $('filteredContactsCountBadge');
    if (badge) {
      badge.textContent = `Showing ${filtered.length} of ${mergedContacts.length} contacts`;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr class="empty-table-row"><td colspan="5">No contacts match the current criteria or filters.</td></tr>';
      return;
    }

    filtered.slice(0, 500).forEach((c, idx) => {
      const tr = document.createElement('tr');
      const name = (c.name || '').trim();
      const isSaved = name && name !== c.phone && name !== '(Unsaved)' && !name.startsWith('~');

      const phoneCell = isSaved
        ? `<code>${escapeHtml(c.phone)}</code><span style="display:block; font-size:0.75rem; color:#059669; font-weight:600; margin-top:2px;">👤 Saved: ${escapeHtml(name)}</span>`
        : `<code>${escapeHtml(c.phone)}</code>`;

      const statusBadge = isSaved
        ? `<span class="status-badge" style="background:#dcfce7; color:#166534; font-size:0.72rem;">Saved Contact</span>`
        : `<span class="status-badge" style="background:#f1f5f9; color:#64748b; font-size:0.72rem;">Unsaved Cold Lead</span>`;

      tr.innerHTML = `
        <td>${idx + 1}</td>
        <td>${phoneCell}</td>
        <td><span class="tag ${c.isAdmin ? 'tag-admin' : 'tag-member'}">${c.isAdmin ? 'Admin' : 'Member'}</span></td>
        <td>${statusBadge}</td>
        <td title="${escapeHtml(c.groupsDisplay)}">${escapeHtml(c.groupsDisplay)}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  // ------------------------------------------------ Smart Exporters
  async function triggerExport(url, bodyData, fallbackFilename) {
    try {
      const res = await fetch(`${API_URL}${url}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(bodyData)
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Server responded with export failure.');
      }

      const blob = await res.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = fallbackFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(downloadUrl);
      showToast(`Exported ${fallbackFilename} successfully!`, 'success', 'Download Started');
    } catch (err) {
      showToast(err.message, 'error', 'Export Failed');
    }
  }

  // ------------------------------------------------ Number Validator & Background Worker
  let selectedFilterFile = null;
  let activeFilterTaskId = null;
  let filterPollInterval = null;
  let latestCompletedTaskId = null;

  function initFilterDropzone() {
    const dropzone = $('fileDropzone');
    const fileInput = $('filterFileInput');
    const badge = $('selectedFileBadge');
    const nameSpan = $('selectedFileName');
    const btnClear = $('btnClearFile');

    if (!dropzone || !fileInput) return;

    dropzone.addEventListener('click', (e) => {
      if (e.target !== btnClear && !btnClear.contains(e.target)) {
        fileInput.click();
      }
    });

    fileInput.addEventListener('change', () => {
      if (fileInput.files && fileInput.files[0]) {
        handleFileSelect(fileInput.files[0]);
      }
    });

    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });

    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('drag-over');
    });

    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleFileSelect(e.dataTransfer.files[0]);
      }
    });

    if (btnClear) {
      btnClear.addEventListener('click', (e) => {
        e.stopPropagation();
        selectedFilterFile = null;
        fileInput.value = '';
        badge.classList.add('hidden');
      });
    }

    function handleFileSelect(file) {
      selectedFilterFile = file;
      const kb = (file.size / 1024).toFixed(1);
      nameSpan.textContent = `${file.name} (${kb} KB)`;
      badge.classList.remove('hidden');
      $('bulkNumbersTextarea').value = '';
    }
  }

  async function runNumberValidation() {
    const rawText = $('bulkNumbersTextarea').value.trim();
    if (!selectedFilterFile && !rawText) {
      showToast('Please upload an Excel/CSV file or paste phone numbers to validate.', 'warning', 'No Input Provided');
      return;
    }

    $('btnStartValidation').disabled = true;
    $('btnStartValidation').textContent = 'Uploading & Enqueuing Task...';

    try {
      const formData = new FormData();
      if (selectedFilterFile) {
        formData.append('file', selectedFilterFile);
      } else {
        formData.append('rawText', rawText);
      }
      formData.append('taskType', 'validator');
      formData.append('enrichBusiness', 'false');

      const res = await fetch(`${API_URL}/api/filter/upload`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`
        },
        body: formData
      });

      const data = await res.json();
      if (data.ok && data.task) {
        showToast(data.message || 'Task successfully queued for background validation.', 'success', 'Task Enqueued');
        selectedFilterFile = null;
        $('filterFileInput').value = '';
        $('selectedFileBadge').classList.add('hidden');
        $('bulkNumbersTextarea').value = '';

        startPollingTask(data.task.id);
        loadTaskHistory();
      } else {
        showToast(data.error || 'Failed to start validation task.', 'error', 'Queue Error');
        $('btnStartValidation').disabled = false;
        $('btnStartValidation').textContent = '🚀 Start Number Validation';
      }
    } catch (err) {
      showToast(err.message, 'error', 'Upload Error');
      $('btnStartValidation').disabled = false;
      $('btnStartValidation').textContent = '🚀 Start Number Validation';
    }
  }

  function startPollingTask(taskId) {
    activeFilterTaskId = taskId;
    $('queueProgressCard').classList.remove('hidden');
    $('btnStartValidation').disabled = true;
    $('btnStartValidation').textContent = 'Validation In Progress (Background)...';

    if (filterPollInterval) clearInterval(filterPollInterval);
    pollTask(taskId);
    filterPollInterval = setInterval(() => pollTask(taskId), 1500);
  }

  function stopPollingTask() {
    if (filterPollInterval) {
      clearInterval(filterPollInterval);
      filterPollInterval = null;
    }
    activeFilterTaskId = null;
    $('btnStartValidation').disabled = false;
    $('btnStartValidation').textContent = '🚀 Start Number Validation';
  }

  async function pollTask(taskId) {
    try {
      const res = await fetch(`${API_URL}/api/filter/tasks/${taskId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!data.ok || !data.task) return;

      const task = data.task;
      updateQueueProgressUI(task);

      if (task.status === 'completed') {
        stopPollingTask();
        latestCompletedTaskId = task.id;
        $('queueStatusText').textContent = 'Completed (100%)';
        showToast(`Validation Complete! Processed ${task.totalNumbers.toLocaleString()} numbers: ${task.activeCount.toLocaleString()} Active WhatsApp.`, 'success', 'Done');
        $('btnDownloadValidVcf').disabled = task.activeCount === 0;
        $('btnDownloadValidCsv').disabled = task.activeCount === 0;
        loadTaskHistory();
      } else if (task.status === 'cancelled') {
        stopPollingTask();
        $('queueStatusText').textContent = 'Cancelled';
        showToast(`Task #${task.id} was cancelled.`, 'warning', 'Task Cancelled');
        loadTaskHistory();
      } else if (task.status === 'failed' || task.status === 'interrupted') {
        stopPollingTask();
        $('queueStatusText').textContent = task.status.toUpperCase();
        showToast(task.error || 'Worker task interrupted.', 'error', 'Task Error');
        loadTaskHistory();
      }
    } catch (_) {}
  }

  function updateQueueProgressUI(task) {
    $('queueStatusText').textContent = task.status === 'processing' ? 'Worker Running' : task.status.toUpperCase();
    $('queueTaskName').textContent = `${task.fileName} (${task.id})`;
    const pct = Number(task.progressPercent || 0).toFixed(1);
    $('queueProgressPercent').textContent = `${pct}%`;
    $('queueProgressBarFill').style.width = `${pct}%`;
    $('queueProgressSub').textContent = `Processed ${task.scanned.toLocaleString()} of ${task.totalNumbers.toLocaleString()} numbers (${pct}%)`;

    $('queueMetricTotal').textContent = task.totalNumbers.toLocaleString();
    $('queueMetricScanned').textContent = task.scanned.toLocaleString();
    $('queueMetricActive').textContent = task.activeCount.toLocaleString();
    $('queueMetricInactive').textContent = task.inactiveCount.toLocaleString();

    // Update real-time stat cards on the right
    if ($('statActiveCount')) $('statActiveCount').textContent = task.activeCount.toLocaleString();
    if ($('statInactiveCount')) $('statInactiveCount').textContent = task.inactiveCount.toLocaleString();

    if ($('tabCountActive')) $('tabCountActive').textContent = task.activeCount.toLocaleString();
    if ($('tabCountInactive')) $('tabCountInactive').textContent = task.inactiveCount.toLocaleString();

    if (task.sampleResults && task.sampleResults.length > 0) {
      filterResults = {
        active: task.sampleResults.filter((r) => r.type === 'Active' || r.type === 'Business'),
        inactive: task.sampleResults.filter((r) => r.type === 'Inactive' || r.type === 'Not on WhatsApp')
      };
      renderFilterTable('active');
    }
  }

  async function cancelActiveTask() {
    if (!activeFilterTaskId) return;
    const confirmCancel = await showConfirm({
      title: 'Cancel Validation Task',
      message: 'Are you sure you want to cancel this background task? Partial results processed so far will be saved.',
      confirmText: 'Yes, Cancel',
      isDanger: true
    });
    if (!confirmCancel) return;

    try {
      showToast('Sending cancel signal to worker...', 'info', 'Cancelling');
      const res = await fetch(`${API_URL}/api/filter/tasks/${activeFilterTaskId}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.ok) {
        showToast('Task cancelled.', 'warning', 'Cancelled');
        stopPollingTask();
        loadTaskHistory();
      }
    } catch (err) {
      showToast(err.message, 'error', 'Error');
    }
  }

  async function loadTaskHistory() {
    const tbody = $('taskHistoryTableBody');
    if (!tbody || !token) return;

    try {
      const res = await fetch(`${API_URL}/api/filter/tasks?type=validator`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!data.ok) return;

      const tasks = data.tasks || [];

      // Auto-detect if there's any active running task that we should poll
      const running = tasks.find((t) => t.status === 'processing' || t.status === 'pending');
      if (running && !activeFilterTaskId) {
        startPollingTask(running.id);
      } else if (!running && !activeFilterTaskId) {
        $('queueProgressCard').classList.add('hidden');
      }

      if (tasks.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No background tasks found. Upload an Excel or CSV file to start.</td></tr>';
        return;
      }

      tbody.innerHTML = '';
      tasks.forEach((t) => {
        const tr = document.createElement('tr');
        const dateStr = new Date(t.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
        const pctBadge = t.status === 'processing' ? ` (${t.progressPercent}%)` : '';

        tr.innerHTML = `
          <td><span style="font-size:0.78rem; color:#64748b;">${dateStr}</span></td>
          <td><strong>${escapeHtml(t.fileName)}</strong></td>
          <td><code>${t.totalNumbers.toLocaleString()}</code></td>
          <td><span class="tag" style="background:rgba(16,185,129,0.12); color:#059669; font-weight:700;">${t.activeCount.toLocaleString()}</span></td>
          <td><span class="tag" style="background:rgba(239,68,68,0.12); color:#dc2626; font-weight:700;">${t.inactiveCount.toLocaleString()}</span></td>
          <td><span class="status-badge ${t.status}">${t.status}${pctBadge}</span></td>
          <td>
            <div class="btn-group-actions">
              ${t.activeCount > 0 ? `<a href="${API_URL}/api/filter/tasks/${t.id}/download/active-csv?token=${encodeURIComponent(token)}" class="btn-action-sm" title="Download Active Leads CSV">📥 Active CSV</a>` : ''}
              ${t.scanned > 0 ? `<a href="${API_URL}/api/filter/tasks/${t.id}/download/all-csv?token=${encodeURIComponent(token)}" class="btn-action-sm" title="Download Full Breakdown CSV">📊 All CSV</a>` : ''}
              ${t.activeCount > 0 ? `<a href="${API_URL}/api/filter/tasks/${t.id}/download/vcf?token=${encodeURIComponent(token)}" class="btn-action-sm" title="Download VCF Contacts">📇 VCF</a>` : ''}
              <button class="btn-action-sm btn-del" data-del-id="${t.id}" title="Delete Task Record">🗑️</button>
            </div>
          </td>
        `;
        tbody.appendChild(tr);
      });

      // Bind delete buttons
      tbody.querySelectorAll('.btn-del').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.delId;
          const confirmDel = await showConfirm({
            title: 'Delete Task',
            message: 'Are you sure you want to delete this task record and its downloaded files?',
            confirmText: 'Delete',
            isDanger: true
          });
          if (!confirmDel) return;

          try {
            const dRes = await fetch(`${API_URL}/api/filter/tasks/${id}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${token}` }
            });
            const dData = await dRes.json();
            if (dData.ok) {
              showToast('Task deleted successfully.', 'info', 'Deleted');
              loadTaskHistory();
            } else {
              showToast(dData.error || 'Failed to delete task', 'error', 'Delete Error');
            }
          } catch (e) {
            showToast(e.message, 'error', 'Error');
          }
        });
      });
    } catch (err) {
      console.error('[Load Tasks Error]', err);
    }
  }

  function renderFilterTable(tabType) {
    const tbody = $('filterTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const list = filterResults[tabType] || [];
    if (list.length === 0) {
      tbody.innerHTML = '<tr class="empty-table-row"><td colspan="3">No numbers in this category.</td></tr>';
      return;
    }

    list.forEach((item, i) => {
      const tr = document.createElement('tr');
      const isAct = tabType === 'active';
      tr.innerHTML = `
        <td>${i + 1}</td>
        <td><code>${escapeHtml(item.phone || item)}</code></td>
        <td><span class="tag" style="background:${isAct ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)'}; color:${isAct ? '#059669' : '#dc2626'}; font-weight:700;">${isAct ? 'Active WhatsApp' : 'Inactive / Dead'}</span></td>
      `;
      tbody.appendChild(tr);
    });
  }

  // ------------------------------------------------ Business Leads Finder (Dedicated Tool)
  let selectedBizFile = null;
  let activeBizTaskId = null;
  let bizPollInterval = null;
  let latestCompletedBizTaskId = null;
  let bizFilterResults = { business: [], personal: [], inactive: [] };

  function initBizDropzone() {
    const dropzone = $('bizFileDropzone');
    const fileInput = $('bizFileInput');
    const badge = $('bizSelectedFileBadge');
    const nameSpan = $('bizSelectedFileName');
    const btnClear = $('bizBtnClearFile');

    if (!dropzone || !fileInput) return;

    dropzone.addEventListener('click', (e) => {
      if (e.target !== btnClear && !btnClear.contains(e.target)) {
        fileInput.click();
      }
    });

    fileInput.addEventListener('change', () => {
      if (fileInput.files && fileInput.files[0]) {
        handleFileSelect(fileInput.files[0]);
      }
    });

    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });

    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('drag-over');
    });

    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleFileSelect(e.dataTransfer.files[0]);
      }
    });

    if (btnClear) {
      btnClear.addEventListener('click', (e) => {
        e.stopPropagation();
        selectedBizFile = null;
        fileInput.value = '';
        badge.classList.add('hidden');
      });
    }

    function handleFileSelect(file) {
      selectedBizFile = file;
      const kb = (file.size / 1024).toFixed(1);
      nameSpan.textContent = `${file.name} (${kb} KB)`;
      badge.classList.remove('hidden');
      $('bizBulkNumbersTextarea').value = '';
    }
  }

  async function runBizValidation() {
    const rawText = ($('bizBulkNumbersTextarea')?.value || '').trim();
    if (!selectedBizFile && !rawText) {
      showToast('Please upload an Excel/CSV file or paste phone numbers to discover business accounts.', 'warning', 'No Input Provided');
      return;
    }

    $('btnStartBizValidation').disabled = true;
    $('btnStartBizValidation').textContent = 'Analyzing & Enqueuing B2B Task...';

    try {
      const formData = new FormData();
      if (selectedBizFile) {
        formData.append('file', selectedBizFile);
      } else {
        formData.append('rawText', rawText);
      }
      formData.append('taskType', 'business');
      formData.append('enrichBusiness', 'true');

      const res = await fetch(`${API_URL}/api/filter/upload`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`
        },
        body: formData
      });

      const data = await res.json();
      if (data.ok && data.task) {
        showToast(data.message || 'B2B profiling job enqueued in background.', 'success', 'Task Enqueued');
        selectedBizFile = null;
        if ($('bizFileInput')) $('bizFileInput').value = '';
        $('bizSelectedFileBadge')?.classList.add('hidden');
        if ($('bizBulkNumbersTextarea')) $('bizBulkNumbersTextarea').value = '';

        startPollingBizTask(data.task.id);
        loadBizTaskHistory();
      } else {
        showToast(data.error || 'Failed to start B2B task.', 'error', 'Error');
        $('btnStartBizValidation').disabled = false;
        $('btnStartBizValidation').textContent = '💼 Discover B2B Business Accounts';
      }
    } catch (err) {
      showToast(err.message, 'error', 'Upload Error');
      $('btnStartBizValidation').disabled = false;
      $('btnStartBizValidation').textContent = '💼 Discover B2B Business Accounts';
    }
  }

  function startPollingBizTask(taskId) {
    activeBizTaskId = taskId;
    $('bizQueueProgressCard')?.classList.remove('hidden');
    if ($('btnStartBizValidation')) {
      $('btnStartBizValidation').disabled = true;
      $('btnStartBizValidation').textContent = 'B2B Profiler Running in Background...';
    }

    if (bizPollInterval) clearInterval(bizPollInterval);
    pollBizTask(taskId);
    bizPollInterval = setInterval(() => pollBizTask(taskId), 1500);
  }

  function stopPollingBizTask() {
    if (bizPollInterval) {
      clearInterval(bizPollInterval);
      bizPollInterval = null;
    }
    activeBizTaskId = null;
    if ($('btnStartBizValidation')) {
      $('btnStartBizValidation').disabled = false;
      $('btnStartBizValidation').textContent = '💼 Discover B2B Business Accounts';
    }
  }

  async function pollBizTask(taskId) {
    try {
      const res = await fetch(`${API_URL}/api/filter/tasks/${taskId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!data.ok || !data.task) return;

      const task = data.task;
      updateBizQueueProgressUI(task);

      if (task.status === 'completed') {
        stopPollingBizTask();
        latestCompletedBizTaskId = task.id;
        $('bizQueueStatusText').textContent = 'Completed (100%)';
        showToast(`B2B Discovery Complete! Found ${task.businessCount.toLocaleString()} Verified WhatsApp Business accounts.`, 'success', 'Done');
        $('btnDownloadBizVcf').disabled = task.businessCount === 0;
        $('btnDownloadBizCsv').disabled = task.businessCount === 0;
        loadBizTaskHistory();
      } else if (task.status === 'cancelled') {
        stopPollingBizTask();
        $('bizQueueStatusText').textContent = 'Cancelled';
        showToast(`B2B Task #${task.id} was cancelled.`, 'warning', 'Task Cancelled');
        loadBizTaskHistory();
      } else if (task.status === 'failed' || task.status === 'interrupted') {
        stopPollingBizTask();
        $('bizQueueStatusText').textContent = task.status.toUpperCase();
        showToast(task.error || 'Worker task interrupted.', 'error', 'Task Error');
        loadBizTaskHistory();
      }
    } catch (_) {}
  }

  function updateBizQueueProgressUI(task) {
    if ($('bizQueueStatusText')) $('bizQueueStatusText').textContent = task.status === 'processing' ? 'Enricher Running' : task.status.toUpperCase();
    if ($('bizQueueTaskName')) $('bizQueueTaskName').textContent = `${task.fileName} (${task.id})`;
    const pct = Number(task.progressPercent || 0).toFixed(1);
    if ($('bizQueueProgressPercent')) $('bizQueueProgressPercent').textContent = `${pct}%`;
    if ($('bizQueueProgressBarFill')) $('bizQueueProgressBarFill').style.width = `${pct}%`;
    if ($('bizQueueProgressSub')) $('bizQueueProgressSub').textContent = `Audited ${task.scanned.toLocaleString()} of ${task.totalNumbers.toLocaleString()} numbers (${pct}%)`;

    if ($('bizQueueMetricTotal')) $('bizQueueMetricTotal').textContent = task.totalNumbers.toLocaleString();
    if ($('bizQueueMetricScanned')) $('bizQueueMetricScanned').textContent = task.scanned.toLocaleString();
    if ($('bizQueueMetricBusiness')) $('bizQueueMetricBusiness').textContent = task.businessCount.toLocaleString();
    if ($('bizQueueMetricPersonal')) $('bizQueueMetricPersonal').textContent = (task.personalCount || Math.max(0, task.activeCount - task.businessCount)).toLocaleString();

    // Stats row
    if ($('bizStatBusinessCount')) $('bizStatBusinessCount').textContent = task.businessCount.toLocaleString();
    if ($('bizStatPersonalCount')) $('bizStatPersonalCount').textContent = (task.personalCount || Math.max(0, task.activeCount - task.businessCount)).toLocaleString();
    if ($('bizStatInactiveCount')) $('bizStatInactiveCount').textContent = task.inactiveCount.toLocaleString();

    if ($('bizTabCountBiz')) $('bizTabCountBiz').textContent = task.businessCount.toLocaleString();
    if ($('bizTabCountPersonal')) $('bizTabCountPersonal').textContent = (task.personalCount || Math.max(0, task.activeCount - task.businessCount)).toLocaleString();
    if ($('bizTabCountInactive')) $('bizTabCountInactive').textContent = task.inactiveCount.toLocaleString();

    if (task.sampleResults && task.sampleResults.length > 0) {
      bizFilterResults = {
        business: task.sampleResults.filter((r) => r.type === 'Business'),
        personal: task.sampleResults.filter((r) => r.type === 'Active' || r.type === 'Personal'),
        inactive: []
      };
      renderBizFilterTable('business');
    }
  }

  async function cancelBizActiveTask() {
    if (!activeBizTaskId) return;
    const confirmCancel = await showConfirm({
      title: 'Cancel B2B Discovery Task',
      message: 'Are you sure you want to cancel this background task? Business accounts discovered so far will be saved.',
      confirmText: 'Yes, Cancel',
      isDanger: true
    });
    if (!confirmCancel) return;

    try {
      showToast('Sending cancel signal to worker...', 'info', 'Cancelling');
      const res = await fetch(`${API_URL}/api/filter/tasks/${activeBizTaskId}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.ok) {
        showToast('Task cancelled.', 'warning', 'Cancelled');
        stopPollingBizTask();
        loadBizTaskHistory();
      }
    } catch (err) {
      showToast(err.message, 'error', 'Error');
    }
  }

  async function loadBizTaskHistory() {
    const tbody = $('bizTaskHistoryTableBody');
    if (!tbody || !token) return;

    try {
      const res = await fetch(`${API_URL}/api/filter/tasks?type=business`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!data.ok) return;

      const tasks = data.tasks || [];
      const running = tasks.find((t) => t.status === 'processing' || t.status === 'pending');
      if (running && !activeBizTaskId) {
        startPollingBizTask(running.id);
      } else if (!running && !activeBizTaskId) {
        $('bizQueueProgressCard')?.classList.add('hidden');
      }

      if (tasks.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="empty-state">No B2B profile tasks yet. Upload a phone list to begin discovering WhatsApp Business accounts.</td></tr>';
        return;
      }

      tbody.innerHTML = '';
      tasks.forEach((t) => {
        const tr = document.createElement('tr');
        const dateStr = new Date(t.createdAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
        const pctBadge = t.status === 'processing' ? ` (${t.progressPercent}%)` : '';
        const personalCount = t.personalCount || Math.max(0, t.activeCount - t.businessCount);

        tr.innerHTML = `
          <td><span style="font-size:0.78rem; color:#64748b;">${dateStr}</span></td>
          <td><strong>${escapeHtml(t.fileName)}</strong></td>
          <td><code>${t.totalNumbers.toLocaleString()}</code></td>
          <td><span class="tag" style="background:rgba(37,99,235,0.12); color:#2563eb; font-weight:700;">💼 ${t.businessCount.toLocaleString()}</span></td>
          <td><span class="tag" style="background:rgba(16,185,129,0.12); color:#059669; font-weight:700;">${personalCount.toLocaleString()}</span></td>
          <td><span class="tag" style="background:rgba(239,68,68,0.12); color:#dc2626; font-weight:700;">${t.inactiveCount.toLocaleString()}</span></td>
          <td><span class="status-badge ${t.status}">${t.status}${pctBadge}</span></td>
          <td>
            <div class="btn-group-actions">
              ${t.businessCount > 0 ? `<a href="${API_URL}/api/filter/tasks/${t.id}/download/active-csv?token=${encodeURIComponent(token)}" class="btn-action-sm" title="Download Verified Business Leads CSV">📥 Business CSV</a>` : ''}
              ${t.scanned > 0 ? `<a href="${API_URL}/api/filter/tasks/${t.id}/download/all-csv?token=${encodeURIComponent(token)}" class="btn-action-sm" title="Download Full Breakdown CSV">📊 All CSV</a>` : ''}
              ${t.businessCount > 0 ? `<a href="${API_URL}/api/filter/tasks/${t.id}/download/vcf?token=${encodeURIComponent(token)}" class="btn-action-sm" title="Download Business VCF">📇 Business VCF</a>` : ''}
              <button class="btn-action-sm btn-del-biz" data-del-id="${t.id}" title="Delete Task Record">🗑️</button>
            </div>
          </td>
        `;
        tbody.appendChild(tr);
      });

      tbody.querySelectorAll('.btn-del-biz').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.delId;
          const confirmDel = await showConfirm({
            title: 'Delete B2B Task',
            message: 'Are you sure you want to delete this B2B discovery task record and its downloaded files?',
            confirmText: 'Delete',
            isDanger: true
          });
          if (!confirmDel) return;

          try {
            const dRes = await fetch(`${API_URL}/api/filter/tasks/${id}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${token}` }
            });
            const dData = await dRes.json();
            if (dData.ok) {
              showToast('Task deleted successfully.', 'info', 'Deleted');
              loadBizTaskHistory();
            } else {
              showToast(dData.error || 'Failed to delete task', 'error', 'Delete Error');
            }
          } catch (e) {
            showToast(e.message, 'error', 'Error');
          }
        });
      });
    } catch (err) {
      console.error('[Load Biz Tasks Error]', err);
    }
  }

  function renderBizFilterTable(tabType) {
    const tbody = $('bizFilterTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const list = bizFilterResults[tabType] || [];
    if (list.length === 0) {
      tbody.innerHTML = '<tr class="empty-table-row"><td colspan="6">No numbers in this preview segment.</td></tr>';
      return;
    }

    list.forEach((item, i) => {
      const tr = document.createElement('tr');
      const biz = item.businessProfile || {};
      const isBiz = item.type === 'Business';

      tr.innerHTML = `
        <td>${i + 1}</td>
        <td><code>${escapeHtml(item.phone)}</code></td>
        <td><span class="tag ${isBiz ? 'tag-admin' : 'tag-member'}">${isBiz ? 'Business' : 'Personal'}</span></td>
        <td>${escapeHtml(biz.category || '—')}</td>
        <td>${escapeHtml(biz.email || '—')}</td>
        <td>${escapeHtml(biz.website || '—')}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  // ------------------------------------------------ Super Admin Panel
  let adminUsersCache = [];
  let adminActivityCache = { loginLogs: [], activityLogs: [] };
  let adminFilterUserId = null;

  function formatTimeAgo(iso) {
    if (!iso) return 'Never';
    const diffMs = Date.now() - new Date(iso).getTime();
    if (Number.isNaN(diffMs) || diffMs < 0) return 'Just now';
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    return new Date(iso).toLocaleDateString();
  }

  function renderAdminUsersTable() {
    const tbody = $('adminUsersTableBody');
    if (!tbody) return;

    const q = ($('adminUserSearch')?.value || '').trim().toLowerCase();
    const filtered = adminUsersCache.filter((u) => {
      if (!q) return true;
      return (
        (u.name || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q)
      );
    });

    tbody.innerHTML = '';
    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#64748b;">No matching customers found.</td></tr>';
      return;
    }

    filtered.forEach((u) => {
      const tr = document.createElement('tr');
      const totalTools = Object.values(u.toolStats || {}).reduce((acc, n) => acc + (Number(n) || 0), 0);
      const waBadge = u.sessionStatus === 'connected'
        ? '<span class="tag tag-wa-on">● Connected</span>'
        : '<span class="tag tag-wa-off">Offline</span>';
      const isSuspended = u.status === 'suspended';
      const lastLoginTitle = u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never logged in';

      tr.innerHTML = `
        <td>
          <strong>${escapeHtml(u.name)}</strong>
          ${u.role === 'admin' ? '<span class="tag" style="margin-left:4px;">admin</span>' : ''}
          <div style="font-size:0.76rem;color:#64748b;">${escapeHtml(u.email)}</div>
        </td>
        <td>
          <div><code>${escapeHtml(u.phone)}</code></div>
          <div style="margin-top:2px;">${waBadge}</div>
        </td>
        <td title="${escapeHtml(lastLoginTitle)}">
          <div style="font-weight:600;">${formatTimeAgo(u.lastLoginAt)}</div>
          <div style="font-size:0.74rem;color:#64748b;">${u.loginCount || 0} logins</div>
        </td>
        <td>
          <div style="font-weight:600;font-size:0.8rem;">${escapeHtml(u.lastTool || 'None yet')}</div>
          <div style="font-size:0.74rem;color:#64748b;">${totalTools} actions • Active ${formatTimeAgo(u.lastActiveAt)}</div>
        </td>
        <td>
          <select class="admin-select-sm js-admin-plan" data-uid="${escapeHtml(u.id)}">
            <option value="free" ${u.plan === 'free' ? 'selected' : ''}>Free</option>
            <option value="pro" ${u.plan === 'pro' ? 'selected' : ''}>Pro</option>
            <option value="agency" ${u.plan === 'agency' ? 'selected' : ''}>Agency</option>
          </select>
        </td>
        <td>
          ${u.role === 'admin'
            ? '<span class="tag tag-wa-on">Active</span>'
            : `<button type="button" class="tag js-admin-status ${isSuspended ? 'tag-suspended' : 'tag-wa-on'}" style="border:none;cursor:pointer;" data-uid="${escapeHtml(u.id)}" data-status="${isSuspended ? 'suspended' : 'active'}" title="Click to toggle status">${isSuspended ? 'Suspended' : 'Active'}</button>`
          }
        </td>
        <td>
          <div style="display:flex;gap:0.35rem;flex-wrap:wrap;">
            ${u.id !== currentUser?.id
              ? `<button type="button" class="btn-impersonate js-impersonate" data-uid="${escapeHtml(u.id)}">Login as User</button>`
              : '<span style="font-size:0.74rem;color:#94a3b8;">Current</span>'
            }
            <button type="button" class="btn btn-ghost btn-sm js-filter-activity" data-uid="${escapeHtml(u.id)}" data-name="${escapeHtml(u.name)}" style="padding:0.25rem 0.5rem;font-size:0.74rem;">Logs</button>
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  function renderAdminActivityTables() {
    const toolBody = $('adminToolActivityBody');
    const loginBody = $('adminLoginActivityBody');

    const toolLogs = adminFilterUserId
      ? adminActivityCache.activityLogs.filter((l) => l.userId === adminFilterUserId)
      : adminActivityCache.activityLogs;

    const loginLogs = adminFilterUserId
      ? adminActivityCache.loginLogs.filter((l) => l.userId === adminFilterUserId)
      : adminActivityCache.loginLogs;

    if (toolBody) {
      toolBody.innerHTML = '';
      if (toolLogs.length === 0) {
        toolBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#64748b;">No tool activity recorded yet.</td></tr>';
      } else {
        toolLogs.slice(0, 100).forEach((l) => {
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td title="${escapeHtml(new Date(l.timestamp).toLocaleString())}" style="white-space:nowrap;">${formatTimeAgo(l.timestamp)}</td>
            <td><strong>${escapeHtml(l.userName || l.userEmail)}</strong></td>
            <td><span class="tag">${escapeHtml(l.tool)}</span></td>
            <td>
              <div style="font-weight:500;">${escapeHtml(l.action)}</div>
              ${l.details ? `<div style="font-size:0.74rem;color:#64748b;">${escapeHtml(l.details)}</div>` : ''}
            </td>
          `;
          toolBody.appendChild(tr);
        });
      }
    }

    if (loginBody) {
      loginBody.innerHTML = '';
      if (loginLogs.length === 0) {
        loginBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#64748b;">No login history recorded yet.</td></tr>';
      } else {
        loginLogs.slice(0, 100).forEach((l) => {
          const tr = document.createElement('tr');
          const methodLabel = l.method === 'impersonation'
            ? `Admin (${escapeHtml(l.impersonatedBy || 'admin')})`
            : escapeHtml(l.method || 'otp').toUpperCase();
          tr.innerHTML = `
            <td title="${escapeHtml(new Date(l.timestamp).toLocaleString())}" style="white-space:nowrap;">${formatTimeAgo(l.timestamp)}</td>
            <td>
              <strong>${escapeHtml(l.userName || l.userEmail)}</strong>
              <div style="font-size:0.74rem;color:#64748b;">${escapeHtml(l.userEmail)}</div>
            </td>
            <td><span class="tag">${methodLabel}</span></td>
            <td><code>${escapeHtml(l.ip || '—')}</code></td>
          `;
          loginBody.appendChild(tr);
        });
      }
    }
  }

  async function impersonateUser(userId) {
    try {
      const res = await fetch(`${API_URL}/api/admin/impersonate/${encodeURIComponent(userId)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!data.ok || !data.token) {
        throw new Error(data.error || 'Impersonation failed.');
      }

      if (!localStorage.getItem('wa_admin_token')) {
        localStorage.setItem('wa_admin_token', token);
      }
      token = data.token;
      localStorage.setItem('wa_token', token);
      showToast(data.message, 'info', 'Login as User');
      await fetchCurrentUser();
      switchTab('groups');
    } catch (e) {
      showToast(e.message, 'error', 'Impersonation Error');
    }
  }

  async function exitImpersonation() {
    const adminToken = localStorage.getItem('wa_admin_token');
    if (!adminToken) return;

    localStorage.removeItem('wa_admin_token');
    token = adminToken;
    localStorage.setItem('wa_token', token);
    showToast('Returned to Super Admin account.', 'success', 'Admin Restored');
    await fetchCurrentUser();
    if (currentUser?.role === 'admin') {
      switchTab('admin');
    }
  }

  async function loadAdminData() {
    try {
      const [uRes, aRes] = await Promise.all([
        fetch(`${API_URL}/api/admin/users`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/api/admin/activity`, { headers: { Authorization: `Bearer ${token}` } })
      ]);
      const uData = await uRes.json();
      const aData = await aRes.json();

      if (uData.ok && Array.isArray(uData.users)) {
        adminUsersCache = uData.users;
        renderAdminUsersTable();
      }

      if (aData.ok) {
        adminActivityCache = {
          loginLogs: aData.loginLogs || [],
          activityLogs: aData.activityLogs || []
        };
        const s = aData.summary || {};
        if ($('adminKpiTotalUsers')) $('adminKpiTotalUsers').textContent = s.totalUsers ?? adminUsersCache.length;
        if ($('adminKpiActiveToday')) $('adminKpiActiveToday').textContent = s.activeToday ?? 0;
        if ($('adminKpiConnectedWa')) $('adminKpiConnectedWa').textContent = s.connectedSessions ?? 0;
        if ($('adminKpiToolActions')) $('adminKpiToolActions').textContent = s.toolActionsToday ?? 0;
        if ($('adminKpiTopTool')) $('adminKpiTopTool').textContent = `Top: ${s.topTool || '—'}`;
        renderAdminActivityTables();
      }
    } catch (e) {
      console.error('[Admin Load Error]', e);
      showToast(e.message, 'error', 'Admin Sync Error');
    }
  }

  // ------------------------------------------------ Event Bindings
  function bindEvents() {
    // Nav Tabs
    $('tabBtnGroups').addEventListener('click', () => switchTab('groups'));
    $('tabBtnFilter').addEventListener('click', () => switchTab('filter'));
    if ($('tabBtnBiz')) $('tabBtnBiz').addEventListener('click', () => switchTab('biz'));
    $('tabBtnAdmin').addEventListener('click', () => switchTab('admin'));
    $('btnLogout').addEventListener('click', () => logout(true));
    $('btnOpenAuth').addEventListener('click', showAuthSection);

    // Custom Modal Controls
    $('btnCloseConfirmModal').addEventListener('click', () => closeConfirmModal(false));
    $('btnCancelConfirmModal').addEventListener('click', () => closeConfirmModal(false));
    $('btnConfirmModalAction').addEventListener('click', () => closeConfirmModal(true));
    $('customConfirmModal').addEventListener('click', (e) => {
      if (e.target === $('customConfirmModal')) closeConfirmModal(false);
    });

    $('btnClosePromptModal').addEventListener('click', () => closePromptModal(null));
    $('btnCancelPromptModal').addEventListener('click', () => closePromptModal(null));
    $('promptModalForm').addEventListener('submit', (e) => {
      e.preventDefault();
      closePromptModal($('promptModalInput').value.trim());
    });
    $('customPromptModal').addEventListener('click', (e) => {
      if (e.target === $('customPromptModal')) closePromptModal(null);
    });

    // Escape Key to close modals
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('customConfirmModal').classList.contains('hidden')) {
          closeConfirmModal(false);
        }
        if (!$('customPromptModal').classList.contains('hidden')) {
          closePromptModal(null);
        }
      }
    });

    // Auth Toggles
    $('toggleLoginBtn').addEventListener('click', () => {
      $('toggleLoginBtn').classList.add('active');
      $('toggleSignupBtn').classList.remove('active');
      $('loginStep1Form').classList.remove('hidden');
      $('loginStep2Form').classList.add('hidden');
      $('signupStep1Form').classList.add('hidden');
      $('signupStep2Form').classList.add('hidden');
    });

    $('toggleSignupBtn').addEventListener('click', () => {
      $('toggleSignupBtn').classList.add('active');
      $('toggleLoginBtn').classList.remove('active');
      $('signupStep1Form').classList.remove('hidden');
      $('signupStep2Form').classList.add('hidden');
      $('loginStep1Form').classList.add('hidden');
      $('loginStep2Form').classList.add('hidden');
    });

    // Login Form Step 1: Request OTP
    $('loginStep1Form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const identifier = $('loginIdentifier').value.trim();
      $('btnRequestLoginOtp').disabled = true;

      try {
        const res = await fetch(`${API_URL}/api/auth/login/request-otp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier })
        });
        const data = await res.json();
        if (data.ok) {
          const bannerText = `Verification code sent to <strong>${data.maskedEmail}</strong> and WhatsApp <strong>${data.maskedPhone}</strong>.<br><small style="color:var(--text-muted);display:inline-block;margin-top:4px;">Please enter the 6-digit code received on WhatsApp or Email.</small>`;
          $('loginTargetDisplay').innerHTML = bannerText;
          $('loginOtp').value = '';
          $('loginStep1Form').classList.add('hidden');
          $('loginStep2Form').classList.remove('hidden');
          $('loginOtp').focus();
          showToast('Verification code dispatched to your WhatsApp & Email!', 'success', 'Code Dispatched');
        } else {
          showToast(data.error || 'Unable to request OTP', 'error', 'Login Error');
        }
      } catch (err) {
        showToast(err.message, 'error', 'Network Error');
      } finally {
        $('btnRequestLoginOtp').disabled = false;
      }
    });

    // Login Form Step 2: Verify OTP
    $('loginStep2Form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const identifier = $('loginIdentifier').value.trim();
      const otp = $('loginOtp').value.trim();
      $('btnVerifyLogin').disabled = true;

      try {
        const res = await fetch(`${API_URL}/api/auth/login/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier, otp })
        });
        const data = await res.json();
        if (data.ok && data.token) {
          token = data.token;
          localStorage.setItem('wa_token', token);
          currentUser = data.user;
          renderLoggedInUser();
          showToast(`Welcome back, ${currentUser.name || 'User'}!`, 'success', 'Signed In');
        } else {
          showToast(data.error || 'Invalid OTP code', 'error', 'Verification Failed');
        }
      } catch (err) {
        showToast(err.message, 'error', 'Verification Error');
      } finally {
        $('btnVerifyLogin').disabled = false;
      }
    });

    $('btnBackToLoginStep1').addEventListener('click', () => {
      $('loginStep2Form').classList.add('hidden');
      $('loginStep1Form').classList.remove('hidden');
    });

    // Signup Form Step 1: Request Dual OTPs
    $('signupStep1Form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('signupName').value.trim();
      const email = $('signupEmail').value.trim();
      const phone = $('signupPhone').value.trim();
      $('btnRequestSignupOtps').disabled = true;

      try {
        const res = await fetch(`${API_URL}/api/auth/signup/request-otps`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, phone })
        });
        const data = await res.json();
        if (data.ok) {
          $('signupStep1Form').classList.add('hidden');
          $('signupStep2Form').classList.remove('hidden');
          $('signupEmailOtp').value = '';
          $('signupPhoneOtp').value = '';
          $('signupEmailOtp').focus();
          showToast('Dual OTPs dispatched to your Email & WhatsApp!', 'info', 'Verification Sent');
        } else {
          showToast(data.error || 'Signup request failed', 'error', 'Signup Error');
        }
      } catch (err) {
        showToast(err.message, 'error', 'Network Error');
      } finally {
        $('btnRequestSignupOtps').disabled = false;
      }
    });

    // Signup Form Step 2: Verify Dual OTPs
    $('signupStep2Form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('signupName').value.trim();
      const email = $('signupEmail').value.trim();
      const phone = $('signupPhone').value.trim();
      const emailOtp = $('signupEmailOtp').value.trim();
      const phoneOtp = $('signupPhoneOtp').value.trim();
      $('btnVerifySignup').disabled = true;

      try {
        const res = await fetch(`${API_URL}/api/auth/signup/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, phone, emailOtp, phoneOtp })
        });
        const data = await res.json();
        if (data.ok && data.token) {
          token = data.token;
          localStorage.setItem('wa_token', token);
          currentUser = data.user;
          renderLoggedInUser();
          showToast(`Welcome to WAudience, ${currentUser.name}! Your account is now active.`, 'success', 'Account Created');
        } else {
          showToast(data.error || 'Verification failed', 'error', 'Verification Failed');
        }
      } catch (err) {
        showToast(err.message, 'error', 'Activation Error');
      } finally {
        $('btnVerifySignup').disabled = false;
      }
    });

    $('btnBackToSignupStep1').addEventListener('click', () => {
      $('signupStep2Form').classList.add('hidden');
      $('signupStep1Form').classList.remove('hidden');
    });

    // WhatsApp Hub
    if ($('btnConnectWa')) $('btnConnectWa').addEventListener('click', openQrModal);
    if ($('waStatusBadge')) {
      $('waStatusBadge').style.cursor = 'pointer';
      $('waStatusBadge').title = 'Click to connect or view WhatsApp session status';
      $('waStatusBadge').addEventListener('click', openQrModal);
    }
    if ($('btnCloseQrModal')) {
      $('btnCloseQrModal').addEventListener('click', () => {
        $('qrModal').classList.add('hidden');
        if (pollInterval) clearInterval(pollInterval);
      });
    }
    if ($('btnDisconnectWa')) {
      $('btnDisconnectWa').addEventListener('click', async () => {
        const confirmed = await showConfirm({
          title: 'Disconnect WhatsApp Session',
          message: 'Are you sure you want to unlink your active WhatsApp session from WAudience?',
          confirmText: 'Disconnect',
          cancelText: 'Keep Connected',
          isDanger: true
        });

        if (confirmed) {
          try {
            await fetch(`${API_URL}/api/whatsapp/session/disconnect`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}` }
            });
            showToast('WhatsApp session successfully disconnected.', 'info', 'Disconnected');
            resetGroupSelectionState();
            rawGroups = [];
            if ($('groupsListContainer')) {
              $('groupsListContainer').innerHTML = '<div class="empty-state"><p>Connect your WhatsApp to automatically load your groups.</p></div>';
            }
            checkWhatsAppStatus();
          } catch (err) {
            showToast(err.message, 'error', 'Disconnect Error');
          }
        }
      });
    }

    // Groups & Intelligence Controls
    $('btnRefreshGroups').addEventListener('click', () => {
      showToast('Refreshing your WhatsApp group catalog...', 'info', 'Syncing');
      loadGroups(true);
    });

    if ($('groupSearchInput')) $('groupSearchInput').addEventListener('input', renderGroupsList);
    if ($('groupSortSelect')) $('groupSortSelect').addEventListener('change', renderGroupsList);
    if ($('groupFilterSelect')) $('groupFilterSelect').addEventListener('change', renderGroupsList);

    if ($('btnRefreshSelectedGroup')) {
      $('btnRefreshSelectedGroup').addEventListener('click', () => {
        if (selectedGroupId) {
          selectAndExtractGroup(selectedGroupId);
        }
      });
    }

    if ($('chkSkipAdmins')) $('chkSkipAdmins').addEventListener('change', renderContactsTable);
    if ($('chkSkipSaved')) $('chkSkipSaved').addEventListener('change', renderContactsTable);
    $('contactSearchInput').addEventListener('input', renderContactsTable);
    $('countryFilterSelect').addEventListener('change', renderContactsTable);

    // Export Buttons (Filtered Contacts)
    $('btnExportVcf').addEventListener('click', async () => {
      const contactsToExport = getFilteredContacts();
      if (contactsToExport.length === 0) {
        showToast('No contacts match the current filters to export.', 'warning', 'No Contacts');
        return;
      }
      const prefix = await showPrompt({
        title: 'Export Smart VCF',
        message: 'Enter a custom contact prefix for imported phone contacts:',
        defaultValue: 'WAudience',
        placeholder: 'e.g. WAudience, Lead, Member',
        confirmText: 'Download VCF'
      });
      if (prefix === null) return;
      triggerExport('/api/export/vcf', { contacts: contactsToExport, prefix }, `waudience-contacts-${Date.now()}.vcf`);
    });

    $('btnExportMetaAds').addEventListener('click', () => {
      const contactsToExport = getFilteredContacts();
      if (contactsToExport.length === 0) {
        showToast('No contacts match the current filters to export.', 'warning', 'No Contacts');
        return;
      }
      triggerExport('/api/export/meta-ads', { contacts: contactsToExport }, `meta-ads-audience-${Date.now()}.csv`);
    });

    $('btnExportExcel').addEventListener('click', () => {
      const contactsToExport = getFilteredContacts();
      if (contactsToExport.length === 0) {
        showToast('No contacts match the current filters to export.', 'warning', 'No Contacts');
        return;
      }
      triggerExport('/api/export/excel', { contacts: contactsToExport }, `waudience-contacts-${Date.now()}.xlsx`);
    });

    if ($('btnExportCsv')) {
      $('btnExportCsv').addEventListener('click', () => {
        const contactsToExport = getFilteredContacts();
        if (contactsToExport.length === 0) {
          showToast('No contacts match the current filters to export.', 'warning', 'No Contacts');
          return;
        }
        triggerExport('/api/export/csv', { contacts: contactsToExport }, `waudience-contacts-${Date.now()}.csv`);
      });
    }

    // Number Validator & Background Worker
    initFilterDropzone();
    $('btnStartValidation').addEventListener('click', runNumberValidation);
    if ($('btnCancelTask')) $('btnCancelTask').addEventListener('click', cancelActiveTask);
    if ($('btnRefreshTasks')) {
      $('btnRefreshTasks').addEventListener('click', () => {
        loadTaskHistory();
        showToast('Validation tasks refreshed.', 'info', 'Refreshed');
      });
    }

    document.querySelectorAll('.filter-tab-btn:not(.biz-filter-tab-btn)').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-tab-btn:not(.biz-filter-tab-btn)').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        renderFilterTable(btn.dataset.res);
      });
    });

    $('btnDownloadValidVcf').addEventListener('click', () => {
      if (latestCompletedTaskId) {
        window.location.href = `${API_URL}/api/filter/tasks/${latestCompletedTaskId}/download/vcf?token=${encodeURIComponent(token)}`;
      } else {
        triggerExport('/api/export/vcf', { contacts: filterResults.active, prefix: 'Valid' }, `valid-wa-contacts-${Date.now()}.vcf`);
      }
    });

    $('btnDownloadValidCsv').addEventListener('click', () => {
      if (latestCompletedTaskId) {
        window.location.href = `${API_URL}/api/filter/tasks/${latestCompletedTaskId}/download/active-csv?token=${encodeURIComponent(token)}`;
      } else {
        triggerExport('/api/export/csv', { contacts: filterResults.active }, `valid-wa-leads-${Date.now()}.csv`);
      }
    });

    // Business Leads Finder Event Bindings
    initBizDropzone();
    if ($('btnStartBizValidation')) $('btnStartBizValidation').addEventListener('click', runBizValidation);
    if ($('btnCancelBizTask')) $('btnCancelBizTask').addEventListener('click', cancelBizActiveTask);
    if ($('btnRefreshBizTasks')) {
      $('btnRefreshBizTasks').addEventListener('click', () => {
        loadBizTaskHistory();
        showToast('B2B task history refreshed.', 'info', 'Refreshed');
      });
    }

    document.querySelectorAll('.biz-filter-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.biz-filter-tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        renderBizFilterTable(btn.dataset.res);
      });
    });

    if ($('btnDownloadBizVcf')) {
      $('btnDownloadBizVcf').addEventListener('click', () => {
        if (latestCompletedBizTaskId) {
          window.location.href = `${API_URL}/api/filter/tasks/${latestCompletedBizTaskId}/download/vcf?token=${encodeURIComponent(token)}`;
        } else {
          triggerExport('/api/export/vcf', { contacts: bizFilterResults.business, prefix: 'B2B' }, `wa-business-leads-${Date.now()}.vcf`);
        }
      });
    }

    if ($('btnDownloadBizCsv')) {
      $('btnDownloadBizCsv').addEventListener('click', () => {
        if (latestCompletedBizTaskId) {
          window.location.href = `${API_URL}/api/filter/tasks/${latestCompletedBizTaskId}/download/active-csv?token=${encodeURIComponent(token)}`;
        } else {
          triggerExport('/api/export/csv', { contacts: bizFilterResults.business, includeBusiness: true }, `wa-business-leads-${Date.now()}.csv`);
        }
      });
    }

    // Admin Panel
    $('btnRefreshUsers').addEventListener('click', () => {
      loadAdminData();
      showToast('Users catalog & activity refreshed.', 'info', 'Admin Refreshed');
    });
    $('btnExitImpersonation')?.addEventListener('click', exitImpersonation);
    $('adminUserSearch')?.addEventListener('input', renderAdminUsersTable);

    $('btnSubTabToolActivity')?.addEventListener('click', () => {
      $('btnSubTabToolActivity').classList.add('active');
      $('btnSubTabLoginActivity').classList.remove('active');
      $('adminToolActivityWrap').classList.remove('hidden');
      $('adminLoginActivityWrap').classList.add('hidden');
    });
    $('btnSubTabLoginActivity')?.addEventListener('click', () => {
      $('btnSubTabLoginActivity').classList.add('active');
      $('btnSubTabToolActivity').classList.remove('active');
      $('adminLoginActivityWrap').classList.remove('hidden');
      $('adminToolActivityWrap').classList.add('hidden');
    });
    $('btnClearActivityFilter')?.addEventListener('click', () => {
      adminFilterUserId = null;
      $('btnClearActivityFilter').classList.add('hidden');
      if ($('adminActivityFilterLabel')) $('adminActivityFilterLabel').textContent = "Showing all users' recent activity.";
      renderAdminActivityTables();
    });

    $('adminUsersTableBody')?.addEventListener('click', async (e) => {
      const impBtn = e.target.closest('.js-impersonate');
      if (impBtn) {
        await impersonateUser(impBtn.dataset.uid);
        return;
      }
      const filterBtn = e.target.closest('.js-filter-activity');
      if (filterBtn) {
        adminFilterUserId = filterBtn.dataset.uid;
        $('btnClearActivityFilter')?.classList.remove('hidden');
        if ($('adminActivityFilterLabel')) {
          $('adminActivityFilterLabel').textContent = `Filtered activity for ${filterBtn.dataset.name}`;
        }
        renderAdminActivityTables();
        return;
      }
      const statusBtn = e.target.closest('.js-admin-status');
      if (statusBtn) {
        const nextStatus = statusBtn.dataset.status === 'suspended' ? 'active' : 'suspended';
        try {
          const res = await fetch(`${API_URL}/api/admin/users/${encodeURIComponent(statusBtn.dataset.uid)}/status`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ status: nextStatus })
          });
          const data = await res.json();
          if (!data.ok) throw new Error(data.error || 'Failed to update status');
          showToast(`Account marked as ${nextStatus}.`, 'info', 'Status Updated');
          loadAdminData();
        } catch (err) {
          showToast(err.message, 'error', 'Update Failed');
        }
      }
    });

    $('adminUsersTableBody')?.addEventListener('change', async (e) => {
      const planSelect = e.target.closest('.js-admin-plan');
      if (!planSelect) return;
      try {
        const res = await fetch(`${API_URL}/api/admin/users/${encodeURIComponent(planSelect.dataset.uid)}/plan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ plan: planSelect.value })
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || 'Failed to update plan');
        showToast(`Plan updated to ${planSelect.value.toUpperCase()}.`, 'success', 'Plan Updated');
      } catch (err) {
        showToast(err.message, 'error', 'Plan Update Failed');
      }
    });
    // Live Diagnostic Logs
    $('btnOpenLogs')?.addEventListener('click', openLogsModal);
    $('btnOpenLogsFromAdmin')?.addEventListener('click', openLogsModal);
    $('btnCloseLogsModal')?.addEventListener('click', closeLogsModal);
    $('btnRefreshLogsManual')?.addEventListener('click', () => loadServerLogs(true));
    $('btnClearLogs')?.addEventListener('click', clearServerLogs);
    $('btnCopyLogs')?.addEventListener('click', copyAllLogs);
    $('btnInspectSelectedGroup')?.addEventListener('click', inspectSelectedGroupProbe);

    $('logSearchInput')?.addEventListener('input', (e) => {
      currentLogSearch = e.target.value;
      renderLogs();
    });

    document.querySelectorAll('.log-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.log-filter-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        currentLogLevelFilter = btn.dataset.level || 'all';
        renderLogs();
      });
    });
  }

  // ------------------------------------------------------------- Live Logs Controller
  function openLogsModal() {
    $('logsModal')?.classList.remove('hidden');
    loadServerLogs(true);
    if (!logPollInterval) {
      logPollInterval = setInterval(() => {
        if ($('chkAutoRefreshLogs')?.checked && !$('logsModal')?.classList.contains('hidden')) {
          loadServerLogs(false);
        }
      }, 2500);
    }
  }

  function closeLogsModal() {
    $('logsModal')?.classList.add('hidden');
    if (logPollInterval) {
      clearInterval(logPollInterval);
      logPollInterval = null;
    }
  }

  async function loadServerLogs(showSpinner = false) {
    if (!token) return;
    if (showSpinner && $('terminalLogsList')) {
      $('terminalLogsList').innerHTML = '<div class="terminal-loading">Syncing live server logs…</div>';
    }

    try {
      const res = await fetch(`${API_URL}/api/logs?limit=300`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.ok && Array.isArray(data.logs)) {
        serverLogs = data.logs;
        renderLogs();
        if ($('terminalLogCount')) $('terminalLogCount').textContent = `${serverLogs.length} events logged`;
        if ($('adminLogsQuickCount')) $('adminLogsQuickCount').textContent = `${serverLogs.length} events logged`;
        if ($('terminalLastSync')) $('terminalLastSync').textContent = `Synced at ${new Date().toLocaleTimeString()}`;
      }
    } catch (err) {
      if ($('terminalLastSync')) $('terminalLastSync').textContent = `Sync error: ${err.message}`;
    }
  }

  function renderLogs() {
    const container = $('terminalLogsList');
    if (!container) return;

    let filtered = [...serverLogs];

    if (currentLogLevelFilter !== 'all') {
      filtered = filtered.filter((l) => {
        if (currentLogLevelFilter === 'ERROR') return l.level === 'ERROR';
        if (currentLogLevelFilter === 'WARN') return l.level === 'WARN';
        if (currentLogLevelFilter === 'GROUPS') return l.category === 'GROUPS' || l.message.includes('[Group') || l.message.includes('group');
        if (currentLogLevelFilter === 'WA_SOCKET') return l.category === 'WA_SOCKET' || l.message.includes('[WA');
        if (currentLogLevelFilter === 'INSPECT') return l.category === 'INSPECT';
        return true;
      });
    }

    if (currentLogSearch.trim()) {
      const q = currentLogSearch.trim().toLowerCase();
      filtered = filtered.filter((l) =>
        l.message.toLowerCase().includes(q) ||
        (l.category && l.category.toLowerCase().includes(q)) ||
        (l.details && JSON.stringify(l.details).toLowerCase().includes(q))
      );
    }

    if (filtered.length === 0) {
      container.innerHTML = '<div class="terminal-loading">No log events match your current filter.</div>';
      return;
    }

    const html = filtered.map((l) => {
      let detailsHtml = '';
      if (l.details) {
        detailsHtml = `
          <details class="log-details-toggle">
            <summary>View Diagnostic Attributes</summary>
            <pre>${escapeHtml(typeof l.details === 'object' ? JSON.stringify(l.details, null, 2) : String(l.details))}</pre>
          </details>
        `;
      }
      return `
        <div class="terminal-entry">
          <span class="log-time">${escapeHtml(l.timeFormatted || (l.timestamp && l.timestamp.includes('T') ? l.timestamp.split('T')[1].slice(0, 12) : ''))}</span>
          <span class="log-badge log-badge-${escapeHtml(l.level)}">${escapeHtml(l.level)}</span>
          <span class="log-cat">${escapeHtml(l.category)}</span>
          <div class="log-msg">${escapeHtml(l.message)}${detailsHtml}</div>
        </div>
      `;
    }).join('');

    const screen = $('terminalScreen');
    const isNearBottom = screen ? (screen.scrollHeight - screen.scrollTop - screen.clientHeight < 120) : false;
    container.innerHTML = html;
    if (isNearBottom && screen) {
      screen.scrollTop = screen.scrollHeight;
    }
  }

  async function clearServerLogs() {
    if (!token) return;
    try {
      await fetch(`${API_URL}/api/logs`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      serverLogs = [];
      renderLogs();
      showToast('Diagnostic logs wiped cleanly.', 'info', 'Logs Cleared');
    } catch (err) {
      showToast(err.message, 'error', 'Clear Failed');
    }
  }

  function copyAllLogs() {
    if (serverLogs.length === 0) {
      showToast('No logs available to copy.', 'warning', 'Logs Empty');
      return;
    }
    const text = serverLogs.map((l) => `[${l.timeFormatted || l.timestamp}] [${l.level}] [${l.category}] ${l.message}${l.details ? ' ' + JSON.stringify(l.details) : ''}`).join('\n');
    navigator.clipboard.writeText(text).then(() => {
      showToast(`${serverLogs.length} logs copied to clipboard!`, 'success', 'Copied');
    }).catch(() => {
      showToast('Failed to copy to clipboard.', 'error', 'Copy Failed');
    });
  }

  async function inspectSelectedGroupProbe() {
    if (!selectedGroupId) {
      showToast('Please select a group first.', 'warning', 'No Group Selected');
      return;
    }
    const g = rawGroups.find((item) => item.id === selectedGroupId);
    openLogsModal();

    showToast(`Probing WhatsApp IQ for "${g ? g.subject : selectedGroupId}"...`, 'info', 'Group Probe Started');

    try {
      const res = await fetch(`${API_URL}/api/logs/inspect-group/${encodeURIComponent(selectedGroupId)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.ok && data.inspection) {
        await loadServerLogs(false);
        showToast(`Probe complete: ${data.inspection.phonesResolved} of ${data.inspection.totalParticipants} phones resolved!`, 'success', 'Inspection Result');
      } else {
        showToast(data.error || 'Probe failed', 'error', 'Probe Error');
      }
    } catch (err) {
      showToast(err.message, 'error', 'Network Error');
    }
  }

  // Run on page load
  window.addEventListener('DOMContentLoaded', init);
})();
