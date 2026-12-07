-- ============================================================
-- 72 · L'INGRESSO DEL PR A TRE GRADINI (WINTER MADNESS, 7 dic 2026)
-- ============================================================
-- Luka, il giorno stesso: "chi ha venduto almeno 6 prevendite ha
-- l'omaggio, chi almeno 1 paga 5 € in cassa, chi zero paga 10".
--
-- Il pass del PR c'era già (30/40/70): verde sopra la soglia, ambra
-- "PR SENZA INGRESSO" sotto. Adesso, sulle serate che hanno una riga in
-- `pr_ingresso_prezzi`, sotto la soglia il pass vale lo stesso ma si paga:
--   vendute >= soglia (o acceso a mano da Luka)  → omaggio (come prima)
--   almeno 1 vendita                             → `con_vendite` € in cassa
--   zero vendite (solo PR agganciati alla serata) → `senza_vendite` € in cassa
-- Vale una volta sola, come sempre: in porta si brucia.
--
-- NIENTE DI VECCHIO RISCRITTO: `porta_checkin` resta quello del 70 e
-- continua a dire `pr_non_attivo`; è lo scanner che, su quell'esito,
-- chiama `porta_pr_paga` (nuova) per sapere quanto paga e bruciare il
-- pass. Senza questo script il sito si comporta come prima.
--
-- In fondo: WINTER MADNESS → soglia 6, 5 € con vendite, 10 € senza.
-- Si può rieseguire.
-- ============================================================


-- ------------------------------------------------------------
-- 1 · Quanto paga il PR sotto la soglia, per serata
-- ------------------------------------------------------------
create table if not exists public.pr_ingresso_prezzi (
  event_id      uuid primary key references public.events (id) on delete cascade,
  con_vendite   numeric(8,2) not null check (con_vendite >= 0),
  senza_vendite numeric(8,2) not null check (senza_vendite >= 0),
  cambiato_da   text,
  cambiato_at   timestamptz not null default now()
);

alter table public.pr_ingresso_prezzi enable row level security;
-- Nessuna policy: si passa solo dalle funzioni qui sotto.

-- Quanto ha pagato in porta (null = entrato gratis o pass vecchio).
alter table public.pr_ingressi add column if not exists euro_cassa numeric(8,2);


-- ------------------------------------------------------------
-- 2 · Il conto: 0 = omaggio, X = paga X €, null = nessuna regola
--     (o zero vendite e non è un PR di questa serata).
-- ------------------------------------------------------------
create or replace function public._pr_ingresso_euro(p_event uuid, p_pr uuid, p_forzato boolean)
returns numeric
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_vend int;
  v_p    record;
begin
  v_vend := public._pr_vendute_ingresso(p_event, p_pr);

  if coalesce(p_forzato, false) or v_vend >= public._ingresso_soglia(p_event) then
    return 0;
  end if;

  select * into v_p from public.pr_ingresso_prezzi where event_id = p_event;
  if not found then
    return null;
  end if;

  if v_vend >= 1 then
    return v_p.con_vendite;
  end if;

  -- Zero vendite: il prezzo ridotto è solo per i PR di stasera.
  if exists (select 1 from public.pr_serate s
              where s.event_id = p_event and s.pr_id = p_pr) then
    return v_p.senza_vendite;
  end if;

  return null;
end;
$$;

revoke execute on function public._pr_ingresso_euro(uuid, uuid, boolean) from public, anon, authenticated;


-- ------------------------------------------------------------
-- 3 · Il PR guarda quanto paga (pagina /pr/<serata>)
-- ------------------------------------------------------------
create or replace function public.pr_ingresso_paga(p_event uuid)
returns numeric
language plpgsql
security definer
set search_path = public
stable
as $$
declare v_f boolean;
begin
  if not public.is_pr() then
    raise exception 'Non autorizzato';
  end if;

  select i.forzato into v_f
    from public.pr_ingressi i
   where i.event_id = p_event and i.pr_id = auth.uid();

  return public._pr_ingresso_euro(p_event, auth.uid(), coalesce(v_f, false));
end;
$$;

revoke execute on function public.pr_ingresso_paga(uuid) from public, anon;
grant execute on function public.pr_ingresso_paga(uuid) to authenticated;


