-- 메일 확인을 유지하는 공개 가입. 사용자 메타데이터를 권한 판정에 사용하지 않는다.
begin;
create or replace function atlas_board.check_login_id(event jsonb) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  address text := lower(coalesce(event->'user'->>'email',''));
  nickname text := trim(coalesce(event->'user'->'user_metadata'->>'nickname',''));
begin
  if address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' or address ~ '[.]invalid$'
     or char_length(nickname) not between 1 and 20 or nickname !~ '[^[:space:]]' then
    return jsonb_build_object('error', jsonb_build_object('http_code', 400, 'message', 'Invalid shelter account'));
  end if;
  return '{}'::jsonb;
end;
$$;
revoke all on function atlas_board.check_login_id(jsonb) from public, anon, authenticated;
grant execute on function atlas_board.check_login_id(jsonb) to supabase_auth_admin;
commit;
