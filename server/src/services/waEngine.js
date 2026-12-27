/**
 * src/services/waEngine.js — Multi-Session Baileys WhatsApp Gateway
 * -------------------------------------------------------------------------
 * Features:
 *   1. Ultra-lightweight WebSocket connection (zero headless Chrome/Puppeteer).
 *   2. Strict single-number binding (scanned number MUST match registered phone).
 *   3. Instant group metadata fetch (<1 second for all groups).
 *   4. Accurate Phone Number Resolution: Distinguishes between WhatsApp's
 *      internal Linked Identifier (LID) and the real Phone Number (PN).
 *   5. Contact Name & Push Name Cache: Captures address book names, push names,
 *      verified business names, and message author names.
 *   6. Safe batch WhatsApp number checking (50 per batch with pacing).
 *   7. WhatsApp Business Profile data enrichment (email, website, category).
 *   8. Automatic session persistence & recovery across server restarts.
 */

const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  getBinaryNodeChild,
  getBinaryNodeChildren,
  getBinaryNodeChildString,
  isJidUser,
  jidEncode,
  jidNormalizedUser
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');
const db = require('../db');

const SESSIONS_BASE_DIR = path.join(__dirname, '../../sessions');
const activeSockets = new Map(); // userId -> sock instance
const activeQrs = new Map();     // userId -> QR Data URL
const userContacts = new Map();  // userId -> Map of contacts
const userGroupsCache = new Map(); // userId -> { timestamp, groups }
const sessionConnecting = new Map(); // userId -> Promise (locks concurrent in-flight init)
const reconnectTimers = new Map();   // userId -> timerId
const reconnectAttempts = new Map(); // userId -> count

function ensureSessionsDir() {
  if (!fs.existsSync(SESSIONS_BASE_DIR)) {
    fs.mkdirSync(SESSIONS_BASE_DIR, { recursive: true });
  }
}

const appLogger = require('./logger');
const pinoLogger = pino({ level: 'silent' });

// ------------------------------------------------------------- Contacts Cache
function getContactsMap(userId) {
  if (!userContacts.has(userId)) {
    const contactsMap = new Map();
    const filePath = path.join(SESSIONS_BASE_DIR, userId, 'contacts.json');
    if (fs.existsSync(filePath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        for (const [k, v] of Object.entries(raw)) {
          contactsMap.set(k, v);
        }
      } catch (_) {}
    }
    userContacts.set(userId, contactsMap);
  }
  return userContacts.get(userId);
}

