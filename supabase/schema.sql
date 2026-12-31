-- 邻里AI服务平台：Supabase 数据库初始化脚本
-- 在 Supabase Dashboard -> SQL Editor 中一次性运行。
-- 此脚本不启用支付、不收取保证金，也不保存银行卡信息。

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  account_type text not null default 'merchant' check (account_type in ('merchant','creator')),
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_type text;
begin
  requested_type := coalesce(new.raw_user_meta_data ->> 'account_type', 'merchant');
  if requested_type not in ('merchant','creator') then
    requested_type := 'merchant';
  end if;
  insert into public.profiles(id,email,display_name,account_type)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email,''),'@',1)),
    requested_type
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute procedure public.create_profile_for_new_user();

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_admin = true
  );
$$;

create table if not exists public.creator_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  display_name text not null,
  skills text[] not null default '{}',
  portfolio_url text not null,
  bio text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','rejected','paused')),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.service_requests (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.profiles(id) on delete restrict,
  shop_name text not null,
  city text not null default '',
  title text not null,
  service_type text not null,
  description text not null,
  budget_min numeric(10,2) not null default 0 check (budget_min >= 0),
  budget_max numeric(10,2) not null default 0 check (budget_max >= budget_min),
  deadline text not null default '时间可协商',
  status text not null default 'open' check (status in ('open','matched','delivered','completed','cancelled')),
  selected_proposal_id uuid,
  winning_creator_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.service_requests(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete restrict,
  price numeric(10,2) not null check (price > 0),
  delivery_days integer not null default 1 check (delivery_days between 1 and 90),
  message text not null,
  status text not null default 'pending' check (status in ('pending','selected','rejected')),
  created_at timestamptz not null default now(),
  unique(request_id, creator_id)
);

alter table public.service_requests
  drop constraint if exists service_requests_selected_proposal_id_fkey;
alter table public.service_requests
  add constraint service_requests_selected_proposal_id_fkey
  foreign key (selected_proposal_id) references public.proposals(id) on delete set null;