-- ------------------------------------------------------------
-- 4 · La porta: dopo `pr_non_attivo` lo scanner chiede qui.
--     esito: 'paga' (bruciato, incassa `euro`) · 'omaggio' (bruciato,
--     passa gratis) · 'gia_usato' · 'no' (nessuna regola: resta ambra).
-- ------------------------------------------------------------
create or replace function public.porta_pr_paga(p_token text, p_event uuid default null)
returns table (
  esito      text,
  euro       numeric,
  pr_alias   text,
  entrata_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_i    record;
  v_euro numeric;
begin
  if not (public.is_staff() or public.is_account_manager()) then
    raise exception 'Non autorizzato';
  end if;

  select i.*, pf.alias as alias_pr
    into v_i
    from public.pr_ingressi i
    join public.profiles pf on pf.id = i.pr_id
   where i.token = p_token;

  if not found or (p_event is not null and v_i.event_id <> p_event) then
    return query select 'no'::text, null::numeric, null::text, null::timestamptz;
    return;
  end if;

  if v_i.usato_at is not null then
    return query select 'gia_usato'::text, v_i.euro_cassa, v_i.alias_pr, v_i.usato_at;
    return;
  end if;

  v_euro := public._pr_ingresso_euro(v_i.event_id, v_i.pr_id, v_i.forzato);

  if v_euro is null then
    return query select 'no'::text, null::numeric, v_i.alias_pr, null::timestamptz;
    return;
  end if;

  update public.pr_ingressi i
     set usato_at   = now(),
         usato_da   = (auth.jwt() ->> 'email'),
         euro_cassa = nullif(v_euro, 0)
   where i.event_id = v_i.event_id and i.pr_id = v_i.pr_id and i.usato_at is null;

  if not found then
    return query select 'gia_usato'::text, null::numeric, v_i.alias_pr, now();
    return;
  end if;

  return query select (case when v_euro = 0 then 'omaggio' else 'paga' end)::text,
                      v_euro, v_i.alias_pr, now();
end;
$$;

revoke execute on function public.porta_pr_paga(text, uuid) from public, anon;
grant execute on function public.porta_pr_paga(text, uuid) to authenticated;


-- ------------------------------------------------------------
-- 5 · WINTER MADNESS (lun 7/12): 6 = omaggio · 5 € con vendite · 10 € senza
-- ------------------------------------------------------------
-- Sul sito si chiama "WINTER MADNES. con GLOCKY & MACELLO" (una S sola):
-- si prende per id, letto da events_list il 7/12.
do $$
declare
  v_ev uuid := '8a8c537f-2878-48a8-a022-902701cd1c82';
begin
  if not exists (select 1 from public.events e where e.id = v_ev) then
    raise exception 'WINTER MADNESS del 7/12 non trovata. Scrivi a Claude.';
  end if;

  insert into public.pr_ingresso_soglie (event_id, soglia, cambiato_da, cambiato_at)
  values (v_ev, 6, 'script 72', now())
  on conflict (event_id) do update
    set soglia = 6, cambiato_da = 'script 72', cambiato_at = now();

  insert into public.pr_ingresso_prezzi (event_id, con_vendite, senza_vendite, cambiato_da, cambiato_at)
  values (v_ev, 5, 10, 'script 72', now())
  on conflict (event_id) do update
    set con_vendite = 5, senza_vendite = 10, cambiato_da = 'script 72', cambiato_at = now();
end;
$$;


-- 6 · Il nome: "WINTER MADNES." → "WINTER MADNESS" (Luka, 7/12: "correggi").
--     Lo slug NON si tocca: i link già girati restano buoni.
update public.events
   set name = 'WINTER MADNESS con GLOCKY & MACELLO'
 where id = '8a8c537f-2878-48a8-a022-902701cd1c82';


-- Controllo: deve uscire UNA riga con WINTER MADNESS · 6 · 5 · 10
select e.name as serata, s.soglia as omaggio_da, p.con_vendite as paga_con_vendite,
       p.senza_vendite as paga_senza_vendite
  from public.pr_ingresso_prezzi p
  join public.events e on e.id = p.event_id
  left join public.pr_ingresso_soglie s on s.event_id = p.event_id;