function saveContactsMap(userId) {
  const map = userContacts.get(userId);
  if (!map) return;
  const filePath = path.join(SESSIONS_BASE_DIR, userId, 'contacts.json');
  try {
    const obj = {};
    for (const [k, v] of map.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf8');
  } catch (_) {}
}

const { patchBaileys } = require('./patchBaileys');
patchBaileys();

function updateContactEntry(userId, contact) {
  if (!contact || !contact.id) return;
  const map = getContactsMap(userId);
  const name = contact.name || null;
  const notify = contact.notify || null;
  const verifiedName = contact.verifiedName || null;
  const phone = contact.id.includes('@s.whatsapp.net')
    ? contact.id.split('@')[0].split(':')[0]
    : (contact.phone || null);

  const entry = {
    id: contact.id,
    phone,
    name,
    notify,
    verifiedName,
    displayName: name || verifiedName || (notify ? `~${notify}` : null)
  };

  // Index by full id, normalized phone digits, lid, and jid
  map.set(contact.id, entry);
  if (contact.lid) map.set(contact.lid, entry);
  if (contact.jid) map.set(contact.jid, entry);

  const cleanNum = contact.id.split('@')[0].split(':')[0].replace(/\D/g, '');
  if (cleanNum) map.set(cleanNum, entry);
  if (phone) {
    const pDigits = String(phone).replace(/\D/g, '');
    if (pDigits) map.set(pDigits, entry);
  }
}

/**
 * Validates whether a normalized numeric string represents a valid E.164 phone number (7 to 15 digits).
 */
function isValidE164Phone(num) {
  if (!num) return false;
  const digits = String(num).replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

/**
 * Accurately extracts the real phone number from a participant object.
 */
function resolveParticipantPhone(p, sockUser = null, userId = null) {
  if (!p) return '';

  // 1. Direct phoneNumber / phone_number attribute provided by IQ stanza / Baileys
  const rawPn = p.phoneNumber || p.phone_number || p.pn || p.phone;
  if (rawPn) {
    const num = String(rawPn).split('@')[0].split(':')[0].replace(/\D/g, '');
    if (isValidE164Phone(num)) return '+' + num;
  }

  // 2. Direct phone JID from p.jid (which has @s.whatsapp.net or @c.us)
  if (p.jid && (p.jid.includes('@s.whatsapp.net') || p.jid.includes('@c.us'))) {
    const num = p.jid.split('@')[0].split(':')[0].replace(/\D/g, '');
    if (isValidE164Phone(num)) return '+' + num;
  }

  // 3. If p.id is directly a user phone JID (@s.whatsapp.net or @c.us)
  if (p.id && (p.id.includes('@s.whatsapp.net') || p.id.includes('@c.us'))) {
    const num = p.id.split('@')[0].split(':')[0].replace(/\D/g, '');
    if (isValidE164Phone(num)) return '+' + num;
  }

  // 4. If p.id does not contain @lid and is numeric digits
  if (p.id && !p.id.includes('@lid')) {
    const cleanId = p.id.split('@')[0].split(':')[0].replace(/\D/g, '');
    if (isValidE164Phone(cleanId)) return '+' + cleanId;
  }

  // 5. If participant is the current authenticated user themselves
  if (sockUser) {
    const myLid = sockUser.lid ? sockUser.lid.split('@')[0].split(':')[0] : null;
    const pLid = (p.lid || p.id || '').split('@')[0].split(':')[0];
    if (myLid && pLid === myLid && sockUser.id) {
      const myPhone = sockUser.id.split('@')[0].split(':')[0].replace(/\D/g, '');
      if (isValidE164Phone(myPhone)) return '+' + myPhone;
    }
    const myPhone = sockUser.id ? sockUser.id.split('@')[0].split(':')[0].replace(/\D/g, '') : null;
    const pPhone = rawPn ? String(rawPn).replace(/\D/g, '') : '';
    if (myPhone && pPhone && myPhone === pPhone) {
      return '+' + myPhone;
    }
  }

  // 6. Check if contact address book maps this LID to a real phone number
  if (userId) {
    const map = getContactsMap(userId);
    const candidates = [p.id, p.lid].filter(Boolean);
    for (const key of candidates) {
      const entry = map.get(key);
      if (entry && entry.phone) {
        const num = String(entry.phone).replace(/\D/g, '');
        if (isValidE164Phone(num)) return '+' + num;
      }
      if (entry && entry.id && entry.id.includes('@s.whatsapp.net')) {
        const num = entry.id.split('@')[0].split(':')[0].replace(/\D/g, '');
        if (isValidE164Phone(num)) return '+' + num;
      }
    }
  }

  return '';
}

/**
 * Resolves the contact name from address book, push name, or verified name.
 */
function resolveParticipantName(p, sockUser, userId) {
  // 1. Current user
  if (sockUser) {
    const myLid = sockUser.lid ? sockUser.lid.split('@')[0].split(':')[0] : null;
    const pLid = (p.lid || p.id || '').split('@')[0].split(':')[0];
    if (myLid && pLid === myLid) {
      return sockUser.name ? `${sockUser.name} (You)` : 'You';
    }
    const myPhone = sockUser.id ? sockUser.id.split('@')[0].split(':')[0].replace(/\D/g, '') : null;
    const pPhone = (p.phone || resolveParticipantPhone(p, sockUser)).replace(/\D/g, '');
    if (myPhone && pPhone && myPhone === pPhone) {
      return sockUser.name ? `${sockUser.name} (You)` : 'You';
    }
  }

  // 2. Check contacts store
  const map = getContactsMap(userId);
  const candidates = [
    p.id,
    p.lid,
    p.jid,
    (p.phone || '').replace(/\D/g, ''),
    (p.phoneNumber || p.phone_number || '').replace(/\D/g, ''),
    (p.id || '').split('@')[0].split(':')[0].replace(/\D/g, ''),
    (p.jid || '').split('@')[0].split(':')[0].replace(/\D/g, '')
  ].filter(Boolean);

  for (const key of candidates) {
    if (map.has(key)) {
      const entry = map.get(key);
      if (entry.name) return entry.name;
      if (entry.verifiedName) return entry.verifiedName;
      if (entry.notify) return `~${entry.notify}`;
      if (entry.displayName) return entry.displayName;
    }
  }

  // 3. Fallback to explicit participant properties if any
  if (p.name && p.name !== p.phone) return p.name;
  if (p.notify) return `~${p.notify}`;

  return '';
}

/**
 * Safely parses raw WhatsApp XML BinaryNode for group metadata and participants.
 * Reads attrs.phone_number and attrs.jid directly from the IQ response,
 * completely immune to upstream Baileys bugs or unpatched node_modules.
 */
function extractCustomGroupMetadata(groupNode, sockUser = null, userId = null) {
  if (!groupNode) return null;

  const descChild = getBinaryNodeChild(groupNode, 'description');
  let desc = '';
  let descId;
  let descOwner;
  let descOwnerJid;
  let descTime;
  if (descChild) {
    desc = getBinaryNodeChildString(descChild, 'body') || '';
    descOwner = descChild.attrs.participant ? jidNormalizedUser(descChild.attrs.participant) : undefined;
    descOwnerJid = descChild.attrs.participant_pn ? jidNormalizedUser(descChild.attrs.participant_pn) : undefined;
    descTime = descChild.attrs.t ? +descChild.attrs.t : undefined;
    descId = descChild.attrs.id;
  }

  const rawId = groupNode.attrs.id || '';
  const groupId = rawId.includes('@') ? rawId : jidEncode(rawId, 'g.us');
  const eph = getBinaryNodeChild(groupNode, 'ephemeral')?.attrs?.expiration;
  const memberAddMode = getBinaryNodeChildString(groupNode, 'member_add_mode') === 'all_member_add';

  // Support both direct children or nested in <participants>
  let pNodes = getBinaryNodeChildren(groupNode, 'participant');
  if (!pNodes || pNodes.length === 0) {
    const pContainer = getBinaryNodeChild(groupNode, 'participants');
    if (pContainer) {
      pNodes = getBinaryNodeChildren(pContainer, 'participant');
    }
  }

  const participants = (pNodes || []).map((pNode) => {
    const attrs = pNode.attrs || {};
    const rawPn = attrs.phone_number || attrs.pn || attrs.phoneNumber || attrs.phone;
    const candidateJid = attrs.jid || attrs.id || attrs.user;

    let jid = '';
    if (candidateJid && (candidateJid.includes('@s.whatsapp.net') || candidateJid.includes('@c.us') || isJidUser(candidateJid))) {
      jid = candidateJid;
    } else if (rawPn) {
      const cleanPn = String(rawPn).replace(/\D/g, '');
      jid = cleanPn ? `${cleanPn}@s.whatsapp.net` : (attrs.jid || '');
    }

    const participantObj = {
      id: candidateJid || (rawPn ? `${rawPn}@s.whatsapp.net` : ''),
      jid,
      lid: attrs.lid || (candidateJid && candidateJid.endsWith('@lid') ? candidateJid : null),
      phone_number: rawPn ? String(rawPn).replace(/\D/g, '') : null,
      phoneNumber: rawPn ? String(rawPn).replace(/\D/g, '') : null,
      admin: attrs.type || null
    };

    const phone = resolveParticipantPhone(participantObj, sockUser, userId);
    const name = resolveParticipantName(participantObj, sockUser, userId);

    return {
      id: participantObj.id,
      jid: participantObj.jid || null,
      lid: participantObj.lid || null,
      phoneNumber: participantObj.phoneNumber,
      phone_number: participantObj.phone_number,
      phone,
      name,
      isAdmin: attrs.type === 'admin' || attrs.type === 'superadmin',
      isSuperAdmin: attrs.type === 'superadmin',
      admin: attrs.type || null
    };
  });

  const isChannel = Boolean(
    getBinaryNodeChild(groupNode, 'default_sub_group') ||
    groupNode.attrs.is_parent === 'true' ||
    groupId.endsWith('@newsletter')
  );

  const extractableCount = participants.filter((p) => Boolean(p.phone)).length;

  appLogger.info('GROUPS', `[Parsed Group] "${groupNode.attrs.subject || 'Untitled'}" (${groupId}) - ${participants.length} members, ${extractableCount} phones resolved (channel=${isChannel})`);

  if (extractableCount === 0 && participants.length > 0) {
    appLogger.warn('GROUPS', `[Zero Phone Warning] Group "${groupNode.attrs.subject || groupId}" has ${participants.length} members but 0 phones resolved. Sample attrs: ${JSON.stringify(pNodes[0]?.attrs || {})}`);
  }

  return {
    id: groupId,
    addressingMode: groupNode.attrs.addressing_mode,
    subject: groupNode.attrs.subject || 'Untitled Group',
    subjectOwner: groupNode.attrs.s_o,
    subjectOwnerJid: groupNode.attrs.s_o_pn,
    subjectTime: groupNode.attrs.s_t ? +groupNode.attrs.s_t : undefined,
    size: groupNode.attrs.size ? +groupNode.attrs.size : participants.length,
    creation: groupNode.attrs.creation ? +groupNode.attrs.creation : null,
    owner: groupNode.attrs.creator ? jidNormalizedUser(groupNode.attrs.creator) : '',
    ownerJid: groupNode.attrs.creator_pn ? jidNormalizedUser(groupNode.attrs.creator_pn) : undefined,
    desc: desc || '',
    descId,
    descOwner,
    descOwnerJid,
    descTime,
    linkedParent: getBinaryNodeChild(groupNode, 'linked_parent')?.attrs?.jid || undefined,
    restrict: !!getBinaryNodeChild(groupNode, 'locked'),
    announce: !!getBinaryNodeChild(groupNode, 'announcement'),
    isCommunity: !!getBinaryNodeChild(groupNode, 'parent'),
    isCommunityAnnounce: !!getBinaryNodeChild(groupNode, 'default_sub_group'),
    joinApprovalMode: !!getBinaryNodeChild(groupNode, 'membership_approval_mode'),
    memberAddMode,
    extractableCount,
    isChannel,
    participants,
    ephemeralDuration: eph ? +eph : undefined
  };
}

/**
 * Initializes or resumes a user's WhatsApp session with strict number verification.
 */
async function initSession(user, onUpdate = null) {
  ensureSessionsDir();
  const userId = user.id;
  const userSessionDir = path.join(SESSIONS_BASE_DIR, userId);

  // 1. If socket is already active and open, return status
  const existingSock = activeSockets.get(userId);
  if (existingSock && existingSock.ws?.isOpen) {
    return {
      status: db.getSession(userId)?.status || 'connected',
      qr: activeQrs.get(userId) || null
    };
  }

  // 2. Prevent race condition: if connection initialization is already in flight, return existing promise
  if (sessionConnecting.has(userId)) {
    return sessionConnecting.get(userId);
  }

  userGroupsCache.delete(userId);

  // Clear any pending reconnect timer
  if (reconnectTimers.has(userId)) {
    clearTimeout(reconnectTimers.get(userId));
    reconnectTimers.delete(userId);
  }

  // If stale socket exists, cleanly close it before starting a new one
  if (existingSock) {
    try {
      existingSock.ev?.removeAllListeners();
      existingSock.end?.();
    } catch (_) {}
    activeSockets.delete(userId);
  }

  const initPromise = (async () => {
    try {
      const { state, saveCreds } = await useMultiFileAuthState(userSessionDir);
      const { version } = await fetchLatestBaileysVersion();

      const sock = makeWASocket({
        version,
        logger: pinoLogger,
        printQRInTerminal: false,
        auth: state,
        browser: ['WAudience', 'Chrome', '1.0.0']
      });

      // Direct socket method wrapping to guarantee clean phone numbers across any Baileys version
      const origGroupMetadata = sock.groupMetadata.bind(sock);
      sock.groupMetadata = async (groupId) => {
        try {
          const res = await sock.query({
            tag: 'iq',
            attrs: { type: 'get', xmlns: 'w:g2', to: groupId },
            content: [{ tag: 'query', attrs: { request: 'interactive' } }]
          });
          const gNode = getBinaryNodeChild(res, 'group');
          if (gNode) {
            return extractCustomGroupMetadata(gNode, sock.user, userId);
          }
        } catch (e) {
          console.warn(`[Direct Group Query Error for ${groupId}]:`, e.message);
        }
        return origGroupMetadata(groupId);
      };

      activeSockets.set(userId, sock);

      sock.ev.on('creds.update', saveCreds);

      // Sync Contacts & Push Names
      sock.ev.on('contacts.upsert', (contacts) => {
        for (const c of contacts) {
          updateContactEntry(userId, c);
        }
        saveContactsMap(userId);
      });

      sock.ev.on('contacts.update', (updates) => {
        for (const u of updates) {
          updateContactEntry(userId, u);
        }
        saveContactsMap(userId);
      });

      sock.ev.on('messaging-history.set', ({ contacts }) => {
        if (Array.isArray(contacts)) {
          for (const c of contacts) {
            updateContactEntry(userId, c);
          }
          saveContactsMap(userId);
        }
      });

      sock.ev.on('messages.upsert', ({ messages }) => {
        let changed = false;
        for (const msg of messages || []) {
          if (msg.pushName) {
            const sender = msg.key.participant || msg.key.remoteJid;
            if (sender) {
              updateContactEntry(userId, { id: sender, notify: msg.pushName });
              changed = true;
            }
          }
        }
        if (changed) saveContactsMap(userId);
      });

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            const qrDataUrl = await QRCode.toDataURL(qr);
            activeQrs.set(userId, qrDataUrl);
            db.updateSession(userId, { status: 'scan_required', qr: qrDataUrl, error: '' });
            if (onUpdate) onUpdate({ status: 'scan_required', qr: qrDataUrl });
          } catch (e) {
            console.error('[QR Error]', e);
          }
        }

        if (connection === 'open') {
          activeQrs.delete(userId);
          reconnectAttempts.delete(userId);

          // Extract the phone number of the scanned device
          const connectedRaw = sock.user?.id || '';
          const connectedNumber = connectedRaw.split(':')[0].replace(/\D/g, '');
          const registeredNumber = String(user.phone || '').replace(/\D/g, '');

          console.log(`[WA Connection] User: ${user.email} | Scanned: ${connectedNumber} | Registered: ${registeredNumber}`);

          // STRICT 1 ACCOUNT = 1 REGISTERED NUMBER ENFORCEMENT
          if (connectedNumber !== registeredNumber) {
            console.warn(`[REJECTED] Number mismatch for ${user.email}! Scanned ${connectedNumber} != ${registeredNumber}`);

            try {
              await sock.logout();
            } catch (_) {}

            activeSockets.delete(userId);
            fs.rmSync(userSessionDir, { recursive: true, force: true });

            const mismatchMsg = `Mismatch: You signed up with +${registeredNumber}, but scanned with +${connectedNumber}. You can only link your registered number.`;
            db.updateSession(userId, {
              status: 'rejected',
              qr: null,
              phone: null,
              error: mismatchMsg
            });

            if (onUpdate) onUpdate({ status: 'rejected', error: mismatchMsg });
            return;
          }

          // Valid number verified!
          db.updateSession(userId, {
            status: 'connected',
            qr: null,
            phone: connectedNumber,
            error: ''
          });

          if (onUpdate) onUpdate({ status: 'connected', phone: connectedNumber });
        }

        if (connection === 'close') {
          const statusCode = lastDisconnect?.error?.output?.statusCode;
          const isConflict = statusCode === DisconnectReason.connectionReplaced || statusCode === 440;
          const isLoggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401;

          activeSockets.delete(userId);
          activeQrs.delete(userId);

          if (isConflict) {
            console.warn(`[WA Conflict] Connection replaced for ${user.email}. Disabling reconnect loop.`);
            db.updateSession(userId, { status: 'disconnected', error: 'Connection replaced by another device or tab.' });
            if (onUpdate) onUpdate({ status: 'disconnected' });
          } else if (isLoggedOut) {
            console.log(`[WA Logged Out] Session closed for ${user.email}`);
            fs.rmSync(userSessionDir, { recursive: true, force: true });
            db.updateSession(userId, { status: 'disconnected', qr: null, phone: null });
            if (onUpdate) onUpdate({ status: 'disconnected' });
          } else {
            // Limited reconnect with backoff
            const attempts = (reconnectAttempts.get(userId) || 0) + 1;
            if (attempts <= 3) {
              reconnectAttempts.set(userId, attempts);
              const delay = attempts * 4000; // 4s, 8s, 12s
              console.log(`[WA Reconnect] Reconnecting session for ${user.email} in ${delay / 1000}s (Attempt ${attempts}/3)...`);
              const timer = setTimeout(() => {
                reconnectTimers.delete(userId);
                initSession(user, onUpdate).catch((reconnectErr) => {
                  console.error(`[WA Reconnect Error] ${user.email}:`, reconnectErr?.message || reconnectErr);
                });
              }, delay);
              reconnectTimers.set(userId, timer);
            } else {
              console.warn(`[WA Reconnect Halted] Reconnect stopped after 3 attempts for ${user.email}.`);
              db.updateSession(userId, { status: 'disconnected', error: 'Connection interrupted. Please refresh or scan.' });
              if (onUpdate) onUpdate({ status: 'disconnected' });
            }
          }
        }
      });

      return { status: 'initializing' };
    } finally {
      sessionConnecting.delete(userId);
    }
  })();

  sessionConnecting.set(userId, initPromise);
  return initPromise;
}

