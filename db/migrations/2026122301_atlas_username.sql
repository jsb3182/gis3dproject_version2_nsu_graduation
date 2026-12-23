-- shelter-atlas 신규 프로젝트의 아이디 가입 전용. 다른 서비스와 인증을 공유할 때는 적용하지 않는다.
begin;
create function atlas_board.check_login_id(event jsonb) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  email text := coalesce(event->'user'->>'email', '');
  nickname text := trim(coalesce(event->'user'->'user_metadata'->>'nickname',''));
begin
  if email !~ '^id-[a-z0-9_.-]{4,20}-user@members[.]shelter-atlas[.]invalid$'
     or char_length(nickname) not between 1 and 20 or nickname !~ '[^[:space:]]' then
    return jsonb_build_object('error', jsonb_build_object('http_code', 400, 'message', 'Invalid shelter account'));
  end if;
  return '{}'::jsonb;
end;
$$;
revoke all on function atlas_board.check_login_id(jsonb) from public, anon, authenticated;
grant usage on schema atlas_board to supabase_auth_admin;
grant execute on function atlas_board.check_login_id(jsonb) to supabase_auth_admin;
commit;
