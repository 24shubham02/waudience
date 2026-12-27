/**
 * src/services/filterQueue.js — Enterprise Background Worker Queue for WhatsApp Number Filtering
 * ---------------------------------------------------------------------------------------------
 * Features:
 *   1. Supports 1 Lakh to 5 Lakh numbers per upload.
 *   2. File parser for Excel (.xlsx, .xls), CSV, TSV, and TXT.
 *   3. Non-blocking asynchronous processing with real-time percentage progress.
 *   4. Safe throttling & anti-ban batching (50 per batch) on user's active WhatsApp session.
 *   5. Disk-streamed CSV and VCF results (low memory footprint, zero heap exhaustion).
 *   6. Persistent Task History: Save, list, view, cancel, delete, and re-download past results.
 */

const fs = require('fs');
const path = require('path');
const xlsx = require('xlsx');
const waEngine = require('./waEngine');

const DATA_DIR = path.join(__dirname, '../../data');
const TASKS_DIR = path.join(DATA_DIR, 'tasks');
const RESULTS_DIR = path.join(DATA_DIR, 'task_results');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

function ensureDirectories() {
  [DATA_DIR, TASKS_DIR, RESULTS_DIR, UPLOADS_DIR].forEach((dir) => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  });
}
ensureDirectories();

// In-memory registry of active worker cancellation tokens: taskId -> { cancelled: boolean }
const activeCancellations = new Map();
// Per-user active lock: userId -> taskId currently processing
const userActiveLocks = new Map();

/* ------------------------------------------------------------- Persistence */

function getTaskPath(taskId) {
  return path.join(TASKS_DIR, `${taskId}.json`);
}

function getTaskResultsDir(taskId) {
  const dir = path.join(RESULTS_DIR, taskId);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function saveTask(task) {
  ensureDirectories();
  fs.writeFileSync(getTaskPath(task.id), JSON.stringify(task, null, 2), 'utf-8');
}

function getTask(taskId) {
  const file = getTaskPath(taskId);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (_) {
    return null;
  }
}

function getTasksForUser(userId) {
  ensureDirectories();
  const files = fs.readdirSync(TASKS_DIR);
  const tasks = [];

  for (const f of files) {
    if (!f.endsWith('.json')) continue;
    try {
      const raw = fs.readFileSync(path.join(TASKS_DIR, f), 'utf-8');
      const t = JSON.parse(raw);
      if (t.userId === userId) {
        tasks.push(t);
      }
    } catch (_) {}
  }

  // Sort descending by creation date
  tasks.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return tasks;
}

function deleteTask(taskId, userId) {
  const task = getTask(taskId);
  if (!task || task.userId !== userId) {
    throw new Error('Task not found or access denied.');
  }

  // Cancel if running
  if (task.status === 'processing') {
    cancelTask(taskId, userId);
  }

  // Remove task metadata
  const taskFile = getTaskPath(taskId);
  if (fs.existsSync(taskFile)) fs.unlinkSync(taskFile);

  // Remove result files folder
  const resultDir = path.join(RESULTS_DIR, taskId);
  if (fs.existsSync(resultDir)) {
    fs.rmSync(resultDir, { recursive: true, force: true });
  }

  return true;
}

function cancelTask(taskId, userId) {
  const task = getTask(taskId);
  if (!task || task.userId !== userId) {
    throw new Error('Task not found or access denied.');
  }

  activeCancellations.set(taskId, true);
  if (task.status === 'pending') {
    task.status = 'cancelled';
    task.finishedAt = new Date().toISOString();
    saveTask(task);
  }
  return true;
}

/* ------------------------------------------------------------- File Parser */

/**
 * Extracts, cleans, and deduplicates phone numbers from raw text or uploaded files
 */
function parseNumbers(inputPath, rawText, originalName = '') {
  let rawContent = '';
  let fileName = originalName || 'manual-input.txt';

  if (inputPath && fs.existsSync(inputPath)) {
    const ext = path.extname(originalName || inputPath).toLowerCase();

    if (ext === '.xlsx' || ext === '.xls') {
      try {
        const workbook = xlsx.readFile(inputPath, { type: 'file' });
        const allTextParts = [];
        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName];
          const rows = xlsx.utils.sheet_to_json(sheet, { header: 1, raw: false });
          for (const row of rows) {
            if (Array.isArray(row)) {
              allTextParts.push(row.join(' '));
            }
          }
        }
        rawContent = allTextParts.join('\n');
      } catch (err) {
        console.error('[Excel Read Error]', err);
        throw new Error('Failed to parse Excel file. Please ensure it is a valid .xlsx or .xls file.');
      }
    } else {
      // CSV, TSV, TXT
      rawContent = fs.readFileSync(inputPath, 'utf-8');
    }

    // Clean up temporary upload file
    try {
      fs.unlinkSync(inputPath);
    } catch (_) {}
  } else if (rawText) {
    rawContent = String(rawText);
  }

  if (!rawContent || !rawContent.trim()) {
    return { numbers: [], total: 0, fileName };
  }

  // Parse lines and extract candidate phone numbers
  const lines = rawContent.split(/[\r\n]+/);
  const numberSet = new Set();

  for (const line of lines) {
    // Split by comma, tab, semicolon, or vertical pipe
    const tokens = line.split(/[,;\t|]+/);
    for (const token of tokens) {
      const trimmed = token.trim();
      if (!trimmed) continue;

      // Extract numeric digits
      let digits = trimmed.replace(/\D/g, '');

      // Handle standard international prefix "00" (e.g. 0091 -> 91)
      if (digits.startsWith('00') && digits.length > 10) {
        digits = digits.slice(2);
      }

      // Valid E.164 phone length is 7 to 15 digits
      if (digits.length >= 7 && digits.length <= 15) {
        numberSet.add(digits);
      }
    }
  }

  const numbers = Array.from(numberSet);
  return {
    numbers,
    total: numbers.length,
    fileName
  };
}