function getSocket(userId) {
  let sock = activeSockets.get(userId);
  if (!sock) {
    const credsPath = path.join(SESSIONS_BASE_DIR, userId, 'creds.json');
    if (fs.existsSync(credsPath)) {
      const user = db.findUserById(userId);
      if (user) {
        initSession(user);
        sock = activeSockets.get(userId);
      }
    }
  }
  return sock || null;
}

/**
 * Disconnects and destroys a user's session
 */
async function disconnectSession(userId) {
  if (reconnectTimers.has(userId)) {
    clearTimeout(reconnectTimers.get(userId));
    reconnectTimers.delete(userId);
  }
  reconnectAttempts.delete(userId);
  sessionConnecting.delete(userId);

  const sock = activeSockets.get(userId);
  if (sock) {
    try {
      await sock.logout();
    } catch (_) {}
    activeSockets.delete(userId);
  }
  activeQrs.delete(userId);
  userGroupsCache.delete(userId);

  const userSessionDir = path.join(SESSIONS_BASE_DIR, userId);
  if (fs.existsSync(userSessionDir)) {
    fs.rmSync(userSessionDir, { recursive: true, force: true });
  }

  db.updateSession(userId, { status: 'disconnected', qr: null, phone: null });
}

/**
 * Fetches all participating groups + participants with accurate phone numbers & names
 */
