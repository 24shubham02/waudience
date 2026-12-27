/**
 * src/services/vcf.js — Smart vCard (VCF 3.0) Generator
 * -------------------------------------------------------------------------
 * Generates standard compliant .vcf contacts with custom prefixes
 * for seamless direct import into Android and iPhone address books.
 */

function generateVcf(contacts, prefix = '') {
  const cleanPrefix = prefix ? `[${prefix.trim()}] ` : '';
  const lines = [];

  for (let i = 0; i < contacts.length; i++) {
    const contact = contacts[i];
    const phone = String(contact.phone || contact.original || '').trim();
    if (!phone) continue;

    const baseName = contact.name && contact.name !== '(unknown)' ? contact.name : phone;
    const fullName = `${cleanPrefix}${baseName}`.trim();

    lines.push('BEGIN:VCARD');
    lines.push('VERSION:3.0');
    lines.push(`FN:${fullName}`);
    lines.push(`N:;${fullName};;;`);
    lines.push(`TEL;TYPE=CELL:${phone}`);
    if (contact.groupName) {
      lines.push(`NOTE:Extracted from WhatsApp Group: ${contact.groupName}`);
    }
    lines.push('END:VCARD');
  }

  return lines.join('\r\n');
}

module.exports = {
  generateVcf
};
