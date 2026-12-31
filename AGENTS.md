# กฎเหล็กของโปรเจกต์ — ตอบโจทย์ประกันภัย (INSURE-HUB)

> ไฟล์นี้ถูกโหลด **Always-On** ในทุกบทสนทนา — คุมขนาดให้กระชับต่ำกว่า 20 KB เสมอ รายละเอียดเชิงลึกเฉพาะโมดูลอยู่ที่ `.agents/skills/insure-hub-domain/SKILL.md`

## 1. ภาพรวมโปรเจกต์ & ขอบเขตไฟล์
- **Tech Stack:** Vite 6 + React 18.3 + TypeScript 5.8 (`strict`) + `vite-plugin-pwa` + Supabase (Postgres 17 + Auth + Private Storage) + Vercel (`https://insure-hub-eight.vercel.app`)
- **Supabase Project:** `insure-hub` (`kzufowndvkryjangtksb`, region `ap-southeast-1`)
- **GitHub Repo (Private):** `skokdark-lab/insure-hub` (branch `main`, Auto-Deploy ขึ้น Vercel)
- **โฟลเดอร์ `legacy/`:** เก็บเวอร์ชัน HTML/JS เก่าเพื่ออ้างอิงเท่านั้น **ห้ามแก้ไข** เว้นแต่ผู้ใช้สั่งโดยตรง

## 2. Source of Truth, Data Integrity & Business Rules
- **Supabase Postgres** เป็น Single Source of Truth เท่านั้น (อย่าใช้ `localStorage` เป็นที่เก็บข้อมูลหลักแทนฐานข้อมูล)
- การแก้ไขกรมธรรม์ **ต้องผ่าน `savePolicy` ใน `src/lib/db.ts`** เพื่อรักษาฟิลด์ความสัมพันธ์ `prev_id`, `next_id`, `pair_id`, `renew_meta` เสมอ (ห้ามเขียนทับจนลิงก์หลุด)
- การลบกรมธรรม์ต้องเป็น **Soft Delete (`deleted_at`)** ก่อนเสมอ — ลบถาวร (`hardDeletePolicy`) ทำได้เฉพาะในถังขยะพร้อมลบไฟล์ใน Storage และล้างลิงก์ที่ชี้มา
- สถานะและยอดชำระคำนวณจากตาราง `policy_payments` เท่านั้น (รองรับชำระบางส่วน + `voided_at`)
- ใน **ใบวางบิล** (ทั้งข้อความ LINE และรูป PNG) รายการประเภท **`พ.ร.บ.`** ต้องแสดงเฉพาะชื่อบริษัท **ห้ามแสดงเลขที่กรมธรรม์**
- ทุกฟอร์ม/ปุ่มที่เขียนข้อมูลขึ้น Supabase ต้องมี guard ป้องกัน Double Submit (`busy` / `disabled`) และ **ห้ามใช้ `alert()`, `confirm()`, `prompt()`** (ใช้ `Modal`, `ConfirmModal`, `ToastStack` ใน `src/components/ui.tsx`)
- ชื่อผู้บริหารงานค่าเริ่มต้น: **`คุณขจรศักดิ์ เอื้อเฟื้อ`**

## 3. Security & PDPA
- **ห้าม** ใช้ `service_role` หรือ `sb_secret_*` key ในโค้ด Frontend / `VITE_*` เด็ดขาด (ใช้เฉพาะ `VITE_SUPABASE_URL` และ `VITE_SUPABASE_PUBLISHABLE_KEY`)
- **ห้าม commit** `.env.local`, `.env`, ไฟล์ `*.csv`, `*.backup.json`, `*.export.json`, หรือรูปเอกสารลูกค้าจริงเข้า Git
- เอกสารแนบและสลิป (โดยเฉพาะ `idcard`) ต้องเก็บใน **Private Bucket `policy-docs`** ใต้โฟลเดอร์ `<auth.uid()>/` และเปิดดูผ่าน **Signed URL** ชั่วคราวเท่านั้น โดยคงค่าเริ่มต้นใส่ลายน้ำ PDPA อัตโนมัติสำหรับบัตรประชาชน
- ทุกตารางใน `public.*` ต้องเปิด **RLS** ใช้ `TO authenticated` + `(select auth.uid()) = owner_id` (ห้ามใช้ `auth.role()`), `UPDATE` ต้องมีทั้ง `USING` และ `WITH CHECK`, และไม่สร้าง `SECURITY DEFINER` function ใน `public`
- ห้ามใส่ข้อมูลส่วนบุคคลลูกค้า (เลขบัตรประชาชน, เบอร์โทร, ที่อยู่) ลงใน URL หรือ Query String

## 4. Branding, UI & PWA
- **ชื่อแบรนด์ทางการ:** `ตอบโจทย์ประกันภัย (INSURE-HUB)`
- **โลโก้ทางการ:** `/logo.jpg` และไอคอน PWA `/icon-192.png`, `/icon-512.png` (ห้ามเปลี่ยนกลับเป็นกล่องตัวหนังสือ `IH` หรือลิงก์ `/icon.svg` แทนโลโก้จริง)
- **ดีไซน์:** **Neubrutalism** บังคับโหมดสว่าง ฟอนต์ `IBM Plex Sans Thai` ขอบดำ `3px` เงาดำแข็ง `4px` และ `.hide` ต้องใช้ `!important`
- รูปเอกสารส่งออก PNG (ใบเสนอราคา / ใบวางบิล) ต้องคงสไตล์ Neubrutalism พร้อมโลโก้ทางการ
- **PWA Cache Safety & Update Popup:** คงค่า `skipWaiting: true`, `clientsClaim: true`, `cleanupOutdatedCaches: true` และ `globIgnores: ['**/version.json']` ใน `vite.config.ts`, `Cache-Control: no-cache, no-store, must-revalidate` สำหรับ `sw.js`/`index.html`/`version.json` ใน `vercel.json`, และ `<UpdateNotifier />` (แจ้งเตือนป๊อปอัปเมื่อมีเวอร์ชันใหม่โดยไม่รีเฟรชขัดจังหวะฟอร์ม)
- **ทุกครั้งที่มีการอัปเดตฟีเจอร์/แก้ไขสำคัญ:** ให้อัปเดต `src/releaseNotes.json` (`version`, `summary`, `highlights`) เพื่อให้ป๊อปอัปแจ้งเตือนหน้าเว็บแสดงรายละเอียดถูกต้อง

## 5. Mandatory Verification & Deploy Policy
- **ทุกครั้งที่มีการแก้ไขโค้ด** ต้องเรียกใช้สกิล **`verify-and-deploy`** ให้ผ่านครบ **6 ด่าน** (TypeScript, AST Hook Check, ESLint `--max-warnings=0`, Pure Logic Assertions, Production Build, Security Scan + 4-Aspect Review)
- ตรวจ `git status --short` แล้ว **`git add` เฉพาะไฟล์ที่แก้ไขทีละไฟล์** (**ห้าม `git add .`**)
- ต้อง `git commit`, `git push origin main` ขึ้น GitHub และตรวจสอบ Vercel Auto-Deploy จนสถานะเป็น **`READY`** พร้อมรายงานลิงก์ `https://insure-hub-eight.vercel.app` ทุกครั้ง
- เมื่อทำงานเกี่ยวกับ Schema 5 ตาราง, CSV Import 40/17/29 คอลัมน์, ต่ออายุ/จับคู่ พ.ร.บ., หรือ Canvas PNG ให้อ่านสกิล **`insure-hub-domain`** ก่อนลงมือ
