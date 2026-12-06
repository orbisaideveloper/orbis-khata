-- Entitlement for read-only delivery, separate from owner synchronization.
begin;
create table orbis_khata.statement_share_policy (
 singleton boolean primary key default true check(singleton),
 free_recipient_limit integer not null default 20 check(free_recipient_limit between 1 and 100)
);
insert into orbis_khata.statement_share_policy(singleton) values(true);
alter table orbis_khata.statement_share_policy enable row level security;
revoke all on orbis_khata.statement_share_policy from public,anon,authenticated;

create function orbis_khata.enforce_statement_share_limit() returns trigger
language plpgsql security definer set search_path='' as $quota$
declare
  recipient_limit integer;
begin
  if new.status='revoked' then return new; end if;
  if tg_op='UPDATE' then
    if old.status<>'revoked' and old.owner_identity=new.owner_identity
       and old.recipient_display=new.recipient_display then return new; end if;
  end if;

  -- Both the relay and compatibility bridge serialize new reservations per owner.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('statement-links:'||new.owner_identity::text,0));
  if exists(select 1 from orbis_khata.statement_links
             where owner_identity=new.owner_identity and recipient_display=new.recipient_display
             and status in ('pending','accepted')) then return new; end if;
  select free_recipient_limit into strict recipient_limit from orbis_khata.statement_share_policy where singleton;
  if (select count(distinct recipient_display) from orbis_khata.statement_links
      where owner_identity=new.owner_identity and status in ('pending','accepted')) >= recipient_limit then
    raise exception 'SHARE_LINK_LIMIT';
  end if;
  return new;
end $quota$;
revoke all on function orbis_khata.enforce_statement_share_limit() from public,anon,authenticated;

create trigger statement_share_limit
before insert or update of owner_identity,recipient_display,status on orbis_khata.statement_links
for each row execute function orbis_khata.enforce_statement_share_limit();
commit;