create table if not exists public.deliveries (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.service_requests(id) on delete cascade,
  creator_id uuid not null references public.profiles(id) on delete restrict,
  file_url text not null,
  note text not null default '',
  status text not null default 'submitted' check (status in ('submitted','accepted','revision_requested')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists service_requests_status_created_idx on public.service_requests(status, created_at desc);
create index if not exists service_requests_merchant_idx on public.service_requests(merchant_id, created_at desc);
create index if not exists proposals_request_idx on public.proposals(request_id, created_at desc);
create index if not exists deliveries_request_idx on public.deliveries(request_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.creator_profiles enable row level security;
alter table public.service_requests enable row level security;
alter table public.proposals enable row level security;
alter table public.deliveries enable row level security;

-- Profiles：只能读自己的个人资料。普通用户不能自己提升管理员权限或修改账号身份。
drop policy if exists "profiles_read_self_or_admin" on public.profiles;
create policy "profiles_read_self_or_admin" on public.profiles
for select to authenticated
using (id = auth.uid() or public.is_platform_admin());

-- Creator profiles：已审核资料公开；申请人和管理员可查看完整状态。
drop policy if exists "creator_profiles_public_approved_or_owner" on public.creator_profiles;
create policy "creator_profiles_public_approved_or_owner" on public.creator_profiles
for select to anon, authenticated
using (status = 'approved' or user_id = auth.uid() or public.is_platform_admin());

drop policy if exists "creator_profiles_insert_self_pending" on public.creator_profiles;
create policy "creator_profiles_insert_self_pending" on public.creator_profiles
for insert to authenticated
with check (user_id = auth.uid() and status = 'pending');

drop policy if exists "creator_profiles_admin_update" on public.creator_profiles;
create policy "creator_profiles_admin_update" on public.creator_profiles
for update to authenticated
using (public.is_platform_admin())
with check (public.is_platform_admin());

-- Service requests：所有人可查看开放需求；发布者可查看自己的全部需求。
drop policy if exists "service_requests_read_open_or_owner" on public.service_requests;
create policy "service_requests_read_open_or_owner" on public.service_requests
for select to anon, authenticated
using (status = 'open' or merchant_id = auth.uid() or winning_creator_id = auth.uid() or public.is_platform_admin());

drop policy if exists "service_requests_insert_merchant" on public.service_requests;
create policy "service_requests_insert_merchant" on public.service_requests
for insert to authenticated
with check (
  merchant_id = auth.uid()
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.account_type = 'merchant')
  and status = 'open'
);

drop policy if exists "service_requests_owner_update" on public.service_requests;
create policy "service_requests_owner_update" on public.service_requests
for update to authenticated
using (merchant_id = auth.uid() or public.is_platform_admin())
with check (merchant_id = auth.uid() or public.is_platform_admin());

-- Proposals：只有已审核创作者可以对开放需求报价；商家仅可读自己需求的报价。
drop policy if exists "proposals_read_participants" on public.proposals;
create policy "proposals_read_participants" on public.proposals
for select to authenticated
using (
  creator_id = auth.uid()
  or exists (select 1 from public.service_requests r where r.id = request_id and r.merchant_id = auth.uid())
  or public.is_platform_admin()
);

drop policy if exists "proposals_insert_approved_creator" on public.proposals;
create policy "proposals_insert_approved_creator" on public.proposals
for insert to authenticated
with check (
  creator_id = auth.uid()
  and exists (select 1 from public.creator_profiles c where c.user_id = auth.uid() and c.status = 'approved')
  and exists (select 1 from public.service_requests r where r.id = request_id and r.status = 'open')
);

drop policy if exists "proposals_admin_update" on public.proposals;
create policy "proposals_admin_update" on public.proposals
for update to authenticated
using (public.is_platform_admin())
with check (public.is_platform_admin());

-- Deliveries：中标创作者提交交付物，双方和管理员可查看。
drop policy if exists "deliveries_read_participants" on public.deliveries;
create policy "deliveries_read_participants" on public.deliveries
for select to authenticated
using (
  creator_id = auth.uid()
  or exists (select 1 from public.service_requests r where r.id = request_id and r.merchant_id = auth.uid())
  or public.is_platform_admin()
);

drop policy if exists "deliveries_insert_winning_creator" on public.deliveries;
create policy "deliveries_insert_winning_creator" on public.deliveries
for insert to authenticated
with check (
  creator_id = auth.uid()
  and exists (
    select 1 from public.service_requests r
    where r.id = request_id and r.winning_creator_id = auth.uid() and r.status = 'matched'
  )
);

drop policy if exists "deliveries_admin_update" on public.deliveries;
create policy "deliveries_admin_update" on public.deliveries
for update to authenticated
using (public.is_platform_admin())
with check (public.is_platform_admin());

-- 商家选择报价：在数据库事务中锁定需求，并同步更新报价与需求状态。
create or replace function public.choose_proposal(p_request_id uuid, p_proposal_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  req public.service_requests%rowtype;
  prop public.proposals%rowtype;
begin
  select * into req from public.service_requests
  where id = p_request_id for update;
  if not found or req.merchant_id <> auth.uid() then
    raise exception '无权操作此需求';
  end if;
  if req.status <> 'open' then
    raise exception '当前需求已不接受报价';
  end if;
  select * into prop from public.proposals
  where id = p_proposal_id and request_id = p_request_id;
  if not found then
    raise exception '报价不存在';
  end if;
  update public.proposals
    set status = case when id = p_proposal_id then 'selected' else 'rejected' end
    where request_id = p_request_id;
  update public.service_requests
    set status = 'matched',
        selected_proposal_id = p_proposal_id,
        winning_creator_id = prop.creator_id,
        updated_at = now()
    where id = p_request_id;
end;
$$;
revoke all on function public.choose_proposal(uuid,uuid) from public;
grant execute on function public.choose_proposal(uuid,uuid) to authenticated;

-- 商家验收交付物：由需求所有者执行。
create or replace function public.confirm_delivery(p_delivery_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  item public.deliveries%rowtype;
  req public.service_requests%rowtype;
begin
  select * into item from public.deliveries where id = p_delivery_id for update;
  if not found then raise exception '交付记录不存在'; end if;
  select * into req from public.service_requests where id = item.request_id for update;
  if req.merchant_id <> auth.uid() then raise exception '无权验收此交付'; end if;
  if item.status <> 'submitted' then raise exception '当前交付状态不可验收'; end if;
  update public.deliveries set status = 'accepted', reviewed_at = now() where id = p_delivery_id;
  update public.service_requests set status = 'completed', updated_at = now() where id = req.id;
end;
$$;
revoke all on function public.confirm_delivery(uuid) from public;
grant execute on function public.confirm_delivery(uuid) to authenticated;

-- 管理员设置：只能由项目所有者在 SQL Editor 手动提升，不可由普通注册用户自行修改。
-- update public.profiles set is_admin = true where email = 'YOUR_ADMIN_EMAIL';
-- 创作者审核示例：
-- update public.creator_profiles set status='approved', reviewed_at=now()
-- where user_id=(select id from auth.users where email='CREATOR_EMAIL');


-- 订单站内沟通：仅需求发布者和该需求的有效报价创作者可查看或发送消息。
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.service_requests(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete restrict,
  content text not null check (char_length(content) between 1 and 3000),
  created_at timestamptz not null default now()
);
create index if not exists messages_request_created_idx on public.messages(request_id, created_at asc);
alter table public.messages enable row level security;

drop policy if exists "messages_read_participants" on public.messages;
create policy "messages_read_participants" on public.messages
for select to authenticated
using (
  sender_id = auth.uid()
  or exists (select 1 from public.service_requests r where r.id = request_id and r.merchant_id = auth.uid())
  or exists (select 1 from public.proposals p where p.request_id = messages.request_id and p.creator_id = auth.uid() and p.status in ('pending','selected'))
  or public.is_platform_admin()
);

drop policy if exists "messages_insert_participants" on public.messages;
create policy "messages_insert_participants" on public.messages
for insert to authenticated
with check (
  sender_id = auth.uid()
  and char_length(content) between 1 and 3000
  and exists (
    select 1 from public.service_requests r
    where r.id = request_id
      and r.status in ('open','matched','delivered')
      and (
        r.merchant_id = auth.uid()
        or exists (
          select 1 from public.proposals p
          where p.request_id = r.id
            and p.creator_id = auth.uid()
            and p.status in ('pending','selected')
        )
      )
  )
);


-- 中标创作者提交作品：插入交付记录并把需求状态同步更新为 delivered。
create or replace function public.submit_delivery(p_request_id uuid, p_file_url text, p_note text default '')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  req public.service_requests%rowtype;
  new_delivery_id uuid;
begin
  if p_file_url is null or char_length(p_file_url) < 8 or char_length(p_file_url) > 2000 then
    raise exception '请提供有效的作品链接';
  end if;
  if char_length(coalesce(p_note,'')) > 3000 then
    raise exception '交付说明过长';
  end if;
  select * into req from public.service_requests
  where id = p_request_id for update;
  if not found or req.winning_creator_id <> auth.uid() then
    raise exception '只有中标创作者可以提交交付';
  end if;
  if req.status <> 'matched' then
    raise exception '当前订单不在待交付状态';
  end if;
  insert into public.deliveries(request_id,creator_id,file_url,note)
  values (p_request_id,auth.uid(),p_file_url,coalesce(p_note,''))
  returning id into new_delivery_id;
  update public.service_requests set status='delivered', updated_at=now()
  where id=p_request_id;
  return new_delivery_id;
end;
$$;
revoke all on function public.submit_delivery(uuid,text,text) from public;
grant execute on function public.submit_delivery(uuid,text,text) to authenticated;
