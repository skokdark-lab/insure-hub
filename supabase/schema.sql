-- =============================================================================
-- INSURE-HUB (ตอบโจทย์ประกันภัย) — Supabase Postgres Schema & Security (RLS)
-- Compatible with solo-user mode now and multi-user RLS extension later.
-- Rules followed:
--   * RLS enabled on every public table
--   * Uses TO authenticated + (select auth.uid()) = owner_id (NO auth.role())
--   * UPDATE policies specify BOTH USING and WITH CHECK
--   * SECURITY INVOKER trigger functions
--   * Private Storage bucket `policy-docs` with strict folder ownership policies
-- =============================================================================

-- 1. Helper trigger for updated_at (SECURITY INVOKER)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 2. Policies table
create table if not exists public.policies (
  id text primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pno text not null default '',
  name text not null default '',
  phone text not null default '',
  mail text not null default '',
  agent text not null default '',
  co text not null default 'เทเวศ',
  other text not null default '',
  type text not null default 'ประกันรถยนต์',
  cover text not null default 'ป.1',
  repair text not null default '',
  plate text not null default '',
  model text not null default '',
  asset text not null default '',
  sd text not null default '',
  ed text not null default '',
  net numeric(12,2) not null default 0,
  stamp integer not null default 0,
  vat numeric(12,2) not null default 0,
  prem numeric(12,2) not null default 0,
  disc numeric(12,2) not null default 0,
  comm numeric(5,2) not null default 15,
  payco numeric(12,2) not null default 0,
  pay text not null default 'โอน',
  inst integer not null default 1,
  ccd text not null default '',
  cca numeric(12,2) not null default 0,
  ship text not null default 'ยังไม่ส่ง',
  ship_via text not null default '',
  ship_date text not null default '',
  ship_no text not null default '',
  prev_id text not null default '',
  next_id text not null default '',
  pair_id text not null default '',
  renew_meta jsonb,
  notes text not null default '',
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_policies_owner on public.policies(owner_id);
create index if not exists idx_policies_owner_ed on public.policies(owner_id, ed) where deleted_at is null;
create index if not exists idx_policies_pair on public.policies(pair_id) where pair_id <> '';
create index if not exists idx_policies_prev on public.policies(prev_id) where prev_id <> '';
create index if not exists idx_policies_next on public.policies(next_id) where next_id <> '';

drop trigger if exists trg_policies_updated_at on public.policies;
create trigger trg_policies_updated_at
  before update on public.policies
  for each row execute function public.set_updated_at();

alter table public.policies enable row level security;

drop policy if exists "policies_select_own" on public.policies;
create policy "policies_select_own" on public.policies
  for select to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "policies_insert_own" on public.policies;
create policy "policies_insert_own" on public.policies
  for insert to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists "policies_update_own" on public.policies;
create policy "policies_update_own" on public.policies
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "policies_delete_own" on public.policies;
create policy "policies_delete_own" on public.policies
  for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- 3. Policy Payments table (supports partial payments, installments, voiding, slip path)
create table if not exists public.policy_payments (
  id text primary key,
  policy_id text not null references public.policies(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pay_date text not null default '',
  amount numeric(12,2) not null default 0,
  method text not null default 'โอน',
  note text not null default '',
  slip_path text not null default '',
  voided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_payments_owner_policy on public.policy_payments(owner_id, policy_id);

alter table public.policy_payments enable row level security;

drop policy if exists "payments_select_own" on public.policy_payments;
create policy "payments_select_own" on public.policy_payments
  for select to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "payments_insert_own" on public.policy_payments;
create policy "payments_insert_own" on public.policy_payments
  for insert to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists "payments_update_own" on public.policy_payments;
create policy "payments_update_own" on public.policy_payments
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "payments_delete_own" on public.policy_payments;
create policy "payments_delete_own" on public.policy_payments
  for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- 4. Policy Attachments Metadata (files live in PRIVATE bucket `policy-docs`)
create table if not exists public.policy_docs (
  id text primary key,
  policy_id text not null references public.policies(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slot text not null,
  storage_path text not null,
  file_name text not null default '',
  mime_type text not null default 'image/jpeg',
  file_size integer not null default 0,
  watermarked boolean not null default false,
  created_at timestamptz not null default now(),
  unique(policy_id, slot)
);

create index if not exists idx_docs_owner_policy on public.policy_docs(owner_id, policy_id);

alter table public.policy_docs enable row level security;

drop policy if exists "docs_select_own" on public.policy_docs;
create policy "docs_select_own" on public.policy_docs
  for select to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "docs_insert_own" on public.policy_docs;
create policy "docs_insert_own" on public.policy_docs
  for insert to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists "docs_update_own" on public.policy_docs;
create policy "docs_update_own" on public.policy_docs
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "docs_delete_own" on public.policy_docs;
create policy "docs_delete_own" on public.policy_docs
  for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- 5. Billing History
create table if not exists public.billing_history (
  id text primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  bill_no text not null,
  bill_date text not null default '',
  due_date text not null default '',
  customer_name text not null default '',
  grand_total numeric(12,2) not null default 0,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_billing_owner_created on public.billing_history(owner_id, created_at desc);

alter table public.billing_history enable row level security;

drop policy if exists "billing_select_own" on public.billing_history;
create policy "billing_select_own" on public.billing_history
  for select to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "billing_insert_own" on public.billing_history;
create policy "billing_insert_own" on public.billing_history
  for insert to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists "billing_update_own" on public.billing_history;
create policy "billing_update_own" on public.billing_history
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "billing_delete_own" on public.billing_history;
create policy "billing_delete_own" on public.billing_history
  for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- 6. App Settings & Quote Draft (1 row per user)
create table if not exists public.app_settings (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  exec_name text not null default 'คุณขจรศักดิ์ เอื้อเฟื้อ',
  license_no text not null default '',
  phone text not null default '',
  payee_name text not null default 'คุณขจรศักดิ์ เอื้อเฟื้อ',
  payee_bank text not null default 'ธ.กสิกรไทย / พร้อมเพย์',
  payee_acc text not null default '',
  default_comm numeric(5,2) not null default 15,
  alert_days integer not null default 45,
  quote_draft jsonb,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_settings_updated_at on public.app_settings;
create trigger trg_settings_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();

alter table public.app_settings enable row level security;

drop policy if exists "settings_select_own" on public.app_settings;
create policy "settings_select_own" on public.app_settings
  for select to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "settings_insert_own" on public.app_settings;
create policy "settings_insert_own" on public.app_settings
  for insert to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists "settings_update_own" on public.app_settings;
create policy "settings_update_own" on public.app_settings
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

-- 7. Explicit grants (authenticated only; NO anon access to customer data)
revoke all on public.policies, public.policy_payments, public.policy_docs, public.billing_history, public.app_settings from anon;
grant select, insert, update, delete on public.policies, public.policy_payments, public.policy_docs, public.billing_history to authenticated;
grant select, insert, update on public.app_settings to authenticated;

-- 8. Private Storage Bucket for ID copies, policy PDFs, payment slips
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'policy-docs',
  'policy-docs',
  false,
  10485760, -- 10 MB max per file
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

-- Storage RLS: users can only access objects inside their own `<auth.uid()>/` folder
drop policy if exists "policy_docs_insert_own" on storage.objects;
create policy "policy_docs_insert_own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'policy-docs'
    and (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  );

drop policy if exists "policy_docs_select_own" on storage.objects;
create policy "policy_docs_select_own" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'policy-docs'
    and (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  );

drop policy if exists "policy_docs_update_own" on storage.objects;
create policy "policy_docs_update_own" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'policy-docs'
    and (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  )
  with check (
    bucket_id = 'policy-docs'
    and (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  );

drop policy if exists "policy_docs_delete_own" on storage.objects;
create policy "policy_docs_delete_own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'policy-docs'
    and (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
  );
