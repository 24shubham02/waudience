const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const baseDir = path.resolve(__dirname, '..');
const zipOut = path.join(baseDir, 'server.zip');
const stagingDir = path.join(baseDir, 'server_staging');
if (fs.existsSync(stagingDir)) fs.rmSync(stagingDir, { recursive: true, force: true });
fs.mkdirSync(stagingDir, { recursive: true });

// Copy directories and files
const items = ['src', 'public', 'scripts', 'package.json', 'package-lock.json', '.env.example', 'ecosystem.config.js', 'DEPLOYMENT.md'];

for (const item of items) {
  const src = path.join(baseDir, item);
  const dest = path.join(stagingDir, item);
  if (fs.existsSync(src)) {
    if (fs.statSync(src).isDirectory()) {
      fs.cpSync(src, dest, { recursive: true });
    } else {
      fs.copyFileSync(src, dest);
    }
  }
}

if (fs.existsSync(zipOut)) fs.unlinkSync(zipOut);
cp.execSync(`tar -a -c -f "${zipOut}" -C "${stagingDir}" .`);
console.log('Created fresh server.zip. Size:', fs.statSync(zipOut).size, 'bytes');

try {
  fs.rmSync(stagingDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
} catch (e) {
  // Ignored if busy
}