async function getGroups(userId, forceRefresh = false) {
  const sock = getSocket(userId);
  if (!sock) {
    throw new Error('WhatsApp is not connected. Please scan the QR code first.');
  }

  // 1. Fast Cache Check: If groups were fetched recently (< 30s) and not forceRefresh, return immediately
  if (!forceRefresh && userGroupsCache.has(userId)) {
    const cached = userGroupsCache.get(userId);
    if (Date.now() - cached.timestamp < 30000) {
      appLogger.info('GROUPS', `[Fast Cache Hit] Returning ${cached.groups.length} groups for user ${userId}`);
      return cached.groups;
    }
  }

  let rawGroups;
  try {
    const result = await Promise.race([
      sock.query({
        tag: 'iq',
        attrs: { to: '@g.us', xmlns: 'w:g2', type: 'get' },
        content: [
          {
            tag: 'participating',
            attrs: {},
            content: [
              { tag: 'participants', attrs: {} },
              { tag: 'description', attrs: {} }
            ]
          }
        ]
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('WhatsApp query timed out (10s)')), 10000))
    ]);

    const groupsChild = getBinaryNodeChild(result, 'groups');
    if (groupsChild) {
      const data = {};
      const groups = getBinaryNodeChildren(groupsChild, 'group');
      for (const gNode of groups) {
        const meta = extractCustomGroupMetadata(gNode, sock.user, userId);
        if (meta) data[meta.id] = meta;
      }
      rawGroups = data;
    }
  } catch (err) {
    appLogger.warn('GROUPS', `[Direct Groups Query Fallback]: ${err?.message}`);
  }

  if (!rawGroups) {
    rawGroups = await sock.groupFetchAllParticipating();
  }

  const groups = Object.values(rawGroups).map((g) => {
    const participants = (g.participants || []).map((p) => {
      const phone = p.phone || resolveParticipantPhone(p, sock.user, userId);
      const name = p.name || resolveParticipantName(p, sock.user, userId);
      return {
        id: p.id,
        jid: p.jid || null,
        lid: p.lid || null,
        phone,
        name,
        isAdmin: p.isAdmin !== undefined ? p.isAdmin : (p.admin === 'admin' || p.admin === 'superadmin'),
        isSuperAdmin: p.isSuperAdmin !== undefined ? p.isSuperAdmin : (p.admin === 'superadmin')
      };
    });

    const extractableCount = participants.filter((p) => Boolean(p.phone)).length;
    const isChannel = Boolean(g.isCommunityAnnounce || g.isChannel || g.id.endsWith('@newsletter'));

    return {
      id: g.id,
      subject: g.subject || 'Untitled Group',
      creation: g.creation,
      owner: g.owner || '',
      desc: g.desc || '',
      size: participants.length,
      extractableCount,
      isChannel,
      participants
    };
  });

  // Save to fast in-memory cache
  userGroupsCache.set(userId, { timestamp: Date.now(), groups });
  return groups;
}

