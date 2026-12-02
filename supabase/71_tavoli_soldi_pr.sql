-- ============================================================
-- 71 · TAVOLI: COME SI PAGA LO SEGNA IL PR
--
-- Luka, 2 dicembre 2026 (dopo il 70): *"c'è anche la possibilità che il
-- PR segni che ha già ritirato lui i soldi e quanti quando fa le
-- prevendite... quindi il pagamento lasciamolo segnare al PR, se paga in
-- cassa o come"*.
--
-- Il PR del tavolo ora può:
--   · scrivere quanti soldi del tavolo ha GIÀ PRESO LUI (anche a rate:
--     scrive il totale, il registro tiene la differenza);
--   · scegliere come si paga il resto in cassa (ognuno / paga tutto uno).
-- Il prezzo del tavolo resta di Luka e dei manager.
--
-- I SOLDI PRESI DAL PR SONO UN REGISTRO (come pr_settlements e
-- am_movimenti): tabella `tavoli_soldi`, si scrive in fondo e basta.
--   preso      +X  il PR ha incassato X dal tavolo (o −X se corregge)
--   consegnato −X  il PR li ha dati a Luka o a un manager
-- Quello che il PR ha ancora in mano = la somma delle sue righe.
-- Se li ritira un manager, finiscono anche in `am_movimenti` (raccolta):
-- restano a carico suo finché non li porta, e Luka li vede nella scheda
-- Manager come tutti gli altri ("me li ha portati").
--
-- Si rifanno: _tavolo_conti (conta anche i soldi presi dal PR),
-- tavoli_lista (colonne nuove: cambia forma, si butta e si rifà),
-- tavolo_annulla (non si annulla un tavolo con soldi in mano a un PR).
--
-- Va incollato DOPO il 70. Si può rieseguire.
-- ============================================================


-- ------------------------------------------------------------
-- 1 · Il registro dei soldi dei tavoli presi dai PR
-- ------------------------------------------------------------
create table if not exists public.tavoli_soldi (
  id           bigserial primary key,
  tavolo_id    uuid not null references public.tavoli (id) on delete restrict,
  event_id     uuid not null,
  pr_id        uuid not null references public.profiles (id) on update cascade on delete restrict,
  tipo         text not null check (tipo in ('preso', 'consegnato')),
  importo      numeric(10,2) not null check (importo <> 0),
  ricevuto_da  text,           -- chi li ha presi dal PR (consegnato)
  created_by   text,
  created_at   timestamptz not null default now()
);

create index if not exists tavoli_soldi_tavolo_idx on public.tavoli_soldi (tavolo_id);
create index if not exists tavoli_soldi_pr_idx     on public.tavoli_soldi (pr_id, event_id);

alter table public.tavoli_soldi enable row level security;

-- Non si modifica e non si cancella. Unica eccezione: il cambio di
-- persona che arriva dalla cascata del rientro (link_email_account, 24/44).
create or replace function public._proteggi_tavoli_soldi()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'pr_id') = (to_jsonb(old) - 'pr_id') then
    return new;
  end if;
  raise exception 'Il registro dei soldi dei tavoli non si modifica né si cancella';
end;
$$;

drop trigger if exists tavoli_soldi_fisso on public.tavoli_soldi;
create trigger tavoli_soldi_fisso
  before update or delete on public.tavoli_soldi
  for each row execute function public._proteggi_tavoli_soldi();


