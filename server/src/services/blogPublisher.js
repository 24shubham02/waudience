/**
 * src/services/blogPublisher.js
 * Shared SEO blog generator & publisher for WAudience (waudience.in).
 * Used by both /api/blog/publish and scripts/publish_blog_post.js.
 */

const fs = require('fs');
const path = require('path');

const publicDir = path.join(__dirname, '../../public');
const blogDir = path.join(publicDir, 'blog');
const blogImagesDir = path.join(blogDir, 'images');
const blogHubPath = path.join(publicDir, 'blog.html');
const sitemapPath = path.join(publicDir, 'sitemap.xml');

const BASE_URL = 'https://waudience.in';
const INITIATIVE_NAME = 'RT Internet Services';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function listExistingSlugs() {
  if (!fs.existsSync(blogDir)) return [];
  return fs
    .readdirSync(blogDir)
    .filter((f) => f.endsWith('.html'))
    .map((f) => f.replace(/\.html$/, ''))
    .sort();
}

function buildArticleHtml(art) {
  const sectionsHtml = (art.sections || [])
    .map((sec, idx) => {
      const id = `sec-${idx + 1}`;
      const paragraphs = String(sec.content || '')
        .split('\n\n')
        .map((p) => (p.trim().startsWith('<') ? p.trim() : `<p>${p.trim()}</p>`))
        .join('\n        ');
      return `
        <h2 id="${id}">${escapeHtml(sec.heading)}</h2>
        ${paragraphs}`;
    })
    .join('\n');

  const tocHtml = (art.sections || [])
    .map((sec, idx) => `<li><a href="#sec-${idx + 1}">${escapeHtml(sec.heading)}</a></li>`)
    .join('\n            ');

  const faqsHtml = (art.faqs || [])
    .map(
      (f) => `
        <div class="faq-item">
          <div class="faq-question">${escapeHtml(f.q)}</div>
          <div class="faq-answer">${escapeHtml(f.a)}</div>
        </div>`
    )
    .join('\n');

  const schemaArticle = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: art.title,
    description: art.description,
    keywords: art.keywords,
    ...(art.imageUrl ? { image: art.imageUrl } : {}),
    datePublished: art.date,
    dateModified: art.date,
    author: {
      '@type': 'Organization',
      name: 'WAudience Research Team',
      url: `${BASE_URL}/about`
    },
    publisher: {
      '@type': 'Organization',
      name: INITIATIVE_NAME,
      url: BASE_URL,
      logo: {
        '@type': 'ImageObject',
        url: `${BASE_URL}/favicon.ico`
      }
    },
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': `${BASE_URL}/blog/${art.slug}`
    }
  };

  const schemaFaq = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: (art.faqs || []).map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: f.a
      }
    }))
  };

  const schemaBreadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: `${BASE_URL}/blog` },
      { '@type': 'ListItem', position: 3, name: art.title, item: `${BASE_URL}/blog/${art.slug}` }
    ]
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=G-R6NPC2WVT4"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());

    gtag('config', 'G-R6NPC2WVT4');
  </script>

  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(art.title)} — WAudience Blog</title>
  <meta name="description" content="${escapeHtml(art.description)}" />
  <meta name="keywords" content="${escapeHtml(art.keywords)}" />
  <link rel="canonical" href="${BASE_URL}/blog/${art.slug}" />
  <meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1" />

  <!-- OpenGraph & Twitter Cards -->
  <meta property="og:locale" content="en_US" />
  <meta property="og:type" content="article" />
  <meta property="og:title" content="${escapeHtml(art.title)} — WAudience" />
  <meta property="og:description" content="${escapeHtml(art.description)}" />
  <meta property="og:url" content="${BASE_URL}/blog/${art.slug}" />
  <meta property="og:site_name" content="WAudience" />
  <meta property="article:published_time" content="${art.date}" />
  <meta property="article:author" content="${INITIATIVE_NAME}" />
  <meta name="publisher" content="WAudience" />
  <meta property="article:publisher" content="${BASE_URL}" />
  <meta name="author" content="WAudience" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(art.title)}" />
  <meta name="twitter:description" content="${escapeHtml(art.description)}" />
  ${art.imageUrl ? `<meta property="og:image" content="${escapeHtml(art.imageUrl)}" />\n  <meta name="twitter:image" content="${escapeHtml(art.imageUrl)}" />` : ''}

  <!-- Favicon -->
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
  <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
  <link rel="shortcut icon" href="/favicon.ico" />

  <!-- Google Fonts -->
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/site.css" />

  <!-- JSON-LD Structured Data Schema -->
  <script type="application/ld+json">
  ${JSON.stringify(schemaArticle, null, 2)}
  </script>
  <script type="application/ld+json">
  ${JSON.stringify(schemaFaq, null, 2)}
  </script>
  <script type="application/ld+json">
  ${JSON.stringify(schemaBreadcrumb, null, 2)}
  </script>
