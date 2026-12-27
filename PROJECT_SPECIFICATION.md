# 🚀 WAudience (`waudience.in`) — Complete Product Blueprint & Technical Specification

> **Brand Name:** **WAudience**  
> **Official Domain:** **`waudience.in`**  
> **Document Type:** Master System Architecture & Feature PRD  
> **Target Audience:** Developers, AI Agents, and Product Owners  
> **Last Updated:** 2026-10-15  
> **Purpose:** Ye document WAudience ke vision, approved features, architecture, and technology stack ka complete source of truth hai. Kisi bhi din aage jab is project par kaam shuru karna ho, ye file refer karke turant full context aur implementation roadmap mil jayega.

---

## 1. 📌 Project Overview & Vision

**WAudience (`waudience.in`)** ek cloud-based, multi-tenant SaaS web portal hai jo **WhatsApp Marketers, Agencies, aur Community Managers** ke liye banaya gaya hai.

### Core Philosophy:
* **No Spam, No Bots, Zero Ban Risk:** Hum bulk messaging, chatbots ya cold spam nahi karenge.
* **Pure Lead & Audience Intelligence:** Tool ka focus **high-intent lead extraction, data qualification, deduplication, aur number validation** par hai.
* **Instant Cloud Speed:** Browser extension ki tarah DOM scroll karne ki zaroorat nahi — backend sidha WhatsApp server se milliseconds me data fetch karega.
* **Strict Security & Anti-Abuse:** 1 Account = 1 Fixed Verified WhatsApp Number only. 100% Passwordless dual-OTP authentication.

---

## 2. 🔐 Authentication, User Management & Admin Architecture

### A. Customer Signup Flow (Dual OTP Compulsory)
* **Fields Collected (Sirf 3 Cheezein):**
  1. Full Name
  2. Email Address
  3. WhatsApp Mobile Number (with country code)
* **Mandatory Verification:**
  - 📩 **Email OTP:** Platform ke configured SMTP se jayega.
  - 💬 **WhatsApp OTP:** Platform ke system WhatsApp gateway se jayega.
  - Dono OTP enter aur verify hone ke baad hi customer account activate hoga.

### B. 100% Passwordless Authentication (OTP Login)
* Koi password system nahi hoga.
* **Login Process:** Customer apna Email ya WhatsApp Mobile Number enter karega -> 6-digit OTP Email aur WhatsApp dono par receive hoga (5 min validity) -> OTP submit karke dashboard login.

### C. Strict 1 Account = 1 Fixed WhatsApp Number Policy
* Jo WhatsApp number signup ke waqt verify hua hai, customer ke dashboard me **sirf aur sirf wahi number** QR scan karke link ho sakega.
* **Backend Enforced:** Jab user QR code scan karta hai, OpenWA/Baileys WhatsApp server se authenticated phone JID (`phone@s.whatsapp.net`) return karta hai.
  - If `scanned_number == registered_number` ➔ **Connected ✅**
  - If `scanned_number != registered_number` ➔ **Instant Disconnect & Reject ❌** with message: *"Aapne account kisi doosre number se banaya hai. Kripya apna registered number hi connect karein."*
* Doosra WhatsApp number use karne ke liye naya account create karna compulsory hoga.

### D. Dedicated Super Admin Panel (`/admin`)
* **User Monitoring:** Sabhi registered customers ki list (Name, Email, Verified Number, Status, Connected WhatsApp status, Total extractions).
* **SMTP Settings GUI:** Admin portal se direct SMTP configure karne ka form:
  - SMTP Host, Port, Encryption (TLS/SSL), Username, Password, Sender Name.
  - "Send Test Email" button.
* **Platform OTP WhatsApp Gateway:** Admin apna ek WhatsApp number connect karega jiske through naye users ko verification OTPs send honge.

---

## 3. 🎯 Clear Product Scope: What We ARE Building vs What We are NOT

### ❌ STRICTLY EXCLUDED (Kabhi nahi banana):
1. **Bulk Messaging / Broadcast Spammer:** WhatsApp ban ka 100% risk hota hai. Isko platform me kabhi shamil nahi karna.
2. **Auto-Responder / Chatbot:** User ne clearly mana kiya hai; out of scope.
3. **Chat Backup & Chat History Search:** Heavy storage requirement aur privacy risk; out of scope.
4. **Live Google Sheets Sync:** User rating 0/10 (Dropped).
5. **Group Member Joined/Left Audit Log:** User rating 5/10 (Low priority, Phase 1 me nahi aayega).

---

### ✅ APPROVED CORE MODULES & FEATURES:

