-- "Look around in 3D" on the website (Phase 11, Marketplace v1 section A).
--
-- Opens the file of a live listing for 10 minutes, like market_get, but adds nothing to the caller's
-- library and does not count as a "got". Each look uses the same daily limit, because it moves the same
-- traffic. Looking again within those 10 minutes uses nothing.
--
-- Free items only. When paid items come (stage 3, ADR-113), this must refuse them.
create or replace function public.market_look(p_listing uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.market_uid();
  v_listing public.market_listings%rowtype;
  v_limit integer := (public.market_limits() ->> 'downloads_per_day')::integer;
begin
  select * into v_listing from public.market_listings l where l.id = p_listing and l.status = 'live';
  -- A part file has no scene to look around in.
  if not found or v_listing.kind = 'part' then
    raise exception 'market:not_found:This item is not on the marketplace any more.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cirku-market-get:' || v_uid::text, 0));
  if not public.market_file_readable(v_listing.file_path) then
    if (
      select count(*) from public.market_downloads d
      where d.user_id = v_uid and d.created_at > now() - interval '24 hours'
    ) >= v_limit then
      raise exception 'limit:downloads_per_day:You opened % items today. Try again tomorrow.', v_limit
        using errcode = '54000';
    end if;
    insert into public.market_downloads (user_id, file_path) values (v_uid, v_listing.file_path);
  end if;
  return jsonb_build_object('file_path', v_listing.file_path, 'title', v_listing.title);
end;
$$;

revoke execute on function public.market_look(uuid) from public, anon, authenticated;
grant execute on function public.market_look(uuid) to authenticated;