/**
 * Fetches deep, interactive group metadata directly from WhatsApp,
 * fully resolving all participant phone numbers and contact names.
 */
async function getGroupMetadata(userId, groupId) {
  const sock = getSocket(userId);
  if (!sock) {
    throw new Error('WhatsApp is not connected. Please scan the QR code first.');
  }

  let meta;
  try {
    const res = await sock.query({
      tag: 'iq',
      attrs: { type: 'get', xmlns: 'w:g2', to: groupId },
      content: [{ tag: 'query', attrs: { request: 'interactive' } }]
    });
    const gNode = getBinaryNodeChild(res, 'group');
    if (gNode) {
      meta = extractCustomGroupMetadata(gNode, sock.user, userId);
    }
  } catch (err) {
    console.warn(`[Direct Group Metadata Query Fallback for ${groupId}]:`, err?.message);
  }

  if (!meta) {
    meta = await sock.groupMetadata(groupId);
  }

  if (!meta) {
    throw new Error('Could not fetch group details from WhatsApp.');
  }

  const participants = (meta.participants || []).map((p) => {
    const phone = p.phone || resolveParticipantPhone(p, sock.user, userId);
    const name = p.name || resolveParticipantName(p, sock.user, userId);
    return {
      id: p.id,
      jid: p.jid || null,
      lid: p.lid || null,
      phone,
      name,
      isAdmin: p.isAdmin !== undefined ? p.isAdmin : (p.admin === 'admin' || p.admin === 'superadmin'),
      isSuperAdmin: p.isSuperAdmin !== undefined ? p.isSuperAdmin : (p.admin === 'superadmin')
    };
  });

  const extractableCount = participants.filter((p) => Boolean(p.phone)).length;
  const isChannel = Boolean(meta.isCommunityAnnounce || meta.isChannel || meta.id.endsWith('@newsletter'));

  return {
    id: meta.id,
    subject: meta.subject || 'Untitled Group',
    creation: meta.creation,
    owner: meta.owner || '',
    desc: meta.desc || '',
    size: participants.length,
    extractableCount,
    isChannel,
    participants
  };
}

