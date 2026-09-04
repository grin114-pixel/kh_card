-- 경호 카드 최초 설정 (한 번에 실행)
-- Supabase 대시보드 > SQL Editor 에서 실행하세요.

create table if not exists kh_card_cards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  rows jsonb not null default '[]'::jsonb,
  manual_total numeric,
  created_at timestamptz not null default now()
);

alter table kh_card_cards enable row level security;

drop policy if exists "kh_card_cards_all" on kh_card_cards;
create policy "kh_card_cards_all"
  on kh_card_cards for all
  using (true)
  with check (true);

grant usage on schema public to anon, authenticated;
grant all on table public.kh_card_cards to anon, authenticated;
