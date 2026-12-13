create extension if not exists "pgcrypto";

create table if not exists public.contacts (
    id uuid primary key default gen_random_uuid(),
    owner_telegram_id bigint not null,
    display_name text not null,
    recipient_telegram_id bigint not null,
    created_at timestamptz not null default now(),
    unique (owner_telegram_id, recipient_telegram_id)
);

create index if not exists idx_contacts_owner on public.contacts (owner_telegram_id);

create table if not exists public.reminders (
    id uuid primary key default gen_random_uuid(),
    owner_telegram_id bigint not null,
    recipient_telegram_id bigint not null,
    recipient_name text not null,
    title text not null,
    deadline_at timestamptz not null,
    allow_manual_number boolean not null default false,
    status text not null default 'waiting',
    selected_branch_id text,
    entered_value double precision,
    answered_at timestamptz,
    report_sent boolean not null default false,
    created_at timestamptz not null default now()
);

create index if not exists idx_reminders_owner on public.reminders (owner_telegram_id, created_at desc);
create index if not exists idx_reminders_recipient on public.reminders (recipient_telegram_id, created_at desc);
create index if not exists idx_reminders_cron on public.reminders (status, deadline_at, report_sent);

create table if not exists public.reminder_branches (
    id uuid primary key default gen_random_uuid(),
    reminder_id uuid not null references public.reminders(id) on delete cascade,
    branch_key text not null,
    sort_order int not null default 0,
    label text not null,
    min_value double precision,
    max_value double precision,
    user_reply text not null default '',
    report_note text not null default ''
);

create index if not exists idx_branches_reminder on public.reminder_branches (reminder_id, sort_order asc);
