/**
 * src/services/patchBaileys.js
 * -------------------------------------------------------------------------
 * Auto-patches @whiskeysockets/baileys to fix the upstream bug where
 * `attrs.phone_number` without '@' is wiped out by `jidNormalizedUser`,
 * causing group members with LIDs to have empty phone numbers.
 *
 * Uses regex-based whitespace & line-ending independent replacement.
 */

const fs = require('fs');
const path = require('path');

function patchBaileys() {
  try {
    let groupsJsPath;
    try {
      const baileysMain = require.resolve('@whiskeysockets/baileys');
      groupsJsPath = path.join(path.dirname(baileysMain), 'Socket/groups.js');
    } catch (_) {
      groupsJsPath = path.join(__dirname, '../../node_modules/@whiskeysockets/baileys/lib/Socket/groups.js');
    }

    if (!fs.existsSync(groupsJsPath)) return;
    let content = fs.readFileSync(groupsJsPath, 'utf8');

    const regex = /return\s*\{\s*id:\s*attrs\.jid,\s*jid:\s*isJidUser\(attrs\.jid\)\s*\?\s*attrs\.jid\s*:\s*jidNormalizedUser\(attrs\.phone_number\),[\s\S]*?admin:\s*\(attrs\.type\s*\|\|\s*null\)\s*\};/;

    if (regex.test(content)) {
      const newBlock = `const rawPn = attrs.phone_number ? (attrs.phone_number.includes('@') ? attrs.phone_number : \`\${attrs.phone_number}@s.whatsapp.net\`) : undefined;
            return {
                id: attrs.jid,
                jid: isJidUser(attrs.jid) ? attrs.jid : (rawPn ? jidNormalizedUser(rawPn) : undefined),
                lid: isLidUser(attrs.jid) ? attrs.jid : attrs.lid,
                phoneNumber: attrs.phone_number || undefined,
                admin: (attrs.type || null)
            };`;

      content = content.replace(regex, newBlock);
      fs.writeFileSync(groupsJsPath, content, 'utf8');
      console.log('[Baileys Patch] Successfully patched groups.js for participant phone extraction.');
    } else {
      console.log('[Baileys Patch] groups.js is already patched or up to date.');
    }
  } catch (err) {
    console.error('[Baileys Patch Error]', err?.message || err);
  }
}

module.exports = { patchBaileys };
