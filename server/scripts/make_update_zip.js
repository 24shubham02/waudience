const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const baseDir = path.resolve(__dirname, '..');
const stagingDir = path.join(baseDir, 'update_staging');
if (fs.existsSync(stagingDir)) fs.rmSync(stagingDir, { recursive: true, force: true });
fs.mkdirSync(stagingDir, { recursive: true });

// Copy full src and public folders
const folders = ['src', 'public'];
for (const folder of folders) {
  const src = path.join(baseDir, folder);
  const dest = path.join(stagingDir, folder);
  if (fs.existsSync(src)) {
    fs.cpSync(src, dest, { recursive: true });
    console.log(`Staged entire folder: ${folder}`);
  }
}

const zipOut = path.join(baseDir, 'update_files.zip');
if (fs.existsSync(zipOut)) fs.unlinkSync(zipOut);

// Use Windows native tar command
cp.execSync(`tar -a -c -f "${zipOut}" -C "${stagingDir}" src public`);
console.log('Created update_files.zip successfully. Size:', fs.statSync(zipOut).size, 'bytes');

try {
  fs.rmSync(stagingDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
} catch (e) {
  // Ignored if busy
}
