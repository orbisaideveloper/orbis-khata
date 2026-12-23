-- Review candidate. Creates only empty, private QA objects. Provisioning and Edge deployment are separate.
create schema orbis_khata_qa;
revoke all on schema orbis_khata_qa from public, anon, authenticated, service_role;
create table orbis_khata_qa.statement_delivery (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  link_id uuid not null unique,
  sender_identity uuid not null,
  recipient_identity uuid not null check (recipient_identity <> sender_identity),
  recipient_display text not null check (recipient_display ~ '^ORB-U-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$'),
  company_id uuid not null,
  party_id uuid not null,
  revision bigint not null default 0 check (revision >= 0),
  acknowledged bigint not null default 0 check (acknowledged >= 0 and acknowledged <= revision),
  resync boolean not null default true,
  payload jsonb,
  expires_at timestamptz,
  check ((payload is null) = (expires_at is null)),
  check (payload is null or (revision > acknowledged and not resync))
);
alter table orbis_khata_qa.statement_delivery enable row level security;
revoke all on table orbis_khata_qa.statement_delivery from public, anon, authenticated, service_role;

create function orbis_khata_qa.statement_relay_v2(p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $qa$
declare
  actor uuid := nullif(current_setting('orbis.khata.qa_identity',true),'')::uuid;
  verb text := p->>'action';
  d orbis_khata_qa.statement_delivery%rowtype;
  original_scope jsonb;
  patch jsonb := p->'patch';
  patch_scope jsonb := patch->'scope';
  needs_reset boolean;
  n bigint;
begin
  if current_setting('orbis.khata.qa_verified',true) is distinct from 'single-link-v2'
     or actor is null or auth.uid() is null
     or not exists(select 1 from orbis_khata.principals
       where orbis_identity_id=actor and ledger_owner_id=auth.uid())
  then raise exception 'SHARE_ACCESS_DENIED'; end if;

  select * into d from orbis_khata_qa.statement_delivery
    where singleton and enabled and link_id=(p->>'id')::uuid
      and actor in (sender_identity,recipient_identity) for update;
  if not found then raise exception 'SHARE_NOT_AVAILABLE'; end if;

  -- Existing consent is read and locked for the transaction; existing delivery state is never used.
  select l.scope into original_scope from orbis_khata.statement_links l
    where l.id=d.link_id and l.status='accepted' and l.owner_identity=d.sender_identity
      and l.recipient_identity=d.recipient_identity and l.recipient_display=d.recipient_display
      and l.scope->>'module'='lottery' and l.scope->>'company'=d.company_id::text
      and l.scope->>'party'=d.party_id::text for share;
  if not found then raise exception 'SHARE_NOT_AVAILABLE'; end if;
  needs_reset := d.resync or coalesce(d.expires_at <= now(),false);

  if verb='list-scoped' then
    return jsonb_build_array(original_scope||jsonb_build_object('id',d.link_id,'recipient',d.recipient_display,
      'status','accepted','outgoing',actor=d.sender_identity,'revision',d.revision,
      'acknowledged',d.acknowledged,'resync',needs_reset));
  elsif verb='publish-scoped' then
    if actor<>d.sender_identity then raise exception 'SHARE_NOT_AVAILABLE'; end if;
    if (p->>'base')::bigint is distinct from d.revision then raise exception 'SHARE_VERSION_CONFLICT'; end if;
    if d.revision<>d.acknowledged and not needs_reset then raise exception 'SHARE_DELIVERY_PENDING'; end if;
    if needs_reset and (patch->'reset') is distinct from 'true'::jsonb then raise exception 'SHARE_RESYNC_REQUIRED'; end if;
    if patch_scope->>'module' is distinct from 'lottery'
       or patch_scope->>'company' is distinct from d.company_id::text
       or patch_scope->>'party' is distinct from d.party_id::text
       or jsonb_typeof(patch->'upsert') is distinct from 'array'
       or jsonb_typeof(patch->'remove') is distinct from 'array'
    then raise exception 'SHARE_INPUT_INVALID'; end if;
    if jsonb_array_length(patch->'upsert')>5000 or jsonb_array_length(patch->'remove')>5000
       or octet_length(patch::text)>750000 then raise exception 'SHARE_INPUT_INVALID'; end if;
    n := d.revision + 1;
    update orbis_khata_qa.statement_delivery
      set revision=n, resync=false, payload=patch, expires_at=now()+interval '30 days'
      where singleton and link_id=d.link_id and enabled;
    return jsonb_build_object('revision',n);
  end if;

  if actor<>d.recipient_identity then raise exception 'SHARE_NOT_AVAILABLE'; end if;
  if verb='pull-scoped' then
    if d.payload is null or needs_reset then return null; end if;
    return jsonb_build_object('revision',d.revision,'base',d.revision-1,'patch',d.payload);
  elsif verb='ack-scoped' then
    n := (p->>'revision')::bigint;
    if n is null or n<=0 or n>d.revision then raise exception 'SHARE_ACK_INVALID'; end if;
    if n<=d.acknowledged then return jsonb_build_object('saved',true); end if;
    if d.payload is null or needs_reset or n<>d.revision then raise exception 'SHARE_ACK_INVALID'; end if;
    update orbis_khata_qa.statement_delivery
      set acknowledged=n, payload=null, expires_at=null
      where singleton and link_id=d.link_id and enabled;
  elsif verb='resync-scoped' then
    update orbis_khata_qa.statement_delivery set resync=true, payload=null, expires_at=null
      where singleton and link_id=d.link_id and enabled;
  else raise exception 'SHARE_INPUT_INVALID';
  end if;
  return jsonb_build_object('saved',true);
end $qa$;
revoke all on function orbis_khata_qa.statement_relay_v2(jsonb) from public, anon, authenticated, service_role;
