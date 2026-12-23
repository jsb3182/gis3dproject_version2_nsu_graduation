-- 빈 로컬 테스트 DB 전용. 실제 Supabase에서 실행하지 않는다.
-- psql -X -v ON_ERROR_STOP=1 -f db/tests/atlas_board.sql
\set ON_ERROR_STOP on
do $$
begin
  if current_database() <> 'atlas_rls_test' or current_setting('server_version_num')::int < 150000
     or to_regnamespace('auth') is not null then
    raise exception '전용 임시 atlas_rls_test DB에서만 실행하세요.';
  end if;
end $$;

create role anon nologin;
create role authenticated nologin;
create role supabase_auth_admin nologin;
create schema auth;
create table auth.users(id uuid primary key);
insert into auth.users values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
create function auth.jwt() returns jsonb language sql stable as $$
  select current_setting('request.jwt.claims',true)::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select (auth.jwt() ->> 'sub')::uuid
$$;
grant usage on schema auth to anon,authenticated;
\ir ../migrations/2026122201_atlas_board.sql
\ir ../migrations/2026122301_atlas_username.sql
\ir ../migrations/2026122302_atlas_verified_email.sql

begin;
set local role supabase_auth_admin;
do $$
begin
  if atlas_board.check_login_id('{"user":{"email":"member@example.org","user_metadata":{"nickname":"회원"}}}') <> '{}'::jsonb
     or not (atlas_board.check_login_id('{"user":{"email":"a@members.invalid","user_metadata":{"nickname":"회원"}}}') ? 'error')
     or not (atlas_board.check_login_id('{"user":{"email":"member@example.org","user_metadata":{"nickname":"  "}}}') ? 'error') then
    raise exception '공개 가입 정책 오류';
  end if;
end $$;
set local role anon;
do $$
begin
  if has_function_privilege('anon','atlas_board.check_login_id(jsonb)','execute') then
    raise exception '비회원의 가입 훅 직접 실행';
  end if;
  if exists(select from public.atlas_feed()) then raise exception '초기 상태'; end if;
  begin
    perform public.atlas_create('미인증','등록 시도');
    raise exception '비회원 쓰기 허용';
  exception when insufficient_privilege then null;
  end;
end $$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","user_metadata":{"nickname":"첫 작성자"}}';
select public.atlas_create('대피소 100%', '제목과 다른 본문') as post_id \gset
select set_config('atlas.test_id', :'post_id', true);
do $$
begin
  if not exists(select from public.atlas_feed('%',0) where mine and nickname='첫 작성자') then
    raise exception '검색 또는 작성자 오류'; end if;
  begin
    perform public.atlas_create(' ', '공백');
    raise exception '공백 허용';
  exception when check_violation then null;
  end;
  begin
    update atlas_board.posts set author_id = '00000000-0000-0000-0000-000000000002';
    raise exception '작성자 변경 허용';
  exception when insufficient_privilege then null;
  end;
end $$;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002"}';
do $$
declare k uuid := current_setting('atlas.test_id')::uuid;
begin
  if public.atlas_edit(k, '변경', '다른 회원') is not null or public.atlas_remove(k) is not null then
    raise exception '타인 게시글 변경'; end if;
  update atlas_board.posts set title = '직접 수정' where id = k;
  if found then raise exception '수정 정책 실패'; end if;
  delete from atlas_board.posts where id = k;
  if found then raise exception '삭제 정책 실패'; end if;
end $$;
set local role anon;
set local request.jwt.claims = '{}';
do $$
begin
  if not exists(select from public.atlas_read(current_setting('atlas.test_id')::uuid)
                where not mine and views = 1 and content='제목과 다른 본문') then
    raise exception '익명 상세 조회 실패'; end if;
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001"}';
do $$
declare k uuid := current_setting('atlas.test_id')::uuid;
begin
  if public.atlas_edit(k, '수정', '완료') is distinct from k then raise exception '수정 실패'; end if;
  if public.atlas_remove(k) is distinct from k then raise exception '삭제 실패'; end if;
  if exists(select from public.atlas_feed()) then raise exception '삭제 후 노출'; end if;
end $$;
rollback;
\echo '게시판 익명·회원·작성자 권한 검증 성공'