/**
 * Validates a list of phone numbers with safe batching & throttling
 */
async function validateNumbers(userId, numbersList, onProgress = null) {
  const sock = getSocket(userId);
  if (!sock) {
    throw new Error('WhatsApp is not connected.');
  }

  const results = {
    active: [],
    business: [],
    inactive: [],
    totalScanned: 0
  };

  const cleanNumbers = numbersList
    .map((n) => String(n).trim().replace(/\D/g, ''))
    .filter((n) => n.length >= 7 && n.length <= 15);

  const unique = Array.from(new Set(cleanNumbers));
  const BATCH_SIZE = 50;

  for (let i = 0; i < unique.length; i += BATCH_SIZE) {
    const batch = unique.slice(i, i + BATCH_SIZE);
    const jids = batch.map((num) => `${num}@s.whatsapp.net`);

    try {
      const response = await sock.onWhatsApp(...jids);
      const verifiedJids = new Set(
        (response || []).filter((r) => r.exists).map((r) => r.jid.split('@')[0])
      );

      for (const num of batch) {
        if (verifiedJids.has(num)) {
          let isBusiness = false;
          let bizInfo = null;
          try {
            const biz = await sock.getBusinessProfile(`${num}@s.whatsapp.net`);
            if (biz) {
              isBusiness = true;
              bizInfo = {
                category: biz.category || '',
                description: biz.description || '',
                email: biz.email || '',
                website: (biz.website || [])[0] || ''
              };
            }
          } catch (_) {}

          const record = {
            phone: `+${num}`,
            type: isBusiness ? 'Business' : 'Personal',
            businessProfile: bizInfo
          };

          results.active.push(record);
          if (isBusiness) results.business.push(record);
        } else {
          results.inactive.push({ phone: `+${num}`, reason: 'Not on WhatsApp' });
        }
      }

      results.totalScanned = Math.min(unique.length, i + BATCH_SIZE);
      if (onProgress) {
        onProgress({
          scanned: results.totalScanned,
          total: unique.length,
          activeCount: results.active.length,
          inactiveCount: results.inactive.length
        });
      }

      // Safe pacing delay (200ms) between batches to prevent rate-limiting
      await new Promise((r) => setTimeout(r, 200));
    } catch (err) {
      console.error('[Validation Batch Error]', err);
    }
  }

  return results;
}