</head>
<body>
  <!-- Header -->
  <header class="site-header">
    <div class="container nav-wrap">
      <a href="/" class="brand-link">
        <div class="brand-logo-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>
        </div>
        <div>
          <div class="brand-name">WAudience</div>
        </div>
      </a>
      <ul class="nav-links">
        <li class="nav-item"><a href="/">Home</a></li>
        <li class="nav-item"><a href="/#features">Features</a></li>
        <li class="nav-item"><a href="/pricing">Pricing</a></li>
        <li class="nav-item"><a href="/blog" class="active">Blog</a></li>
        <li class="nav-item"><a href="/about">About Us</a></li>
        <li class="nav-item"><a href="/contact">Contact</a></li>
      </ul>
      <div class="nav-cta-group">
        <a href="/app" class="btn btn-primary btn-sm">Launch App 🚀</a>
      </div>
    </div>
  </header>

  <!-- Article Header -->
  <section class="article-header">
    <div class="container">
      <div class="breadcrumbs">
        <a href="/">Home</a> <span>/</span> <a href="/blog">Blog</a> <span>/</span> <span>${escapeHtml(art.category)}</span>
      </div>
      <span class="blog-cat-tag">${escapeHtml(art.category)}</span>
      <h1 class="article-title">${escapeHtml(art.title)}</h1>
      <div class="article-meta-row">
        <span>📅 Published: ${art.date}</span>
        <span>⏱️ ${escapeHtml(art.readTime)}</span>
        <span>🏢 An initiative by <strong>${INITIATIVE_NAME}</strong></span>
        <span>🛡️ 100% Verified Safe</span>
      </div>
    </div>
  </section>

  <!-- Article Body -->
  <main class="container">
    <div class="article-layout">
      <!-- Main Content -->
      <article class="article-content">
        <div class="article-callout">
          <strong>Key Takeaway:</strong> ${escapeHtml(art.description)}
        </div>
        ${art.imageRelPath ? `<figure style="margin:1.75rem 0;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;background:#0f172a;">
          <img src="${escapeHtml(art.imageRelPath)}" alt="${escapeHtml(art.imageAlt || art.title)}" style="width:100%;height:auto;display:block;max-height:460px;object-fit:cover;" loading="lazy" />
        </figure>` : ''}

        <p>${art.intro}</p>

        ${sectionsHtml}

        <h2 id="faq-section" style="margin-top:3rem;">Frequently Asked Questions (FAQ)</h2>
        <div style="margin-top:1.5rem;">
          ${faqsHtml}
        </div>

        <!-- In-Article CTA Box -->
        <div style="margin-top:3.5rem; background:linear-gradient(135deg, #0f172a 0%, #1e293b 100%); color:#fff; padding:2.5rem; border-radius:18px; text-align:center;">
          <h3 style="color:#fff; font-size:1.75rem; margin-bottom:0.75rem;">Extract &amp; Validate WhatsApp Numbers in Seconds</h3>
          <p style="color:#94a3b8; max-width:600px; margin:0 auto 1.75rem; font-size:1rem;">Join thousands of growth marketers using WAudience to extract clean WhatsApp audiences and validate millions of contacts with speed and confidence.</p>
          <a href="/app" class="btn btn-primary btn-lg">Launch WAudience Free Now 🚀</a>
        </div>
      </article>

      <!-- Sticky Sidebar -->
      <aside>
        <div class="toc-box">
          <div class="toc-title">Table of Contents</div>
          <ul class="toc-list">
            ${tocHtml}
            <li><a href="#faq-section">Frequently Asked Questions</a></li>
          </ul>

          <div style="margin-top:2rem; padding-top:1.5rem; border-top:1px solid #e2e8f0;">
            <div style="font-weight:700; font-size:0.92rem; margin-bottom:0.5rem; color:#0f172a;">Core Capabilities:</div>
            <ul style="list-style:none; font-size:0.85rem; color:#475569; line-height:1.7;">
              <li>✓ 1-Second Group Extractor</li>
              <li>✓ Skip Admins &amp; Saved Numbers</li>
              <li>✓ 1L–5L Number Validator</li>
              <li>✓ B2B WhatsApp Business Profiler</li>
              <li>✓ Smart VCF, Excel, Meta Ads CSV</li>
            </ul>
            <a href="/app" class="btn btn-secondary btn-block btn-sm" style="margin-top:1.25rem; width:100%;">Open Cloud Dashboard</a>
          </div>
        </div>
      </aside>
    </div>
  </main>

  <!-- Footer -->
  <footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div class="footer-brand-col">
          <div class="brand-name" style="color:#fff;">WAudience</div>
          <p>Cloud-native WhatsApp Community Intelligence, Group Contact Extractor &amp; Bulk Number Validation platform.</p>
          <div class="rt-badge">An initiative by RT Internet Services</div>
        </div>
        <div class="footer-col">
          <h5>Tools</h5>
          <ul>
            <li><a href="/app">Group Intelligence</a></li>
            <li><a href="/app">Number Validator</a></li>
            <li><a href="/app">Business Leads Finder</a></li>
            <li><a href="/pricing">Pricing Plans</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h5>Company</h5>
          <ul>
            <li><a href="/about">About Us</a></li>
            <li><a href="/blog">Blog &amp; Guides</a></li>
            <li><a href="/contact">Contact Support</a></li>
            <li><a href="/sitemap.xml">Sitemap</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h5>Legal</h5>
          <ul>
            <li><a href="/privacy-policy">Privacy Policy</a></li>
            <li><a href="/terms">Terms of Service</a></li>
            <li><a href="/privacy-policy#compliance">DPDP Act &amp; GDPR</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <div>&copy; 2026 WAudience. An initiative by RT Internet Services. All rights reserved.</div>
        <div class="disclaimer-text">WAudience is an independent platform developed by RT Internet Services. WhatsApp is a registered trademark of Meta Platforms, Inc.</div>
      </div>
    </div>
  </footer>

  <script src="/site.js"></script>
