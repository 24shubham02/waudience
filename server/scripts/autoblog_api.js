/**
 * server/scripts/autoblog_api.js
 * Node-only helper for WAudience Daily SEO Autoblog so scheduled runs
 * never need PowerShell cmdlets (Invoke-RestMethod / Get-Content).
 *
 * Usage:
 *   node server/scripts/autoblog_api.js slugs
 *   node server/scripts/autoblog_api.js publish <post.json> [image_file]
 */

const fs = require('fs');
const path = require('path');

const BASE_URL = 'https://waudience.in';
const ENV_PATH = path.join(__dirname, '../.env');

function readBlogApiKey() {
  if (process.env.BLOG_API_KEY) return process.env.BLOG_API_KEY.trim();
  if (!fs.existsSync(ENV_PATH)) {
    throw new Error(`Missing .env at ${ENV_PATH}`);
  }
  const lines = fs.readFileSync(ENV_PATH, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const m = line.trim().match(/^BLOG_API_KEY=(.+)$/);
    if (m) return m[1].trim();
  }
  throw new Error('BLOG_API_KEY not found in server/.env');
}

async function fetchSlugs() {
  const res = await fetch(`${BASE_URL}/api/blog/slugs`);
  if (!res.ok) {
    throw new Error(`GET /api/blog/slugs failed with ${res.status}`);
  }
  const data = await res.json();
  console.log(JSON.stringify(data, null, 2));
}

async function publishPost(jsonPath, imagePath) {
  const apiKey = readBlogApiKey();
  const payload = JSON.parse(fs.readFileSync(path.resolve(jsonPath), 'utf-8'));

  if (imagePath && fs.existsSync(path.resolve(imagePath))) {
    const resolvedImg = path.resolve(imagePath);
    const ext = path.extname(resolvedImg).replace('.', '').toLowerCase() || 'png';
    payload.imageBase64 = fs.readFileSync(resolvedImg).toString('base64');
    payload.imageExt = ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ? ext : 'png';
  }

  const res = await fetch(`${BASE_URL}/api/blog/publish`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-blog-api-key': apiKey
    },
    body: JSON.stringify(payload)
  });

  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(`Publish failed (${res.status}): ${JSON.stringify(data)}`);
  }

  const urlCheck = await fetch(data.url);
  let imgStatus = null;
  if (data.imageUrl) {
    const imgRes = await fetch(data.imageUrl);
    imgStatus = imgRes.status;
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        slug: data.slug,
        url: data.url,
        urlStatus: urlCheck.status,
        imageUrl: data.imageUrl || null,
        imageStatus: imgStatus
      },
      null,
      2
    )
  );
}

async function main() {
  const [cmd, arg1, arg2] = process.argv.slice(2);
  if (cmd === 'slugs') {
    await fetchSlugs();
  } else if (cmd === 'publish' && arg1) {
    await publishPost(arg1, arg2);
  } else {
    console.error('Usage: node autoblog_api.js slugs | publish <post.json> [image_file]');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[autoblog_api error]', err.message);
  process.exit(1);
});