-- ------------------------------------------------------------
-- 2 · I conti del tavolo (70) + i soldi presi dal PR
-- ------------------------------------------------------------
create or replace function public._tavolo_conti(p_tavolo uuid)
returns table (
  nomi    int,
  entrati int,
  pagato  numeric,
  resto   numeric,
  quota   numeric,
  atteso  numeric
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  t        record;
  v_nomi   int;
  v_usati  int;
  v_pagato numeric;
  v_atteso numeric;
  v_preso  numeric;
  v_resto  numeric;
begin
  select * into t from public.tavoli where id = p_tavolo;
  if not found then
    return;
  end if;

  select count(*) filter (where ps.stato <> 'annullata'),
         count(*) filter (where ps.stato = 'usata'),
         coalesce(sum(tp.quota) filter (where ps.stato = 'usata'), 0),
         coalesce(sum(tp.quota) filter (where ps.stato in ('attiva', 'in_attesa')), 0)
    into v_nomi, v_usati, v_pagato, v_atteso
    from public.tavoli_posti tp
    join public.presales ps on ps.id = tp.presale_id
   where tp.tavolo_id = t.id;

  -- 71: quello che i PR hanno già preso dal tavolo
  select coalesce(sum(s.importo), 0) into v_preso
    from public.tavoli_soldi s
   where s.tavolo_id = t.id and s.tipo = 'preso';

  v_resto := greatest(ceil(t.totale - t.gia_incassato - v_preso - v_pagato), 0);

  return query select
    v_nomi, v_usati, v_pagato, v_resto,
    case
      when v_resto = 0 then 0::numeric
      when t.in_cassa = 'uno' then v_resto
      else ceil(v_resto / greatest(t.posti - v_usati, 1))
    end,
    v_atteso;
end;
$$;

revoke execute on function public._tavolo_conti(uuid) from public, anon, authenticated;


-- ------------------------------------------------------------
-- 3 · L'elenco dei tavoli (70) con i soldi dei PR
-- Ora anche il PR vede il prezzo del tavolo e quanto è già stato preso:
-- deve sapere quanto farsi dare.
-- ------------------------------------------------------------
drop function if exists public.tavoli_lista(uuid);

create function public.tavoli_lista(p_event uuid)
returns table (
  id              uuid,
  numero          text,
  nome            text,
  posti           int,
  nomi            int,
  entrati         int,
  totale          numeric,
  gia_incassato   numeric,
  preso_pr        numeric,   -- presi dai PR (anche già consegnati)
  soldi_pr        jsonb,     -- [{pr_id, alias, preso, in_mano}] chi ha ancora soldi del tavolo
  in_cassa        text,
  quota           numeric,
  pagante_nome    text,
  pagante_entrato boolean,
  incassato_cassa numeric,
  atteso_cassa    numeric,
  scoperto        numeric,
  pr_id           uuid,
  pr_alias        text,
  pr_nome         text,
  note            text,
  creato_da       text,
  created_at      timestamptz,
  cambiato_da     text,
  cambiato_at     timestamptz
)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
declare
  v_gest boolean := public._tavolo_gestore();
begin
  if auth.uid() is null or not (v_gest or public.is_pr()) then
    raise exception 'Non autorizzato';
  end if;

  return query
    select t.id, t.numero, t.nome, t.posti,
           c.nomi, c.entrati,
           t.totale,
           t.gia_incassato,
           coalesce(sp.preso, 0),
           coalesce(sp.chi, '[]'::jsonb),
           t.in_cassa,
           c.quota,
           case when t.in_cassa = 'uno' then trim(pg.nome || ' ' || pg.cognome) end,
           case when t.in_cassa = 'uno' then pg.stato = 'usata' end,
           case when v_gest then c.pagato end,
           case when v_gest then c.atteso end,
           case when v_gest
                then greatest(t.totale - t.gia_incassato - coalesce(sp.preso, 0)
                              - c.pagato - c.atteso, 0) end,
           t.pr_id, pf.alias, pf.nome,
           t.note,
           case when v_gest then t.creato_da end,
           t.created_at,
           case when v_gest then t.cambiato_da end,
           t.cambiato_at
      from public.tavoli t
      cross join lateral public._tavolo_conti(t.id) c
      left join lateral (
        select sum(x.preso) as preso,
               jsonb_agg(jsonb_build_object(
                 'pr_id', x.pr_id, 'alias', x.alias,
                 'preso', x.preso, 'in_mano', x.in_mano)
                 order by x.alias)
                 filter (where x.in_mano <> 0 or x.preso <> 0) as chi
          from (
            select s.pr_id, p.alias,
                   sum(s.importo) filter (where s.tipo = 'preso') as preso,
                   sum(s.importo) as in_mano
              from public.tavoli_soldi s
              join public.profiles p on p.id = s.pr_id
             where s.tavolo_id = t.id
             group by s.pr_id, p.alias
          ) x
      ) sp on true
      left join public.profiles pf on pf.id = t.pr_id
      left join public.presales pg on pg.id = t.pagante and pg.stato <> 'annullata'
     where t.event_id = p_event
       and t.annullato_at is null
       and (v_gest or t.pr_id = auth.uid())
     order by
       case when t.numero ~ '^[0-9]+$' then lpad(t.numero, 6, '0') else t.numero end,
       t.created_at;
end;
$$;

revoke execute on function public.tavoli_lista(uuid) from public, anon;
grant execute on function public.tavoli_lista(uuid) to authenticated;


-- ------------------------------------------------------------
-- 4 · Il PR segna come si paga il suo tavolo
-- p_preso = quanti soldi del tavolo ha preso LUI in tutto (non la
-- differenza): il registro scrive da solo quanto è cambiato.
-- ------------------------------------------------------------
create or replace function public.pr_tavolo_pagamento(
  p_tavolo   uuid,
  p_in_cassa text,
  p_preso    numeric
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  t           record;
  v_me        uuid := auth.uid();
  v_preso     numeric;
  v_consegnati numeric;
  v_cambiato  boolean := false;
begin
  select * into t from public.tavoli where id = p_tavolo for update;
  if not found then
    raise exception 'Tavolo non trovato';
  end if;

  if v_me is null or t.pr_id is distinct from v_me or not public.is_pr() then
    raise exception 'Non autorizzato';
  end if;

  if t.annullato_at is not null then
    return 'annullato';
  end if;
  if p_in_cassa is null or p_in_cassa not in ('ognuno', 'uno') then
    return 'dati_mancanti';
  end if;
  if p_preso is null or p_preso < 0 or p_preso > 100000 then
    return 'soldi_sbagliati';
  end if;

  select coalesce(sum(s.importo) filter (where s.tipo = 'preso'), 0),
         coalesce(-sum(s.importo) filter (where s.tipo = 'consegnato'), 0)
    into v_preso, v_consegnati
    from public.tavoli_soldi s
   where s.tavolo_id = t.id and s.pr_id = v_me;

  -- Non può scendere sotto quello che ha già consegnato.
  if p_preso < v_consegnati then
    return 'sotto_consegnato';
  end if;

  if p_preso <> v_preso then
    insert into public.tavoli_soldi (tavolo_id, event_id, pr_id, tipo, importo, created_by)
    values (t.id, t.event_id, v_me, 'preso', p_preso - v_preso, auth.jwt() ->> 'email');
    v_cambiato := true;
  end if;

  if p_in_cassa <> t.in_cassa then
    update public.tavoli
       set in_cassa = p_in_cassa, cambiato_da = auth.jwt() ->> 'email', cambiato_at = now()
     where id = t.id;
    v_cambiato := true;
  end if;

  if v_cambiato then
    perform public._tavolo_scrivi(t.id, 'pagamento', jsonb_build_object(
      'preso_prima', v_preso, 'preso', p_preso,
      'in_cassa_prima', t.in_cassa, 'in_cassa', p_in_cassa));
    perform public._tavolo_ricalcola(t.id);
  end if;

  return 'ok';
end;
$$;

revoke execute on function public.pr_tavolo_pagamento(uuid, text, numeric) from public, anon;
grant execute on function public.pr_tavolo_pagamento(uuid, text, numeric) to authenticated;


-- ------------------------------------------------------------
-- 5 · Luka o un manager ricevono dal PR i soldi del tavolo
-- Se è un manager, i soldi restano a carico suo in am_movimenti finché
-- non li porta a Luka (come per le prevendite).
-- ------------------------------------------------------------
create or replace function public.tavolo_soldi_ricevuti(
  p_tavolo  uuid,
  p_pr      uuid,
  p_importo numeric
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  t         record;
  v_admin   boolean := public.is_admin();
  v_in_mano numeric;
  v_chi     text := coalesce(auth.jwt() ->> 'email', 'sql');
begin
  if not public._tavolo_gestore() then
    raise exception 'Non autorizzato';
  end if;

  select * into t from public.tavoli where id = p_tavolo for update;
  if not found then
    return 'non_trovato';
  end if;

  -- Un manager non ritira da se stesso (regola del 34).
  if not v_admin and p_pr = auth.uid() then
    return 'da_te';
  end if;

  if p_importo is null or p_importo <= 0 then
    return 'soldi_sbagliati';
  end if;

  select coalesce(sum(s.importo), 0) into v_in_mano
    from public.tavoli_soldi s
   where s.tavolo_id = t.id and s.pr_id = p_pr;

  if p_importo > v_in_mano then
    return 'troppo';
  end if;

  insert into public.tavoli_soldi (tavolo_id, event_id, pr_id, tipo, importo, ricevuto_da, created_by)
  values (t.id, t.event_id, p_pr, 'consegnato', -p_importo, v_chi, v_chi);

  if not v_admin then
    insert into public.am_movimenti (event_id, am_id, da_pr, importo, tipo, nota, created_by)
    values (t.event_id, auth.uid(), p_pr, p_importo, 'raccolta',
            'tavolo ' || t.numero || ' · ' || t.nome, v_chi);
  end if;

  perform public._tavolo_scrivi(t.id, 'ricevuti', jsonb_build_object(
    'pr', p_pr, 'importo', p_importo, 'manager', not v_admin));
  return 'ok';
end;
$$;

revoke execute on function public.tavolo_soldi_ricevuti(uuid, uuid, numeric) from public, anon;
grant execute on function public.tavolo_soldi_ricevuti(uuid, uuid, numeric) to authenticated;


-- ------------------------------------------------------------
-- 6 · Annullare il tavolo (70): non se un PR ha ancora soldi in mano
-- Uguale al 70, più il controllo dei soldi.
-- ------------------------------------------------------------
create or replace function public.tavolo_annulla(p_tavolo uuid, p_motivo text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  t     record;
  v_chi text := coalesce(auth.jwt() ->> 'email', 'sql');
begin
  if not public.is_admin() then
    raise exception 'Non autorizzato';
  end if;

  select * into t from public.tavoli where id = p_tavolo for update;
  if not found then
    return 'non_trovato';
  end if;
  if t.annullato_at is not null then
    return 'ok';
  end if;

  if exists (select 1 from public.tavoli_posti tp
               join public.presales ps on ps.id = tp.presale_id
              where tp.tavolo_id = t.id and ps.stato = 'usata') then
    return 'gia_entrati';
  end if;

  -- 71: soldi del tavolo ancora in mano a un PR → prima si sistemano.
  if exists (select 1 from public.tavoli_soldi s
              where s.tavolo_id = t.id
              group by s.pr_id
             having sum(s.importo) <> 0) then
    return 'soldi_pr';
  end if;

  update public.presales ps
     set stato = 'annullata', annullata_at = now(), annullata_da = v_chi,
         annulla_motivo = 'tavolo ' || t.numero || ' annullato'
                          || coalesce(': ' || nullif(trim(p_motivo), ''), '')
    from public.tavoli_posti tp
   where tp.presale_id = ps.id and tp.tavolo_id = t.id
     and ps.stato in ('attiva', 'in_attesa');

  update public.tavoli set annullato_at = now(), annullato_da = v_chi where id = t.id;

  perform public._tavolo_scrivi(t.id, 'annulla', jsonb_build_object('motivo', nullif(trim(p_motivo), '')));
  return 'ok';
end;
$$;

revoke execute on function public.tavolo_annulla(uuid, text) from public, anon;
grant execute on function public.tavolo_annulla(uuid, text) to authenticated;


-- ============================================================
-- Controllo: deve uscire una riga, "tavoli_soldi". Le funzioni qui
-- non si chiamano (il SQL Editor non è un utente del sito).
-- ============================================================
select c.relname as "tabella nuova"
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'tavoli_soldi';