/**
 * Automatically resumes any active sessions stored on disk upon startup
 */
function autoResumeSessions() {
  ensureSessionsDir();
  try {
    const userDirs = fs.readdirSync(SESSIONS_BASE_DIR);
    for (const dirName of userDirs) {
      const credsPath = path.join(SESSIONS_BASE_DIR, dirName, 'creds.json');
      if (fs.existsSync(credsPath)) {
        const user = db.findUserById(dirName);
        if (user) {
          console.log(`[WA Auto-Resume] Found saved session for ${user.email} (${user.phone}). Restoring...`);
          initSession(user).catch((e) => console.error(`[WA Auto-Resume Error for ${user.email}]`, e.message));
        }
      }
    }
  } catch (err) {
    console.error('[WA Auto-Resume Failed]', err);
  }
}

/**
 * Performs a deep diagnostic inspection on a single group, logging every raw XML attribute
 */
async function inspectGroupDeep(userId, groupId) {
  const sock = getSocket(userId);
  if (!sock) {
    throw new Error('WhatsApp is not connected.');
  }

  appLogger.info('INSPECT', `[Deep Probe] Querying WhatsApp interactive IQ for ${groupId}...`);

  let gNode = null;
  let rawQueryRes = null;
  let queryError = null;

  try {
    rawQueryRes = await sock.query({
      tag: 'iq',
      attrs: { type: 'get', xmlns: 'w:g2', to: groupId },
      content: [{ tag: 'query', attrs: { request: 'interactive' } }]
    });
    gNode = getBinaryNodeChild(rawQueryRes, 'group');
  } catch (err) {
    queryError = err?.message || String(err);
    appLogger.error('INSPECT', `Interactive query error: ${queryError}`);
  }

  let pNodes = [];
  if (gNode) {
    pNodes = getBinaryNodeChildren(gNode, 'participant') || [];
    if (pNodes.length === 0) {
      const pContainer = getBinaryNodeChild(gNode, 'participants');
      if (pContainer) {
        pNodes = getBinaryNodeChildren(pContainer, 'participant') || [];
      }
    }
  }

  appLogger.info('INSPECT', `Found ${pNodes.length} participant XML nodes for ${groupId}`);

  const sampleParticipants = pNodes.slice(0, 10).map((pNode, idx) => {
    const attrs = pNode.attrs || {};
    const rawPn = attrs.phone_number || attrs.pn || attrs.phoneNumber || attrs.phone;
    const candidateJid = attrs.jid || attrs.id || attrs.user;

    let jid = '';
    if (candidateJid && (candidateJid.includes('@s.whatsapp.net') || candidateJid.includes('@c.us') || isJidUser(candidateJid))) {
      jid = candidateJid;
    } else if (rawPn) {
      const cleanPn = String(rawPn).replace(/\D/g, '');
      jid = cleanPn ? `${cleanPn}@s.whatsapp.net` : (attrs.jid || '');
    }

    const participantObj = {
      id: candidateJid || (rawPn ? `${rawPn}@s.whatsapp.net` : ''),
      jid,
      lid: attrs.lid || (candidateJid && candidateJid.endsWith('@lid') ? candidateJid : null),
      phone_number: rawPn ? String(rawPn).replace(/\D/g, '') : null,
      phoneNumber: rawPn ? String(rawPn).replace(/\D/g, '') : null,
      admin: attrs.type || null
    };

    const resolvedPhone = resolveParticipantPhone(participantObj, sock.user, userId);
    const resolvedName = resolveParticipantName(participantObj, sock.user, userId);

    return {
      index: idx + 1,
      rawAttrs: attrs,
      resolvedPhone,
      resolvedName,
      status: resolvedPhone ? 'SUCCESS' : 'NO_PHONE_FOUND',
      reason: resolvedPhone
        ? `Phone extracted: ${resolvedPhone}`
        : `Attrs has no valid phone (jid=${attrs.jid}, lid=${attrs.lid}, phone_number=${rawPn})`
    };
  });

  const parsedMeta = gNode ? extractCustomGroupMetadata(gNode, sock.user, userId) : await sock.groupMetadata(groupId);

  return {
    groupId,
    subject: parsedMeta?.subject || 'Unknown',
    querySuccess: !queryError,
    queryError,
    totalParticipants: parsedMeta?.participants?.length || 0,
    phonesResolved: parsedMeta?.extractableCount || 0,
    isChannel: parsedMeta?.isChannel || false,
    isCommunity: parsedMeta?.isCommunity || false,
    addressingMode: parsedMeta?.addressingMode || 'unknown',
    sampleParticipants,
    groupNodeAttrs: gNode?.attrs || null
  };
}

module.exports = {
  initSession,
  getSocket,
  disconnectSession,
  getGroups,
  getGroupMetadata,
  validateNumbers,
  resolveParticipantPhone,
  resolveParticipantName,
  autoResumeSessions,
  inspectGroupDeep
};

