-- ============================================================
-- 70 · I TAVOLI CON I BIGLIETTI
--
-- Luka, 2 dicembre 2026: *"vorrei avere la possibilità per i pr anche di
-- fare i tavoli con biglietti diversi ma sempre biglietti da scannerizzare
-- all'ingresso... così possono entrare insieme o ognuno per i fatti suoi.
-- Solo io o i miei collaboratori possono aprire e segnare un tavolo dal
-- pannello: nome, numero, persone e soldi (occhio che poi magari si
-- aggiunge qualcuno all'ultimo). Una volta fatto lo assegno a un PR, che
-- aggiunge i nomi e invia le prevendite speciali tavolo."*
--
-- Decisioni sue (2 dic):
--   · aprono e cambiano i tavoli: Luka e gli ACCOUNT MANAGER;
--   · i soldi: si possono già incassare (caparra o tutto) e/o lasciare
--     che si incassino IN CASSA: scansionando il QR esce cosa deve pagare
--     ognuno, oppure UNO paga tutti i biglietti;
--   · tavolo pieno → il PR non aggiunge: i posti li alzano Luka o i manager;
--   · i biglietti del tavolo CONTANO per le stelle del PR e per il suo
--     ingresso omaggio, come le prevendite.
--
-- COME È FATTO
-- Ogni persona del tavolo ha un biglietto vero in `presales` (stesso QR,
-- stessa porta, stessa lista offline, stessa pagina /biglietto), come
-- l'omaggio (36) e la prenotazione (50): intestato alla direzione
-- (`pr_id` null), già valido, **prezzo zero**. Così non mangia il
-- blocchetto del PR e non gli mette addosso nessun debito. Il legame col
-- tavolo sta nella tabella nuova `tavoli_posti`: `presales` non cambia.
--
-- Quello che si paga in cassa viaggia nel nome della fascia, come la
-- prenotazione del 50 — la porta lo legge anche senza campo e le sue
-- funzioni di lettura non si toccano:
--
--     TAVOLO 7                                   (niente da pagare)
--     TAVOLO 7 · 20 € IN CASSA                   (ognuno la sua parte)
--     TAVOLO 7 · 200 € IN CASSA · TUTTO IL TAVOLO  (chi paga per tutti)
--     TAVOLO 7 · PAGA GIULIA ROSSI               (gli altri, se paga uno)
--
-- Il sito le riconosce con `tavoloDaEtichetta` in lib/biglietto-cliente.ts:
-- se cambi le scritte qui, vanno cambiate anche lì.
--
-- Si riscrivono (copiate e cambiate SOLO dove si contano le vendite del
-- PR, per aggiungere i biglietti dei suoi tavoli):
--   pr_punti, admin_pr_punti (38) · pr_ingresso, admin_pr_ingressi (40) ·
--   porta_checkin (ultima definizione: 42).
--
-- Si può rieseguire (dopo il 71: rieseguire anche il 71).
-- ============================================================


-- ------------------------------------------------------------
-- 1 · Le tabelle
-- ------------------------------------------------------------
create table if not exists public.tavoli (
  id             uuid primary key default gen_random_uuid(),
  event_id       uuid not null references public.events (id) on delete cascade,
  numero         text not null,
  nome           text not null,                 -- a nome di chi
  posti          int  not null check (posti between 1 and 200),
  totale         numeric(10,2) not null default 0 check (totale >= 0),
  gia_incassato  numeric(10,2) not null default 0 check (gia_incassato >= 0),
  in_cassa       text not null default 'ognuno' check (in_cassa in ('ognuno', 'uno')),
  pagante        uuid,                          -- presales.id di chi paga per tutti
  pr_id          uuid references public.profiles (id) on update cascade on delete set null,
  note           text,
  creato_da      text,
  created_at     timestamptz not null default now(),
  cambiato_da    text,
  cambiato_at    timestamptz,
  annullato_at   timestamptz,
  annullato_da   text
);

-- Lo stesso numero non può esserci due volte nella stessa serata (fra i vivi).
create unique index if not exists tavoli_numero_vivo
  on public.tavoli (event_id, lower(numero)) where annullato_at is null;
create index if not exists tavoli_event_idx on public.tavoli (event_id);
create index if not exists tavoli_pr_idx    on public.tavoli (pr_id);

alter table public.tavoli enable row level security;
-- Nessuna policy: si passa solo dalle funzioni qui sotto.


create table if not exists public.tavoli_posti (
  presale_id  uuid primary key references public.presales (id) on delete cascade,
  tavolo_id   uuid not null references public.tavoli (id) on delete cascade,
  quota       numeric(10,2) not null default 0   -- quanto paga in cassa questa persona
);

create index if not exists tavoli_posti_tavolo_idx on public.tavoli_posti (tavolo_id);

alter table public.tavoli_posti enable row level security;


-- Chi ha fatto cosa, e con quali numeri: non si riscrive, si aggiunge in fondo.
create table if not exists public.tavoli_registro (
  id         bigserial primary key,
  tavolo_id  uuid not null,
  event_id   uuid,
  chi        text,
  cosa       text not null,
  dati       jsonb,
  created_at timestamptz not null default now()
);

create index if not exists tavoli_registro_tavolo_idx on public.tavoli_registro (tavolo_id, created_at);

alter table public.tavoli_registro enable row level security;

create or replace function public._proteggi_tavoli_registro()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Il registro dei tavoli non si modifica né si cancella';
end;
$$;

drop trigger if exists tavoli_registro_fisso on public.tavoli_registro;
create trigger tavoli_registro_fisso
  before update or delete on public.tavoli_registro
  for each row execute function public._proteggi_tavoli_registro();


-- ------------------------------------------------------------
-- 2 · Interne
-- ------------------------------------------------------------

-- Chi apre e cambia i tavoli: Luka e i manager.
create or replace function public._tavolo_gestore()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_admin() or public.is_account_manager();
$$;

revoke execute on function public._tavolo_gestore() from public, anon, authenticated;


create or replace function public._tavolo_scrivi(p_tavolo uuid, p_cosa text, p_dati jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.tavoli_registro (tavolo_id, event_id, chi, cosa, dati)
  select p_tavolo, t.event_id, coalesce(auth.jwt() ->> 'email', 'sql'), p_cosa, p_dati
    from public.tavoli t where t.id = p_tavolo;
$$;

revoke execute on function public._tavolo_scrivi(uuid, text, jsonb) from public, anon, authenticated;


-- I conti del tavolo, rifatti ogni volta dalle righe.
--   pagato  = le quote di chi è già entrato (le ha pagate in cassa)
--   resto   = quanto manca ancora da prendere in cassa (euro tondi, per eccesso)
--   quota   = 'ognuno': quanto paga ognuno di quelli non ancora entrati
--             'uno'   : quanto paga chi paga per tutti
--   atteso  = le quote di chi ha il nome e non è ancora entrato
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

  v_resto := greatest(ceil(t.totale - t.gia_incassato - v_pagato), 0);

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


-- Rimette a posto quote e scritte dei biglietti NON ancora entrati.
-- Quelli entrati restano come sono: hanno già pagato quello che c'era scritto.
create or replace function public._tavolo_ricalcola(p_tavolo uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t          record;
  c          record;
  v_pag      uuid;
  v_pag_st   text;
  v_pag_nome text;
  v_num      text;
begin
  select * into t from public.tavoli where id = p_tavolo;
  if not found or t.annullato_at is not null then
    return;
  end if;

  v_num := t.numero;

  -- Chi paga per tutti: deve essere uno del tavolo, non annullato.
  -- Se manca (o è stato tolto) lo diventa il primo messo in lista.
  if t.in_cassa = 'uno' then
    select ps.id, ps.stato, upper(ps.nome || ' ' || ps.cognome)
      into v_pag, v_pag_st, v_pag_nome
      from public.presales ps
      join public.tavoli_posti tp on tp.presale_id = ps.id
     where tp.tavolo_id = t.id and ps.id = t.pagante and ps.stato <> 'annullata';

    if v_pag is null then
      select ps.id, ps.stato, upper(ps.nome || ' ' || ps.cognome)
        into v_pag, v_pag_st, v_pag_nome
        from public.presales ps
        join public.tavoli_posti tp on tp.presale_id = ps.id
       where tp.tavolo_id = t.id and ps.stato <> 'annullata'
       order by (ps.stato = 'usata') desc, ps.created_at, ps.id
       limit 1;

      update public.tavoli set pagante = v_pag where id = t.id;
    end if;
  end if;

  select * into c from public._tavolo_conti(t.id);

  if t.in_cassa = 'ognuno' or v_pag is null then
    update public.tavoli_posti tp
       set quota = c.quota
      from public.presales ps
     where ps.id = tp.presale_id and tp.tavolo_id = t.id
       and ps.stato in ('attiva', 'in_attesa');

    update public.presales ps
       set tier_label = case when c.quota > 0
                             then format('TAVOLO %s · %s € IN CASSA', v_num, c.quota::int)
                             else format('TAVOLO %s', v_num) end
      from public.tavoli_posti tp
     where ps.id = tp.presale_id and tp.tavolo_id = t.id
       and ps.stato in ('attiva', 'in_attesa');
    return;
  end if;

  -- 'uno': se chi paga è già entrato ha già pagato; quello che mancasse
  -- ancora (tavolo cambiato dopo) lo mostra il pannello, non la porta.
  update public.tavoli_posti tp
     set quota = case when ps.id = v_pag and v_pag_st <> 'usata' then c.quota else 0 end
    from public.presales ps
   where ps.id = tp.presale_id and tp.tavolo_id = t.id
     and ps.stato in ('attiva', 'in_attesa');

  update public.presales ps
     set tier_label = case
           when v_pag_st = 'usata' or c.quota = 0 then format('TAVOLO %s', v_num)
           when ps.id = v_pag then format('TAVOLO %s · %s € IN CASSA · TUTTO IL TAVOLO', v_num, c.quota::int)
           else format('TAVOLO %s · PAGA %s', v_num, v_pag_nome)
         end
    from public.tavoli_posti tp
   where ps.id = tp.presale_id and tp.tavolo_id = t.id
     and ps.stato in ('attiva', 'in_attesa');
end;
$$;

revoke execute on function public._tavolo_ricalcola(uuid) from public, anon, authenticated;


-- Quante ne ha fatte il PR per il suo ingresso: le sue prevendite più
-- le persone dei tavoli che gli sono assegnati (decisione di Luka, 2 dic).
create or replace function public._pr_vendute_ingresso(p_event uuid, p_pr uuid)
returns int
language sql
security definer
set search_path = public
stable
as $$
  select (
    select count(*)::int from public.presales ps
     where ps.event_id = p_event and ps.pr_id = p_pr
       and ps.stato <> 'annullata'
  ) + (
    select count(*)::int
      from public.tavoli t
      join public.tavoli_posti tp on tp.tavolo_id = t.id
      join public.presales ps on ps.id = tp.presale_id
     where t.event_id = p_event and t.pr_id = p_pr and t.annullato_at is null
       and ps.stato <> 'annullata'
  );
$$;

revoke execute on function public._pr_vendute_ingresso(uuid, uuid) from public, anon, authenticated;


-- ------------------------------------------------------------
-- 3 · La serata e chi guarda
-- ------------------------------------------------------------
create or replace function public.tavoli_info(p_event uuid)
returns table (
  nome       text,
  starts_at  timestamptz,
  locale     text,
  delega_url text,
  gestore    boolean,
  admin      boolean
)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not (public._tavolo_gestore() or public.is_pr()) then
    raise exception 'Non autorizzato';
  end if;

  return query
    select e.name, e.starts_at, v.name, e.delega_url,
           public._tavolo_gestore(), public.is_admin()
      from public.events e
      left join public.venues v on v.id = e.venue_id
     where e.id = p_event;
end;
$$;

revoke execute on function public.tavoli_info(uuid) from public, anon;
grant execute on function public.tavoli_info(uuid) to authenticated;


-- ------------------------------------------------------------
-- 4 · L'elenco dei tavoli di una serata
-- Luka e i manager: tutti, coi soldi. Il PR: solo i suoi, e dei soldi
-- solo quello che deve sapere (cosa si paga in cassa).
-- ------------------------------------------------------------
-- (Dal 71 questa funzione ha più colonne: se riesegui il 70, riesegui
-- anche il 71 subito dopo.)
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
           case when v_gest then t.totale end,
           case when v_gest then t.gia_incassato end,
           t.in_cassa,
           c.quota,
           case when t.in_cassa = 'uno' then trim(pg.nome || ' ' || pg.cognome) end,
           case when t.in_cassa = 'uno' then pg.stato = 'usata' end,
           case when v_gest then c.pagato end,
           case when v_gest then c.atteso end,
           case when v_gest
                then greatest(t.totale - t.gia_incassato - c.pagato - c.atteso, 0) end,
           t.pr_id, pf.alias, pf.nome,
           t.note,
           case when v_gest then t.creato_da end,
           t.created_at,
           case when v_gest then t.cambiato_da end,
           t.cambiato_at
      from public.tavoli t
      cross join lateral public._tavolo_conti(t.id) c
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


-- I tavoli del PR in tutte le serate non ancora passate: per /pr.
create or replace function public.pr_miei_tavoli()
returns table (
  tavolo_id  uuid,
  event_id   uuid,
  evento     text,
  starts_at  timestamptz,
  numero     text,
  nome       text,
  posti      int,
  nomi       int
)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not public.is_pr() then
    raise exception 'Non autorizzato';
  end if;

  return query
    select t.id, e.id, e.name, e.starts_at, t.numero, t.nome, t.posti,
           (select count(*)::int from public.tavoli_posti tp
              join public.presales ps on ps.id = tp.presale_id
             where tp.tavolo_id = t.id and ps.stato <> 'annullata')
      from public.tavoli t
      join public.events e on e.id = t.event_id
     where t.pr_id = auth.uid()
       and t.annullato_at is null
       and e.starts_at > now() - interval '12 hours'
     order by e.starts_at, t.numero;
end;
$$;

revoke execute on function public.pr_miei_tavoli() from public, anon;
grant execute on function public.pr_miei_tavoli() to authenticated;


-- ------------------------------------------------------------
-- 5 · I nomi di un tavolo
-- ------------------------------------------------------------
create or replace function public.tavolo_nomi(p_tavolo uuid)
returns table (
  id           uuid,
  nome         text,
  cognome      text,
  anno_nascita int,
  telefono     text,
  token        text,
  stato        text,
  tier_label   text,
  quota        numeric,
  pagante      boolean,
  minorenne    boolean,
  under16      boolean,
  created_at   timestamptz,
  usata_at     timestamptz
)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
declare
  t record;
begin
  select tv.*, e.starts_at as quando into t
    from public.tavoli tv
    join public.events e on e.id = tv.event_id
   where tv.id = p_tavolo;

  if not found then
    raise exception 'Tavolo non trovato';
  end if;

  if auth.uid() is null
     or not (public._tavolo_gestore() or (t.pr_id = auth.uid() and public.is_pr())) then
    raise exception 'Non autorizzato';
  end if;

  return query
    select ps.id, ps.nome, ps.cognome, ps.anno_nascita, ps.telefono, ps.token,
           ps.stato, ps.tier_label, tp.quota,
           (t.in_cassa = 'uno' and ps.id = t.pagante),
           (extract(year from now())::int - ps.anno_nascita) < 18,
           public.forse_under16(ps.anno_nascita, t.quando),
           ps.created_at, ps.usata_at
      from public.tavoli_posti tp
      join public.presales ps on ps.id = tp.presale_id
     where tp.tavolo_id = p_tavolo
       and ps.stato <> 'annullata'
     order by ps.created_at, ps.id;
end;
$$;

revoke execute on function public.tavolo_nomi(uuid) from public, anon;
grant execute on function public.tavolo_nomi(uuid) to authenticated;


-- ------------------------------------------------------------
-- 6 · Aprire o cambiare un tavolo (Luka e i manager)
-- p_id null = tavolo nuovo sulla serata p_event.
-- ------------------------------------------------------------
create or replace function public.tavolo_salva(
  p_event     uuid,
  p_id        uuid,
  p_numero    text,
  p_nome      text,
  p_posti     int,
  p_totale    numeric,
  p_gia       numeric,
  p_in_cassa  text,
  p_pr        uuid default null,
  p_note      text default null
)
returns table (esito text, id uuid)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_num   text := upper(regexp_replace(trim(replace(coalesce(p_numero, ''), '·', ' ')), '\s+', ' ', 'g'));
  v_nome  text := regexp_replace(trim(coalesce(p_nome, '')), '\s+', ' ', 'g');
  v_note  text := nullif(trim(coalesce(p_note, '')), '');
  v_chi   text := coalesce(auth.jwt() ->> 'email', 'sql');
  v_id    uuid;
  v_prima record;
  v_nomi  int;
begin
  if not public._tavolo_gestore() then
    raise exception 'Non autorizzato';
  end if;

  if v_num = '' or v_nome = '' or p_in_cassa is null or p_in_cassa not in ('ognuno', 'uno') then
    return query select 'dati_mancanti'::text, null::uuid;
    return;
  end if;
  if length(v_num) > 10 then
    return query select 'numero_lungo'::text, null::uuid;
    return;
  end if;
  if p_posti is null or p_posti < 1 or p_posti > 200 then
    return query select 'posti_sbagliati'::text, null::uuid;
    return;
  end if;
  if p_totale is null or p_totale < 0 or p_totale > 100000
     or p_gia is null or p_gia < 0 or p_gia > 100000 then
    return query select 'soldi_sbagliati'::text, null::uuid;
    return;
  end if;
  if p_pr is not null and not exists (
       select 1 from public.profiles pf
        where pf.id = p_pr and pf.role = 'crew' and pf.deleted_at is null) then
    return query select 'pr_sconosciuto'::text, null::uuid;
    return;
  end if;

  if p_id is null then
    if not exists (select 1 from public.events e where e.id = p_event) then
      return query select 'serata_sconosciuta'::text, null::uuid;
      return;
    end if;
    if exists (select 1 from public.tavoli t
                where t.event_id = p_event and lower(t.numero) = lower(v_num)
                  and t.annullato_at is null) then
      return query select 'numero_preso'::text, null::uuid;
      return;
    end if;

    insert into public.tavoli
      (event_id, numero, nome, posti, totale, gia_incassato, in_cassa, pr_id, note, creato_da)
    values
      (p_event, v_num, v_nome, p_posti, p_totale, p_gia, p_in_cassa, p_pr, v_note, v_chi)
    returning tavoli.id into v_id;

    perform public._tavolo_scrivi(v_id, 'apre', jsonb_build_object(
      'numero', v_num, 'nome', v_nome, 'posti', p_posti, 'totale', p_totale,
      'gia_incassato', p_gia, 'in_cassa', p_in_cassa, 'pr', p_pr, 'note', v_note));

    return query select 'ok'::text, v_id;
    return;
  end if;

  select * into v_prima from public.tavoli t where t.id = p_id for update;
  if not found then
    return query select 'sconosciuto'::text, null::uuid;
    return;
  end if;
  if v_prima.annullato_at is not null then
    return query select 'annullato'::text, p_id;
    return;
  end if;
  if exists (select 1 from public.tavoli t
              where t.event_id = v_prima.event_id and lower(t.numero) = lower(v_num)
                and t.annullato_at is null and t.id <> p_id) then
    return query select 'numero_preso'::text, p_id;
    return;
  end if;

  select count(*)::int into v_nomi
    from public.tavoli_posti tp
    join public.presales ps on ps.id = tp.presale_id
   where tp.tavolo_id = p_id and ps.stato <> 'annullata';
  if p_posti < v_nomi then
    return query select 'posti_pochi'::text, p_id;
    return;
  end if;

  update public.tavoli t
     set numero = v_num, nome = v_nome, posti = p_posti, totale = p_totale,
         gia_incassato = p_gia, in_cassa = p_in_cassa, pr_id = p_pr, note = v_note,
         cambiato_da = v_chi, cambiato_at = now()
   where t.id = p_id;

  perform public._tavolo_scrivi(p_id, 'cambia', jsonb_build_object(
    'prima', jsonb_build_object(
      'numero', v_prima.numero, 'nome', v_prima.nome, 'posti', v_prima.posti,
      'totale', v_prima.totale, 'gia_incassato', v_prima.gia_incassato,
      'in_cassa', v_prima.in_cassa, 'pr', v_prima.pr_id, 'note', v_prima.note),
    'dopo', jsonb_build_object(
      'numero', v_num, 'nome', v_nome, 'posti', p_posti, 'totale', p_totale,
      'gia_incassato', p_gia, 'in_cassa', p_in_cassa, 'pr', p_pr, 'note', v_note)));

  perform public._tavolo_ricalcola(p_id);

  return query select 'ok'::text, p_id;
end;
$$;

revoke execute on function public.tavolo_salva(uuid, uuid, text, text, int, numeric, numeric, text, uuid, text) from public, anon;
grant execute on function public.tavolo_salva(uuid, uuid, text, text, int, numeric, numeric, text, uuid, text) to authenticated;


-- ------------------------------------------------------------
-- 7 · Mettere un nome nel tavolo (il PR del tavolo, Luka, i manager)
-- ------------------------------------------------------------
create or replace function public.tavolo_aggiungi(
  p_tavolo   uuid,
  p_nome     text,
  p_cognome  text,
  p_anno     int,
  p_telefono text default null,
  p_forza    boolean default false
)
returns table (esito text, token text, tier_label text, minorenne boolean, under16 boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  t        record;
  v_gest   boolean := public._tavolo_gestore();
  v_nome   text := regexp_replace(trim(coalesce(p_nome, '')), '\s+', ' ', 'g');
  v_cogn   text := regexp_replace(trim(coalesce(p_cognome, '')), '\s+', ' ', 'g');
  v_nomi   int;
  v_token  text;
  v_id     uuid;
  v_label  text;
begin
  -- Il tavolo si blocca finché si scrive: due nomi insieme non sforano i posti.
  select tv.*, e.starts_at as quando into t
    from public.tavoli tv
    join public.events e on e.id = tv.event_id
   where tv.id = p_tavolo
   for update of tv;

  if not found then
    raise exception 'Tavolo non trovato';
  end if;

  if auth.uid() is null
     or not (v_gest or (t.pr_id = auth.uid() and public.is_pr())) then
    raise exception 'Non autorizzato';
  end if;

  if t.annullato_at is not null then
    return query select 'annullato'::text, null::text, null::text, null::boolean, null::boolean;
    return;
  end if;

  if v_nome = '' or v_cogn = '' then
    return query select 'dati_mancanti'::text, null::text, null::text, null::boolean, null::boolean;
    return;
  end if;

  if p_anno is null or p_anno < 1900 or p_anno > 2100 then
    return query select 'anno_sbagliato'::text, null::text, null::text, null::boolean, null::boolean;
    return;
  end if;

  select count(*)::int into v_nomi
    from public.tavoli_posti tp
    join public.presales ps on ps.id = tp.presale_id
   where tp.tavolo_id = t.id and ps.stato <> 'annullata';

  if v_nomi >= t.posti then
    return query select 'pieno'::text, null::text, null::text, null::boolean, null::boolean;
    return;
  end if;

  -- Stessa persona, stessa serata: si ferma. Insiste solo chi gestisce i tavoli.
  if not (p_forza and v_gest) then
    if exists (
      select 1 from public.presales ps
      where ps.event_id = t.event_id
        and ps.stato <> 'annullata'
        and lower(regexp_replace(ps.nome, '\s+', ' ', 'g')) = lower(v_nome)
        and lower(regexp_replace(ps.cognome, '\s+', ' ', 'g')) = lower(v_cogn)
    ) then
      return query select 'gia_presente'::text, null::text, null::text, null::boolean, null::boolean;
      return;
    end if;
  end if;

  v_token := substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 20);

  insert into public.presales
    (event_id, pr_id, da_admin, nome, cognome, anno_nascita, telefono,
     tier_id, tier_label, prezzo, token, stato, attivata_at, attivata_da)
  values
    (t.event_id, null, true,
     v_nome, v_cogn, p_anno, nullif(trim(coalesce(p_telefono, '')), ''),
     null, format('TAVOLO %s', t.numero), 0,
     v_token, 'attiva', now(), 'tavolo ' || t.numero)
  returning presales.id into v_id;

  insert into public.tavoli_posti (presale_id, tavolo_id, quota) values (v_id, t.id, 0);

  perform public._tavolo_scrivi(t.id, 'nome', jsonb_build_object(
    'presale', v_id, 'nome', v_nome, 'cognome', v_cogn));

  perform public._tavolo_ricalcola(t.id);

  select ps.tier_label into v_label from public.presales ps where ps.id = v_id;

  return query select 'ok'::text, v_token, v_label,
                      ((extract(year from now())::int - p_anno) < 18),
                      public.forse_under16(p_anno, t.quando);
end;
$$;

revoke execute on function public.tavolo_aggiungi(uuid, text, text, int, text, boolean) from public, anon;
grant execute on function public.tavolo_aggiungi(uuid, text, text, int, text, boolean) to authenticated;


-- ------------------------------------------------------------
-- 8 · Chi paga per tutti (il PR del tavolo, Luka, i manager)
-- ------------------------------------------------------------
create or replace function public.tavolo_pagante(p_presale uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  t   record;
  v_b record;
begin
  select tv.* into t
    from public.tavoli tv
    join public.tavoli_posti tp on tp.tavolo_id = tv.id
   where tp.presale_id = p_presale
   for update of tv;

  if not found then
    raise exception 'Tavolo non trovato';
  end if;

  if auth.uid() is null
     or not (public._tavolo_gestore() or (t.pr_id = auth.uid() and public.is_pr())) then
    raise exception 'Non autorizzato';
  end if;

  if t.annullato_at is not null then
    return 'annullato';
  end if;
  if t.in_cassa <> 'uno' then
    return 'non_paga_uno';
  end if;

  select ps.stato into v_b from public.presales ps where ps.id = p_presale;
  if v_b.stato <> 'attiva' then
    return 'non_valido';   -- annullato o già entrato
  end if;

  -- Chi pagava è già entrato: ha già pagato, non si cambia.
  if exists (select 1 from public.presales ps where ps.id = t.pagante and ps.stato = 'usata') then
    return 'gia_pagato';
  end if;

  update public.tavoli set pagante = p_presale where id = t.id;
  perform public._tavolo_scrivi(t.id, 'pagante', jsonb_build_object('presale', p_presale));
  perform public._tavolo_ricalcola(t.id);
  return 'ok';
end;
$$;

revoke execute on function public.tavolo_pagante(uuid) from public, anon;
grant execute on function public.tavolo_pagante(uuid) to authenticated;


-- ------------------------------------------------------------
-- 9 · Togliere un nome (Luka e i manager; il PR lo chiede a loro)
-- ------------------------------------------------------------
create or replace function public.tavolo_togli(p_presale uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  t   record;
  v_b record;
begin
  if not public._tavolo_gestore() then
    raise exception 'Non autorizzato';
  end if;

  select tv.* into t
    from public.tavoli tv
    join public.tavoli_posti tp on tp.tavolo_id = tv.id
   where tp.presale_id = p_presale
   for update of tv;

  if not found then
    return 'non_trovato';
  end if;

  select ps.stato, ps.nome, ps.cognome into v_b from public.presales ps where ps.id = p_presale;
  if v_b.stato = 'usata' then
    return 'gia_entrato';
  end if;
  if v_b.stato = 'annullata' then
    return 'ok';
  end if;

  update public.presales
     set stato = 'annullata', annullata_at = now(),
         annullata_da = coalesce(auth.jwt() ->> 'email', 'sql'),
         annulla_motivo = 'tolto dal tavolo ' || t.numero
   where id = p_presale and stato in ('attiva', 'in_attesa');

  if t.pagante = p_presale then
    update public.tavoli set pagante = null where id = t.id;
  end if;

  perform public._tavolo_scrivi(t.id, 'toglie', jsonb_build_object(
    'presale', p_presale, 'nome', v_b.nome, 'cognome', v_b.cognome));
  perform public._tavolo_ricalcola(t.id);
  return 'ok';
end;
$$;

revoke execute on function public.tavolo_togli(uuid) from public, anon;
grant execute on function public.tavolo_togli(uuid) to authenticated;


-- ------------------------------------------------------------
-- 10 · Annullare il tavolo intero (solo Luka, e solo se nessuno è entrato)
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


-- La storia di un tavolo, per chi lo gestisce.
create or replace function public.tavolo_storia(p_tavolo uuid)
returns table (quando timestamptz, chi text, cosa text, dati jsonb)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not public._tavolo_gestore() then
    raise exception 'Non autorizzato';
  end if;

  return query
    select r.created_at, r.chi, r.cosa, r.dati
      from public.tavoli_registro r
     where r.tavolo_id = p_tavolo
     order by r.created_at desc, r.id desc;
end;
$$;

revoke execute on function public.tavolo_storia(uuid) from public, anon;
grant execute on function public.tavolo_storia(uuid) to authenticated;


-- ------------------------------------------------------------
-- 11 · Le stelle (38): contano anche le persone dei suoi tavoli
-- Uguali al 38, con in più i biglietti dei tavoli assegnati al PR.
-- ------------------------------------------------------------
create or replace function public.pr_punti()
returns table (
  alias       text,
  numero      int,
  vendite     int,    -- da sempre, tutte le serate
  per_serata  jsonb   -- { "<event_id>": vendite }
)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not public.is_pr() then
    raise exception 'Non autorizzato';
  end if;
  if not exists (select 1 from public.prevendite_config c where c.id = 1 and c.aperta)
     and not public.is_admin() then
    raise exception 'Prevendite non ancora aperte';
  end if;

  return query
    select p.alias, p.member_number,
           coalesce(s.tot, 0)::int,
           coalesce(s.per_serata, '{}'::jsonb)
    from public.profiles p
    left join lateral (
      select sum(x.n)::int as tot,
             jsonb_object_agg(x.event_id::text, x.n) as per_serata
      from (
        select y.event_id, count(*)::int as n
        from (
          select ps.event_id
          from public.presales ps
          where ps.pr_id = p.id
            and ps.stato <> 'annullata'
            and ps.prezzo > 0
          union all
          select t.event_id
          from public.tavoli t
          join public.tavoli_posti tp on tp.tavolo_id = t.id
          join public.presales ps on ps.id = tp.presale_id
          where t.pr_id = p.id
            and t.annullato_at is null
            and ps.stato <> 'annullata'
        ) y
        group by y.event_id
      ) x
    ) s on true
    where p.id = auth.uid();
end;
$$;

grant execute on function public.pr_punti() to authenticated;


create or replace function public.admin_pr_punti(p_event uuid default null)
returns table (
  pr_id           uuid,
  alias           text,
  nome            text,
  numero          int,
  vendite         int,  -- da sempre
  vendite_serata  int   -- solo p_event
)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then
    raise exception 'Non autorizzato';
  end if;

  return query
    select p.id, p.alias, p.nome, p.member_number,
           coalesce(s.tot, 0)::int,
           coalesce(s.serata, 0)::int
    from public.profiles p
    left join lateral (
      select count(*)::int as tot,
             (count(*) filter (where y.event_id = p_event))::int as serata
      from (
        select ps.event_id
        from public.presales ps
        where ps.pr_id = p.id
          and ps.stato <> 'annullata'
          and ps.prezzo > 0
        union all
        select t.event_id
        from public.tavoli t
        join public.tavoli_posti tp on tp.tavolo_id = t.id
        join public.presales ps on ps.id = tp.presale_id
        where t.pr_id = p.id
          and t.annullato_at is null
          and ps.stato <> 'annullata'
      ) y
    ) s on true
    where p.role = 'crew' and p.deleted_at is null
    order by coalesce(s.tot, 0) desc, p.alias;
end;
$$;

grant execute on function public.admin_pr_punti(uuid) to authenticated;


-- ------------------------------------------------------------
-- 12 · L'ingresso del PR (40): contano anche le persone dei suoi tavoli
-- Uguali al 40, cambia solo il conto (`_pr_vendute_ingresso`).
-- ------------------------------------------------------------
create or replace function public.pr_ingresso(p_event uuid)
returns table (
  token     text,
  attivo    boolean,
  vendute   int,
  soglia    int,
  mancano   int,
  forzato   boolean,
  usato_at  timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_me      uuid := auth.uid();
  v_soglia  int;
  v_vendute int;
  v_riga    record;
begin
  if not public.is_pr() then
    raise exception 'Non autorizzato';
  end if;

  v_soglia := public._ingresso_soglia(p_event);

  -- ⬇️ Prevendite fatte + persone dei suoi tavoli (70). Per legarlo ai
  -- soldi consegnati va cambiato dentro `_pr_vendute_ingresso`.
  v_vendute := public._pr_vendute_ingresso(p_event, v_me);

  insert into public.pr_ingressi (event_id, pr_id)
  values (p_event, v_me)
  on conflict (event_id, pr_id) do nothing;

  select i.* into v_riga
    from public.pr_ingressi i
   where i.event_id = p_event and i.pr_id = v_me;

  return query
    select v_riga.token,
           (v_vendute >= v_soglia or v_riga.forzato),
           v_vendute,
           v_soglia,
           greatest(v_soglia - v_vendute, 0),
           v_riga.forzato,
           v_riga.usato_at;
end;
$$;

revoke execute on function public.pr_ingresso(uuid) from public, anon;
grant execute on function public.pr_ingresso(uuid) to authenticated;


create or replace function public.admin_pr_ingressi(p_event uuid)
returns table (
  pr_id    uuid,
  alias    text,
  vendute  int,
  attivo   boolean,
  forzato  boolean,
  usato_at timestamptz
)
language plpgsql
security definer
set search_path = public
stable
as $$
#variable_conflict use_column
declare v_soglia int;
begin
  if not public.is_admin() then
    raise exception 'Non autorizzato';
  end if;

  v_soglia := public._ingresso_soglia(p_event);

  return query
    select pf.id,
           pf.alias,
           coalesce(v.n, 0)::int,
           (coalesce(v.n, 0) >= v_soglia or coalesce(i.forzato, false)),
           coalesce(i.forzato, false),
           i.usato_at
      from public.profiles pf
      left join lateral (
        select public._pr_vendute_ingresso(p_event, pf.id) as n
      ) v on true
      left join public.pr_ingressi i
        on i.event_id = p_event and i.pr_id = pf.id
     where pf.role = 'crew' and pf.deleted_at is null
     order by coalesce(v.n, 0) desc, pf.alias;
end;
$$;

revoke execute on function public.admin_pr_ingressi(uuid) from public, anon;
grant execute on function public.admin_pr_ingressi(uuid) to authenticated;


-- ------------------------------------------------------------
-- 13 · La porta (42), copiata senza toccare una virgola tranne il
--      conto del pass PR: ora passa da `_pr_vendute_ingresso`.
-- ------------------------------------------------------------
create or replace function public.porta_checkin(p_token text, p_event uuid default null)
returns table (
  esito       text,
  nome        text,
  cognome     text,
  tier_label  text,
  prezzo      numeric,
  minorenne   boolean,
  under16     boolean,
  pr_alias    text,
  evento      text,
  entrata_at  timestamptz,
  presale_id  uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_b      record;
  v_pr     text;
  v_ev     text;
  v_i      record;
  v_soglia int;
  v_vend   int;
begin
  if not (public.is_staff() or public.is_account_manager()) then
    raise exception 'Non autorizzato';
  end if;

  select s.*, e.name as nome_evento, e.starts_at as quando_evento,
           p.alias as alias_pr
    into v_b
    from public.presales s
    join public.events e on e.id = s.event_id
    left join public.profiles p on p.id = s.pr_id
   where s.token = p_token;

  if not found then
    -- Non è un biglietto: può essere il pass di un PR.
    select i.*, e.name as nome_evento, pf.alias as alias_pr
      into v_i
      from public.pr_ingressi i
      join public.events e on e.id = i.event_id
      join public.profiles pf on pf.id = i.pr_id
     where i.token = p_token;

    if not found then
      return query select 'sconosciuto'::text, null::text, null::text, null::text,
                          null::numeric, null::boolean, null::boolean,
                          null::text, null::text, null::timestamptz, null::uuid;
      return;
    end if;

    if p_event is not null and v_i.event_id <> p_event then
      return query select 'altra_serata'::text, v_i.alias_pr, null::text, 'PASS PR'::text,
                          null::numeric, null::boolean, null::boolean,
                          v_i.alias_pr, v_i.nome_evento, null::timestamptz, null::uuid;
      return;
    end if;

    if v_i.usato_at is not null then
      return query select 'gia_usato'::text, v_i.alias_pr, null::text, 'PASS PR'::text,
                          null::numeric, null::boolean, null::boolean,
                          v_i.alias_pr, v_i.nome_evento, v_i.usato_at, null::uuid;
      return;
    end if;

    v_soglia := public._ingresso_soglia(v_i.event_id);

    -- 70: prevendite fatte + persone dei suoi tavoli.
    v_vend := public._pr_vendute_ingresso(v_i.event_id, v_i.pr_id);

    if not (v_vend >= v_soglia or v_i.forzato) then
      return query select 'pr_non_attivo'::text, v_i.alias_pr, null::text,
                          format('%s su %s', v_vend, v_soglia)::text,
                          null::numeric, null::boolean, null::boolean,
                          v_i.alias_pr, v_i.nome_evento, null::timestamptz, null::uuid;
      return;
    end if;

    update public.pr_ingressi i
       set usato_at = now(), usato_da = (auth.jwt() ->> 'email')
     where i.event_id = v_i.event_id and i.pr_id = v_i.pr_id and i.usato_at is null;

    if not found then
      return query select 'gia_usato'::text, v_i.alias_pr, null::text, 'PASS PR'::text,
                          null::numeric, null::boolean, null::boolean,
                          v_i.alias_pr, v_i.nome_evento, now(), null::uuid;
      return;
    end if;

    return query select 'pr_ok'::text, v_i.alias_pr, null::text, 'PASS PR'::text,
                        null::numeric, null::boolean, null::boolean,
                        v_i.alias_pr, v_i.nome_evento, now(), null::uuid;
    return;
  end if;

  v_pr := coalesce(v_b.alias_pr, 'DIREZIONE');
  v_ev := v_b.nome_evento;

  if p_event is not null and v_b.event_id <> p_event then
    return query select 'altra_serata'::text, v_b.nome, v_b.cognome, v_b.tier_label,
                        v_b.prezzo, null::boolean, null::boolean, v_pr, v_ev,
                        null::timestamptz, v_b.id;
    return;
  end if;

  if v_b.stato = 'annullata' then
    return query select 'annullato'::text, v_b.nome, v_b.cognome, v_b.tier_label,
                        v_b.prezzo, null::boolean, null::boolean, v_pr, v_ev,
                        null::timestamptz, v_b.id;
    return;
  end if;

  if v_b.stato = 'usata' then
    return query select 'gia_usato'::text, v_b.nome, v_b.cognome, v_b.tier_label,
                        v_b.prezzo, null::boolean, null::boolean, v_pr, v_ev,
                        v_b.usata_at, v_b.id;
    return;
  end if;

  if v_b.stato = 'in_attesa' then
    return query select 'non_pagato'::text, v_b.nome, v_b.cognome, v_b.tier_label,
                        v_b.prezzo, null::boolean, null::boolean, v_pr, v_ev,
                        null::timestamptz, v_b.id;
    return;
  end if;

  -- SCADUTO (42): l'omaggio donna vale fino alle 00:30, senza tolleranza.
  -- Non si brucia: entra pagando, e il biglietto resta com'è.
  if v_b.valido_fino is not null and now() > v_b.valido_fino then
    return query select 'scaduto'::text, v_b.nome, v_b.cognome, v_b.tier_label,
                        v_b.prezzo, null::boolean, null::boolean, v_pr, v_ev,
                        v_b.valido_fino, v_b.id;
    return;
  end if;

  update public.presales s
     set stato = 'usata',
         usata_at = now(),
         usata_da = (auth.jwt() ->> 'email'),
         entrata_da = (auth.jwt() ->> 'email')
   where s.id = v_b.id and s.stato = 'attiva';

  if not found then
    return query select 'gia_usato'::text, v_b.nome, v_b.cognome, v_b.tier_label,
                        v_b.prezzo, null::boolean, null::boolean, v_pr, v_ev,
                        now(), v_b.id;
    return;
  end if;

  return query select 'ok'::text, v_b.nome, v_b.cognome, v_b.tier_label, v_b.prezzo,
                      (extract(year from now())::int - v_b.anno_nascita) < 18,
                      public.forse_under16(v_b.anno_nascita, v_b.quando_evento),
                      v_pr, v_ev, now(), v_b.id;
end;
$$;

grant execute on function public.porta_checkin(text, uuid) to authenticated;


-- ============================================================
-- Controllo: devono uscire 3 righe (tavoli, tavoli_posti,
-- tavoli_registro). Le funzioni admin qui non si chiamano: il SQL
-- Editor non è un utente del sito e is_admin() direbbe di no.
-- ============================================================
select c.relname as "tabella nuova"
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relname in ('tavoli', 'tavoli_posti', 'tavoli_registro')
 order by c.relname;
