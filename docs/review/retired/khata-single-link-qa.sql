-- REVIEW CANDIDATE ONLY. Not a migration or production deployment.
-- The sole binding is provisioned separately only after verifying the existing pair.
create table orbis_khata.statement_qa_binding (
 only_slot boolean primary key default true check (only_slot),
 link_id uuid not null references orbis_khata.statement_links(id) on delete cascade,
 sender_identity uuid not null,
 recipient_identity uuid not null check (recipient_identity <> sender_identity),
 recipient_display text not null check (recipient_display ~ '^ORB-U-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$'),
 company_id uuid not null,
 party_id uuid not null
);
alter table orbis_khata.statement_qa_binding enable row level security;
revoke all on orbis_khata.statement_qa_binding from public, anon, authenticated;

-- Separate RPC: do not replace or call the existing public statement handler.
create function orbis_khata.statement_qa_relay_v1(p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $qa$
declare
 actor uuid:=nullif(current_setting('orbis.khata.qa_identity',true),'')::uuid;
 action text:=p->>'action';
 b orbis_khata.statement_qa_binding%rowtype;
 link orbis_khata.statement_links%rowtype;
 envelope orbis_khata.statement_mailbox%rowtype;
 scope jsonb:=p->'patch'->'scope';
 expired boolean;
 n bigint;
begin
 if current_setting('orbis.khata.qa_verified',true) is distinct from 'single-link-v1'
 or actor is null or auth.uid() is null
 or not exists(select 1 from orbis_khata.principals where orbis_identity_id=actor and ledger_owner_id=auth.uid())
 then raise exception 'SHARE_ACCESS_DENIED';end if;
 -- Stop at the only binding. Lock it so removal waits for an in-flight request to finish.
 select * into b from orbis_khata.statement_qa_binding
  where only_slot and link_id=(p->>'id')::uuid and actor in(sender_identity,recipient_identity) for share;
 if not found then raise exception 'SHARE_NOT_AVAILABLE';end if;
 select * into link from orbis_khata.statement_links where id=b.link_id for update;
 if not found or link.status<>'accepted' or link.owner_identity is distinct from b.sender_identity
 or link.recipient_identity is distinct from b.recipient_identity or link.recipient_display is distinct from b.recipient_display
 or link.scope->>'module' is distinct from 'lottery'
 or link.scope->>'company' is distinct from b.company_id::text or link.scope->>'party' is distinct from b.party_id::text
 then raise exception 'SHARE_NOT_AVAILABLE';end if;
 select * into envelope from orbis_khata.statement_mailbox where link_id=link.id;
 expired:=coalesce(envelope.expires_at<=now(),false);
 if action='list-scoped' then
  return jsonb_build_array(link.scope||jsonb_build_object('id',link.id,'recipient',link.recipient_display,
   'status',link.status,'outgoing',link.owner_identity=actor,'revision',link.revision,
   'acknowledged',link.acknowledged,'resync',link.resync or expired));
 elsif action='publish-scoped' then
  if actor<>b.sender_identity then raise exception 'SHARE_NOT_AVAILABLE';end if;
  if (p->>'base')::bigint is distinct from link.revision then raise exception 'SHARE_VERSION_CONFLICT';end if;
  if link.revision<>link.acknowledged and not(link.resync or expired) then raise exception 'SHARE_DELIVERY_PENDING';end if;
  if (link.resync or expired) and not coalesce((p->'patch'->>'reset')::boolean,false) then raise exception 'SHARE_RESYNC_REQUIRED';end if;
  if scope->>'module' is distinct from 'lottery' or scope->>'company' is distinct from b.company_id::text
   or scope->>'party' is distinct from b.party_id::text
   or jsonb_typeof(p->'patch'->'upsert') is distinct from 'array' or jsonb_typeof(p->'patch'->'remove') is distinct from 'array'
   or jsonb_array_length(p->'patch'->'upsert')>5000 or jsonb_array_length(p->'patch'->'remove')>5000
   or octet_length((p->'patch')::text)>750000 then raise exception 'SHARE_INPUT_INVALID';end if;
  n:=link.revision+1;
  insert into orbis_khata.statement_mailbox(link_id,revision,base,patch) values(link.id,n,link.revision,p->'patch')
  on conflict(link_id) do update set revision=excluded.revision,base=excluded.base,patch=excluded.patch,expires_at=now()+interval '30 days';
  update orbis_khata.statement_links set revision=n,resync=false,updated_at=now() where id=link.id;
  return jsonb_build_object('revision',n);
 end if;
 if actor<>b.recipient_identity then raise exception 'SHARE_NOT_AVAILABLE';end if;
 if action='pull-scoped' then
  if envelope.link_id is null or expired then return null;end if;
  return jsonb_build_object('revision',envelope.revision,'base',envelope.base,'patch',envelope.patch);
 elsif action='ack-scoped' then
  n:=(p->>'revision')::bigint;
  if n is null or n<=0 or n>link.revision then raise exception 'SHARE_ACK_INVALID';end if;
  if n>link.acknowledged and (expired or envelope.revision is distinct from n) then
    raise exception 'SHARE_ACK_INVALID';
  end if;
  update orbis_khata.statement_links set acknowledged=n,updated_at=now() where id=link.id and acknowledged<n;
  delete from orbis_khata.statement_mailbox where link_id=link.id and revision<=n;
 elsif action='resync-scoped' then
  update orbis_khata.statement_links set resync=true,updated_at=now() where id=link.id;
  delete from orbis_khata.statement_mailbox where link_id=link.id;
 else raise exception 'SHARE_INPUT_INVALID';end if;
 return jsonb_build_object('saved',true);
end $qa$;
revoke all on function orbis_khata.statement_qa_relay_v1(jsonb) from public,anon,authenticated;
