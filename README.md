# FORM Studio (FORM TTM)

โปรแกรมตัดต่อวิดีโอและภาพนิ่งบน Windows (Electron + React + TypeScript + FFmpeg) พร้อมผู้ช่วยตัดต่ออัตโนมัติด้วย **Google Gemini AI** ออกแบบให้ใช้งานง่ายแม้ไม่มีพื้นฐานการตัดต่อ

## ความสามารถหลัก

- **รองรับสื่อหลายรูปแบบ**: ตัดต่อผสมวิดีโอและภาพนิ่งหลายไฟล์พร้อมกัน รองรับสัดส่วน `9:16` (TikTok / Reels / Shorts), `16:9` (YouTube), `4:5` (Facebook / IG) และ `1:1`
- **ไทม์ไลน์มัลติแทร็ก (`V2 / V1 / T1 / A1`)**:
  - **Drag & Drop** สลับลำดับคลิป ลากจากคลังสื่อ หรือลากไฟล์จากเครื่องลงไทม์ไลน์ได้โดยตรง
  - **ลากขอบย่อ/ขยาย (Edge Trim)** ความยาวคลิป ภาพซ้อน และซับไตเติล
  - **ตัดแบ่งคลิป (`S` / `Ctrl+B`)** เพื่อลบบางส่วน พร้อม **Undo / Redo (`Ctrl+Z` / `Ctrl+Y`)**
  - **ปรับความเร็ว (`0.25x – 4.0x`)** ทั้งรายคลิปและภาพรวม, ปรับระดับเสียง (`0% – 200%`), และตั้งรอยต่อแยกแต่ละคู่คลิปได้
- **ภาพซ้อน / โลโก้ (Overlay)**: แปะโลโก้ PNG โปร่งใส ปรับขนาด ตำแหน่ง ความทึบ และช่วงเวลา พร้อมพรีวิวตรงกับไฟล์จริง
- **เพลงประกอบ (BGM) & AI หาจังหวะ**: ฟังเสียงเพลงสดขณะพรีวิว, เลือกจุดเริ่มเพลง, Auto-Ducking และให้ Google AI วิเคราะห์ BPM + แนะนำท่อนฮุกที่เข้ากับวิดีโอ
- **ซับไตเติลภาษาไทย (UTF-8 ASS)**: ถอดเสียงพูดเป็นซับไทยอัตโนมัติ, ตัดบรรทัดตามคำภาษาไทยไม่ให้ล้นจอ และตรวจเฟรมเรนเดอร์จริงจาก FFmpeg ก่อนส่งออก
- **ออกแบบสำหรับมือใหม่**: หน้าจอ Quick-Start 4 ขั้นตอน, ปุ่มแพลตฟอร์มสำเร็จรูป, คู่มือในแอป, ย่อ/ขยายทุกแผง และบันทึกฉบับร่างอัตโนมัติ (Auto-Save)

## การติดตั้งและรันบนเครื่อง (Development)

```bash
# 1. ติดตั้งแพ็กเกจ
npm install

# 2. สร้างไฟล์ .env จากตัวอย่างและใส่ GEMINI_API_KEY
copy .env.example .env

# 3. รันโหมดพัฒนา (เปิดทั้ง Vite Dev Server http://localhost:5173 และ Electron Desktop)
npm run dev
```

## คำสั่งทดสอบและแพ็กเกจ (Scripts)

```bash
npm run typecheck      # ตรวจ TypeScript ทั้ง Frontend และ Electron
npm test               # รันชุดทดสอบ (รวมเทสต์เรนเดอร์ FFmpeg จริง)
npm run build:web      # สร้างชุดไฟล์เว็บ Production (dist/ + dist-electron/)
npm run start:web      # รัน Production Web Server (server.js)
npm run build          # สร้างตัวติดตั้ง Windows (.exe / Portable) ด้วย electron-builder
```

## การ Deploy บน Plesk (Node.js + GitHub)

1. **ตั้งค่า Node.js ใน Plesk** (`Websites & Domains` → **Node.js**):
   - **Node.js Version**: `20 LTS` / `22` / `24`
   - **Application Mode**: `production`
   - **Application Startup File**: `server.js`
   - **Custom environment variables**:
     - `GEMINI_API_KEY` = คีย์ Google Gemini ของคุณ
     - `ELECTRON_SKIP_BINARY_DOWNLOAD` = `1`
     - `NODE_ENV` = `production`
     - `SESSION_SECRET` = สตริงสุ่มยาว >= 32 ตัวอักษร (สำหรับเซ็น Session Cookie)
     - `TTMC_AUTH_BASE_URL` = `https://www.form-ttm.com` *(ระบบตรวจจับโปรโตคอล `ttmc-rpc` สำหรับ `POST /api` อัตโนมัติ หรือตั้ง `TTMC_AUTH_PROTOCOL=ttmc-rpc` ชัดเจน)*
     - `TTMC_ALLOWED_ROLES` = `admin,staff,cashier,doctor` *(กันบัญชีลูกค้า `customer` ไม่ให้เข้า FORM Studio)*
     - *(ตัวเลือกเพิ่มเติม)* `MAX_UPLOAD_MB=500`, `TEMP_FILE_TTL_HOURS=12`, `SUBTITLE_FONT_NAME=Noto Sans Thai`
2. **วิธีทำปุ่มกดจากหน้า `www.form-ttm.com/admin.html` เข้า FORM Studio อัตโนมัติ (SSO)**:
   - แนะนำแบบปลอดภัย (ไม่แสดง Token ใน URL) โดยใช้ HTML Form POST ไปที่ `https://studio.form-ttm.com/api/auth/sso` พร้อมฟิลด์ `token` ที่อ่านจาก `adminState.token || sessionStorage.getItem('tmb_admin_token') || localStorage.getItem('tmb_admin_token')`
   - หรือแบบลิงก์ GET: `https://studio.form-ttm.com/api/auth/sso?token=<USER_TTMC_TOKEN>`
   - เซิร์ฟเวอร์ FORM Studio จะส่ง `POST https://www.form-ttm.com/api` (`action: "admin/getMyProfile"`, `Authorization: Bearer <token>`) เพื่อตรวจสอบสิทธิ์และ Role จาก `TTMC_ALLOWED_ROLES` หากผ่านจะออก `HttpOnly` Session Cookie แล้ว Redirect เข้าหน้าตัดต่อทันที
3. **Additional deployment actions ในหน้า Git ของ Plesk**:
   ```bash
   export ELECTRON_SKIP_BINARY_DOWNLOAD=1
   npm ci
   npm run build:web
   mkdir -p tmp && touch tmp/restart.txt
   ```
3. **Apache & nginx Settings → Additional nginx directives** (รองรับอัปโหลดไฟล์วิดีโอใหญ่และการเรนเดอร์):
   ```nginx
   client_max_body_size 500M;
   proxy_read_timeout 300s;
   proxy_send_timeout 300s;
   ```
4. **ฟอนต์ภาษาไทยสำหรับซับไตเติลและ Outro บน Linux (ไม่ต้องใช้ SSH)**:
   - โปรเจกต์แนบฟอนต์ไทยถาวร (`fonts/Sarabun-Regular.ttf` และ `fonts/Sarabun-Bold.ttf`, SIL OFL 1.1) มาให้ใน Repo แล้ว และระบบสร้าง `fonts.conf` อัตโนมัติพร้อมส่ง `fontsdir` เข้า FFmpeg จึงใช้งานภาษาไทยบน Plesk ได้ทันทีโดยไม่ต้อง SSH ไปติดตั้งฟอนต์เพิ่ม!

