/**
 * src/services/dedupe.js — Multi-Group Deduplication & Overlap Engine
 * -------------------------------------------------------------------------
 */

function mergeAndDeduplicateGroups(selectedGroups) {
  const contactMap = new Map();
  let totalRawMembers = 0;
  let channelGroupsCount = 0;

  for (const group of selectedGroups) {
    const groupName = group.subject || 'Group';
    const participants = group.participants || [];
    totalRawMembers += participants.length;

    let groupValidCount = 0;
    for (const p of participants) {
      const cleanPhone = String(p.phone || '').trim();
      const digits = cleanPhone.replace(/\D/g, '');
      // Strictly require plausible E.164 phone digits (8 to 13 digits)
      if (!cleanPhone || digits.length < 8 || digits.length > 13) continue;

      groupValidCount++;
      if (contactMap.has(cleanPhone)) {
        const existing = contactMap.get(cleanPhone);
        if (!existing.groups.includes(groupName)) {
          existing.groups.push(groupName);
        }
        if (p.isAdmin) existing.isAdmin = true;
        if ((!existing.name || existing.name === cleanPhone) && p.name && p.name !== cleanPhone) {
          existing.name = p.name;
        }
      } else {
        contactMap.set(cleanPhone, {
          phone: cleanPhone,
          name: p.name && p.name !== cleanPhone ? p.name : '',
          isAdmin: Boolean(p.isAdmin),
          groups: [groupName]
        });
      }
    }

    if (group.isChannel || (participants.length > 0 && groupValidCount === 0)) {
      channelGroupsCount++;
    }
  }

  const uniqueContacts = Array.from(contactMap.values()).map((c, idx) => ({
    sr: idx + 1,
    ...c,
    groupCount: c.groups.length,
    groupsDisplay: c.groups.join(', ')
  }));

  return {
    totalRawMembers,
    uniqueCount: uniqueContacts.length,
    duplicatesRemoved: Math.max(0, totalRawMembers - uniqueContacts.length),
    channelGroupsCount,
    contacts: uniqueContacts
  };
}

module.exports = {
  mergeAndDeduplicateGroups
};