</body>
</html>`;
}

function updateBlogHub(art) {
  if (!fs.existsSync(blogHubPath)) return false;
  let html = fs.readFileSync(blogHubPath, 'utf-8');
  const hrefTarget = `/blog/${art.slug}`;
  if (html.includes(hrefTarget)) return false;

  const cardHtml = `
  <article class="blog-card">
    ${art.imageRelPath ? `<a href="/blog/${art.slug}" style="display:block;overflow:hidden;border-bottom:1px solid #e2e8f0;"><img src="${escapeHtml(art.imageRelPath)}" alt="${escapeHtml(art.imageAlt || art.title)}" style="width:100%;height:190px;object-fit:cover;display:block;" loading="lazy" /></a>` : ''}
    <div class="blog-card-body">
      <span class="blog-cat-tag">${escapeHtml(art.category)}</span>
      <h3 class="blog-card-title"><a href="/blog/${art.slug}">${escapeHtml(art.title)}</a></h3>
      <p class="blog-card-excerpt">${escapeHtml(art.description)}</p>
      <div class="blog-card-meta">
        <span>⏱️ ${escapeHtml(art.readTime)}</span>
        <span>📅 ${art.date}</span>
      </div>
    </div>
  </article>
`;

  const marker = '<div class="blog-grid">';
  if (html.includes(marker)) {
    html = html.replace(marker, `${marker}\n${cardHtml}`);
    fs.writeFileSync(blogHubPath, html, 'utf-8');
    return true;
  }
  return false;
}

function updateSitemap(art) {
  if (!fs.existsSync(sitemapPath)) return false;
  let xml = fs.readFileSync(sitemapPath, 'utf-8');
  const locUrl = `${BASE_URL}/blog/${art.slug}`;
  if (xml.includes(locUrl)) return false;

  const urlBlock = `  <url>
    <loc>${locUrl}</loc>
    <lastmod>${art.date}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>
