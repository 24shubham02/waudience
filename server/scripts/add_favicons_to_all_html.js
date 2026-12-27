const fs = require('fs');
const path = require('path');

const publicDir = path.resolve(__dirname, '../public');

const faviconSnippet = `  <!-- Favicon -->
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
  <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
  <link rel="shortcut icon" href="/favicon.ico" />
`;

const publisherSnippet = `  <meta name="publisher" content="WAudience" />
  <meta property="article:publisher" content="https://waudience.in" />
  <meta name="author" content="WAudience" />
`;

const htmlFiles = fs.readdirSync(publicDir).filter(f => f.endsWith('.html'));

for (const file of htmlFiles) {
  const filePath = path.join(publicDir, file);
  let content = fs.readFileSync(filePath, 'utf8');
  let changed = false;

  // Add favicon if missing
  if (!content.includes('rel="shortcut icon"') && !content.includes('favicon.ico')) {
    if (content.includes('</head>')) {
      content = content.replace('</head>', `${faviconSnippet}</head>`);
      changed = true;
    }
  }

  // Add publisher if missing
  if (!content.includes('name="publisher"') && !file.includes('app.html')) {
    if (content.includes('</head>')) {
      content = content.replace('</head>', `${publisherSnippet}</head>`);
      changed = true;
    }
  }

  if (changed) {
    fs.writeFileSync(filePath, content, 'utf8');
    console.log('Updated:', file);
  }
}
