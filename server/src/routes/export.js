/**
 * src/routes/export.js — Smart Export Engine (VCF 3.0, Meta Ads CSV, Excel)
 * -------------------------------------------------------------------------
 */

const express = require('express');
const router = express.Router();
const XLSX = require('xlsx');
const { requireAuth } = require('../middleware/auth');
const { generateVcf } = require('../services/vcf');
const db = require('../db');

router.use(requireAuth);

/**
 * POST /api/export/vcf
 * Generates .vcf file with custom prefix for direct phone import
 */
router.post('/vcf', (req, res) => {
  try {
    const { contacts, prefix = '' } = req.body;
    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({ ok: false, error: 'No contacts provided to export.' });
    }

    const vcfString = generateVcf(contacts, prefix);
    db.recordActivity(req.user.id, {
      tool: 'Export Engine',
      action: 'Exported VCF',
      details: `${contacts.length} contacts`,
      ip: req.ip || ''
    });
    const filename = `waudience-contacts-${Date.now()}.vcf`;

    res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(vcfString);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/export/meta-ads
 * Exports in standard Facebook / Meta Ads Custom Audience CSV format
 */
router.post('/meta-ads', (req, res) => {
  try {
    const { contacts } = req.body;
    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({ ok: false, error: 'No contacts provided.' });
    }

    // Standard Meta Ads format requires phone with country code (E.164, without '+' or spaces)
    const rows = ['phone,country'];
    for (const c of contacts) {
      const rawPhone = String(c.phone || c.original || '').replace(/\D/g, '');
      if (rawPhone.length >= 7) {
        const country = rawPhone.startsWith('91') ? 'IN' : rawPhone.startsWith('1') ? 'US' : '';
        rows.push(`${rawPhone},${country}`);
      }
    }

    const csvContent = rows.join('\r\n');
    db.recordActivity(req.user.id, {
      tool: 'Export Engine',
      action: 'Exported Meta Ads CSV',
      details: `${contacts.length} contacts`,
      ip: req.ip || ''
    });
    const filename = `meta-ads-audience-${Date.now()}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(csvContent);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/export/excel
 * Native Microsoft Excel Workbook (.xlsx) with clean text phone numbers,
 * avoiding scientific notation, formulas, or single quotes.
 */
router.post('/excel', (req, res) => {
  try {
    const { contacts, includeBusiness = false } = req.body;
    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({ ok: false, error: 'No contacts provided.' });
    }

    const rows = contacts.map((c, i) => {
      const cleanPhone = String(c.phone || '').trim();
      const row = {
        '#': i + 1,
        'Name': c.name || '',
        'Phone': cleanPhone,
        'Is Admin': c.isAdmin ? 'Yes' : 'No',
        'Groups': c.groupsDisplay || (Array.isArray(c.groups) ? c.groups.join(', ') : '')
      };

      if (includeBusiness) {
        const b = c.businessProfile || {};
        row['Type'] = c.type || 'Personal';
        row['Category'] = b.category || '';
        row['Email'] = b.email || '';
        row['Website'] = b.website || '';
      }

      return row;
    });

    const ws = XLSX.utils.json_to_sheet(rows);

    // Force Phone column to explicit String type ('s')
    // so Excel opens it with the '+' sign intact and no scientific notation
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let R = range.s.r + 1; R <= range.e.r; ++R) {
      const phoneCellAddr = XLSX.utils.encode_cell({ r: R, c: 2 }); // Col C is Phone
      if (ws[phoneCellAddr]) {
        ws[phoneCellAddr].t = 's';
        ws[phoneCellAddr].v = String(ws[phoneCellAddr].v || '');
      }
    }

    // Set auto column widths
    ws['!cols'] = [
      { wch: 6 },
      { wch: 22 },
      { wch: 18 },
      { wch: 12 },
      { wch: 35 }
    ];

    if (includeBusiness) {
      ws['!cols'].push({ wch: 14 }, { wch: 20 }, { wch: 25 }, { wch: 25 });
    }

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'WAudience Contacts');

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    db.recordActivity(req.user.id, {
      tool: 'Export Engine',
      action: 'Exported Excel (.xlsx)',
      details: `${contacts.length} contacts`,
      ip: req.ip || ''
    });
    const filename = `waudience-contacts-${Date.now()}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/export/csv
 * Standard Excel CSV with UTF-8 BOM and sep=, directive
 */
router.post('/csv', (req, res) => {
  try {
    const { contacts, includeBusiness = false } = req.body;
    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({ ok: false, error: 'No contacts provided.' });
    }

    let headers = ['#', 'Name', 'Phone', 'Is Admin', 'Groups'];
    if (includeBusiness) {
      headers.push('Type', 'Category', 'Email', 'Website');
    }

    const csvLines = [headers.join(',')];

    contacts.forEach((c, i) => {
      // Sanitize against CSV/Excel formula injection (DDE attacks)
      // Never prepend quotes or commas to phone numbers
      const escape = (val, isPhone = false) => {
        let str = String(val == null ? '' : val).trim();
        if (isPhone) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        if (/^[=@]/.test(str) || /^[+\-][a-zA-Z_]/.test(str)) {
          str = "'" + str;
        }
        return `"${str.replace(/"/g, '""')}"`;
      };

      const row = [
        i + 1,
        escape(c.name || ''),
        escape(c.phone || '', true),
        escape(c.isAdmin ? 'Yes' : 'No'),
        escape(c.groupsDisplay || (Array.isArray(c.groups) ? c.groups.join(', ') : ''))
      ];

      if (includeBusiness) {
        const b = c.businessProfile || {};
        row.push(
          escape(c.type || 'Personal'),
          escape(b.category || ''),
          escape(b.email || ''),
          escape(b.website || '')
        );
      }

      csvLines.push(row.join(','));
    });

    // Prepend UTF-8 BOM and Excel sep=,
    const finalCsv = `\uFEFFsep=,\r\n${csvLines.join('\r\n')}`;
    db.recordActivity(req.user.id, {
      tool: 'Export Engine',
      action: 'Exported CSV',
      details: `${contacts.length} contacts`,
      ip: req.ip || ''
    });
    const filename = `waudience-export-${Date.now()}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(finalCsv);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
