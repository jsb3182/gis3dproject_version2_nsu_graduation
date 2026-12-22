-- Supabase Auth와 연결하는 대피지도 전용 초기 마이그레이션.
-- 기존 테이블이나 동명 객체를 덮어쓰지 않는다. 한 프로젝트에 한 번만 적용한다.
begin;
create schema atlas_board;
revoke all on schema atlas_board from public, anon, authenticated;
grant usage on schema atlas_board to anon, authenticated;

create table atlas_board.posts (
    id uuid primary key default gen_random_uuid(),
    author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    nickname text not null default coalesce(
        nullif(left(trim(auth.jwt() -> 'user_metadata' ->> 'nickname'), 20), ''), '회원'),
    title text not null check (char_length(title) between 1 and 200 and title ~ '[^[:space:]]'),
    content text not null check (char_length(content) between 1 and 10000 and content ~ '[^[:space:]]'),
    created_at timestamptz not null default now(),
    modified_at timestamptz,
    views bigint not null default 0
);
create index posts_feed on atlas_board.posts (created_at desc, id desc);
create index posts_owner on atlas_board.posts (author_id);
alter table atlas_board.posts enable row level security;

revoke all on atlas_board.posts from public, anon, authenticated;
grant select on atlas_board.posts to anon, authenticated;
grant insert (title, content), update (title, content, modified_at), delete on atlas_board.posts to authenticated;
create policy board_read on atlas_board.posts for select to anon, authenticated using (true);
create policy board_insert on atlas_board.posts for insert to authenticated
    with check ((select auth.uid()) = author_id);
create policy board_edit on atlas_board.posts for update to authenticated
    using ((select auth.uid()) = author_id) with check ((select auth.uid()) = author_id);
create policy board_remove on atlas_board.posts for delete to authenticated
    using ((select auth.uid()) = author_id);

-- atlas_board는 Data API의 노출 스키마에 추가하지 않는다.
-- RPC는 작성자 UUID와 이메일을 반환하지 않고 현재 사용자의 소유 여부만 전달한다.
create function public.atlas_feed(p_query text default '', p_page int default 0)
returns table(id uuid, title text, nickname text, created_at timestamptz, views bigint, mine boolean)
language sql stable security invoker set search_path = '' as $$
    select p.id, p.title, p.nickname, p.created_at, p.views,
           coalesce((select auth.uid()) = p.author_id, false)
    from atlas_board.posts as p
    where strpos(lower(p.title), lower(left(trim(coalesce(p_query, '')), 80))) > 0
    order by p.created_at desc, p.id desc
    limit 11 offset (greatest(0, least(p_page, 100000)) * 10)
$$;

-- 익명 사용자의 직접 UPDATE를 허용하지 않고 조회수만 원자적으로 증가시킨다.
create function atlas_board.count_view(p_id uuid) returns void
language sql volatile security definer set search_path = '' as $$
    update atlas_board.posts set views = views + 1 where id = p_id
$$;

create function public.atlas_read(p_id uuid)
returns table(id uuid, title text, content text, nickname text, created_at timestamptz,
              modified_at timestamptz, views bigint, mine boolean)
language plpgsql volatile security invoker set search_path = '' as $$
begin
    perform atlas_board.count_view(p_id);
    return query select p.id, p.title, p.content, p.nickname, p.created_at, p.modified_at, p.views,
        coalesce((select auth.uid()) = p.author_id, false)
    from atlas_board.posts as p where p.id = p_id;
end
$$;

create function public.atlas_create(p_title text, p_content text) returns uuid
language sql volatile security invoker set search_path = '' as $$
    insert into atlas_board.posts (title, content) values (trim(p_title), trim(p_content))
    returning id
$$;
create function public.atlas_edit(p_id uuid, p_title text, p_content text) returns uuid
language sql volatile security invoker set search_path = '' as $$
    update atlas_board.posts set title = trim(p_title), content = trim(p_content), modified_at = now()
    where id = p_id and author_id = (select auth.uid()) returning id
$$;
create function public.atlas_remove(p_id uuid) returns uuid
language sql volatile security invoker set search_path = '' as $$
    delete from atlas_board.posts where id = p_id and author_id = (select auth.uid()) returning id
$$;

revoke all on function public.atlas_feed(text,integer), public.atlas_read(uuid),
    atlas_board.count_view(uuid), public.atlas_create(text,text),
    public.atlas_edit(uuid,text,text), public.atlas_remove(uuid) from public, anon, authenticated;
grant execute on function public.atlas_feed(text,integer), public.atlas_read(uuid),
    atlas_board.count_view(uuid) to anon, authenticated;
grant execute on function public.atlas_create(text,text), public.atlas_edit(uuid,text,text),
    public.atlas_remove(uuid) to authenticated;
commit;