/* ---------------------------------------------------------- Queue Engine */

/**
 * Creates and enqueues a new background validation task
 */
function createFilterTask({ userId, numbers, fileName, taskType = 'validator', enrichBusiness = false }) {
  if (!Array.isArray(numbers) || numbers.length === 0) {
    throw new Error('No valid phone numbers found to validate.');
  }

  const isBusiness = taskType === 'business' || Boolean(enrichBusiness);
  const taskId = `${isBusiness ? 'biz' : 'flt'}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const resultDir = getTaskResultsDir(taskId);

  // Save the numbers list to disk so heap memory stays free for 1L - 5L items
  const inputNumbersFile = path.join(resultDir, 'input_numbers.json');
  fs.writeFileSync(inputNumbersFile, JSON.stringify(numbers), 'utf-8');

  // Initialize result files with UTF-8 BOM so Excel opens Hindi/international cleanly
  const activeCsvPath = path.join(resultDir, isBusiness ? 'business.csv' : 'active.csv');
  const allCsvPath = path.join(resultDir, 'all.csv');
  const vcfPath = path.join(resultDir, isBusiness ? 'business.vcf' : 'active.vcf');

  if (isBusiness) {
    fs.writeFileSync(activeCsvPath, '\uFEFFPhone,Account Type,Category,Email,Website,Description,VerifiedAt\r\n', 'utf-8');
    fs.writeFileSync(allCsvPath, '\uFEFFPhone,Status,Account Type,Category,Email,Website,Description,VerifiedAt\r\n', 'utf-8');
  } else {
    fs.writeFileSync(activeCsvPath, '\uFEFFPhone,Status,VerifiedAt\r\n', 'utf-8');
    fs.writeFileSync(allCsvPath, '\uFEFFPhone,Status,VerifiedAt\r\n', 'utf-8');
  }
  fs.writeFileSync(vcfPath, '', 'utf-8');

  const task = {
    id: taskId,
    userId,
    taskType: isBusiness ? 'business' : 'validator',
    fileName: fileName || (isBusiness ? 'business_leads.csv' : 'leads.csv'),
    totalNumbers: numbers.length,
    scanned: 0,
    activeCount: 0,
    businessCount: 0,
    inactiveCount: 0,
    personalCount: 0,
    progressPercent: 0,
    status: 'pending',
    enrichBusiness: isBusiness,
    error: null,
    sampleResults: [], // Holds first 50 results for instant UI table preview
    createdAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null
  };

  saveTask(task);

  // Trigger worker check
  setImmediate(() => processQueue(userId));

  return task;
}

/**
 * Worker queue processor for a specific user
 */
async function processQueue(userId) {
  // If user is already running a task, let the current one finish first
  if (userActiveLocks.get(userId)) {
    return;
  }

  // Find oldest pending task for this user
  const userTasks = getTasksForUser(userId);
  const pendingTask = userTasks.reverse().find((t) => t.status === 'pending');

  if (!pendingTask) {
    return;
  }

  userActiveLocks.set(userId, pendingTask.id);

  try {
    await runValidationTask(pendingTask);
  } catch (err) {
    console.error(`[Task ${pendingTask.id} Execution Error]`, err);
    pendingTask.status = 'failed';
    pendingTask.error = err.message || 'Unexpected worker error occurred.';
    pendingTask.finishedAt = new Date().toISOString();
    saveTask(pendingTask);
  } finally {
    userActiveLocks.delete(userId);
    activeCancellations.delete(pendingTask.id);
    // Check if another task is waiting for this user
    setImmediate(() => processQueue(userId));
  }
}

/**
 * Executes a single validation task with safe batching & disk streaming
 */
async function runValidationTask(task) {
  task.status = 'processing';
  task.startedAt = new Date().toISOString();
  saveTask(task);

  const sock = waEngine.getSocket(task.userId);
  if (!sock) {
    task.status = 'failed';
    task.error = 'WhatsApp is not connected. Please connect WhatsApp in the dashboard.';
    task.finishedAt = new Date().toISOString();
    saveTask(task);
    return;
  }

  const resultDir = getTaskResultsDir(task.id);
  const inputNumbersFile = path.join(resultDir, 'input_numbers.json');

  if (!fs.existsSync(inputNumbersFile)) {
    task.status = 'failed';
    task.error = 'Input numbers file missing.';
    task.finishedAt = new Date().toISOString();
    saveTask(task);
    return;
  }

  let numbers = [];
  try {
    numbers = JSON.parse(fs.readFileSync(inputNumbersFile, 'utf-8'));
  } catch (err) {
    task.status = 'failed';
    task.error = 'Failed to load input numbers list.';
    task.finishedAt = new Date().toISOString();
    saveTask(task);
    return;
  }

  const isBusinessTask = task.taskType === 'business' || Boolean(task.enrichBusiness);
  const activeCsvPath = path.join(resultDir, isBusinessTask ? 'business.csv' : 'active.csv');
  const allCsvPath = path.join(resultDir, 'all.csv');
  const vcfPath = path.join(resultDir, isBusinessTask ? 'business.vcf' : 'active.vcf');

  const BATCH_SIZE = 50;
  const delayMs = isBusinessTask ? 400 : 250; // Safe anti-ban delay between batches

  for (let i = task.scanned; i < numbers.length; i += BATCH_SIZE) {
    // Check cancellation
    if (activeCancellations.get(task.id)) {
      task.status = 'cancelled';
      task.finishedAt = new Date().toISOString();
      saveTask(task);
      console.log(`[Filter Worker] Task ${task.id} cancelled by user.`);
      return;
    }

    // Verify WhatsApp socket is still connected
    const currentSock = waEngine.getSocket(task.userId);
    if (!currentSock) {
      task.status = 'failed';
      task.error = 'WhatsApp session disconnected during processing. Reconnect WhatsApp to resume.';
      task.finishedAt = new Date().toISOString();
      saveTask(task);
      return;
    }

    const batch = numbers.slice(i, i + BATCH_SIZE);
    const jids = batch.map((num) => `${num}@s.whatsapp.net`);

    try {
      const response = await currentSock.onWhatsApp(...jids);
      const verifiedJids = new Set(
        (response || []).filter((r) => r.exists).map((r) => r.jid.split('@')[0])
      );

      let activeCsvChunk = '';
      let allCsvChunk = '';
      let vcfChunk = '';
      const nowIso = new Date().toISOString();

      for (const num of batch) {
        const isExists = verifiedJids.has(num);

        if (isExists) {
          task.activeCount++;

          if (isBusinessTask) {
            let isBusiness = false;
            let bizInfo = null;
            try {
              const biz = await currentSock.getBusinessProfile(`${num}@s.whatsapp.net`);
              if (biz) {
                isBusiness = true;
                bizInfo = {
                  category: biz.category || '',
                  email: biz.email || '',
                  description: biz.description || '',
                  website: (biz.website || [])[0] || ''
                };
                task.businessCount++;
              } else {
                task.personalCount = (task.personalCount || 0) + 1;
              }
            } catch (_) {
              task.personalCount = (task.personalCount || 0) + 1;
            }

            const typeStr = isBusiness ? 'Business' : 'Personal';
            const cat = (bizInfo?.category || '').replace(/"/g, '""');
            const email = (bizInfo?.email || '').replace(/"/g, '""');
            const web = (bizInfo?.website || '').replace(/"/g, '""');
            const desc = (bizInfo?.description || '').replace(/"/g, '""');

            if (isBusiness) {
              activeCsvChunk += `"+${num}","Business","${cat}","${email}","${web}","${desc}","${nowIso}"\r\n`;
              vcfChunk += `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:[Biz] +${num}\r\nTEL;TYPE=CELL:+${num}\r\nEND:VCARD\r\n`;
            }

            allCsvChunk += `"+${num}","Active","${typeStr}","${cat}","${email}","${web}","${desc}","${nowIso}"\r\n`;

            if (task.sampleResults.length < 50) {
              task.sampleResults.push({
                phone: `+${num}`,
                type: typeStr,
                category: cat,
                email: email,
                website: web,
                description: desc
              });
            }
          } else {
            // Pure Number Validator Mode
            activeCsvChunk += `"+${num}","Active","${nowIso}"\r\n`;
            allCsvChunk += `"+${num}","Active","${nowIso}"\r\n`;
            vcfChunk += `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:WA +${num}\r\nTEL;TYPE=CELL:+${num}\r\nEND:VCARD\r\n`;

            if (task.sampleResults.length < 50) {
              task.sampleResults.push({
                phone: `+${num}`,
                status: 'Active'
              });
            }
          }
        } else {
          task.inactiveCount++;
          if (isBusinessTask) {
            allCsvChunk += `"+${num}","Inactive","Not on WhatsApp","","","","","${nowIso}"\r\n`;
          } else {
            allCsvChunk += `"+${num}","Inactive","${nowIso}"\r\n`;
          }
        }
      }

      // Append directly to disk streams
      if (activeCsvChunk) fs.appendFileSync(activeCsvPath, activeCsvChunk, 'utf-8');
      if (allCsvChunk) fs.appendFileSync(allCsvPath, allCsvChunk, 'utf-8');
      if (vcfChunk) fs.appendFileSync(vcfPath, vcfChunk, 'utf-8');

      task.scanned = Math.min(numbers.length, i + BATCH_SIZE);
      task.progressPercent = Number(((task.scanned / numbers.length) * 100).toFixed(1));

      // Persist task progress
      saveTask(task);

      // Throttling delay
      await new Promise((r) => setTimeout(r, delayMs));
    } catch (batchErr) {
      console.error(`[Validation Batch Error at ${i}]`, batchErr?.message || batchErr);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  // Completion
  task.status = 'completed';
  task.progressPercent = 100.0;
  task.finishedAt = new Date().toISOString();
  saveTask(task);

  // Clean up input numbers temporary file to reclaim storage
  try {
    if (fs.existsSync(inputNumbersFile)) {
      fs.unlinkSync(inputNumbersFile);
    }
  } catch (_) {}

  console.log(`[Filter Worker] Task ${task.id} (${task.taskType}) completed: ${task.activeCount} active of ${task.totalNumbers}`);
}

/**
 * Returns path to download result file
 */
function getResultFilePath(taskId, userId, type) {
  const task = getTask(taskId);
  if (!task || task.userId !== userId) {
    throw new Error('Task not found or unauthorized.');
  }

  const resultDir = path.join(RESULTS_DIR, taskId);
  let fileName = '';

  if (type === 'active-csv') {
    fileName = fs.existsSync(path.join(resultDir, 'business.csv')) ? 'business.csv' : 'active.csv';
  } else if (type === 'business-csv') {
    fileName = 'business.csv';
  } else if (type === 'all-csv') {
    fileName = 'all.csv';
  } else if (type === 'vcf') {
    fileName = fs.existsSync(path.join(resultDir, 'business.vcf')) ? 'business.vcf' : 'active.vcf';
  } else if (type === 'business-vcf') {
    fileName = 'business.vcf';
  } else {
    throw new Error('Invalid download type requested.');
  }

  const filePath = path.join(resultDir, fileName);
  if (!fs.existsSync(filePath)) {
    throw new Error('Requested result file does not exist or has not been generated yet.');
  }

  return {
    filePath,
    downloadName: `waudience_${task.id}_${fileName}`
  };
}

/**
 * Resumes or marks interrupted tasks upon server startup
 */
function autoRecoverTasks() {
  ensureDirectories();
  try {
    const files = fs.readdirSync(TASKS_DIR);
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      const file = path.join(TASKS_DIR, f);
      try {
        const task = JSON.parse(fs.readFileSync(file, 'utf-8'));
        if (task.status === 'processing') {
          task.status = 'interrupted';
          task.error = 'Server restarted while task was processing. You can download the partial results or re-run.';
          task.finishedAt = new Date().toISOString();
          fs.writeFileSync(file, JSON.stringify(task, null, 2), 'utf-8');
        }
      } catch (_) {}
    }
  } catch (err) {
    console.error('[AutoRecoverTasks Error]', err);
  }
}

module.exports = {
  parseNumbers,
  createFilterTask,
  getTask,
  getTasksForUser,
  cancelTask,
  deleteTask,
  getResultFilePath,
  autoRecoverTasks
};