</urlset>`;

  xml = xml.replace('</urlset>', urlBlock);
  fs.writeFileSync(sitemapPath, xml, 'utf-8');
  return true;
}

function publishBlogPost(input) {
  if (!input || !input.slug || !input.title || !input.description || !input.intro) {
    throw new Error('Missing required fields: slug, title, description, intro');
  }

  const slug = String(input.slug)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!slug) {
    throw new Error('Invalid slug after sanitization.');
  }

  let imageRelPath = '';
  let imageUrl = '';
  if (input.imageBase64) {
    if (!fs.existsSync(blogImagesDir)) fs.mkdirSync(blogImagesDir, { recursive: true });
    const rawB64 = String(input.imageBase64).replace(/^data:image\/\w+;base64,/, '');
    const ext = ['png', 'jpg', 'jpeg', 'webp'].includes(String(input.imageExt || '').toLowerCase())
      ? String(input.imageExt).toLowerCase()
      : 'png';
    const imgFilename = `${slug}.${ext}`;
    fs.writeFileSync(path.join(blogImagesDir, imgFilename), Buffer.from(rawB64, 'base64'));
    imageRelPath = `/blog/images/${imgFilename}`;
    imageUrl = `${BASE_URL}${imageRelPath}`;
  } else if (input.imageUrl) {
    imageRelPath = String(input.imageUrl).trim();
    imageUrl = imageRelPath.startsWith('http') ? imageRelPath : `${BASE_URL}${imageRelPath}`;
  }

  const art = {
    slug,
    title: String(input.title).trim(),
    category: String(input.category || 'WhatsApp Marketing').trim(),
    readTime: String(input.readTime || '6 min read').trim(),
    date: String(input.date || new Date().toISOString().slice(0, 10)).trim(),
    keywords: String(input.keywords || `${slug.replace(/-/g, ' ')}, waudience, whatsapp marketing`).trim(),
    description: String(input.description).trim(),
    intro: String(input.intro).trim(),
    imageRelPath,
    imageUrl,
    imageAlt: String(input.imageAlt || input.title).trim(),
    sections: Array.isArray(input.sections) ? input.sections : [],
    faqs: Array.isArray(input.faqs) ? input.faqs : []
  };

  if (!fs.existsSync(blogDir)) fs.mkdirSync(blogDir, { recursive: true });

  const outFile = path.join(blogDir, `${art.slug}.html`);
  const alreadyExisted = fs.existsSync(outFile);
  fs.writeFileSync(outFile, buildArticleHtml(art), 'utf-8');

  const hubUpdated = updateBlogHub(art);
  const sitemapUpdated = updateSitemap(art);

  return {
    slug: art.slug,
    url: `${BASE_URL}/blog/${art.slug}`,
    imageUrl: art.imageUrl || null,
    filePath: outFile,
    alreadyExisted,
    hubUpdated,
    sitemapUpdated
  };
}

module.exports = {
  listExistingSlugs,
  publishBlogPost
};
