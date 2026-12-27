/**
 * server/scripts/publish_blog_post.js
 * CLI wrapper around src/services/blogPublisher.js
 *
 * Usage:
 *   node server/scripts/publish_blog_post.js --list-slugs
 *   node server/scripts/publish_blog_post.js --json path/to/post.json
 */

const fs = require('fs');
const path = require('path');
const { listExistingSlugs, publishBlogPost } = require('../src/services/blogPublisher');

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--list-slugs')) {
    const slugs = listExistingSlugs();
    console.log(JSON.stringify({ count: slugs.length, slugs }, null, 2));
    return;
  }

  const jsonIdx = args.indexOf('--json');
  if (jsonIdx === -1 || !args[jsonIdx + 1]) {
    console.error('Usage: node publish_blog_post.js --json <post.json> | --list-slugs');
    process.exit(1);
  }

  const jsonPath = path.resolve(args[jsonIdx + 1]);
  const raw = fs.readFileSync(jsonPath, 'utf-8');
  const result = publishBlogPost(JSON.parse(raw));
  console.log(JSON.stringify({ ok: true, ...result }, null, 2));
}

main();
