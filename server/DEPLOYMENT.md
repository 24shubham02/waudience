# WAudience (waudience.in) — Production Hosting & Deployment Guide

This guide details how to deploy and host **WAudience** on any Ubuntu / Debian VPS (DigitalOcean, AWS EC2, Linode, Hostinger, Hetzner, etc.) using **PM2**, **Nginx**, and free **Let's Encrypt SSL**.

---

## 1. Server Prerequisites

```bash
# Update Ubuntu packages
sudo apt update && sudo apt upgrade -y

# Install Node.js (v20 or v22 LTS)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs git nginx

# Install PM2 globally
sudo npm install -g pm2
```

---

## 2. Deploy Project Code

```bash
# Navigate to web root
cd /var/www

# Clone or upload your repository
git clone <your-git-repo-url> waudience
cd waudience/CloudWATool/server

# Install production dependencies
npm install --production

# Create persistent storage directories
mkdir -p data/uploads data/tasks data/task_results sessions
```

---

## 3. Environment Variables

Create `.env` file from the example:

```bash
cp .env.example .env
nano .env
```

Ensure `JWT_SECRET`, `SMTP_*`, and `WA_CLOUD_*` keys are filled in.

---

## 4. Process Management (PM2)

Start the app daemon using the included `ecosystem.config.js`:

```bash
# Start application
pm2 start ecosystem.config.js

# Ensure PM2 restarts automatically on server reboot
pm2 startup
pm2 save
```

Check status and logs:
```bash
pm2 status
pm2 logs waudience-server
```

---

## 5. Nginx Reverse Proxy Configuration

Create an Nginx server block:

```bash
sudo nano /etc/nginx/sites-available/waudience.in
```

Paste the following configuration:

```nginx
server {
    server_name waudience.in www.waudience.in;

    # Maximum file upload size for bulk phone lists (up to 50MB)
    client_max_body_size 50M;

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        
        # WebSocket support for Baileys live sessions & QR stream
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        
        # Keepalive timeouts
        proxy_read_timeout 300;
        proxy_connect_timeout 300;
    }
}
```

Enable site and restart Nginx:
```bash
sudo ln -s /etc/nginx/sites-available/waudience.in /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

---

## 6. Free SSL Certificate (Certbot Let's Encrypt)

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d waudience.in -d www.waudience.in
```

Follow the prompts to enable HTTPS redirect. Certbot will automatically renew your certificates.

---

## 7. AI Engine (GEO) & SEO Verification

Once live on `https://waudience.in`, verify these endpoints:

| Endpoint | Purpose | Expected Status |
| :--- | :--- | :--- |
| `https://waudience.in/` | Homepage (Rich Snippets & FAQs) | `200 OK` |
| `https://waudience.in/sitemap.xml` | Google & Bing Sitemap (58 URLs) | `200 OK` (XML) |
| `https://waudience.in/robots.txt` | Crawler Instructions & AI bots | `200 OK` (Text) |
| `https://waudience.in/llms.txt` | LLM Context for Perplexity / ChatGPT | `200 OK` (Markdown) |
| `https://waudience.in/api/health` | API Heartbeat & Health Check | `200 OK` (JSON) |
