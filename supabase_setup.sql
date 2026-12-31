-- GPMB Hiện trường - thiết lập máy chủ đồng bộ (Supabase). Chạy MỘT LẦN trong Supabase > SQL Editor > New query > Run.
-- Dữ liệu được bảo vệ bằng Row Level Security: chỉ tài khoản có tên trong bảng `members` của dự án mới đọc/ghi được dự án đó.

create table if not exists public.members (
  project  text not null,
  user_id  uuid not null references auth.users(id) on delete cascade,
  role     text not null default 'edit' check (role in ('view','edit','admin')),   -- view = chỉ xem; edit = xem + ghi; admin = như edit (dành cho người quản lý)
  primary key (project, user_id)
);
alter table public.members add column if not exists role text not null default 'edit';   -- dành cho dự án đã tạo trước đây

create table if not exists public.records (
  project    text not null,
  kind       text not null,                -- edit | pin | shape | photo | package
  id         text not null,
  data       jsonb not null default '{}'::jsonb,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  primary key (project, kind, id)
);
create index if not exists records_pull on public.records (project, updated_at);

create or replace function public.touch_record() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.jwt() ->> 'email', '');
  return new;
end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records for each row execute function public.touch_record();

alter table public.members enable row level security;
alter table public.records enable row level security;

-- Cấp quyền cho API (cần khi dự án tạo với ô "Grant API access to new tables automatically" bỏ trống)
grant usage on schema public to authenticated;
grant select on public.members to authenticated;
grant select, insert, update on public.records to authenticated;

drop policy if exists members_self on public.members;
create policy members_self on public.members for select to authenticated using (user_id = auth.uid());

-- hàm lấy vai trò của người đang đăng nhập trong một dự án (security definer để chính sách không tự gọi vòng quanh bảng members)
create or replace function public.my_role(p text) returns text
language sql stable security definer set search_path = public as $$
  select role from public.members where project = p and user_id = auth.uid() limit 1
$$;
grant execute on function public.my_role(text) to authenticated;

drop policy if exists rec_select on public.records;
drop policy if exists rec_insert on public.records;
drop policy if exists rec_update on public.records;
create policy rec_select on public.records for select to authenticated using (public.my_role(project) is not null);
create policy rec_insert on public.records for insert to authenticated with check (public.my_role(project) in ('edit','admin'));
create policy rec_update on public.records for update to authenticated
  using (public.my_role(project) in ('edit','admin')) with check (public.my_role(project) in ('edit','admin'));
-- không có chính sách xóa: xóa được ghi bằng cờ deleted = true

-- Kho ảnh (riêng tư): đường dẫn ảnh là  <mã dự án>/<mã ảnh>.jpg
insert into storage.buckets (id, name, public) values ('photos', 'photos', false) on conflict (id) do nothing;
drop policy if exists photos_member on storage.objects;
drop policy if exists photos_read on storage.objects;
drop policy if exists photos_write on storage.objects;
create policy photos_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.my_role((storage.foldername(name))[1]) is not null);
create policy photos_write on storage.objects for all to authenticated
  using (bucket_id = 'photos' and public.my_role((storage.foldername(name))[1]) in ('edit','admin'))
  with check (bucket_id = 'photos' and public.my_role((storage.foldername(name))[1]) in ('edit','admin'));

-- ===== THÊM THÀNH VIÊN VÀO DỰ ÁN (chạy riêng mỗi khi có người mới; tạo tài khoản trước ở Authentication > Users) =====
-- insert into public.members (project, user_id, role)      -- role: 'view' (chỉ xem) | 'edit' (mặc định) | 'admin'
--   select 'DOIUNG2', id, 'edit' from auth.users where email in ('nguoi1@gmail.com', 'nguoi2@gmail.com')
--   on conflict do nothing;
-- ===== BỚT THÀNH VIÊN =====
-- delete from public.members where project = 'DOIUNG2' and user_id = (select id from auth.users where email = 'nguoi1@gmail.com');

-- ===== ĐỔI VAI TRÒ =====
-- update public.members set role = 'view' where project = 'DOIUNG2' and user_id = (select id from auth.users where email = 'nguoi1@gmail.com');