| Module | Feature Name | User Rating | Description |
| :--- | :--- | :---: | :--- |
| **Module 1** | **WhatsApp Number Filter / Validator** | **10/10** | Raw numbers ki list (CSV/Text) upload karke check karna ki kaunsa number WhatsApp par Active hai aur kaunsa Inactive/Dead hai. |
| **Module 2** | **Business vs Personal Number Classifier** | **10/10** | Active numbers me se pehchaanna ki kaunsa Normal user hai aur kaunsa WhatsApp Business account hai (B2B qualification). |
| **Module 3** | **Country / Geo-Code Segmentation** | **10/10** | International aur domestic numbers ko country code (+91, +1, +971, +44) ke hisaab se automatic buckets me sort karna. |
| **Module 4** | **Multi-Group Deduplication & Merge** | **9/10** | Ek saath multiple groups select karke 0 duplicates ke saath ek consolidated master lead list generate karna (with cross-group tags). |
| **Module 5** | **Smart VCF (vCard) with Custom Prefixes** | **8/10** | 1-Click `.vcf` file generate karna jisme contacts custom naming format (e.g., `[SAP-Group] Name`) me direct phone me save ho jayein. |
| **Module 6** | **WhatsApp Business Profile Enrichment** | **10/10** | Business accounts ki profile se **Category, Official Email, Website URL, aur Description** extract karna. |
| **Module 7** | **About / Bio Keyword Intent Filter** | **9/10** | Profile Status/About me keywords (e.g. `CEO`, `Founder`, `Real Estate`, `Trader`) filter karke decision-makers dhoondhna. |
| **Module 8** | **Meta Ads (FB/Insta) Custom Audience Export** | **9/10** | Facebook/Instagram Ads Manager ke standard customer list format me 1-click export (for Lookalike & Retargeting ads). |
| **Module 9** | **Group Admin vs Member Tagger** | **9/10** | Group ke Admins/Creators ko alag tag karna taaki high-ticket outreach ya partnership ke liye unhe target kiya ja sake. |
| **Module 10** | **Profile Picture (DP) Active Check** | **8/10** | Filter karna ki kiske paas custom profile picture active hai (real active accounts vs ghost/dead SIMs). |

---

## 4. 🏗️ High-Level System Architecture

```text
┌─────────────────────────────────────────────────────────────────┐
│               Frontend: Web Portal (Next.js / React)            │
│  - Passwordless Dual-OTP Signup & Login                         │
│  - User Dashboard (Groups, Multi-Group Merge, VCF/Meta Export)  │
│  - WhatsApp Number Filter & Validator                           │
│  - Super Admin Dashboard (User Monitor, SMTP GUI, OTP Gateway)  │
└────────────────────────────────┬────────────────────────────────┘
                                 │ REST API / WebSocket
┌────────────────────────────────▼────────────────────────────────┐
│             Backend API Server (Node.js / Express / NestJS)     │
│         - Dual-OTP Auth Engine (Email SMTP + WhatsApp OTP)      │
│         - Strict Single-Number Enforcement                      │
│         - Queue System (BullMQ / Redis) for Number Checking     │
│         - Export Generators (VCF 3.0, Meta Ads, Excel CSV)      │
└──────────────────┬─────────────────────────────┬────────────────┘
                   │                             │
┌──────────────────▼─────────────┐ ┌─────────────▼────────────────┐
│   Database: PostgreSQL         │ │  WhatsApp Gateway: OpenWA    │
│   (Users, Sessions, Settings)  │ │  (Engine: Baileys WebSocket) │
└────────────────────────────────┘ └─────────────┬────────────────┘
                                                 │ Multi-Device Protocol
                                   ┌─────────────▼────────────────┐
                                   │   WhatsApp Official Servers  │
                                   └──────────────────────────────┘
```

---

## 5. ⚙️ Technology Stack & Hosting Environment

### Hosting Platform:
* **Target VPS:** Linux VPS running **aaPanel** (co-existing with existing PHP, Python, and Node.js applications).
* **Deployment Method:** aaPanel PM2 Manager / Node Version Manager or Docker Manager.
* **Nginx Reverse Proxy:** Subdomain (e.g. `cloudwa.yourdomain.com`) mapped to internal port with 1-click Let's Encrypt SSL.
* **Resource Footprint:** Ultra-low RAM usage (~60MB–120MB per instance) thanks to the Baileys WebSocket protocol (zero headless Chrome overhead).

### Core Components:
1. **WhatsApp Gateway:** `rmyndharis/OpenWA` (Baileys WebSocket mode)
2. **Backend:** Node.js (Express / NestJS) + PostgreSQL + Redis
3. **Frontend:** Next.js (App Router) + Tailwind CSS + Lucide Icons + Shadcn UI
4. **Email:** Nodemailer (reading SMTP configuration dynamically from PostgreSQL database).

---

## 6. 🗓️ Implementation Roadmap

* **Phase 1: Admin Panel, Auth & Dual-OTP Engine**
  - Database schema (Users, Admin Settings, OTPs, WhatsApp Sessions).
  - Dynamic SMTP settings GUI in Admin Panel.
  - Passwordless Signup & Login with Email & WhatsApp OTP verification.
* **Phase 2: WhatsApp Gateway & Strict Number Binding**
  - OpenWA Baileys setup on aaPanel.
  - QR Code modal with JID enforcement (scanned number == registered number check).
* **Phase 3: Group Intelligence & Smart Exporters**
  - Group participant fetch, multi-group deduplication, VCF generator with prefixes, Meta Ads CSV.
* **Phase 4: WhatsApp Number Filter (Validator) & Enrichment**
  - Bulk CSV/Text upload, batch queue (50 numbers/batch), Active vs Inactive vs Business segregation, and profile enrichment.

---

## 7. 📝 Quick Reference for Future AI / Developers
Aage jab bhi is project par kaam shuru karna ho, bas is document ko refer karke direct bol sakte hain:
> *"CloudWATool ke Phase 1 (Auth, Admin SMTP & Dual OTP) ka development shuru karo."*
