---
name: insure-hub-domain
description: >-
  Domain architecture reference for INSURE-HUB (ตอบโจทย์ประกันภัย): Supabase 5-table
  schema and RLS policies, Private Storage signed URLs, relational policy links
  (pair_id/prev_id/next_id), legacy CSV 40/17/29-column normalization, Neubrutalism
  PNG canvas exports, and PWA cache-busting setup. Use when changing database schema,
  Supabase queries, CSV/JSON import-export, renewals, payments, attachments, or PNG exports.
---

# INSURE-HUB Domain Architecture Reference

## 1. Supabase Schema & Security (`supabase/schema.sql`)
- **Project:** `insure-hub` (`kzufowndvkryjangtksb`, region `ap-southeast-1`, Postgres 17)
- **5 Tables (all with RLS enabled, `TO authenticated` + `(select auth.uid()) = owner_id`, NO `anon` grants):**
  1. `public.policies` — core policy rows (`id`, `owner_id`, customer/vehicle/premium/ship fields, `prev_id`, `next_id`, `pair_id`, `renew_meta` JSONB, `notes`, `deleted_at`, `updated_at` via `SECURITY INVOKER` trigger).
  2. `public.policy_payments` — payment installments/partial payments (`policy_id` FK cascade, `amount`, `pay_date`, `method`, `note`, `slip_path`, `voided_at`).
  3. `public.policy_docs` — 5-slot attachment metadata (`unique(policy_id, slot)`, `storage_path`, `mime_type`, `file_size`, `watermarked`).
  4. `public.billing_history` — archived billing statements (`bill_no` format `BL-YYMM-XXX`, `payload` JSONB).
  5. `public.app_settings` — 1 row per user (`owner_id` PK, executive info, default commission, `alert_days`, `payee_*`, `quote_draft` JSONB).
- **Private Storage Bucket:** `policy-docs` (`public = false`, 10 MB limit, allowed MIME `image/jpeg`, `image/png`, `image/webp`, `application/pdf`). Objects stored strictly under `<auth.uid()>/<policy_id>/<slot>.<ext>`. Always access via `getSignedUrl()` (5–10 min expiry).

## 2. Relational Links & Soft Delete Rules
- **Safe Edit Merge (`savePolicy` in `src/lib/db.ts`):** Only overwrites `prev_id`, `next_id`, `pair_id`, `renew_meta`, or `deleted_at` when explicitly present as an own property on `input`. Otherwise preserves the existing row's values.
- **Renewal Chain:** Renewing creates a new row with `prev_id = old.id` and sets `old.next_id = new.id`. Policies with non-empty `next_id` are excluded from expiring-soon alerts. Canceling renewal (`cancelRenewal`) clears both sides cleanly.
- **Auto + PRB Pairing:** Linked symmetrically via `pair_id`. In grouped list view, policies with matching `pair_id` (or fallback same `name` + `plate` Auto/PRB) render inside one card.
- **Trash Bin:** Soft delete sets `deleted_at`. Hard delete (`hardDeletePolicy`) removes Storage files first, clears dangling `pair_id`/`prev_id`/`next_id` references, then deletes the row.
- **Repair Tool:** `scanOrphanLinks()` detects broken or asymmetric relational links in Settings.

## 3. CSV Import Mapping (`src/lib/csvImport.ts`)
Supports 40-column (`insurehub-customers-*.csv`), 17-column (`insurehub-policies-*.csv`), and 29-column (`policiesToCsv` export):
- `ประเภท`: `ประกันอัคคีภัย` → `'อัคคีภัย'`, `พ.ร.บ.`/`พรบ` → `'พ.ร.บ.'`, else `'ประกันรถยนต์'`.
- `ประเภทซ่อม`: `อู่` → `'ซ่อมอู่'`, `ห้าง` → `'ซ่อมห้าง'`.
- `สถานะส่งเอกสาร`: `ลูกค้าได้รับแล้ว` → `'ได้รับแล้ว'`, `ส่งแล้ว` → `'ส่งแล้ว'`, else `'ยังไม่ส่ง'`.
- `วิธีชำระ` = `'ยังไม่ชำระ'` → defaults to `'โอน'` with no payment row.
- `ชำระครบแล้ว` = `'ใช่'` / `สถานะชำระ` = `'ชำระครบแล้ว'` → creates idempotent payment `csvpay_<id>`.
- `ชำระบริษัท`: computed via `calcPayCompany(prem, net, comm).payco` when blank or `0`.
- `ไฟล์แนบ`: legacy filenames are appended to `notes` as `[ไฟล์แนบเดิม: <value>]`.
- `pair_id`: auto-paired for `ประกันรถยนต์` + `พ.ร.บ.` rows sharing normalized plate (closest start date).
- `importParsedCsv()` uses `upsert` on `policies` and `policy_payments` so re-importing is idempotent.

## 4. Canvas PNG Exports (`src/lib/canvas.ts`)
- Both `drawQuotationCanvas` and `drawBillingCanvas` are `async` and embed `/logo.jpg` inside a framed white Neubrutalism box (gracefully skipping if load fails).
- **Billing Statement PRB Rule:** For `type === 'พ.ร.บ.'`, display ONLY `พ.ร.บ. <coName>` — **hide the policy number** in both LINE copy text and PNG canvas.
- Quotation table compares up to 4 plans including **เบี้ย พ.ร.บ.**, highlighting best values and lowest combined total.

## 5. PWA Cache-Busting Configuration
- `vite.config.ts`: `workbox` keeps `skipWaiting: true`, `clientsClaim: true`, `cleanupOutdatedCaches: true`.
- `vercel.json`: sets `Cache-Control: no-cache, no-store, must-revalidate` on `sw.js`, `registerSW.js`, `index.html`, and `manifest.webmanifest`.
- `src/main.tsx`: listens for `controllerchange` to reload once and calls `reg.update()` on page load.
