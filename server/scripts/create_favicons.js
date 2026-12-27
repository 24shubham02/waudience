const fs = require('fs');
const path = require('path');

const baseDir = path.resolve(__dirname, '..');
const publicDir = path.join(baseDir, 'public');
const iconsDir = path.resolve(baseDir, '../../icons');

// 1. Copy PNG icons
if (fs.existsSync(path.join(iconsDir, 'icon16.png'))) {
  fs.copyFileSync(path.join(iconsDir, 'icon16.png'), path.join(publicDir, 'favicon-16x16.png'));
  fs.copyFileSync(path.join(iconsDir, 'icon32.png'), path.join(publicDir, 'favicon-32x32.png'));
  fs.copyFileSync(path.join(iconsDir, 'icon128.png'), path.join(publicDir, 'apple-touch-icon.png'));
  fs.copyFileSync(path.join(iconsDir, 'icon48.png'), path.join(publicDir, 'favicon.png'));
}

// 2. Create favicon.svg
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <defs>
    <linearGradient id="waGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#10b981" />
      <stop offset="100%" stop-color="#059669" />
    </linearGradient>
  </defs>
  <rect width="32" height="32" rx="8" fill="url(#waGrad)"/>
  <path d="M22 14.5a5.5 5.5 0 0 1-.6 2.5 5.6 5.6 0 0 1-5 3.1 5.5 5.5 0 0 1-2.5-.6L10 21l1.3-3.7a5.5 5.5 0 0 1-.6-2.5 5.6 5.6 0 0 1 3.1-5 5.5 5.5 0 0 1 2.5-.6h.4a5.6 5.6 0 0 1 5.3 5.3z" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
fs.writeFileSync(path.join(publicDir, 'favicon.svg'), svg, 'utf8');

// 3. Create valid multi-size / PNG-based favicon.ico
const png32Path = path.join(publicDir, 'favicon-32x32.png');
if (fs.existsSync(png32Path)) {
  const png32 = fs.readFileSync(png32Path);
  const icoHeader = Buffer.alloc(22);
  icoHeader.writeUInt16LE(0, 0); // reserved
  icoHeader.writeUInt16LE(1, 2); // ICO type
  icoHeader.writeUInt16LE(1, 4); // 1 image
  icoHeader.writeUInt8(32, 6);   // width 32
  icoHeader.writeUInt8(32, 7);   // height 32
  icoHeader.writeUInt8(0, 8);    // colors (0 = >= 256)
  icoHeader.writeUInt8(0, 9);    // reserved
  icoHeader.writeUInt16LE(1, 10); // color planes
  icoHeader.writeUInt16LE(32, 12); // bpp 32
  icoHeader.writeUInt32LE(png32.length, 14); // image size in bytes
  icoHeader.writeUInt32LE(22, 18); // offset to image data
  const ico = Buffer.concat([icoHeader, png32]);
  fs.writeFileSync(path.join(publicDir, 'favicon.ico'), ico);
}

console.log('Favicon assets successfully created in public directory:');
console.log(' - favicon.ico:', fs.statSync(path.join(publicDir, 'favicon.ico')).size, 'bytes');
console.log(' - favicon.svg:', fs.statSync(path.join(publicDir, 'favicon.svg')).size, 'bytes');
console.log(' - favicon-32x32.png:', fs.statSync(path.join(publicDir, 'favicon-32x32.png')).size, 'bytes');
console.log(' - favicon-16x16.png:', fs.statSync(path.join(publicDir, 'favicon-16x16.png')).size, 'bytes');
console.log(' - apple-touch-icon.png:', fs.statSync(path.join(publicDir, 'apple-touch-icon.png')).size, 'bytes');
