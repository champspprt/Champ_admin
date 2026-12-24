-- Cross-device Quick Upload -> Gemini -> Google Sheet -> Database pipeline tracking.
-- Run this once in Supabase SQL Editor. All tables use RLS with no public policies
-- (accessed only by authenticated Admin server routes / service role key).

create table if not exists public.product_pipeline (
  code text primary key,
  stage text not null default 'uploading',
  source_device text,
  photo_count integer not null default 0,
  has_voice boolean not null default false,
  title text,
  drive_folder_url text,
  catalog_sync_status text,
  last_error text,
  retry_count integer not null default 0,
  product_id uuid references public.products(id) on delete set null,
  uploaded_at timestamptz,
  gemini_started_at timestamptz,
  catalog_added_at timestamptz,
  db_imported_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_product_pipeline_stage
  on public.product_pipeline (stage);

create index if not exists idx_product_pipeline_updated_at
  on public.product_pipeline (updated_at desc);

alter table public.product_pipeline enable row level security;

-- Shared read/unread state for Admin process notification bell across phone & laptop.
create table if not exists public.admin_notification_state (
  user_id uuid primary key,
  seen_map jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.admin_notification_state enable row level security;
