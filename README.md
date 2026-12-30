# ตอบโจทย์ประกันภัย (INSURE-HUB) — Cloud Edition

เว็บแอปบริหารงานประกันภัยรถยนต์ พ.ร.บ. และอัคคีภัย **ธีม Neubrutalism** สร้างด้วย **Vite + React + TypeScript + PWA** เชื่อมต่อ **Supabase** (Auth + Postgres RLS + Private Storage) พร้อม Deploy บน **Vercel** ผ่าน **GitHub Private Repo**

> เวอร์ชัน HTML/JS แบบ Local เดิมถูกเก็บสำรองไว้ในโฟลเดอร์ `legacy/`

---

## สถาปัตยกรรม

- **Frontend:** Vite 6 + React 18 + TypeScript 5 + `vite-plugin-pwa` (ติดตั้งลงหน้าจอมือถือได้)
- **Backend / Database:** Supabase Postgres (เปิด Row Level Security `owner_id = auth.uid()` ทุกตาราง)
- **Auth:** Supabase Auth (อีเมล+รหัสผ่าน หรือ Magic Link/OTP — ใช้คนเดียวและปิด Public Sign-up หลังสร้างบัญชี)
- **Attachments:** Supabase **Private Storage Bucket** (`policy-docs`) เปิดดูผ่าน Signed URL ชั่วคราวเท่านั้น + รองรับ **ลายน้ำ PDPA อัตโนมัติ** สำหรับสำเนาบัตรประชาชน
- **Hosting:** Vercel (`.vercel.app` จาก GitHub Private Repo)

---

## เริ่มต้นใช้งานบน Local

### 1. ติดตั้งเครื่องมือ (หากยังไม่มี)
- **Node.js (LTS):** https://nodejs.org
- **Git for Windows:** https://git-scm.com

### 2. ติดตั้ง Dependencies และตั้งค่า `.env.local`
```powershell
npm install
Copy-Item .env.example .env.local
```
แก้ไข `.env.local` ใส่ค่าจาก Supabase Dashboard (`Project Settings → API`):
```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY_HERE
```
> **คำเตือนความปลอดภัย:** ห้ามใส่ `service_role` key ใน `.env.local` และห้าม commit ไฟล์ `.env.local` ขึ้น Git

### 3. ตั้งค่าฐานข้อมูล Supabase
รันไฟล์ [`supabase/schema.sql`](./supabase/schema.sql) ใน Supabase SQL Editor (หรือผ่าน Supabase MCP) เพื่อสร้างตาราง `policies`, `policy_payments`, `policy_docs`, `billing_history`, `app_settings`, เปิด RLS ทุกตาราง, และสร้าง Private Bucket `policy-docs`

จากนั้นใน Supabase Dashboard:
1. ไปที่ **Authentication → Users → Add user** เพื่อสร้างบัญชีอีเมลของคุณ
2. ไปที่ **Authentication → Sign In / Providers** แล้ว **ปิด Allow new users to sign up**

### 4. รันทดสอบและ Build
```powershell
npm run dev        # เปิด Local Dev Server
npm run typecheck  # ตรวจ TypeScript
npm run build      # Build สำหรับ Production (dist/)
```

---

## การ Deploy ขึ้น GitHub (Private) + Vercel

1. สร้าง **Private Repository** บน GitHub แล้ว Push โค้ดชุดนี้ขึ้นไป
2. เข้า [Vercel](https://vercel.com) → **Add New Project** → เลือก Private Repo นั้น
3. ตั้งค่า **Environment Variables**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
4. กด **Deploy** → ได้ลิงก์ `https://<ชื่อโปรเจกต์>.vercel.app`
5. เปิดลิงก์บนมือถือ (Safari/Chrome) แล้วกด **Add to Home Screen** เพื่อใช้งานเป็นแอป PWA

## การย้ายข้อมูลเดิม (Legacy JSON Migration)

- เข้าเมนู **ตั้งค่า → ⬆ นำเข้า JSON เดิมขึ้น Supabase** เพื่ออัปโหลดข้อมูลจากไฟล์สำรอง JSON ของเวอร์ชันเก่าขึ้นฐานข้อมูล Supabase (ไฟล์ภาพจาก IndexedDB เก่าต้องอัปโหลดใหม่ผ่าน Private Storage)
