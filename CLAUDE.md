# Progetto "1%" — Portale dell'organizzazione

> Ultimo aggiornamento: 7 dicembre 2026

## ⚠️ Leggi prima di tutto

**RINOMINA ALBUM (14 dic, `/admin/foto`, commit d57bbb5, NESSUNO SCRIPT).** Luka aveva scritto "WINTER MADNESS - con CLOCKY &
MACELLO" invece di GLOCKY (86 foto, già pubblicato). Nell'album aperto c'è il tasto **rinomina** → prompt col nome attuale →
`admin_album_salva` (17, con `p_id` fa update) ripassando slug, evento, data e descrizione com'erano. **Lo slug non cambia**
(i link `/foto/<slug>` già girati restano buoni: questo resta `winter-madness-con-clocky-macello`) e i file R2 non si toccano
(stanno sotto `<albumId>/`, non sotto il nome).

**FOTOCAMERA NERA IN PORTA (7 dic, `lib/fotocamera-viva.ts`, commit 85699f2, NESSUNO SCRIPT).** Cassiera del PR1ME (Francesca),
su Halloween: *"ogni volta si piantava, diventava nero lo schermo per inquadrare il QR e dovevo uscire per rientrare. Per uscire mi
chiedeva di nuovo la mail… ogni volta"*. Tre cause, tutte chiuse: (1) **iPhone spegne la fotocamera** di una pagina (blocco schermo,
chiamata, altra app, a volte da sola in modalità Home) e `html5-qrcode` resta nero → `useFotocameraViva`: ogni 2 s guarda il
`<video>` (traccia `ended`/`muted`, `readyState < 2`, `currentTime` fermo — quest'ultimo solo se il video si è già visto avanzare),
6 s di nero → riaccende; al ritorno sulla pagina riaccende subito; 3 tentativi in un minuto → overlay con "Accendi" + **"Ricarica la
pagina"** (non fa uscire); Wake Lock dove c'è. (2) **`html5-qrcode.stop()` lancia un errore SINCRONO** se la fotocamera sta ancora
partendo: nella pulizia dell'effetto React faceva crollare la pagina → `spegniScanner()` (usato anche in `/admin/bar`), e la
fotocamera nuova aspetta lo spegnimento della vecchia (`fermando`). (3) **"esci" portava a `/admin/pr`** → per una cassiera
middleware → home → "Rientra" → mail: ora "esci" solo per l'admin, al suo posto il tasto **↻** che riaccende la fotocamera.
In più, campo debole: la porta non manda più su `/admin/login` se `is_staff` non risponde (errore senza `code` = rete: riprova 3
volte, poi resta con la lista offline o "Riprova"), e `/login?next=/admin…` con la sessione sul telefono va avanti anche senza rete.
Provato in Chrome con fotocamera finta (CDP): sana 22 s = 0 riaccensioni, traccia uccisa → riaccesa in ~6 s, stop mentre parte =
nessun crollo. Build ok, online. **Da verificare sul telefono della cassiera alla prima serata.**

**INGRESSO PR A TRE GRADINI (7 dic, WINTER MADNESS, `supabase/72_ingresso_pr_a_pagamento.sql`, commit b625c91).** Luka: *"chi ha
venduto almeno 6 prevendite ha l'omaggio, chi almeno 1 paga 5 € in cassa, chi zero paga 10... devono usare il proprio QR nel
proprio profilo"*. Tabella **`pr_ingresso_prezzi`** (event_id, `con_vendite`, `senza_vendite`) + colonna `pr_ingressi.euro_cassa`.
`_pr_ingresso_euro(event, pr, forzato)` = 0 sopra soglia/forzato · `con_vendite` con ≥1 (`_pr_vendute_ingresso`, tavoli compresi) ·
`senza_vendite` a zero **solo se agganciato** (`pr_serate`) · null = nessuna riga = comportamento di prima. **`porta_checkin` NON
toccato**: su `pr_non_attivo` lo scanner chiama **`porta_pr_paga(token, event)`** → `paga` (brucia, `euro_cassa`) / `omaggio` /
`gia_usato` / `no` (resta ambra) → schermo azzurro "pr · passa / PAGA X €". `/pr/[evento]`: `pr_ingresso_paga(event)` → QR acceso
anche sotto soglia, "Attivo · paghi X € in cassa", "con 6 entri gratis: te ne mancano N". Lo script mette WINTER MADNESS (per **id**:
sul sito si chiama "WINTER MADNES." con una S) a soglia 6 / 5 € / 10 €. Per un'altra serata: una riga in `pr_ingresso_prezzi` +
soglia dal pannello (niente tasto nel pannello per i prezzi). Il pass nasce quando il PR apre la sua pagina. PGlite **21/21**.
Messaggio ai PR: `ClaudeLukkins/MESSAGGI_PR/07_12_WINTER_MADNESS_messaggio_PR_ingresso.txt`. **PENDING Luka: incollare il 72**
(verifica: `porta_pr_paga` con `{"p_token":"x","p_event":null}` → 42501 = c'è).

**`/admin/pr` SI AGGIORNA DA SOLA (4 dic, commit 305caab, NESSUNO SCRIPT).** Luka: *"che si aggiorni da sola se sta ferma sulla
pagina"*. `aggiornaNumeri(id)` ogni **30 s**, solo con `visibilityState === 'visible'` e `!lavorando`, + subito su
`visibilitychange`/`focus` se l'ultimo giro ha più di 10 s. Rilegge **solo i numeri** (pr, fasce, biglietti, cruscotto, per fascia,
registro, conti, ingressi, manager, da ricevere, punti), **mai** quello che `caricaEvento` rimette da capo (soglia ingresso, grafica,
QR, delega, iscrizione libera, agganci): cancellerebbe i campi che Luka sta scrivendo. Un errore lascia i numeri di prima. **`giroRef`**:
ogni lettura (anche `caricaEvento`) prende un numero; una lettura silenziosa superata da una più nuova (vendita, cambio serata) si
butta. Sotto il menu della serata "si aggiorna da sola · ultimo HH:MM:SS". Tavoli (`components/Tavoli.tsx`) non toccati.

**"CAMBIA TETTO" NELLA SCHEDA PREZZI (4 dic, `/admin/pr`, commit 05f84a1, NESSUNO SCRIPT).** Un PR su WINTER MADNESS vedeva
"UOMO: FINITE" (fascia con tetto raggiunto, la Donna no) e Luka voleva portarlo a 200, ma per una fascia già creata non c'era
modo di cambiare il tetto (solo il giro storto accendi/spegni countdown). Ora in Prezzi ogni fascia ha **"cambia tetto" / "metti un
tetto"** (ambra se esaurita) → prompt col tetto **totale, comprese le già fatte**, vuoto = nessun tetto → `admin_tier_salva` (09,
c'era già: con `p_id` fa update di label/prezzo/stock, `p_sort` 0). Se il countdown era acceso a mano prima lo spegne
(`admin_tier_countdown_off`, che azzera lo stock) e poi scrive il tetto nuovo. Tetto ≤ vendute → chiede conferma. Build ok.

**"NON AUTORIZZATO" SUL TASTO FAI IL BIGLIETTO (3 dic, `/pr/[evento]`, commit 5146942, NESSUNO SCRIPT).** Schermata di un PR su
WINTER MADNESS alle 1:28: pagina caricata (6 nominativi), ma "Fai il biglietto" → riquadro rosso "Non autorizzato". Viene da
`pr_vendi` → `is_pr()` falso = in quel momento il database non vedeva un PR loggato (provato: la stessa chiamata con la chiave anon
risponde proprio `P0001 Non autorizzato`). Causa probabile: pagina aperta da ore / campo debole, il rinnovo dell'accesso fallisce e
supabase-js manda la chiamata con la chiave anon. Al caricamento il caso era già gestito (→ `/pr`), al tasto no. Ora `vendi` e
`confermaEVendi`: su "Non autorizzato" `auth.refreshSession()` e **riprovano una volta** (sicuro: la funzione si ferma prima di
scrivere, niente doppioni); se non basta, riquadro **"sei uscito dall'account"** + tasto **"Rientra e rifai il biglietto"** che salva
nome/cognome/anno/numero/fascia in `localStorage` (`pr_bozza_<evento>`, 30 min) e ricarica: senza accesso → login → torna qui col
modulo già scritto (la bozza si legge in `carica()` solo a pagina caricata); se non è più crew `/pr` gli dice perché. Build ok, online.

**TAVOLI: COME SI PAGA LO SEGNA IL PR (2 dic, `supabase/71_tavoli_soldi_pr.sql`).** Luka, subito dopo il 70: *"il PR segni che ha
già ritirato lui i soldi e quanti... il pagamento lasciamolo segnare al PR, se paga in cassa o come"* + *"apri tavolo in grande
sotto vendi prevendita con un altro colore"*.
- Il PR del tavolo, nella scheda del tavolo (riquadro viola **come si paga**): **soldi già presi da lui** (scrive il totale, non la
  differenza) + **ognuno / paga tutto uno** → `pr_tavolo_pagamento(tavolo, in_cassa, preso)`; `sotto_consegnato` se scende sotto
  quello che ha già dato. Il prezzo del tavolo resta di Luka/manager. Ora il PR vede prezzo e già presi (`tavoli_lista` rifatta:
  colonne `preso_pr`, `soldi_pr` jsonb `[{pr_id, alias, preso, in_mano}]`; drop + create).
- **Registro `tavoli_soldi`** (append-only, trigger che lascia passare solo il cambio di `pr_id` del rientro): `preso` ±X dal PR,
  `consegnato` −X quando **Luka o un manager** premono **ricevuti** sul tavolo (`tavolo_soldi_ricevuti(tavolo, pr, importo)`;
  `troppo`, `da_te` = manager che ritira da sé). **Se ritira un manager scrive anche `am_movimenti` (raccolta, nota "tavolo N ·
  nome")** → resta a carico suo e Luka lo scarica dalla scheda Manager come sempre. `_tavolo_conti` toglie dal resto in cassa anche
  i soldi presi dai PR. `tavolo_annulla` → `soldi_pr` se un PR ha ancora soldi del tavolo.
- Pannello: tasto viola grande **"Apri un tavolo →"** sotto "Vendi una prevendita" (apre la scheda Tavoli col modulo già aperto,
  `apriSubito` + `key`); nel riepilogo tavoli riga rossa "X € in mano ai PR". ⚠️ Dopo il 71 **non rieseguire il 70 da solo**
  (rifà `_tavolo_conti`/`tavoli_lista` vecchie): se serve, 70 e poi 71. PGlite **37/37** sopra il 70. **PENDING Luka: incollare il 71.**

**I TAVOLI CON I BIGLIETTI (2 dic, `supabase/70_tavoli.sql`, `components/Tavoli.tsx`).** Luka: *"possibilità per i pr di fare
i tavoli con biglietti diversi ma sempre da scannerizzare all'ingresso, così possono entrare insieme o ognuno per i fatti suoi...
solo io o i miei collaboratori apriamo il tavolo (nome, numero, persone, soldi; occhio che si aggiunge qualcuno all'ultimo), poi
lo assegno a un PR che aggiunge i nomi e invia le prevendite speciali tavolo"*. Decisioni sue: **aprono e cambiano Luka e gli
account manager**; soldi = **già incassati (caparra o tutto) e/o in cassa**, dove il QR dice cosa paga **ognuno** oppure **uno
paga tutto il tavolo**; **tavolo pieno → il PR si ferma**, i posti li alzano Luka/manager (tasto "+ 1 posto"); **i biglietti del
tavolo contano per stelle e ingresso omaggio del PR**.
- **Biglietto = riga vera in `presales`** (stesso QR, porta, lista offline, `/biglietto`), come omaggio/prenotazione: `pr_id` null,
  `da_admin`, **prezzo 0**, già `attiva`, `attivata_da 'tavolo N'` → non mangia il blocchetto e non fa debito al PR. Legame in
  **`tavoli_posti`** (presale → tavolo + `quota` in cassa): `presales` non cambia. Tabelle `tavoli` (numero unico per serata fra i
  vivi, `totale`, `gia_incassato`, `in_cassa` ognuno/uno, `pagante`, `pr_id` con `on update cascade`) e **`tavoli_registro`**
  (chi ha fatto cosa, append-only con trigger).
- **I soldi in cassa viaggiano nella scritta** (come il 50): `TAVOLO 7` · `TAVOLO 7 · 20 € IN CASSA` · `TAVOLO 7 · 600 € IN CASSA ·
  TUTTO IL TAVOLO` · `TAVOLO 7 · PAGA GIULIA ROSSI`. Le rifà `_tavolo_ricalcola` a ogni cambio, **solo sui non entrati**: resto =
  totale − già presi − quote di chi è entrato, **arrotondato all'euro in su**, diviso i posti non ancora entrati (ognuno) o tutto a
  chi paga (uno; se manca o è tolto paga il primo in lista). Il sito le legge con **`tavoloDaEtichetta` / `euroInCassa`** in
  `lib/biglietto-cliente.ts`: se cambi le scritte, cambiale lì. `inCassa()` resta solo per le prenotazioni (tessera del pannello).
- RPC: `tavoli_info`, `tavoli_lista` (gestori tutto coi soldi; PR solo i suoi, soldi a null), `pr_miei_tavoli`, `tavolo_nomi`,
  `tavolo_salva` (apre/cambia, `posti_pochi` se meno dei nomi), `tavolo_aggiungi` (PR del tavolo/gestori; `pieno`, `gia_presente`
  forzabile solo dai gestori), `tavolo_pagante` (anche il PR; `gia_pagato` se chi pagava è entrato), `tavolo_togli` (solo gestori,
  annulla il biglietto), `tavolo_annulla` (**solo Luka**, `gia_entrati` se qualcuno è dentro), `tavolo_storia`.
- **Riscritte** (copie esatte + i biglietti dei tavoli assegnati al PR): `pr_punti`, `admin_pr_punti` (38), `pr_ingresso`,
  `admin_pr_ingressi` (40) e **`porta_checkin` (ultima definizione ora = 70**, copia del 42 cambiata solo nel conto del pass PR →
  `_pr_vendute_ingresso`). Il trigger del 65 lascia passare le scritte TAVOLO (guarda solo `^PRENOTAZIONE`).
- Sito: scheda **Tavoli** in `/admin/pr` (+ riquadro viola "N persone ai tavoli", tolte dagli omaggi), sezione in `/manager`, sezione
  "i tuoi tavoli" in `/pr/<serata>` (`soloMiei`, filtra per il suo id anche se è manager) e riquadro su `/pr` (`MieiTavoli`). Porta:
  schermo azzurro "tavolo 7 · passa / PAGA 20 €" o "tutto il tavolo · in cassa"; chi non paga → verde con la scritta. Messaggio
  WhatsApp: "Sei al TAVOLO 7… puoi entrare insieme agli altri o per conto tuo".
- PGlite **80/80** (`base.sql` finto Supabase + trigger 41/65 veri). Build ok, riquadro fotografato a 390px con dati finti. Senza lo
  script il pannello dice cosa incollare e il PR non vede niente. **PENDING Luka: incollare il 70** (verifica: `tavoli_info` → 42501/
  "Non autorizzato" = c'è).

**L'OMAGGIO NON SI DICE AL CLIENTE (30 nov, commit 5f814e0, NESSUNO SCRIPT).** Luka: *"chi ha l'omaggio non vede che ha l'omaggio,
ma ha un biglietto valido come tutti gli altri"*. Sul link `/biglietto/<token>` la fascia `OMAGGIO` (solo quella esatta, script 36)
si legge **PREVENDITA**; il messaggio WhatsApp di `testoOmaggio` ora dice "Ecco il tuo biglietto per…" come una vendita. Nel DB resta
`tier_label 'OMAGGIO'`: pannello, porta e conti lo vedono come prima. Vale anche per gli omaggi già fatti (è solo la pagina).
`OMAGGIO DONNA` / `SHOT OMAGGIO` (liste) non toccati. ⚠️ La RPC `biglietto` manda ancora `OMAGGIO` al browser (si vede solo dagli
strumenti sviluppatore): per toglierlo anche da lì serve uno script.

**"RIENTRA" È UN TASTO (30 nov, `app/page.tsx`, NESSUNO SCRIPT).** Una PR già iscritta non trovava come rientrare: in home il
rientro era una scritta grigia da 10px sotto il tasto rosso, e il riquadro "Vuoi vederla nitida?" sotto la locandina aveva solo
"Iscriviti". Ora in tutti e due c'è il tasto bordato **"Sei già iscritto? Rientra →"** (`/login`). Fotografato a 390px.

**SCRIVI AL PR CHE DEVE I SOLDI (29 nov, `/admin/pr`, commit 14a85fe, NESSUNO SCRIPT).** Luka: *"sui pr che non hanno consegnato i
soldi dovrei avere modo di scrivergli sul cel"*. Scheda PR: riquadro rosso **"chi deve ancora i soldi · N pr · totale"** = filtro (anche
non agganciati, dal debito più alto). Sotto ogni PR con `mancante > 0` (lista e Classifica): **whatsapp · chiedi X €** (promemoria
`messaggioSoldiPR` in `lib/whatsapp.ts`: serata, giorno, cifra, biglietti in attesa) + **chiama** + numero. Numeri da
`admin_crew_answers` (41, `profiles.phone`). "scritto ✓ ora" in `localStorage` (`pr_soldi_scritti`, per serata), non nel DB.

**LA SERATA NON SPARISCE PIÙ ALL'ORA D'INIZIO (29 nov, `lib/serata-aperta.ts`, commit 32cf32c, NESSUNO SCRIPT).** Luka alle 15:25
della DAY-OFF: *"mi è sparito lo specchietto della domenica, ma sto ancora segnando prevendite"*. `admin_pr_eventi` dà `passato =
coalesce(ends_at, starts_at) < now()`: senza ora di fine la serata è "GIÀ FATTA" nel minuto in cui comincia (disabilitata nel menu,
via la vendita libera). Ora `/admin/pr` e la scheda persona (`CercaPersone`) la tengono aperta fino a **12 ore dopo l'inizio**
(`ORE_SERATA_APERTA`), con o senza `ends_at`. Il DB non è toccato.

**UN PR NON RIESCE A ENTRARE: MAIL NUOVA SUL PROFILO VECCHIO (27 nov, script in `supabase/privati/`, NIENTE NEL SITO).** Luka voleva
eliminarlo e farlo reiscrivere, ma il numero risultava "già usato" (`numero_gia_usato` del 41 guarda i profili vivi). Eliminare (46)
lascia valide le prevendite ai clienti ma le vendite restano sul profilo morto (`cancellato_N`): il PR rifatto riparte da zero. Strada
giusta: **cambiare `profiles.email`** sul profilo vecchio → il PR entra da `/login?next=/pr` con la mail nuova e `link_email_account`
(47) gli riattacca il profilo con vendite, conti e numero. Lo script cerca il profilo per nome/alias/mail, si ferma se ne trova più
d'uno o se la mail nuova è già di un altro profilo vivo (anche via `auth.users`), riesegue il giro `on update cascade` del 24/44,
scrive `pr_mail_nuova` in `admin_log`. PGlite **19/19**. Per un altro PR: copiare il file e cambiare nome e mail. **INCOLLATO da Luka il 27/11** (detto da lui; da fuori non si vede).

**ANNULLA UN BIGLIETTO DA OVUNQUE LO VEDI (26 nov, `lib/annulla-biglietto.ts`, NESSUNO SCRIPT).** Luka, dal telefono: *"quando
seleziono un nome di un cliente che ha la prevendita dovrei avere anche la possibilità di vedere e annullare"*. Il tasto c'era
solo in `/admin/pr` (e in corpo 9, grigio). Ora `annullaBiglietto()` (prompt motivo → `admin_presale_annulla` → avviso rimborso/
manager, `non_trovato` = già entrato) è unica e sta in: **`/admin/pr`** (Biglietti + nomi del PR), **`/pr/<serata>`** nella lista
"chi hai messo in lista" **solo per la direzione** (`r.senza_limite`; ai PR niente tasto, e la funzione resta `is_admin()`), e
nella **scheda della persona** in dashboard → Membri (`CercaPersone`, solo biglietti attivi/in attesa di serate non passate, poi
rilegge restando sulla scheda). Tasto ora bordato di rosso, più facile da prendere col dito.

**STAND UNPERCENTO SPENTO (24 nov, `STAND_ATTIVO = false` in `lib/event.ts`, NESSUNO SCRIPT).** Luka: *"togli tutte le
tracce dello STAND UN PERCENTO dal sito... non siamo più riusciti a farlo"*. Spariti: banda "LO STAND" in home, tasto
"Ticket estrazione premi" (home, `/card`, voce **Ticket** di `NavBasso`), tasti 🎁 estrazione premi dello staff in home e tile
scanner premi in dashboard, testi dello stand in `/unisciti`, `/tessera`, `/invita` (messaggio WhatsApp e passo 03).
`/pass` e `/regalo` rimandano a `/card` (`components/StandSpento.tsx`). **Non toccati:** `/admin/scan`, `/admin/regali`
(operatori si aggiungono ancora da lì), database, frasi `STAND_*`. Per riaccendere tutto: `STAND_ATTIVO = true`.

**LADIES FREE · DONNA OMAGGIO AFRO-MERICA VEN 27/11 (23 nov, `supabase/68_afromerica_27_novembre.sql`, `/afromerica`,
`/admin/afromerica`, commit a184c75).** Luka: *"attiviamo le prenotazioni del venerdì... non scrivere niente dell'età"*; in sala
ci sono americani → **pagine in inglese, l'ingresso anche in italiano** (LADIES FREE / DONNA OMAGGIO, before 1 AM / entro l'1;
errori bilingui in `app/afromerica/page.tsx`, `oraEN()` in `lib/omaggio.ts`). Copia di `/slings`: lista `afromerica` **auto,
100 posti** (scelta mia: Luka non ha dato il numero, si cambia dal pannello), `tier_label 'OMAGGIO DONNA'`, prenotazioni e QR fino
al **28/11 01:00**, `eta_min 16` ma **nessuna età scritta** (il menu degli anni si ferma da solo), casella "avvisatemi". Oro della
locandina CINEMATIC `#e0b44a`, icona = logo AM, anteprima `public/afromerica/anteprima-afromerica.jpg`. **Il 68 ridefinisce
`_pr_agganciato`** (ultima definizione ora è il 68: `slug not in ('slings','afromerica')`, i ragazzi pagano e i PR vendono). Serata
del PAPI-ON del 27 se c'è, se no la crea non pubblicata (`afro-merica-27-novembre`, 23:30). Dashboard: tile 13/11 SLINGS tolta
(passata, contatti in Membri), messa 27/11. Build ok, pagina fotografata. **68 DENTRO (23/11, verificato: `omaggio_info` `{"p_slug":"afromerica"}` → aperta, fino al 28/11 01:00).**

**PR PAPI-ON: DA QUALE BARISTA (22 nov, `supabase/67_pr_papion_baristi.sql`, commit d2b541f).** Luka, dopo il primo weekend
con l'app: *"segnare da quale barista andavano a farsi fare il drink gratis e da quale barista acquistano la roba"*. **Il dato
c'era già dal 61** (mail di chi tocca il tasto in `drink_da`/`drink2_da`/`shot_da`/`shot2_da`/`operatore`, da
`_papion_operatore()`): il bar NON è stato toccato. Il 67 aggiunge **`papion_baristi`** (email → nome dato da Luka, tabella a
parte, **non tocca `operators`**), `_papion_barista(email)` (nome, se no l'inizio della mail, `sconosciuto` → `?`),
**`admin_papion_barista_nome(email, nome)`** (vuoto = toglie il nome), `_papion_bar_tocchi(pr, serata)` (interna: tutti i
tocchi con `cosa` = drink/shot/regalo/sconto/pagato) e rifà **`admin_papion_pr_scheda`/`admin_papion_pr_serata`** (copia del 62
+ chiave **`bar`**: `pr_id, serata, at, cosa, chi, email`; ultima definizione ora = 67). Pannello `/admin/papion-pr`: in
**Serate** riquadro **"al bar · chi ha servito i pr"** (per barista 🍸 🥃 🎁 + venduti, "(N a −1 €)"; tocco sul nome = prompt per
chiamarlo) e sotto ogni PR **"omaggio da 🍸 Marco 23:41 · comprati da Marco ×3"**; stessa riga per serata nella scheda del PR.
Senza il 67 il pannello è uguale a prima. PGlite **25/25** sopra 61+62+66. Build ok. **67 DENTRO (22/11, `admin_papion_barista_nome` → 42501), sito online.**

**PR PAPI-ON: 5 SCONTI A SERATA + UN DRINK IN REGALO OGNI 10 PAGATI (20 nov, `supabase/66_pr_papion_sconti_5_e_regalo_10.sql`).**
Luka, il giorno in cui attiva i baristi: *"lo sconto a 1 € può essere usato su massimo 5 drink a serata, uno alla volta"* e
*"ogni 10 drink comprati hanno un altro ulteriore drink omaggio... che sia indicato nel proprio profilo"*. Deciso da me (dirlo
se Luka cambia idea): **drink comprato = drink scansionato al bar** (non c'è altro modo di saperlo). Il tasto SCONTO del bar
segna il drink: i primi `_papion_max_sconti()` = 5 della serata in `papion_pr_sconti` (−1 €), dal 6° il tasto diventa
**DRINK PAGATO** e va in **`papion_pr_pagati`** (esito `pieno`, prezzo pieno, conta lo stesso). Pagati = sconti + pagati, da
sempre (anche quelli prima del 66). Ogni `_papion_ogni_pagati()` = 10 → **un drink in regalo che non scade**: esce dal tasto
DRINK OMAGGIO **dopo** quello/i della serata, riga in **`papion_pr_regali`**. Liberi = `_papion_regali_liberi(pr)`.
Il 66 rifà `papion_pr_bar` (colonne `sconti_max, pagati, pagati_stasera, regali, ogni_pagati`), `papion_pr_bar_usa`
(`pagati, regalo, regali`; drop + create) e `papion_pr_app` (`sconti_max, ogni_pagati, pagati, pagati_stasera, regali,
regali_presi`). **Pannello non toccato**: lì "sconti" = solo quelli veri. Costanti `SCONTI_MAX`/`OGNI_PAGATI` in
`lib/papion-pr.ts`; pagine che reggono anche col DB al 62. App: card bianca "drink in regalo", riquadro −1 € con 5
quadratini + striscia "drink pagati" a 10, scontrino con pagati/regali, sezione **"le tue regole"**. Benvenuto con la regola 4.
PGlite **34/34** sopra 61+62 (vecchi sconti contano, 5 poi pieno, doppio tocco, regalo al 10°, ordine serata→regalo,
regalo che resta la settimana dopo, premio dei 10 + 2 regali, permessi). Build ok, app fotografata con dati finti.

**IL PR INCASSA IL PREZZO GIUSTO (20 nov, `supabase/65_prezzo_speciale_il_pr_incassa.sql`).** Vista la schermata di una PR
bloccata su una rimborsata, Luka: *"non deve venire fuori di chiamare me, di non incassare i soldi. Lei deve incassare i soldi,
ma 20 euro"*. Giro: "Fai il biglietto" → fermo (`rimborsato:20`/`sovrapprezzo:5:20`) → in `/pr/[evento]` riquadro **giallo**
"per lei costa 20 €, fatti dare 20 € e premi qui sotto" + tasto **"Ho incassato 20 € · fai il biglietto"** → `pr_prezzo_conferma
(event, nome, cognome, tier)` scrive in **`prezzo_speciale_ok`** (chi = auth.uid, serata, nome unito, prezzo; vale 15 min) → la
pagina rifà `pr_vendi` → il trigger trova la conferma, **alza `new.prezzo`** e la cancella (una conferma = un biglietto).
Biglietto del PR, fascia sua, vale 20: dovuto/punti/porta come sempre. `pr_vendi` NON toccata (risponde ancora il prezzo
della fascia: la pagina mostra `prezzoOk`). Calcolo in `_prezzo_richiesto()` (interna); **`_presales_rimborsati()` ultima
definizione = 65**. Prenotazioni e vendite segnate non usano la conferma. PGlite **66/66** (conferma di un altro PR, scaduta,
per un altro nome → fermo). **65 DENTRO (20/11, verificato: `pr_prezzo_conferma` → 42501).**

**PERSONE SEGNATE +5 € (20 nov, `supabase/64_sovrapprezzo_persone.sql`).** Luka, sull'ex PR del 63: *"se qualcuno prova a
venderle una prevendita deve venire fuori 5 euro in più"*. Tabella **`persone_sovrapprezzo`** (nome, cognome, `event_id` vuoto
= tutte le serate, `sovrapprezzo`, `motivo`, `attivo`); **`_presales_rimborsati()` rifatta qui (ultima definizione = 64)**: oltre
al 63, persona in lista che paga meno di fascia + sovrapprezzo → `sovrapprezzo:5:20`. Riferimento = fascia del biglietto, se
non c'è (prenotazione, vendita segnata) la più economica visibile della serata; omaggio e serata senza fasce passano. I nomi
ora si confrontano **senza spazi** (`_nome_unito`: "De Luca" = "Deluca"), anche per il 63. Messaggi in `/pr/[evento]` e
`/admin/pr` (testo neutro: "per questa persona costa 5 € in più", niente motivo). Nomi in `supabase/privati/64_…`. PGlite 46/46.
**64 DENTRO (20/11).** Per segnare un'altra persona: una riga in `persone_sovrapprezzo` dal SQL Editor.

**RIMBORSATI PAGANO 20 € (20 nov, `supabase/63_rimborsati_pagano_20.sql`).** Una PR ha restituito i soldi a tutti i suoi
clienti ed è uscita. Luka: *"quando ricapita un nome di queste persone bisogna avvisarli che pagano 20 al posto di 15,
perché non ha senso farsi rimborsare per poi ricomprare"*. ⚠️ **Il repository è PUBBLICO: script con nomi di persone in
`supabase/privati/` (in `.gitignore`)**; lì c'è il 63 intero con la parte sulla PR, quello che Luka incolla. Tabella **`prevendite_rimborsate`**
(nome, cognome, serata, `prezzo_minimo` 20) + trigger **`presales_rimborsati`** (before insert, come 41/45, nessuna funzione
riscritta): biglietto sulla stessa serata a un nome in lista sotto il minimo → `rimborsato:20`. Nome confrontato con
`_nome_pulito` (minuscole, spazi, accenti, apostrofi) anche girato; prenotazione "paga N € in cassa" vale N; omaggio passa.
Messaggi in `/pr/[evento]` (PR: "non fargli il biglietto, scrivi a Luka"; admin: "prenotazione da 20 €") e `/admin/pr`.
Parte sulla PR (file privato): le `admin_*` chiamate dal SQL Editor **a nome di un admin** (`set_config('request.jwt.claims', …, true)`) →
`admin_presale_annulla` sui suoi biglietti non fatti (rimborso automatico se aveva portato soldi), `admin_pr_ritira_tutto`,
`admin_set_role(public)`. Se non trova UNA sola PR col cognome cercato si ferma senza cambiare niente. PGlite **31/31**.
**63 DENTRO (20/11, intero dal file privato):** 5 biglietti annullati, PR tolta, conto con lei a zero. Al primo giro si era
fermato da solo (nome scritto staccato nel DB): il file privato ora la cerca per tessera. Verifica da fuori:
`prevendite_rimborsate?select=presale_id` → `[]` 200 (c'è, RLS chiusa).

**PR PAPI-ON, stesso giorno (17 nov, `62_pr_papion_premio_10.sql`, commit 3caeeea).** Luka: *"lascia stare il discorso foto
(app e messaggio), sennò casino"* → **foto tolte ovunque** (app, bar, porta, pannello, rotta `/api/papion-pr/foto` cancellata;
la colonna `foto` e `papion_pr_foto` restano nel DB, inutili). E *"ogni 10 presenze anche un drink e un secondo shot"* →
**10ª, 20ª…: 2 drink + 2 shot** (`extra`, `drink2_at`, `shot2_at`, `_papion_ogni_extra()` = 10 = `OGNI_EXTRA`). Il 62 rifà
`papion_pr_cassa`/`papion_pr_bar`/`papion_pr_bar_usa` (drop + create: colonne nuove `drink_tot/usati`, `shot_tot/usati`, `rimasti`)
e aggiorna app/pannello/presenza a mano. Tessera = **10 battiti su due righe** (SHOT al 5°, 2+2 al 10°, `tessera()`).
PGlite 29/29 sopra il 61. Messaggio ai PR: `ClaudeLukkins/MESSAGGI_PR/2026-11-17_PAPION_app_pr_messaggio.txt` (chiede NOME + numero).
**62 DENTRO (17/11, verificato: `papion_pr_bar_usa?select=rimasti` → 42501, colonna finta → 42703).**
Prima PR attivata: **Lara Anzolin** (17/11, inserita con un insert dal SQL Editor, `created_by 'claude (per Luka)'`).
Per sapere da fuori se un link esiste **senza segnarlo come aperto**: `papion_pr_tavolo` con `p_serata '2000-01-01'` →
`data` = c'è, `link` = no (`papion_pr_app` invece scrive `aperta_at` e spegne il tasto verde del pannello).

**I PR DEL PAPI-ON (17 nov, `supabase/61_pr_papion.sql`, `/papion/pr/<link>`, `/admin/papion-pr`, `/admin/bar`).** Luka: *"una
nuova funzione per i PR del Papi... ognuno abbia il proprio profilo online, gli vengano segnati gli ingressi, si faccia
scannerizzare il codice quando entra dalla cassiera e riceve un drink in omaggio, ogni cinque presenze anche uno shot, e
possa segnare i tavoli prenotati da lui"*. Poi: *"i PR del PAPI-ON hanno altre regole... mi serve una cosa a parte"* →
**gruppo separato dai PR dell'1%** (crew/prevendite): tabelle nuove `papion_pr`, `papion_pr_presenze`, `papion_pr_sconti`,
`papion_pr_tavoli`, **nessuna funzione esistente riscritta**. Decisioni di Luka:
- **Li aggiunge lui** dal pannello (nome, cognome, WhatsApp) e gli manda l'app col tasto verde (messaggio con link +
  come metterla sulla Home + regole, `messaggioBenvenutoPapion` in `lib/papion-pr.ts`). **"Rimangano sempre connessi"** →
  niente login: ogni PR ha un **link segreto** (`link`, 24 hex) = la sua app, con manifest personale (come `/maldita7/<token>`),
  `sw-papion-pr.js` e copia in `localStorage` (il QR si vede senza campo). Il **QR** è un'altra cosa: `PPR-` + 20 hex.
  "link nuovo" nel pannello cambia link **e** QR (telefono perso / link girato).
- **Cassa** = scanner porta (`/admin/porta`): riconosce `PPR-` **nel browser** (`QR_PAPION`) e chiama `papion_pr_cassa`
  invece di `porta_checkin` (non toccata). Verde **PASSA · PR PAPI-ON** (entra gratis), presenza della serata (una a sera,
  seconda scansione = ambra "già dentro", rientro ok), si carica il **drink omaggio**. Alla 5ª/10ª/15ª presenza anche lo
  **shot** (`_papion_ogni()` = 5, uguale a `OGNI`). **La porta ora tiene accesa la fotocamera anche senza serata del sito**
  (striscia "Nessuna prevendita stasera · lo scanner legge i PR del PAPI-ON"); un biglietto letto così → "NESSUNA SERATA".
- **Bar** = `/admin/bar` (operatori/manager, come la porta): scansione → foto + nome → tre tasti **DRINK OMAGGIO / SHOT
  OMAGGIO / SCONTO 1 €**. Luka: *"il PR può ordinare 1 solo drink alla volta, prima di pagarlo se lo fa scannerizzare per
  avere 1 euro in meno che il barista applica prima di fare lo scontrino"* (drink da 7 € in su). **Conta il tocco, non la
  scansione**; sconto doppio entro 10 s = stesso drink (`gia`). Drink/shot al bar senza passaggio in cassa → la presenza
  la segna il bar (`da = 'bar'`). Valgono solo quella sera. QR non PR → "Non è un PR, gli shot delle liste dalla Porta".
- **Serata** = data della sera, dalle 12:00 alle 11:59 del giorno dopo (`_papion_serata()`), **non** gli eventi del sito.
- **Tavoli**: il PR segna sera, a nome di chi, budget € e/o bottiglie (Luka ha scelto "bottiglia/budget"; il nome l'ho
  aggiunto io). Può toglierli finché la sera non è passata e Luka non li ha segnati; Luka: venuto / non venuto.
- **App del PR** (Montserrat del logo, nero + `#E90A11`): pass con foto (la mette lui toccando il cerchio, R2
  `papion-pr/<id>/<x>.webp` via `/api/papion-pr/foto`, 512 px senza EXIF) e QR grande; "stasera" con drink/shot pronti o
  presi; **tessera a battiti** (5 battiti del logo, si accendono a ogni presenza); −1 € al bar; tavoli; "i tuoi numeri" a
  scontrino; ultime serate; tasto "Le tue prevendite" se Luka accende "fa anche prevendite 1%".
- **Incolla una lista** (17/11, Luka: *"non avrò tempo di attivarli tutti"*): un PR per riga, nome cognome numero in qualsiasi
  formato (`leggiRiga`: prima parola = nome, cifre = numero, doppioni per numero/nome scartati in giallo). In elenco chi non ha
  mai aperto l'app ha il **tasto verde in riga** ("mandata ✓" ricordato in `localStorage` del telefono di Luka).
- **Pannello** `/admin/papion-pr` (tile in dashboard): scheda PR (manda app, copia link, apri app, foto, modifica, attivo,
  prevendite 1%, presenza a mano / togli, tavoli, link nuovo, elimina) e scheda **Serate** (entrati, drink, shot, sconti,
  tavoli col budget). "app ✓" = aperta almeno una volta dall'icona sulla Home.
- Provato su PGlite **67/67**. Build ok, app fotografata. **61 DENTRO (17/11, incollato da Luka; `admin_papion_pr_lista` →
  42501, `papion_pr_app` → null).** Online verificato (link inventato → "Link non valido"). Baristi: servono come operatori (`/admin/regali`).

**MAIL SCRITTE MALE (13 nov, `lib/mail.ts`, `components/SuggerimentoMail.tsx`, commit 29617ce, NESSUNO SCRIPT).** Luka riceveva
"Indirizzo non trovato" per i codici: `matteospcassan@gmail` senza .com (il campo `type="email"` lo accetta, `/login` non
controllava niente). Ora `pulisciMail` (spazi, minuscole, virgola→punto) + `problemaMail` (blocca le incomplete) +
`correggiMail` ("Intendevi …?": fornitori noti con le loro estensioni vere, typo a distanza 1–2 tipo gmial/hotmial/liber, .con/.cm
→ .com; domini sconosciuti si toccano solo su .con/.comm…). Su **`/login`, `/unisciti`, `NuovoPR`** blocca anche il typo finché non
si preme "sì, correggi" o "no, è giusta"; **`/admin/login`** blocca solo le incomplete. Form con `noValidate`. Provato su 42 mail.
⚠️ `email.it`, `mail.com`, `tin.it`… sono veri: stanno in `FORNITORI`, se no diventavano gmail. Profili già iscritti con la mail
sbagliata NON sono corretti (non c'è una funzione admin per cambiare la mail).

**I PR SI ISCRIVONO DA SOLI ALLA SERATA (13 nov, `supabase/59_pr_iscrizione_libera.sql`, `/pr`, `/admin/pr`, commit 8c9f48b).**
Luka, creato un evento nuovo: *"dovrei attivare ogni PR che me lo richiede... ogni PR approvato abbia la possibilità di
auto-iscriversi all'evento e auto-aggiungersi le prime 5 prevendite... facile e che non faccia casini su altre funzioni"*.
- **Interruttore per serata** in `/admin/pr` → scheda PR, sopra "agganciati a questa serata": **iscrizione libera dei pr ·
  accesa/spenta** (+ "iscritti da soli: N"). **Spento di serie**: nessuna serata cambia finché Luka non lo accende.
  Tabella nuova **`pr_iscrizione_libera`** (riga = aperta), `admin_pr_iscrizione_libera(event)` / `admin_set_pr_iscrizione_libera(event, on)`.
- **Il PR** su `/pr` vede il riquadro verde **"serate aperte · iscriviti"** → tasto **"iscriviti · ricevi N prevendite"** →
  `pr_iscriviti(event)`: riga in `pr_serate` con `created_by 'da solo: <mail>'` + `pr_allocations` di `blocchetti_iniziali`
  (nota `dotazione di partenza · iscritto da solo`) + riga `pr_iscritto_da_solo` in `admin_log`. Esiti `ok:<n>`, `gia`,
  `chiusa` (spenta, passata, area chiusa, **festa staccata**: l'aggancio si toglie subito), `tolto`.
- **Regole:** chi Luka ha **sganciato** da quella serata (`pr_sgancia` in `admin_log`) non rientra da solo; **non raddoppia**
  (se su quella serata ha già avuto prevendite, `ok:0`); doppio tocco = una consegna (solo chi inserisce la riga consegna);
  admin e **account manager** non vedono niente (vendono già ovunque); clienti → Non autorizzato. Spegnendo, chi è dentro resta.
- **Nessuna funzione esistente riscritta.** `pr_serate_libere()` usa `_pr_agganciato` (ultima = 56) senza ridefinirla.
  ⚠️ Una festa staccata (lista omaggio) con l'interruttore acceso compare ai PR ma risponde "chiusa": non accenderlo lì.
- Provato su PGlite **44/44**. Build ok. Senza script: lista vuota per i PR, il tasto nel pannello dice cosa incollare.
**59 DENTRO (13/11, verificato: `pr_serate_libere` → 42501).** Poi Luka: *"le date free entry o iscrizioni shot non dovresti
neanche metterle lì a scelta per i PR"* → **`60_iscrizione_libera_senza_omaggi.sql`** (commit 65a7288): serata con **qualsiasi**
riga in `omaggio_liste` = mai iscrizione libera (spenta se accesa, `admin_set` → `omaggio`, `admin_pr_iscrizione_libera` ha la
colonna `omaggio` e il pannello nasconde il riquadro, PR non la vede, `pr_iscriviti` → `chiusa`). Agganci a mano intatti.
PGlite 53/53. **60 DENTRO (13/11, `?select=omaggio` → 42501).**

**DONNA OMAGGIO · CULTURE con gli SLINGS VEN 13/11 (5 nov, `supabase/56_culture_slings_13_novembre.sql`, `/slings`,
`/admin/slings`, commit f5acb40).** Luka: *"serve anche fare la prenotazione per le donne gratis e mettere 50 posti"*.
Copia di `/maldita7` con le parole della donna omaggio di `/maldita`: solo ragazze **18+**, lista `slings` **auto, 50 posti**
(dalla 51ª lista d'attesa), `tier_label 'OMAGGIO DONNA'`, QR = ingresso, in cassa **entro le 00:30** (prenotazioni e QR fino al
14/11 00:30), sorpresa spenta, casella "avvisatemi". Colore giallo della locandina `#e6fb05`, icona = cerchio 13/11 della
locandina, anteprima `public/slings/anteprima-slings.jpg`. **Il 56 ridefinisce `_pr_agganciato`** (ultima definizione ora è
il 56): la lista `slings` non stacca la serata dai PR (i ragazzi pagano). Serata del PAPI-ON del 13 se c'è, se no la crea
non pubblicata (`culture-slings-13-novembre`, 23:30). Collegata in dashboard, `LISTE_OMAGGIO`, `Torna`, `StatoCrew`,
`Notifiche`; NON in `FESTE_SENZA_PR`. Build ok, pagina fotografata. **56 DENTRO (5/11).** Poi Luka: *"metti 16+ la serata"* → **`57_slings_16.sql`**
(`eta_min` 16; il 56 nel repo ora dice già 16) + testi "serata 16+". **PENDING Luka: incollare il 57** (verifica: `omaggio_info` → `eta_min:16`).

**SVUOTA / ELIMINA ALBUM (3 nov, `supabase/55_album_svuota_elimina.sql`, `/api/foto/album`, `/admin/foto`).** Luka: *"ho sbagliato
un album nuovo... manca un tasto per cancellare tutto insieme e ricaricare"*. Nell'album aperto: **svuota · via tutte le foto** (l'album
resta) ed **elimina album**. `admin_album_svuota(id, elimina)` cancella davvero le righe (anche le foto già "tolte", richieste di
rimozione in cascata, copertina azzerata), riga in `admin_log`, torna quante foto (−1 = album sparito); poi la route cancella su R2
**tutta la cartella `<albumId>/`** (`cancellaCartellaR2`, anche orfani di caricamenti interrotti). Prima il DB, poi R2: se R2 non
risponde restano solo file orfani. Provato su PGlite **11/11**. **PENDING Luka: incollare il 55** (senza, il tasto dice cosa incollare).

**SHOT OMAGGIO · MALDITA SAB 7/11 (3 nov, `supabase/53_maldita_7_novembre.sql`, `/maldita7`, `/admin/maldita7`, commit 304e610).**
Luka: *"servirebbe il link nuovo per shottini di questo sabato con iscrizione solita"*. Copia di BACK TO 2010 (pagine,
icona, anteprima, `sw-maldita7.js`), con queste differenze:
- **Sabato i ragazzi pagano** (free entry solo donna entro le 00:30) → probabili prevendite PR. Il 43 staccava dai PR ogni
  serata con una lista omaggio: il **53 ridefinisce `_pr_agganciato`** (ultima definizione ora è il 53) e stacca solo le liste
  con `tier_label` **diverso da `'SHOT OMAGGIO'`**. MALDITA del 17 (OMAGGIO DONNA) resta staccata.
- Serata: quella del **PAPI-ON** del 7 se c'è (il filtro guarda il **locale**, il sabato lavora anche il PR1ME), se no la crea
  non pubblicata (`maldita-7-novembre`, 23:00). Lista `maldita7`, 18+, iscrizioni e QR fino all'**08/11 00:30** (ora scelta da
  me sulla locandina, da confermare con Luka), a mano, posti da decidere, testi WhatsApp già "vai dritto al bar".
- Testi: il QR **"non è l'ingresso"** (non più "in cassa non serve": i ragazzi in cassa ci passano per pagare).
- **Casella facoltativa "Avvisatemi su WhatsApp delle prossime serate del PAPI-ON"** (`p_promo`, colonna `promo` del 42 mai
  usata dal 6/10) + riga nell'informativa; nel CSV del pannello colonna **avvisatemi**. Luka (3/11): *"conserva sempre tutti
  i contatti e per cosa si erano iscritti che poi un giorno magari gli scriviamo a tutti"* → si può scrivere solo a chi l'ha spuntata.
- **Tolte dalla dashboard le liste del 17/10 e 30/10** (pagine ancora su `/admin/maldita`, `/admin/backto2010`); **nessun dato
  cancellato**: i contatti restano e si cercano in Membri (`LISTE_OMAGGIO`). Le loro informative dicevano "solo per questa
  serata": per scrivergli promo serve un consenso che non hanno dato.
- `FESTE_SENZA_PR` ora `maldita-official-opening` (non più ogni slug `maldita…`), così il 7/11 con PR compare nella c7.
- Provato su PGlite **21/21** (guardia, creazione al PAPI-ON, orari, rieseguibile, PR1ME+PAPI-ON stesso giorno, regola PR shot/
  donna/manager, permessi). Build ok. **53 DENTRO (3/11, verificato)** (`omaggio_info` con `{"p_slug":"maldita7"}` → una riga).
- **Shot anche ai minorenni, analcolico (3/11, `supabase/54_maldita7_anche_minorenni.sql`):** Luka: *"togli il 18+... lo diamo anche ai
  minorenni ma analcolico... non specificare niente"*. Lista `eta_min` 16; pagina senza età ("ragazzi e ragazze"). **Scanner del bar:**
  `SHOT OMAGGIO` + `minorenne` (anno di oggi − anno < 18, come sempre in porta) → schermo **viola ANALCOLICO · niente alcol**, 5,2 s.
  **PENDING Luka: incollare il 54.** Link in bio PAPI-ON aggiornato con MALDITA + tasto shot.

**VENDITA DEL PR SEGNATA DA LUKA · EX NABI 8 € (30 ott, `supabase/52_vendita_pr_prezzo_speciale.sql`, `/admin/pr`).**
Luka: *"chi aveva acquistato la prevendita di Nabi poteva avere l'ingresso a soli 8 euro... qualche pr ha fatto delle
prevendite a 8 euro, gli ho detto di non segnare nulla... segnare io quale pr ha venduto e a chi, e quella persona ha un
link come gli altri, solo calcolato a 8"*. Terzo tasto nel riquadro "Regala un ingresso": **venduta da un pr · prezzo
speciale** (ambra): menu PR (solo gli agganciati alla serata), "venduta a [8] €", "scritta [EX NABI]", poi i soliti nome,
cognome, anno, telefono. Il PR resta scelto per segnarne diverse di fila.
- `admin_vendita_pr(event, pr, nome, cognome, anno, telefono, importo=8, scritta='EX NABI', forza)`: biglietto **a nome
  del PR** (`pr_id`, `da_admin false`), `tier_id` null, `tier_label` = scritta (maiuscola), `prezzo` = importo, **`in_attesa`**
  poi `_pr_applica_credito` (valido subito se il PR ha già credito). Così porta (`non_pagato` finché non porta i soldi),
  dovuto, cruscotto, controllo conti, annullo/rimborso, punti e stelle funzionano **senza toccare niente**.
- **Il blocchetto non cala:** insieme al biglietto entra una consegna `+1` in `pr_allocations` con nota
  `"EX NABI 8 € · Nome Cognome (segnata dalla direzione)"` e `created_by` = mail di Luka: è anche la traccia nel registro
  dei soldi. ⚠️ Annullando uno di questi biglietti il `+1` resta: il PR si ritrova una prevendita in più in mano (si ritira).
- Esiti: `pr_sconosciuto`, `non_agganciato` (anche serate con lista omaggio, regola del 43), `dati_mancanti`, `anno_sbagliato`,
  `importo_sbagliato` (1–500), `scritta_sbagliata` (vuota, >40, o che inizia con PRENOTAZIONE: la porta la leggerebbe
  come "paga in cassa", vedi `inCassa`), `gia_presente` (forzabile). Il trigger del numero WhatsApp (41) non scatta: lo fa Luka.
- Sul biglietto del cliente esce "EX NABI · 8 €" (la pagina scrive `tier_label · prezzo`). Messaggio WhatsApp = "Ecco il
  tuo biglietto per…" (`testoOmaggio` con `vendita`). Nessuna fascia: i PR non la vedono e non possono venderla da soli.
- Provato su PGlite **34/34** con le funzioni vere copiate dagli script (rieseguibile, guardia, esiti, conto 15+8, blocchetto,
  cruscotto, incasso che accende tutto, credito → valida subito, doppione/forza, annullo con regola del 35, 41 intatto,
  registro, permessi anon). Build ok. Senza script il tasto dice cosa incollare.
**Decisione Luka, stesso giorno:** *"solo poche eccezioni per halloween poi basta"* → le fanno i PR con una **fascia normale
EX NABI 8 €** su Halloween (senza tetto). **Il 52 non serve e non è incollato**: il tasto resta e senza script dice cosa incollare.

**SHOT OMAGGIO · BACK TO 2010 30/10 (27 ott, `supabase/51_back_to_2010.sql`, `/backto2010`, `/admin/backto2010`).**
Luka: *"una registrazione online con la quale hanno uno shottino in omaggio se entrano fino all'1... come avevamo
fatto con gli omaggi l'altra volta, stessa modalità, mi serve un link nuovo"*. Venerdì 30 è **ingresso gratis per tutti
fino all'1** (DJ Deejlord + Darian, era CUBAN FLOW): il QR non regala l'ingresso, dice "è entrato entro l'1" e così sblocca lo
shot. **Stessa macchina di MALDITA, lista nuova** (`omaggio_liste` è già per slug): nessuna funzione nuova nel database.
- **Script 51:** usa la serata del 30 se c'è (se si chiama CUBAN FLOW la rinomina), se no la crea **non pubblicata**
  (`back-to-2010-30-ottobre`, PAPI-ON, 23:00); lista `backto2010`, **18+**, per tutti, `tier_label 'SHOT OMAGGIO'`,
  iscrizioni **e** QR fino al **31/10 01:00** (lezione del 48: Luka le vuole aperte fino all'ultimo), **sorpresa accesa di
  serie** (lo shot è il premio, non un extra), approvazione come MALDITA (**a mano, posti da decidere**). Rieseguibile:
  se la lista c'è non la tocca. Provato su PGlite **21/21** (iscrizione 2008 sì / 2009 no, approvazione → biglietto a
  zero con scadenza, shot prima di entrare `non_entrata`, dopo `ok`, poi `gia`, MALDITA intatta, rinomina CUBAN FLOW,
  guardia senza 42).
- **Pagine:** `/backto2010` e `/backto2010/<token>` sono **copie** di quelle MALDITA (i testi erano tutti al femminile e
  del 17), arancio della data delle macchinette (`#ff8a1f`) al posto del rosso, testa solo scritta finché non c'è la
  locandina; niente download della locandina sullo shot. `public/backto2010/` = icone e anteprima del link (fatte con
  Chrome da HTML, in Anton). `sw-backto2010.js` = copia di `sw-maldita.js`. `allOra()` in `lib/omaggio.ts` scrive
  "entro l'1" / "prima dell'1" / "fino all'1" (e "le 00:30" per le altre ore).
- **Pannello:** `app/admin/maldita/page.tsx` è diventato **`components/PannelloOmaggio.tsx`** (props `slug`, `sopra`, `csv`,
  `chi`); `/admin/maldita` e `/admin/backto2010` lo usano. **Una lista nuova = una riga in `LISTE_OMAGGIO`
  (`CercaPersone`), una tile in dashboard, il prefisso in `FESTE_SENZA_PR` e i tre posti che nascondono l'1%
  (`Torna`, `StatoCrew`, `Notifiche`).**
- **Porta:** niente da cambiare. Verde con "SHOT OMAGGIO"; dopo l'1 rosso "SCADUTO · l'omaggio valeva fino alle 01:00".
- **30/10 pomeriggio, Luka: "i baristi direttamente possono scannerizzare... sul biglietto andare diretto al bar"** (commit 846b08b,
  nessuno script). Il barista usa **`/admin/porta`** (serve un account operatore): la scansione al bar È il ritiro dello
  shot (`porta_checkin` brucia il QR una volta, dopo l'1 SCADUTO). Con `tier_label 'SHOT OMAGGIO'` lo scanner scrive
  **DAI LO SHOT 🥃 / SHOT GIÀ DATO · dato alle… / SCADUTO · lo shot valeva fino alle 01:00** (senza "l'ingresso si paga").
  Biglietto: "Vai dritto al bar · in cassa non serve"; tolto il tasto «il barista conferma lo shot» e il `sorpresa_testo`
  del DB (diceva "in cassa"). ⚠️ I testi WhatsApp nel pannello (`msg_conferma`) dicono ancora "in cassa": li cambia Luka.
- **Accesso dei baristi (30/10, commit fc7f771 + 7c4ea7d).** (1) `middleware.ts`: porta/scanner senza accesso → `/login?next=…`
  (prima `/admin/login`, che con `shouldCreateUser: false` non manda il codice a chi non ha mai usato il sito); su `/admin/login`
  rifiutato compare "Sei in porta o al bar? Entra da qui →". (2) **L'icona sulla schermata Home si apre sempre sulla pagina
  dove è stata aggiunta** (il sito non ha manifest): `/login` con `next=/admin…` e `/admin/login` ora, se c'è già una sessione
  con mail e i diritti, saltano dritti allo scanner/dashboard. Prima chiedevano mail e codice a ogni apertura.
**Script 51 DENTRO (27/10, verificato con `omaggio_info` → una riga, chiude 01:00).** In cassa Sharon (già operatrice).
PENDING Luka: decidere posti/automatica dal pannello · dare la locandina. Dopo la serata: cancellare i dati.

**PRENOTAZIONI · PAGA IN CASSA (24 ott, `supabase/50_prenotazioni.sql`, `/admin/pr`, `/admin/porta`).** Luka, la
mattina di LIL NAAY: *"prevendite che quando scannerizza la cassiera viene fuori quanto deve pagare in cassa... per
alcuni pr o collaboratori a cui non do l'omaggio ma un prezzo conveniente"*. Decisioni sue: **le crea solo lui dal
pannello** (come gli omaggi), **prezzo uno per serata**. Nel riquadro "Regala un ingresso" ci sono due tasti
**omaggio · gratis / prenotazione · paga in cassa**; con la seconda c'è la casella "in cassa paga [15] €" (vale
quello scritto, se no quello dell'ultima prenotazione della serata, se no 15; cambiarlo vale per le prossime).
- `admin_prenotazione(event, nome, cognome, anno, telefono, importo=15, forza)` = copia di `admin_omaggio` (36):
  biglietto **a zero euro** (fuori dai conti delle prevendite: i soldi li prende la cassa), `pr_id` null, già
  valido, **`tier_label = 'PRENOTAZIONE · 15 € IN CASSA'`**, `attivata_da = 'prenotazione'`. Esiti in più:
  `importo_sbagliato` (1–500, euro tondi).
- **Il prezzo viaggia nel nome della fascia apposta:** `porta_checkin` e `porta_lista` lo mandano già, quindi
  **le funzioni della porta non sono state toccate** e funziona anche offline. Il sito lo legge con
  **`inCassa()` in `lib/biglietto-cliente.ts`** (regex sulla scritta esatta): se cambia la scritta nello script,
  va cambiata lì. ⚠️ La regola "prezzo = 0 → omaggio" ora ha un'eccezione: a zero euro con quella scritta è una
  prenotazione.
- **Porta:** su `ok` con prenotazione lo schermo è **azzurro** (`bg-sky-400`), "PAGA 15 € · in cassa" gigante,
  resta 5,2 s (non 1,2) o fino al tocco. **Biglietto del cliente:** "all'ingresso paghi 15 € in cassa"; messaggio
  WhatsApp "Ecco la tua prenotazione… All'ingresso paghi 15 € in cassa" (anche dal tasto whatsapp della lista).
- **Pannello:** le prenotazioni non contano né fra gli omaggi né fra le vendute; sotto le tessere c'è il riquadro
  azzurro "N prenotazioni · entrate M: la cassa deve avere X €" (solo le entrate).
- Provato su PGlite **23/23** (guardia, etichetta, prezzo zero, doppioni/forza, importi, porta ok/già entrato/
  altra serata, permessi anon, regex del sito sulle etichette vere). Build ok. Senza script il tasto dice cosa incollare.
**`50` INCOLLATO da Luka il 24 ott mattina** (da fuori: `admin_prenotazione` risponde `42501` alla chiave anon = c'è).

**IL RIENTRO SBATTEVA SUI PROFILI CANCELLATI (16 ott, `supabase/47_rientro_scavalca_cancellati.sql`, commit fb673d4).**
Ludovica (`ludo_rob`, PR, 13 biglietti) metteva mail e codice e leggeva "non risulti iscritta". Sul suo accesso
con la mail c'era un **profilo cancellato** (la cancellazione — `delete_my_profile` o "elimina" del 46 — lascia la
riga con `deleted_at`): `link_email_account` trovava quello vero e provava a spostarlo sullo stesso id → chiave
doppia → errore → il sito lo leggeva come "non ti conosco". **Lei sistemata a mano il 16 ott** (scambio: il morto
sull'accesso anonimo vecchio, il vero sulla mail; risultato "SISTEMATA ✓"). Il 47 fa lo stesso scambio dentro
`link_email_account` (accesso di passaggio in `auth.users` creato e tolto nella stessa chiamata), provato su PGlite
13/13; in fondo elenca chi oggi è bloccato così. **Sito:** `/unisciti` e `/pr` ora distinguono l'**errore** (codice
pieno) dal "mail di nessuno": dicono "ti abbiamo trovato, scrivi a Luka, non iscriverti di nuovo" col codice.
**Regola: un errore di `link_email_account` non è mai "non sei iscritto".** Diagnosi senza service key: query di
sola lettura su `auth.users` + `profiles` incollata da Luka (accesso con mail "ha il suo profilo" ma profilo vero
"attaccato a: accesso anonimo" = questo caso). **47 INCOLLATO il 19 nov** (sbloccati alessandro, azzu, giulietta).

**LA RICERCA STA NELLA DASHBOARD (16 ott, `components/CercaPersone.tsx`, NESSUNO SCRIPT).** Luka, il giorno dopo
`/admin/cerca`: *"dovrebbe essere messo nella pagina iniziale dell'admin sotto TUTTI I MEMBRI... così posso cercare
direttamente sia su tutti sia su una categoria specifica e da lì posso fare tutto... ci evita una casella in più"*.
Ora la scheda **Membri** della dashboard è `CercaPersone`: i filtri di prima (tutti · staff · candidati · clienti ·
rifiutati) **+ "non iscritti"** (solo biglietto o MALDITA, `tipoPersona` in `lib/persone.ts`), la casella che cerca
**dentro il filtro scelto**, e senza niente scritto la categoria intera dal più recente, 60 alla volta ("mostra altri").
Ogni riga apre la scheda (si scende fino a lei, "torna alla lista" riporta al punto di prima) con tutto quello di
prima + **"modifica alias"** (`admin_update_alias`, era il tasto Edit della lista) ed **elimina** (script 46, che
sostituisce il vecchio Del = `admin_delete_member`, più completo). Tolti: tile "Cerca una persona", link nel resto del
pannello, tasto **cerca** della `BarraAdmin`; `/admin/cerca` ora rimanda alla dashboard. I biglietti `cancellato`
(persone eliminate) non diventano una persona. La lista della dashboard ha `px-4`: la casella fissa usa `-mx-4 px-4`.

**ELIMINARE UNA PERSONA (15 ott sera, `supabase/46_elimina_persona.sql`, tasto in fondo alla scheda di `/admin/cerca`).**
Luka: *"quando trovo un cliente o un iscritto o pr devo aver la possibilità di eliminarlo tutto con le sue info"*; sui
biglietti ancora validi: *"lo annulli ma mi avvisi che cosa sta succedendo"*. Il tasto apre un riquadro che dice riga per
riga cosa succede (profilo, biglietti, MALDITA, e in giallo **i biglietti che verranno annullati**), poi "sì, elimina
tutto". `admin_elimina_persona(profili[], biglietti[], richieste[])`, tutto o niente:
- **PR o manager con soldi aperti → si ferma** (`soldi_aperti:<alias>:<importo>` se su una serata venduto ≠ portato,
  `manager_con_soldi:…` se `am_movimenti` non è a zero): quei soldi resterebbero senza un nome. La pagina lo spiega.
- **Biglietti:** nome → `cancellato`, cognome vuoto, telefono via, **la riga resta** (conti dei PR e della serata
  intatti, il registro dei soldi non si tocca). Quelli **attivi/in attesa di serate non finite si annullano** con
  `admin_presale_annulla` (rimborso al PR e avviso manager come sempre; il nome sparisce prima, così la nota del
  rimborso non lo porta). Serate passate: solo anonimizzati. Si aggiunge da solo il biglietto dell'omaggio MALDITA.
- **MALDITA:** la richiesta si cancella. **Profilo:** come `delete_my_profile` + nome, numero, sesso, risposte crew,
  ruolo → public; via pass, `pr_ingressi`, `pr_serate`, `account_managers`, `direzione_messaggi`. Le foto le toglie la
  pagina dallo storage. Tessera, chat con altri, poke e regali restano (firmati `cancellato_N`). Riga in `admin_log`.
- Provato su PGlite **19/19** (guardia, anonimizzazione, annullo solo futuri, rimborso 15 € senza nome nella nota,
  MALDITA, PR con 15 € aperti rifiutato senza toccare niente, manager con 10 € rifiutato, PR a posto eliminato coi
  registri interi, chiamata vuota, rieseguibile, anon senza permesso). Senza script il tasto dice cosa incollare.
**`46` INCOLLATO da Luka il 15 ott sera** (da fuori: `admin_elimina_persona` risponde 42501 alla chiave anon = c'è).

**CERCA UNA PERSONA (15 ott, `/admin/cerca`, `lib/persone.ts`, NESSUNO SCRIPT).** Luka: *"devo poter cercare per
nome anche tra i clienti o numero... così raggiungo velocemente i profili e trovo tutte le info anche di quello"*.
Lo staff si cercava (`/admin/crew`), i biglietti una serata alla volta (`/admin/pr`), i clienti da nessuna parte.
**Un cliente non sta in un posto solo:** iscritto al sito = alias + mail (niente nome né telefono); nome, cognome,
anno e numero stanno sui **biglietti**; le ragazze MALDITA nelle `omaggio_richieste`. La pagina legge tutto con le
funzioni che c'erano già (`admin_members`, `admin_crew_answers`/`admin_crew_requests` per i numeri dello staff,
`admin_pr_eventi` + `admin_presales` **per ogni serata**, `admin_omaggio_richieste` per `LISTE_OMAGGIO`) e lo mette
insieme **per nome** (parole in ordine, senza accenti/apostrofi: "Rossi Mario" = "Mario Rossi"), **mai per telefono**:
un PR mette il suo numero su più biglietti di amici. Un profilo si unisce a una persona solo se il **nome vero**
coincide. Ricerca: ogni parola deve esserci; nome, cognome, telefono (con/senza +39, con spazi), alias, mail,
tessera (#55, 0055), Instagram. **Scheda:** età, numeri con whatsapp/chiama, totali (biglietti, entrato, spesi,
omaggi), PR che gli hanno venduto, biglietti di tutte le serate (con whatsapp · copia link · apri sulle serate non
passate, delega della serata letta all'apertura), MALDITA, profilo sul sito (tessera, mail, portato da / ha portato,
"apri nello staff" = `/admin/crew?cerca=<alias>`), "stesso numero anche per". Tasto **cerca** nella `BarraAdmin`
(ogni pagina del pannello) e riquadro in dashboard. Solo admin (middleware + GuardiaAdmin, come tutto `/admin`).
Logica provata 15/15 con dati finti; pagina fotografata a 390px in un iframe (⚠️ Chrome headless non scende sotto
500px di finestra: `--window-size=390` taglia, non stringe).
**Decisione Luka (15 ott): agli iscritti semplici NON si chiedono nome né telefono** (né obbligatori né facoltativi):
si trovano per alias, mail o tessera. Non riproporlo.

**PORTA PIÙ VELOCE, NIENTE DELEGA ALLO SCANNER (15 ott, `/admin/porta`, NESSUNO SCRIPT).** Luka, prima di MALDITA e
DAY-OFF: *"la delega non deve chiederla lo scanner, la chiede la sicurezza all'ingresso... la scannerizzazione dev'essere
il più veloce possibile"*. Tolti i riquadri "Meno di 16 anni · documento + delega" e "Minorenne · documento" dal
verde e il tag under 16 dalla ricerca (il DB manda ancora `under16`/`minorenne`, la pagina li ignora). **La fotocamera non
si spegne più a ogni esito**: l'esito è un livello sopra (`z-20`), prima a ogni persona si fermava e ripartiva (~1 s,
di più su iPhone). Verde **1,2 s** (era 2,6 + l'attesa del riepilogo, ora non aspettato); rossi/gialli 5,2 s, tocco =
chiude. Stesso QR ignorato per 4 s dopo l'esito (`ultimoQR`), così non torna "già entrato"; un timer solo
(`timerEsito`, `chiudiEsito`) perché un tocco + timer vecchio chiudeva l'esito della persona dopo.
**Operatori nuovi:** email in `/admin/regali` → operatori, poi entrano da **`/login?next=/admin/porta`** — `/admin/login`
ha `shouldCreateUser: false` e rifiuta chi non ha mai usato il sito.

**NOMI DEL PR E RICERCA BIGLIETTI (13 ott, `/admin/pr`, NESSUNO SCRIPT).** Luka: *"nella scheda del pr con
tutti i dettagli mi servirebbe vedere i pr che ha aggiunto che non trovo... e quando cerco tra tutte le
prevendite vendute devo poter cercare tramite nome/cognome"*. Letto come: i **nominativi** (biglietti) messi
dal PR. Aprendo un PR, in fondo c'è **"i nomi che ha messo · questa serata"** con il conto per stato e
l'elenco (ora, telefono, annulla); il filtro è `pr_alias === alias` (alias unico, `admin_presales` non porta
`pr_id`). La scheda **Biglietti** ha la casella **"cerca per nome, cognome, PR o telefono"**: ogni parola
deve esserci, senza maiuscole né accenti, anche girato ("rossi mario"). Solo la serata scelta in alto.
La riga del biglietto è il componente `RigaBiglietto`, uguale nei due posti.
**Subito dopo (commit a46a1e9):** *"il pr dice che non trova il link da mandare al cliente... e nemmeno io"*. Il PR
aveva solo "rimanda"/"vedi" in corpo 9 in fondo alla pagina, nessun "copia link"; il pannello niente. Ora ogni nome
(in `/pr/[evento]` e nelle due liste del pannello) ha **`components/MandaBiglietto.tsx`: whatsapp · copia link ·
apri**. Messaggio, link e numero del cliente stanno in **`lib/biglietto-cliente.ts`** (`messaggioBiglietto`, prima
copia locale nella pagina del PR): il pannello manda lo stesso testo del PR, delega compresa. `copia()` se il
telefono non lascia copiare apre una finestrella col link. In `/pr/[evento]` il tasto in alto è **"i tuoi biglietti ·
rimanda il link"** e sopra i 5 nomi c'è la ricerca (`cercaBiglietti`, condivisa).

**MENU BOTTIGLIE PAPI-ON SU `/papion` (12 ott, commit 57bee88).** Luka: *"caricalo e dammi il link che mi
faccio io il qr code"* — il QR va sui tavoli. Pagina staccata come `/maldita` (fondo nero, niente tasto
indietro né avvisi dell'1%): solo la grafica `public/papion/menu-bottiglie.webp` (da `Menu Papion 2026:27`),
anteprima del link `anteprima-menu.jpg`. **Per cambiare il menu si sostituisce il webp.** Solo da guardare:
non c'entra con gli ordini dal tavolo del gestionale (`/t/<codice>`). Link per il QR:
`https://www.unpercento.it/papion` (diretto su www, senza il salto dell'apex).

**FASCIA NASCOSTA AI PR (8 ott, `supabase/45_fascia_nascosta.sql`).** Luka sulla serata di Nabi aveva fatto
una fascia unica **UOMO-DONNA 15 €** (stesso prezzo) e così non sapeva chi è uomo e chi donna; 29 biglietti già
fatti, *"va bene così"*, ma da ora vuole UOMO 15 e DONNA 15 e la vecchia **disattivata e sparita**. Non si poteva:
`admin_tier_elimina` risponde `in_uso` e un tetto = vendute fa partire l'avviso rosso "finite, paga in cassa".
- Colonna **`event_tiers.nascosta`** + `admin_tier_nascondi(tier, bool)`; in `/admin/pr` → Prezzi ogni fascia ha
  **"nascondi ai pr" / "rimetti in vendita"** (barrata, con "N già fatte"); niente tasto "ultime 13" per lei.
- **`pr_fasce` ultima definizione = il 45** (era il 18): colonna in più `nascosta`; ai PR/manager la fascia
  nascosta non arriva, all'admin sì e `/pr/[evento]` la scarta (non la vende nemmeno la direzione).
- Trigger **`presales_fascia_nascosta`** (before insert, come il 41): biglietto nuovo su fascia nascosta →
  `fascia_nascosta`, per tutti; la pagina lo dice e rilegge i prezzi. I biglietti già fatti non cambiano.
- **La fascia non si preseleziona più se ce n'è più d'una**, e dopo ogni vendita si azzera: con UOMO/DONNA allo
  stesso prezzo chi va di fretta lascerebbe la prima e il dato sarebbe falso.
- Provato su PGlite **12/12** (rieseguibile, guardia admin, PR vede 2 fasce, 29 vecchi contati, rifiuto, omaggi
  senza fascia passano, rimessa in vendita). Il sito regge senza script (niente si nasconde, il tasto dice cosa manca).
**`45` INCOLLATO da Luka l’8 ott (verificato da fuori).** La serata è "DAY-OFF La Domenica Pomeriggio con NABI", fascia "Uomo e Donna". Uomo 15 e Donna 15 aggiunte e vecchia nascosta da Luka l’8 ott (detto da lui: da fuori non si vede). Il tasto all’inizio non c’era: Safari aveva la pagina vecchia, si risolve ricaricando.

**I PR NON RIENTRAVANO PIÙ (7 ott, `supabase/44_rientro_tabelle_nuove.sql`).** Luka: *"ho pr che dicono
che non riescono ad entrare più, che il sito non li riconosce"*. Stesso buco del 24, rinato: le tabelle
nate **dopo** il 24 avevano chiavi verso `profiles` **senza `on update cascade`** — `pr_serate` (39, ogni
PR ha una riga da quando sono tutti su Halloween), `account_managers` e `am_movimenti` (32),
`direzione_messaggi` (37). `link_email_account()` cambia l'id del profilo → Postgres rifiuta → `/pr` dice
"Mail sbagliata?" anche con la mail giusta. In più `am_movimenti` aveva il blocco "niente modifiche" che
fermava anche la cascata: ora lascia passare **solo** il cambio di persona (`am_id`/`da_pr`), come il 25.
Provato su Postgres finto (PGlite): **18/18** (prima del 44 fallisce come dal vivo, dopo rientrano PR e
manager, importi e cancellazioni restano vietati, si può rieseguire).
**REGOLA: ogni tabella nuova che punta a `profiles` nasce con `on update cascade`** (o si riesegue il 44),
e se ha un trigger anti-modifica deve lasciar passare il cambio di persona.
**`44` INCOLLATO da Luka il 7 ott (controllo finale = 0).** Chi vedeva "Mail sbagliata?" riapre "Le tue prevendite" e basta. (Al primo tentativo aveva incollato per sbaglio `supabase-tavoli.sql` del gestionale nell'1%: errore `mio_ruolo()`, tutto annullato, niente rimasto: verificato.)

**GIRO DI CONTROLLO PR E UTENTI (7 ott, commit dca3f5f).** Luka, dopo il buco del rientro con `next`:
*"non ce ne sono altri per i pr e gli utenti?"*.
- **Le 251 chiamate `rpc(...)` del sito provate sul database vero** (GET = transazione in sola lettura,
  nessuna scrittura; `PGRST202` = nome/parametri sbagliati): **0 sbagliate**. Mancano solo `signups_open`
  / `admin_set_signups` (`iscrizioni.sql`, mai incollato, voluto). Nessuna funzione dà dati a un anonimo.
- **`/pr` si ripara da sola:** sessione senza profilo → `link_email_account`; se non trova niente
  dice "Mail sbagliata?" (con la mail usata) o "Rientra" (anonimo orfano: iscritto da Safari, poi
  rientrato dall'app) col tasto che esce e porta a `/login?next=/pr`. Prima: "area riservata" senza
  uscita. `/pr/[evento]` su "Non autorizzato" rimanda a `/pr`.
- **⚠️ Il biglietto del cliente spariva in porta:** la pagina si rilegge ogni 20s e a un giro senza
  campo faceva `setB(null)` → "Biglietto non trovato" e niente QR. Ora un errore tiene quello a schermo,
  copia in `localStorage` (`biglietto_<token>`), "Niente connessione" solo se non c'è mai stato.
- **Senza campo niente rimandi a login/iscrizione:** `/pr`, `/pr/[evento]`, `/pass` usano
  `getSession()` (telefono) e non `getUser()` (server). Pass del PR (`pr_ingresso_<evento>`) e QR dello
  stand (`pass_<id>`) dall'ultima copia. **Regola: errore con `code` vuoto = rete** (postgrest-js),
  con codice = database. Il QR del pass PR non resta più bianco dopo una vendita (deps del canvas).
- Gli avvisi del linter `set-state-in-effect` / `impure function` in login, crew, pr/[evento], pass
  **c'erano già**: non sono di questo giro.

**UN PR SI AGGIUNGE A MANO DAL PANNELLO (7 ott, `components/NuovoPR.tsx`, commit b8e763d). NESSUNO SCRIPT.**
Luka: *"dalla dashboard aggiungere io direttamente un pr nuovo e automaticamente attivarlo con
prevendite mandandogli il messaggio direttamente... senza dirgli di iscriversi dal sito e fare tutto
il percorso"*. In `/admin/crew`, in cima, **"+ Aggiungi un PR a mano"**: nome e cognome, WhatsApp, **mail
(obbligatoria: è quella con cui entra)**, alias facoltativo (vuoto → `marco.r`, col numerino se preso:
niente nome intero sul Muro), serata. **"Crea e attiva"** → stesso riquadro "è dentro" dell'approvazione,
col tasto del benvenuto.
- **Come lo crea senza service key:** un client Supabase **a parte** (`persistSession: false`,
  `storageKey: "pr-a-mano"`, non tocca la sessione di Luka) fa `signInAnonymously` e chiama `join_public`
  come una candidatura (`p_crew_answers = {a_mano: <data>}` = il segno, letto da `aMano()` nella pagina:
  la scheda dice "aggiunto a mano, niente questionario"); poi Luka, col suo client, `admin_approve_crew`
  sulla serata → agganci + prevendite di partenza identici all'approvazione normale.
- **Mail già sul sito** (cliente o candidato) → conferma e **si promuove quel profilo**
  (`admin_set_numero` + `admin_approve_crew`), niente doppioni. Già PR → lo dice e si ferma.
- **Il PR entra** da `/login?next=/pr` con la mail e il codice: `link_email_account` riattacca il profilo
  al suo accesso. ⚠️ **Prima con `next` il collegamento veniva saltato** (sia `/login` col codice sia
  `/auth/callback`): al primo accesso un PR arrivava su `/pr` come uno sconosciuto. Ora lo fanno tutti e
  due prima di andare (non per `/admin`). Vale anche per i PR iscritti normalmente che rientrano da `/pr`.
- **Benvenuto:** `messaggioBenvenutoPR(nome, serate, emailAMano)` — col terzo parametro aggiunge
  "COME ENTRI (una volta sola)" con la mail e il link; anche dalla lista "Da scrivere su WhatsApp".
- **WhatsApp senza API: il messaggio non parte da solo**, si apre già scritto e Luka preme invio.
- Provato: `join_public` dal vivo col client usa e getta e un numero finto → `numero_non_valido`
  (firma giusta, niente salvato); modulo fotografato; build ok; chunk nuovo online.

**DONNA OMAGGIO · MALDITA 17/10 — PAGINA DEDICATA (6 ott, `supabase/42_omaggio_donne.sql`, commit 961ce92).**
Luka, per l'apertura del nuovo PAPI-ON (sab 17 ott, MALDITA · OFFICIAL OPENING): *"diamo solo TOT
posti omaggio a donne che entrano entro le 00:30 facendosi scannerizzare... una cosa staccata
dedicata... un servizio che unpercento.it fa per la serata del 17... qui non ci sono PR né
prevendite né eccezioni"*. Decisioni sue: **posti li decide lui** (dal pannello), **16+**,
**00:30 senza tolleranza**, iscrizioni **fino a venerdì 16 alle 23:59**, scansiona **la cassiera**
(serve che sia operatrice), approvazione **con tutte le opzioni**, e la possibilità di **scrivere
a tutte e offrire uno shot a sorpresa** in cambio della locandina nelle storie IG.
- **`/maldita`** (pubblica, grafica della serata = `public/maldita/`, locandina v5 dai Download,
  niente 1%: fondo nero sopra il Backdrop, niente tasto "indietro" in `Torna.tsx`): modulo nome,
  cognome, data di nascita (3 menu), WhatsApp (regola `_numero_whatsapp` del 41), Instagram
  facoltativo, privacy obbligatoria (titolare QFB) + "avvisatemi delle prossime" facoltativa.
  Campo trappola contro i programmi, e nel DB max 10 iscrizioni l'ora dalla stessa rete.
- **`/maldita/<token>`** (pagina personale, noindex): in attesa / lista d'attesa / non confermata /
  QR con "valido solo entro le 00:30" / "sei entrata alle…". Si aggiorna ogni 20s. Con la
  **sorpresa** accesa mostra lo shot, il tasto per scaricare la locandina
  (`locandina-maldita-papion.jpg`) e, una volta dentro, **"il barista conferma lo shot"** (uno a testa,
  `omaggio_shot` lo dà solo a chi ha il QR già usato in porta).
- **La pagina personale si mette sulla schermata Home (6 ott, commit 3291a25).** Luka: *"non si può
  dirgli di aggiungerla alla Home? così ce l'hanno lì con la luce del colore giusto"*. `[token]/layout.tsx`
  ha `generateMetadata` con icona propria (`public/maldita/apple-touch-icon.png`, Armando + OPENING), nome
  **MALDITA** e un **manifest per ragazza** (`/maldita/<token>/manifest`, `start_url` = la sua pagina, token
  validato `^[0-9a-f]{20}$`). Riquadro con le istruzioni giuste per telefono (iPhone: Condividi → Aggiungi;
  Android: `beforeinstallprompt` o menu ⋮; dentro Instagram/FB/TikTok: apri nel browser), nascosto se è già
  installata. **Luce** dello stato (gialla attesa, verde confermata/dentro, rossa scaduto). **Senza campo**:
  ultima copia in `localStorage` (`maldita_mia_<token>`) + `public/sw-maldita.js` (scope `/maldita/`,
  network-first come `sw-porta.js`). La conferma non promette più un WhatsApp. ⚠️ La luce cambia quando
  la apre: **non suona**. Con l'approvazione automatica il QR c'è subito e l'invio non serve.
- **`/admin/maldita`** (tile in dashboard): numeri, interruttore iscrizioni, posti, **modo "a mano"
  o "automatica"** (approvata appena si iscrive finché ci sono posti; passando ad automatica
  riempie subito i posti con chi aspetta), "riempi i posti liberi in ordine d'arrivo", elenco con
  filtri, ricerca, **azioni in blocco** (solo sulle righe visibili), messaggi WhatsApp **1 · conferma
  col QR** e **2 · sorpresa shot** (testi modificabili con `{nome}` `{link}` `{tag}`, tasto
  "prossima → apri WhatsApp" che segna da solo `conferma_at`/`sorpresa_at`), CSV per Excel.
  ⚠️ WhatsApp senza API: **un messaggio = un tocco** (wa.me), per centinaia di ragazze è lavoro.
- **Database:** `omaggio_liste` (slug `maldita`, `posti` null = da decidere, `modo`, `chiude_at`,
  `valido_fino`, testi) e `omaggio_richieste` (stati `in_attesa`/`lista_attesa`/`approvata`/
  `rifiutata`, unico per telefono). Approvare = **omaggio vero in `presales`** (prezzo 0, `pr_id`
  null, `tier_label 'OMAGGIO DONNA'`) con la colonna nuova **`presales.valido_fino`**. Lucchetto
  per lista (`pg_advisory_xact_lock`) contro i posti sforati. Stesso numero + stessi dati → le
  ridà la sua pagina; dati diversi → `numero_usato` (nessuno ruba il QR di un'altra col numero).
  La serata è creata **non pubblicata** (`maldita-official-opening-17-ottobre`, locale PAPI_ON):
  non compare nell'1%, compare in porta.
- **Porta:** `porta_checkin` (copiata dal 40) risponde **`scaduto`** dopo `valido_fino` e **non
  brucia** il biglietto; `porta_lista` porta `valido_fino` (cambiata forma: drop + create), così
  anche offline `validaOffline` dice SCADUTO (con l'ora del telefono). Schermata rossa "SCADUTO ·
  l'omaggio valeva fino alle 00:30, adesso l'ingresso si paga".
- **Provato:** script su un Postgres locale con finto Supabase — **53 controlli su 53** (guardia,
  orari Roma, 16 anni al giorno esatto, doppioni, posti, lista d'attesa, auto, porta, scaduto,
  shot, rifiuta/attesa, chiusura, freno anti-raffica); pagine fotografate a 390px con dati finti.
  ⚠️ Gotcha visto qui: in `globals.css` **`img { height: auto }` è fuori dai layer** e batte `h-24`:
  per le misure di un'immagine usare `style`. E `riempi i {n} posti … d&apos;arrivo` perdeva lo
  spazio dopo `{n}`: con un'entità HTML nella stessa riga meglio una template string.
**`42_omaggio_donne.sql` INCOLLATO e verificato il 6 ott sera** (da fuori: `omaggio_info` dà la riga, le
`admin_*` dicono Non autorizzato, `_omaggio_approva` 42501, tabella illeggibile). **Decisione Luka (6 ott):**
nessuna notifica e nessun WhatsApp di conferma — *"si devono aggiornare loro"*: la pagina dice «attendi
l'approvazione · ricontrolla tu questa pagina»; **il primo messaggio che parte è quello dello shot** (tab
di serie nel pannello, contiene già il link alla pagina). Testo dello shot e cassiera: da fare più avanti.
**43 (6 ott, `supabase/43_maldita_staccata.sql`):** `_pr_agganciato` è **falsa per ogni serata con una
lista omaggio** → né PR né account manager vedono/vendono/ricevono blocchetti su MALDITA (prima i manager,
liberi su tutto, l'avrebbero vista); `omaggio_iscrivi` frena a **60/ora per rete** (era 10: CGNAT dei
telefoni). **`supabase/MALDITA_cancella_prove.sql`**: cancella le prove di Luka prima di pubblicare, si
rifiuta sopra le 10 iscritte; tocca solo i presales `OMAGGIO DONNA`. Provati in locale (14/14).
**PENDING Luka: incollare il 43**, provare, poi incollare `MALDITA_cancella_prove.sql` e pubblicare.
**Modulo accorciato (6 ott sera, commit b783c1f).** Luka: *"metti solo anno di nascita... togli avvisatemi
delle prossime... togli anche pagina IG"*. Ora: nome, cognome, **anno** (menu, dal 2010 in giù), WhatsApp,
privacy. L'anno si manda come `AAAA-01-01`: il DB (invariato) ammette le nate **entro il 2010** e i doppioni
si riconoscono su nome+cognome+anno. `p_instagram`/`p_promo` partono null/false (colonne restano).
Informativa: dati solo per questa serata. Pill dell'1% e annuncio crew nascosti su `/maldita` (ac87a4c).
**Icona della app = PAPI-ON OPENING (6 ott, commit 8dfc0db)**, mandata da Luka: ritaglio 960/1080 centrato
(logo e OPENING più grandi, lontani dagli angoli iOS) → `public/maldita/icona-180|192|512.png`, costanti
`ICONA_*` in `lib/omaggio.ts`. Ora anche `/maldita` (pubblica) ha icona e nome MALDITA, non l'1%. Chi aveva
già messo l'icona vecchia (Armando) la deve togliere e rimettere: iOS non aggiorna le icone già sulla Home.
**Anteprima del link orizzontale (6 ott, commit 7edf95b):** Luka: *"si vede male, è in formato storia e
rimane tutto vuoto ai lati"*. `public/maldita/anteprima-maldita.jpg` 1200×630, composta con Chrome headless da
un HTML (fondo = locandina sfocata, locandina a sinistra, a destra DONNA OMAGGIO / ENTRO LE 00:30 in Anton).
Nome file nuovo; le app tengono in memoria l'anteprima di un link: per vederla subito, link con `?ig` in fondo.
**PENDING Luka:** scrivere i **posti** nel pannello · dare il **profilo Instagram** da
taggare · far diventare **operatrice la cassiera** (sua email in `/admin/regali` → operatori).
Verifica da fuori: `omaggio_info` con `{"p_slug":"maldita"}` → una riga = c'è, `PGRST202` = manca.
**Dopo la serata:** i dati servono solo per questa serata (lo dice l'informativa): poi vanno cancellati.

**OGNI PR HA UN NUMERO WHATSAPP, E LUKA GLI MANDA IL BENVENUTO (6 ott, `supabase/41_whatsapp_pr.sql`,
`lib/whatsapp.ts`).** Luka: prima attivava lui ogni PR scrivendogli su WhatsApp, quindi *"avevo
sempre una conversazione aperta con ogni PR"*; con le candidature dal sito *"potrebbe esserci un pr
con cui non ho contatto diretto"*. Ora:
- **chi si candida allo staff lascia il numero WhatsApp** (obbligatorio, `/unisciti` sotto il nome
  vero); `join_public` ha `p_telefono` in fondo (default null, la firma vecchia è droppata) e lo
  valida solo per le candidature. Il numero sta in **`profiles.phone`** (colonna del primo giorno,
  mai riempita) sempre come `+` e cifre: regola **`_numero_whatsapp()` nel DB = `normalizzaNumero()`
  in `lib/whatsapp.ts`**, se si cambia una si cambia l'altra (3xx senza prefisso → +39; 0… senza
  prefisso → rifiutato, si chiede il +). Un numero non può stare su due profili;
- **senza numero il PR non vende**: trigger `presales_serve_numero` (before insert su `presales`,
  scatta solo se `pr_id = auth.uid()` e il profilo non ha `phone`) → `serve_numero`. Non tocca
  `pr_vendi` (resta quella del 39), direzione e omaggi passano. Su `/pr` chi non ha il numero vede
  prima `components/ChiediNumero.tsx` (`pr_mio_numero` / `set_mio_numero`), una volta sola;
  `/pr/[evento]` su `serve_numero` rimanda a `/pr`. **Decisione Luka: i PR già dentro NON si
  riapprovano**, scrivono il numero e continuano;
- **il benvenuto su WhatsApp** (`messaggioBenvenutoPR`, testo in `lib/whatsapp.ts`): in
  `/admin/crew` approvando esce il riquadro "è dentro" col tasto verde che apre `wa.me` col
  messaggio già scritto (serata + come funziona: link `/pr`, Rientra con la mail, soldi prima,
  biglietto su WhatsApp, consegna soldi, non rimborsabile ma cedibile, punti e stelle). In cima alla
  pagina **"Da scrivere su WhatsApp"**: la crew col numero a cui Luka non ha ancora scritto
  (`profiles.whatsapp_scritto_at`, segnato da `admin_whatsapp_scritto`), con "già in chat ✓" per
  chi aveva già una chat; sotto, chiusi, quelli che il numero non l'hanno ancora messo, con "metti
  numero" (`admin_set_numero`, anche "correggi" nella scheda di ognuno). **Non blocca nessuno**: è
  il promemoria di Luka. Cambiare numero azzera "scritto". Le candidature mostrano il numero col
  link alla chat, per fargli domande prima di decidere.
`admin_crew_requests` e `admin_crew_answers` cambiano forma (droppate e rifatte; la seconda porta
anche `serate` = nomi delle serate agganciate non passate). Il sito regge senza lo script (niente
blocco, niente lista, l'iscrizione riprova senza numero su `PGRST202`). Privacy: una riga sui dati
dei candidati. Sintassi controllata con `pglast`.
**`41_whatsapp_pr.sql` incollato da Luka il 6 ott** (insieme al 40): da fuori tutte le funzioni nuove
esistono e rifiutano la chiave anon (`42501`), `join_public` risponde con `p_telefono`.

**L'INGRESSO DEL PR HA UN NUMERO PER OGNI SERATA (5 ott, `supabase/40_ingresso_pr_per_serata.sql`).**
Luka: l'ingresso omaggio a chi ha venduto **una** prevendita *"va bene per la domenica, ma per
Halloween sono 10 mentre per LIL NAAY 5"*. Prima il numero era uno solo
(`prevendite_config.ingresso_soglia`, script 30) e cambiarlo per una serata lo cambiava per tutte.
Ora c'è la tabella **`pr_ingresso_soglie`** (event_id, soglia) e la funzione interna
**`_ingresso_soglia(event)`** = numero della serata, se manca quello di serie, se manca 10.
`pr_ingresso`, `admin_pr_ingressi` e `porta_checkin` (copiata dal 32, cambia solo la riga della
soglia) leggono quella. Lo script rimette **quello di serie a 10** (le serate nuove non regalano
l'ingresso a una prevendita senza che nessuno l'abbia deciso) e mette **DAY-OFF 1 · LIL NAAY 5 ·
Halloween 10** con `on conflict do nothing` (rieseguirlo non cancella i numeri cambiati dopo).
Nel pannello il riquadro in fondo è **"ingresso omaggio del PR · solo questa serata"**, col nome
della serata scelta in alto: `admin_ingresso_soglia_serata` / `admin_set_ingresso_soglia_serata`.
Senza lo script il pannello ripiega sul numero unico di prima. Sintassi controllata con `pglast`.
**`40_ingresso_pr_per_serata.sql` incollato da Luka il 6 ott** (verificato da fuori).

**I CONTI DEL PR: LA CIFRA IN GRANDE (4 ott, `/pr/[evento]`).** Luka: *"più grande, più visibile,
quanti soldi deve portare"* e la frase *"finché non consegni i soldi prima dell'evento quando ti
verrà indicato"*. Nel riquadro "i tuoi conti" ora c'è in testa **"soldi da consegnare"** con la
cifra gigante (rossa, verde a zero con "sei a posto ✓"), sotto la regola: *"Le prevendite non sono
valide finché non consegni i soldi prima dell'evento, quando ti verrà indicato"*; fatte, in mano e
già consegnati scendono in piccolo.

**LA TESSERA DEL PR PORTA A VENDERE (4 ott, `/tessera`).** Luka, entrando come PR nuovo: i tre
bottoni grandi (gira QR, manda link, salva tessera) *"non sono così importanti"*. Ora in grande
**"Vendi prevendite qui →"** (`/pr`) e **"← Torna alla home"**; i tre di prima restano in una riga
piccola sotto. ⚠️ `.btn` sta **fuori dai layer di Tailwind**, quindi batte le classi utility: per
cambiarne misura o padding serve `style`, non `py-*`/`text-*`.
**Il retro della tessera è il QR INVITO, non l'ingresso omaggio** (Luka li confondeva): ora il tasto
grande dice **"↻ Gira la tessera · QR per invitare amici"**, la tessera si gira anche toccandola, il
retro ha il titolo "QR per invitare" e il QR è più grande (230px, si stringe da solo sui telefoni
piccoli). L'ingresso omaggio del PR resta nella pagina della serata (`/pr/[evento]`).

**AVVISO AI PR SOPRA IL MODULO (4 ott, `/pr/[evento]`).** Luka: *"assicurati di ritirare i soldi
prima di fare la prevendita, che non è rimborsabile ma si può cedere ad altri"*. Riquadro ambra in
cima al modulo "Nuovo nominativo". Solo testo: **cambiare il nome su un biglietto già fatto oggi il
sito non lo sa fare** (nessuna funzione), quindi la cessione per ora si gestisce a voce/in porta.

**LE DOMANDE DI CHI SI CANDIDA SONO 7 (4 ott, `lib/quiz.ts`).** Luka: la sesta diventa *"Dicci il
tuo artista preferito che vorresti vedere"* (stesso id `c6`) e si aggiunge la settima **`c7`
"Ultima domanda: per quale festa ti stai candidando?"**, **solo testo libero** — una prima versione
con le feste in programma come scelte l'ha bocciata subito: *"no la possibilità di scegliere, solo
una risposta di testo"*. Nessuno script SQL: le risposte stanno già in `crew_answers` (jsonb).
**Cambiato l'8 ott (Luka):** *"metti la possibilità di scegliere uno degli eventi aperti oppure di dare
una risposta... e togli l'evento del 17"*. In `/candidatura` la c7 diventa **scelta fra le feste in
programma** (`domandaFesta`, da `events_list`) **+ riga "Oppure scrivila tu"**; niente "Tutte". Escluse le
serate in `FESTE_SENZA_PR` (slug che inizia per `maldita`: oggi non è pubblicata, ma lo sarà). Senza feste
o senza database resta di solo testo. Id scelta `festa|<starts_at>|<testo>` (`leggiFesta`); in `/admin/crew`
la risposta si legge in chiaro e **approvando il menu della serata parte da quella scelta** (per data).

**LA HOME MOSTRA LE PROSSIME TRE (5 ott, `app/page.tsx`).** Luka, creata la terza serata
(LIL NAAY 24/10, oltre a DAY-OFF 18/10 e Halloween 31/10): *"solo il primo in evidenza più grande e
gli altri due sotto ma nella stessa linea"*. Sotto **"e poi"** ora ci sono le **due** feste successive
in `grid-cols-2`, anche sul telefono. `EventoDopo` cambia forma da sé: sul telefono la colonna è
stretta (~170px), quindi locandina sopra a tutta colonna e scritte sotto; da `sm` in su torna
locandina 88px di fianco al testo. La quarta e oltre restano solo in `/eventi`.

**(storia) LA HOME MOSTRAVA LE PROSSIME DUE (4 ott, `app/page.tsx`).** Luka: con la domenica del 18 creata
(nascosta fino al reveal) la home mostrava solo quella e Halloween spariva. Ora la home legge
`events_list` (non più `next_event`, che resta solo come ripiego), prende le feste non passate in
ordine di data: la prima in grande come prima, la seconda sotto **"e poi"** in piccolo
(`EventoDopo`: locandina mini + nome + data + "si apre tra N giorni"; se non è svelata, `?????` +
teaser + "si svela tra…"). `Locandina` ha la prop **`compatta`**: sulla sfocata solo il lucchetto,
senza scritte né il tasto (un link dentro un link non è valido e a 80px non ci stava).

**OGNI PR VENDE SOLO PER LE SERATE A CUI È AGGANCIATO (4 ott, `supabase/39_pr_per_serata.sql`).**
Luka, prima di aggiungere altri eventi: *"per evitare di farli vendere prevendite sbagliato è bene
che ogni PR abbia abilitato solo un evento... se uno vende per 2 o più eventi lo deve sapere a parte
ed essere sempre approvato... i PR di adesso tutti solo per Halloween... nella sezione dove sono
elencati i PR devo potergli agganciare uno o più eventi"*. Prima un PR vedeva **tutte** le serate
future e il solo limite erano i blocchetti. Ora c'è la tabella **`pr_serate`** (pr_id, event_id):
- **il PR vede e vende solo dove è agganciato** (`pr_eventi` ha la colonna `puo_vendere`; una
  serata da cui è stato sganciato resta in elenco solo se ci ha già venduto, a sola lettura);
  `pr_vendi` risponde **`non_agganciato`**;
- **niente blocchetti a chi non è agganciato**: `admin_pr_assegna` torna `non_agganciato`,
  `admin_pr_consegna_tutti` serve solo gli agganciati, `am_consegna` rifiuta;
- **gli agganci li tocca solo l'admin**, in `/admin/pr` → scheda PR: aprendo un PR ci sono le
  serate future come bottoni (✓ agganciato / + aggancia), `admin_pr_aggancia(pr, event, on)`;
  sganciando avvisa se ha ancora prevendite in mano. La lista mette in cima gli agganciati alla
  serata scelta; gli altri stanno chiusi in fondo ("mostra i non agganciati");
- **approvare un candidato = scegliere la sua serata** (`/admin/crew`, menu sopra "Fallo
  entrare"): `admin_approve_crew(profile, event)` lo aggancia lì e ci mette le prevendite di
  partenza. Tolto dalla crew (`admin_set_role(.., 'public')`) perde tutti gli agganci;
- **gli account manager restano liberi su tutte le serate** (deciso da Luka): `_pr_agganciato()`
  è vera per loro senza righe in tabella. L'admin vende sempre, come prima.
**Partenza:** alla prima esecuzione (tabella vuota) tutta la crew viene agganciata a Halloween
(`slug = 'halloween-2026'`) e a nient'altro; rieseguire lo script non rimette gli agganci tolti.
Il sito regge anche senza lo script (agganci = tutto aperto come prima, approvazione senza serata).
Sintassi SQL e PL/pgSQL controllata con `pglast` (parser di Postgres) prima della consegna.
**Incollato da Luka il 4 ott alle 14:25**: 81 PR su 81 agganciati a Halloween; candidature in attesa
non toccate (sono `role = 'public'`). Da fuori tutte le funzioni nuove esistono e rifiutano gli estranei.

**LE STELLE DEI PR (30 set, `supabase/38_punti_pr.sql`, `lib/punti.ts`, `components/Stelle.tsx`).**
Luka, con le vendite appena partite: *"assegnargli 10 punti per ogni vendita fatta... un ranking
con stelline"*. Prima una prova grafica fuori dal sito (stelle / luci / tacche,
https://claude.ai/artifact/SmC7R5RPGHNQp972jVStoU), poi la scelta: **stelle**, e *"le prime 3
stelle valgono 10 prev ciascuna e poi 25 e 35 la quarta e quinta"* → stelle a **10 · 20 · 30 · 55
· 90 vendite** (100 · 200 · 300 · 550 · 900 punti). **Regole decise da lui:** 10 punti subito, alla
vendita (anche se il biglietto è ancora in attesa); annullato → i punti se ne vanno; classifica
**per serata** + stelle **da sempre**, mai azzerate; **ogni PR vede solo i suoi numeri** — niente
classifica, niente posizione ("poi vediamo"). Omaggi e vendite della direzione non danno punti
(mia proposta, non contestata). **Nessun saldo nel database:** `pr_punti()` (il PR, solo le sue) e
`admin_pr_punti(p_event)` (tutta la crew) contano ogni volta i `presales` con `pr_id` pieno,
`stato <> 'annullata'` e `prezzo > 0`; punti a vendita e soglie stanno **solo** in `lib/punti.ts`.
Dove si vede: scheda `ProfiloStelle` in cima a `/pr` (per l'admin c'è un'anteprima con numeri di
esempio, chiusa di default), `PiuPunti` nella schermata "fatto" di `/pr/[evento]` (con "hai preso
la terza stella!" quando scatta), e in `/admin/pr` → Classifica il doppio interruttore
**questa serata / stelle · da sempre** (quanti PR hanno *almeno* ogni stella, per i premi).
**Premi: da decidere** — nella scheda dei PR non se ne parla finché Luka non li sceglie.
`supabase/38_punti_pr.sql` **incollato e verificato** il 30 set (da fuori `pr_punti` e
`admin_pr_punti` rispondono "Non autorizzato", quindi esistono). Nello stesso controllo **tutti gli
script dal 03 al 38 risultano dentro**: le note PENDING più in basso sono storia, non lavoro aperto.

**Anche con chi si candida (26 set, stesso giorno).** Luka: *"anche chi si candida come PR devo
poter avviare una chat per fargli domande"*. La conversazione è ora un componente condiviso,
`components/ConversazioneDirezione.tsx`: in `/admin/crew` ogni candidatura ha "✉ scrivigli per
fargli domande" e ogni membro dello staff (aperto) ha "✉ scrivi". Stessa tabella e stesse funzioni
dello script 37 (una conversazione per persona, `p_rimozione` vuoto): nessuno script nuovo. Dopo
l'approvazione la chat continua uguale, e in Posta le conversazioni sono tutte nella stessa lista.
`37_posta_conversazioni.sql` è **incollato e verificato** il 26 set.

**RISPONDERE DALLA POSTA (26 set, `supabase/37_posta_conversazioni.sql`, `/admin/posta`,
`/messaggi/direzione`).** Luka: *"a chi mi segnala le foto e mi scrive la motivazione dovrei poter
rispondere e avviare una conversazione"*. Tabella **`direzione_messaggi`**: **una conversazione per
persona** (non per richiesta), fra lei e la direzione. **La apre solo l'admin** (tasto "✉ rispondi"
su una richiesta foto, "scrivi" su quelle già gestite); la persona non può scrivere per prima
(`direzione_rispondi` → `chiusa`), così non nasce un secondo canale da tenere pulito. Il primo
messaggio che parte da una richiesta si porta dietro `rimozione_id`, e sopra di lui si vede di quale
foto si parla (album, miniatura, il suo motivo). La persona la trova **in cima a `/messaggi`**
firmata "1% · direzione", e il pallino globale (`inbox_badge`, ridefinito qui con la voce
`direzione`) la conta come messaggio. In posta la sezione **conversazioni** mette in cima chi ha
risposto e non è ancora stato letto; `admin_notifiche` ha la voce `risposte` (persone, non
messaggi) e `admin_rimozioni` ora torna `profile_id` — tutte e due cambiano forma, quindi lo
script le butta e le rifà. Tempo reale: policy di lettura `profile_id = auth.uid() or is_admin()`
+ tabella nella publication. **Limite da sapere:** nessuna mail né notifica sul telefono, la
risposta si vede solo quando la persona riapre il sito.

**RICERCA IN `/admin/crew` (26 set).** Casella "cerca per nome o numero" fissa sotto la barra del
pannello, filtra candidature e crew insieme su alias, nome vero, email e numero di tessera (55, #55
o 0055 — stessa regola di `/admin/pr`). Solo frontend.

`supabase/36_omaggi.sql` è **incollato** (verificato da fuori il 30 set: `admin_omaggio` risponde
"Non autorizzato", quindi esiste).

**`/admin/pr` RIFATTA NELL'ORDINE IN CUI SI USA (25 set).** Luka: *"in alto a destra dev'esserci
la selezione dell'evento ben visibile... poi la schermata con i numeri bella grande... dopo io
che posso vendere prevendita... poi io che posso vendere omaggi... e solo dopo tutto il resto, in
fondo le cose da impostare manualmente"*. Prima la pagina si apriva con **tre riquadri di
impostazioni** (dotazione iniziale, soglia ingresso PR, interruttori) e il **selettore della
serata a metà pagina**: la cosa che si guarda venti volte a sera stava sotto quella che si tocca
una volta al mese, e con due serate aperte insieme era facile segnare un incasso su quella
sbagliata. Ordine nuovo: testa con il selettore in alto a destra (bordo del colore della serata,
nome e data scritti) → **i numeri** (incasso in grande + barra di quanto è davvero in cassa +
quattro tessere) → **vendi una prevendita** → **regala un ingresso** → porta → avviso ai PR →
schede → impostazioni in fondo. Schede: aggiunta **Classifica** (tutti i PR, anche i fermi a zero,
con barra proporzionale, entrate, generato, da portare) e la barra delle schede ora scorre dentro
di sé (`overflow-x-auto`), che con sette voci su un telefono serviva.

**GLI OMAGGI (25 set, `supabase/36_omaggi.sql` + `admin_omaggio`).** Un omaggio è un biglietto
vero — stesso QR, stessa porta, stesso controllo dei doppioni — ma **a prezzo zero**, intestato
alla direzione (`pr_id null`, `da_admin true`, `tier_label 'OMAGGIO'`), già valido. Non passa da
`pr_vendi` perché quella toglie un pezzo dal blocchetto di un PR e gli mette addosso il debito.
**Si riconosce dal prezzo: `prezzo = 0`** — regola valida ovunque, frontend compreso. I conti
della serata lo ignorano da soli (sommano i prezzi); il pannello lo conta a parte nella tessera
"omaggi" e lo toglie da "prevendite vendute". Sul biglietto e nell'elenco non compare "0 €".
Solo admin: nemmeno i manager, perché sarebbe un ingresso gratis senza traccia in cassa.

**IL MIDDLEWARE CREDEVA ANCORA CHE UNA MAIL BASTASSE (25 set, `middleware.ts`).** Ultimo pezzo
del guaio del pannello: `isStaffLoggedIn = Boolean(user?.email)`. Da solo non apriva più niente
(GuardiaAdmin + RPC), ma era la stessa idea sbagliata lasciata accesa. Ora il permesso si chiede
al database **sul server**, prima che la pagina parta: porta e scanner → staff/operatori/manager,
tutto il resto → solo admin; chi non ha diritti torna al sito senza passare dall'accesso staff.
Se il database non risponde **si lascia passare** e decide la guardia nel browser: mai chiudere
fuori Luka in mezzo a una serata.

**CONTROLLO DI SICUREZZA COMPLETO — 25 settembre 2026 (dopo la falla del pannello).** Fatto da
fuori con la sola chiave anon, su tutto quello che è nato dopo il controllo di settembre.
**Tabelle:** 24 provate in lettura diretta, **nessuna restituisce una riga** (RLS attiva ovunque,
comprese `am_movimenti`, `account_managers`, `photo_removal_requests`).
**Funzioni:** delle **85 riservate** che il sito chiama (`admin_*`, `am_*`, `porta_*`, interne),
**83 rifiutano** un estraneo. Le due eccezioni sono innocue: `admin_reports` è `language sql` con
`where public.is_admin()` dentro la query, quindi **filtra invece di rifiutare** (torna `[]`), e
`am_i_staff` risponde `false` perché serve proprio a chiedere "sono staff?".
**Le altre funzioni sensibili** (messaggi, poke, segnalazioni, blocchi, foto, regali, vendita
prevendite) rispondono `Non autorizzato`, `Nessuna sessione attiva`, `not_member` o vuoto.
**API:** `/api/locandina`, `/api/foto/upload`, `/api/biglietto-grafica` chiedono `is_admin`;
`/api/volto` una sessione; `/api/foto/[id]` passa da `foto_chiave`; `/api/locandina/vista` dà la
nitida solo a chi ha un profilo. **Storage:** la locandina **nitida** è negata, sfocata e grafica
del biglietto sono pubbliche come da progetto, l'elenco dei file nei bucket privati torna vuoto e i
bucket non si possono elencare. **Pagine membro:** tutte rimbalzano su `/unisciti` senza sessione.
⚠️ **Il metodo conta:** i valori dei parametri vanno presi dai **tipi veri delle firme** (si
estraggono dagli script con una regex), se no PostgREST risponde "invalid input syntax" e una
funzione protetta sembra aperta. Con i valori sbagliati il primo giro dava 55 "sospette": erano 2.

**IL PANNELLO ERA APERTO A CHIUNQUE AVESSE UN ACCOUNT (25 set, `components/GuardiaAdmin.tsx`).**
Trovato da Luka provando il sito dal telefono: dallo scanner si finiva sull'accesso staff, e **con
una mail qualsiasi** ci si ritrovava dentro `/admin/dashboard`, con eventi e candidature davanti.
Causa: `dashboard`, `eventi`, `crew`, `scan` e `regali` **non controllavano niente** (o solo
`user?.email`), fidandosi del fatto che le RPC rifiutano gli estranei.
**Cosa NON è successo, verificato una per una:** tutte le `admin_*` di quelle pagine hanno
`is_admin()`/`is_staff()` in testa — comprese `admin_approve_post`/`admin_reject_post`, che stanno
fuori dal repo — quindi nessun dato è uscito e nessun tasto avrebbe funzionato. Ma il pannello non
deve nemmeno aprirsi: chi lo vede prova.
**Fix:** il controllo sta ora in `app/admin/layout.tsx` via `GuardiaAdmin`, quindi vale per ogni
pagina del pannello, anche future — **porta e scanner allo staff** (admin, operatori, account
manager), **tutto il resto solo agli admin**. Chi non ha i permessi vede una porta chiusa col
ritorno al sito, **non il modulo d'accesso**: era quello a far credere che bastasse entrare per
avere i diritti, e a creare il giro infinito scanner → login → indietro → scanner.
Chiusi anche i due ingressi laterali: `/admin/login` dopo il codice manda in dashboard **solo** se
sei admin (staff → porta, altri → messaggio), e `/auth/callback` rispetta un `next` che punta a
`/admin` solo per chi ne ha diritto. **Lezione: il controllo lato server c'era, ma una pagina che si
apre a tutti è già un invito — la guardia va messa nel layout, non copiata in ogni pagina.**

**LA FOTOCAMERA CHE NON PARTIVA (25 set).** Segnalato da Luka: *"lo scanner non apre mai la
fotocamera e non chiede neanche il permesso"*. Il `catch {}` era muto, quindi non si sapeva
**perché**. Ora `/admin/scan` e `/admin/porta` mostrano il messaggio vero (`NotAllowedError`,
`NotReadableError`, …) e un bottone **"Accendi la fotocamera"**: ripartire da un tocco è anche
l'unico modo in cui certi telefoni chiedono il permesso. Sospetto principale: **in una web app
aggiunta alla schermata Home iOS `getUserMedia` spesso non parte**; il messaggio suggerisce di
aprire il sito da Safari. Da riverificare col telefono di Luka leggendo l'errore che compare.

**UN MANAGER NON RITIRA DA SE STESSO (25 set, `supabase/34_manager_non_da_se.sql`).** Trovato da
Luka provandolo con Leonardo: *"ha venduto una prevendita, ha segnato di aver ritirato quei soldi, e
adesso a me non risultano nemmeno da ritirare"*. Vero: `am_incassa` non vietava niente, quindi un
manager poteva segnare come riscossi **i propri** incassi — il suo debito da PR spariva dalla lista
di Luka e restava solo nel registro dei manager, dove lui non guardava. **I soldi sembravano
sistemati ed erano ancora in tasca a qualcuno.** Ora `am_incassa` rifiuta `p_pr = auth.uid()` e
rifiuta anche gli altri account manager (i loro incassi li porta ognuno di persona); `am_pr_lista`
dice `manager` e `sono_io`, così nella pagina il tasto non compare nemmeno e al suo posto c'è scritto
perché. **Le prevendite restano libere**: quelle un manager può consegnarle a chiunque, anche a sé.
**E il conto di Luka adesso li vede:** `admin_da_ricevere(event)` somma *quello che i PR non hanno
portato* + *quello che i manager hanno raccolto e non consegnato*, e il pannello lo mostra in rosso
sotto i conti della serata con il tasto "chi ce li ha". **Lo storico va corretto a mano**: lo script
conta in fondo gli auto-incassi già fatti (deve dire 0) e si rimediano con due storni — scheda Soldi
per l'incasso, scheda Manager per il movimento — perché i registri non si cancellano.
**PENDING Luka: incollare `34_manager_non_da_se.sql`.**

**LA POSTA, LA BARRA DEL PANNELLO, IL BENVENUTO E LA GUIDA PR (25 set, `supabase/33_posta_admin.sql`,
`/admin/posta`, `components/BarraAdmin.tsx`, `public/moduli/guida-pr.pdf`).**
- **La posta** (`/admin/posta`) raccoglie quello che aspetta una risposta. Nasce da una richiesta di
  Luka, ma il buco vero era un altro: **le richieste di togliere una foto non si potevano leggere.**
  `chiedi_rimozione` (17) le scriveva in `photo_removal_requests`, `admin_albums` ne mostrava solo il
  numero, e nessuna funzione le restituiva — motivo compreso. Ora `admin_rimozioni()` le elenca con
  la miniatura, `admin_rimozione_respingi()` le chiude ("la lascio"), togliere la foto lo fa già
  `admin_foto_togli`. `admin_notifiche()` conta tutto in una chiamata (rimozioni, segnalazioni,
  candidature, bacheca), ogni pezzo dentro il suo `exception when others`, così una tabella che non
  c'è non fa fallire il resto.
- **`app/admin/layout.tsx` + `BarraAdmin`**: riga in cima a ogni pagina del pannello con ritorno,
  posta (col pallino) e **link al sito**, che Luka chiedeva. Si toglie su login, porta e scanner,
  che lavorano a tutto schermo.
- **Il benvenuto mostra il prossimo evento** (locandina, data, locale) sopra il bottone delle foto:
  *"un utente nuovo che si iscrive per vedere le foto deve sbattere sul prossimo evento"*.
- **`NavBasso` anche su `/eventi` e `/foto`**, e **cambia voci per chi non è iscritto**: Home,
  Serate, Foto, Entra — prima offriva Card, QR e Profilo a gente che non ne ha, cioè quattro porte
  chiuse in faccia a chi arriva da un album.
- **`public/moduli/guida-pr.pdf`** (sorgente `guide/guida-pr.html`, si rigenera con
  `weasyprint guide/guida-pr.html public/moduli/guida-pr.pdf`): una facciata per i PR — entrare col
  codice, aggiungere alla schermata Home, e la regola che dentro l'app si entra solo col codice.
  Linkato in cima a `/pr`.
**PENDING Luka: incollare `33_posta_admin.sql`.**

**CHECK GENERALE DEL 25 SET.** Fatto da fuori, con la sola chiave anon. **Delle 140 RPC che il sito
chiama, 138 esistono**; mancano solo `signups_open` e `admin_set_signups` (`iscrizioni.sql`, mai
incollato: l'interruttore iscrizioni non esiste e il sito tira dritto — `/unisciti` tratta l'errore
come "aperte"). **23 rotte su 23 rispondono 200.** Le quattro route che importano `sharp`
(`/api/volto`, `/api/locandina`, `/api/biglietto-grafica`, `/api/foto/upload`) rispondono **401 in
JSON** a una chiamata senza sessione, cioè il binario si carica. Come si rifà: si estraggono le
chiamate `rpc("nome", {...})` da `app/` e `lib/` con una regex, si costruisce il corpo dai **nomi dei
parametri trovati nel codice** e si guarda se torna `PGRST202`. ⚠️ Sui parametri la regex prende
anche i `null` scritti in linea: quelle due o tre funzioni vanno riprovate a mano con la firma vera,
altrimenti sembrano mancanti.

**L'APP DALLA SCHERMATA HOME RESTAVA SCOLLEGATA (25 set, `/login`, `/admin/login`,
`supabase/TEMPLATE_EMAIL_CODICE.html`).** Luka: *"ho fatto aggiungi alla schermata Home e ora l'app
me la dà disconnessa; se clicco il link della mail mi apre Safari, entro lì, ma l'app resta fuori —
tanto vale cancellarla. E i PR si scazzano."* Ha ragione ed è una trappola di iOS, non un bug:
**una web app aggiunta alla Home ha un contenitore di cookie e storage separato da Safari.** Il
magic link apre il browser, quindi la sessione nasce dalla parte sbagliata e dentro l'icona non
arriva mai. Nessun "ricordami" può risolverlo: la sessione giusta deve **nascere dentro l'app**.
Fatto: la mail adesso porta **un codice di 6 cifre** oltre al link, e le due pagine di accesso hanno
il campo per scriverlo (`verifyOtp`, con ripiego su `type: 'signup'` per chi non aveva mai
confermato). Se la pagina gira in modalità app (`display-mode: standalone`, o `navigator.standalone`
su iOS) lo dice esplicitamente: *usa il codice, il link ti butterebbe fuori*.
**FATTO il 25 set (verificato da Luka sul telefono):** `supabase/TEMPLATE_EMAIL_CODICE.html` è su
Supabase in *Magic link or OTP* (e *Confirm signup*), mittente **"1%"**, oggetto "Il tuo codice di
accesso all'1% ⚡". Si resta su **Gmail SMTP** (~500/giorno, gratis): Luka non paga Resend e 100/giorno
sono pochi nei picchi. ⚠️ **L'app Gmail col tema scuro inverte i colori anche delle mail nere**: il
template regge con sfondi doppi `background-image: linear-gradient`, testi dentro `.gs`/`.gd`
(`u + .body`, fusione screen+difference) e logo trasparente `public/email-logo.png`. Niente bordi
colorati. Per provarla senza disturbare Luka: `POST /auth/v1/otp` con la chiave anon,
`{"email":"lukkins2212@gmail.com","create_user":false}`. La foto accanto al mittente è quella
dell'account Google del Papi (le mail partono da lì).

**⚠️ GOTCHA POSTGRES: `min()` non esiste per gli uuid** (visto il 25 set sullo script 32, che si è
fermato lì e — SQL Editor = una transazione sola — ha annullato tutto il resto). Per prendere "uno
qualsiasi" da un gruppo si usa `(array_agg(x))[1]`.

**GLI ACCOUNT MANAGER (25 set, `supabase/32_account_manager.sql`, `/manager`).** Luka ha nominato
**Leonardo Ceolin, Samuele Chezzi e Marco Florean**: PR come gli altri, con tre poteri in più e
**nient'altro**. (1) Stanno in **porta** — le funzioni `porta_*` ora accettano `is_staff()` **oppure**
`is_account_manager()`, `porta_forza` resta solo di Luka. (2) **Consegnano prevendite** a chiunque,
anche a se stessi, **senza tetto** (deciso da lui: "nessun limite"). (3) **Ritirano i contanti** dai
PR, tutti o in parte.
**Il ritiro è un giroconto, ed è il cuore della cosa.** `am_incassa` scrive due righe: una in
`pr_settlements` (il PR risulta saldato e i suoi biglietti **si attivano subito**, scelta di Luka) e
una in **`am_movimenti`**, il registro nuovo, dove quei soldi restano **a carico del manager** finché
non li porta alla direzione. Luka li scarica dalla scheda **Manager** del pannello ("me li ha
portati"), che scrive il movimento negativo. Come `pr_settlements` (19), `am_movimenti` **rifiuta
UPDATE e DELETE**: si corregge solo con `admin_am_storna`, che scrive la riga contraria.
**Cosa NON vedono, per decisione esplicita di Luka:** omaggi, tavoli, annullamenti, cruscotto,
percentuali, scorte rimaste, classifica. `am_pr_lista` dà solo alias/nome/tessera/telefono, vendute,
ancora in mano e **quanto c'è da ritirare**. Torna tutta la crew (anche chi è a zero, se no non lo
si potrebbe rifornire) e la pagina tiene quelli fermi dietro un interruttore.
**Un manager può segnare anche i propri soldi** (in `am_incassa` non è vietato): è coerente — i
contanti sono in mano sua e il debito resta suo — ma va saputo.
Il ruolo sta nella tabella `account_managers`; lo script prova a nominare i tre cercandoli per nome
fra la crew e, se un nome non combacia, lo dice nel controllo finale: si nomina dal pannello.
**PENDING Luka: incollare `32_account_manager.sql`.**

**LA DELEGA PARTE DA SOLA (25 set, `supabase/31_delega_automatica.sql`, `lib/event.ts`).**
Luka: *"quando il PR vende a uno del 2010 in su, il link della delega dev'essere mandato in
automatico — così non ci devono pensare loro"*. Adesso il messaggio WhatsApp che il PR manda
(sia appena venduta, sia col tasto "rimanda") si porta dietro da solo il modulo:
*"⚠️ SE HAI MENO DI 16 ANNI ti serve anche la delega firmata da un genitore…"* più il link
assoluto al PDF. Il PR non deve ricordarsi niente e non deve avere il file.
**La regola è prudente, e questo è il punto.** Del cliente si sa solo l'ANNO di nascita: con
"anno di oggi meno anno di nascita" un nato nel 2010 a settembre 2026 risulta già sedicenne, ma
se compie gli anni a dicembre alla serata del 31 ottobre ne ha 15 e in porta resta fuori. Quindi
si sbaglia dalla parte giusta: **avvisati tutti i nati dall'anno di confine in poi**
(`forse_under16` nel database, `forseUnder16()` in `lib/event.ts`) — per una serata del 2026 sono
i 2010 in su, cioè esattamente quello che ha chiesto Luka. A chi i 16 li ha già compiuti non
costa niente: il messaggio dice *se*. `minorenne` (i 18 anni) resta la regola di prima.
Lo script tocca anche `porta_checkin`, così **in porta la delega la chiedono alle stesse
persone** a cui l'abbiamo promessa, e `pr_eventi` per portare al PR il modulo della serata.
**Quale modulo:** quello scelto per la serata (scheda Grafica); finché non è scelto lo si
riconosce dal nome del locale (`delegaPerLocale`), perché PAPI è QFB SRL e PR1ME è EXO SRLS e
l'informativa privacy sbagliata non vale niente.
**PENDING Luka: incollare `31_delega_automatica.sql`** — dentro c'è anche tutto il 22, che non era
mai stato incollato (senza, nella scheda Grafica il modulo under-16 e la posizione del QR non si
salvano). Finché non lo fa, il messaggio del PR funziona lo stesso col modulo indovinato dal locale.

**IL TASTO PER ANDARSENE (25 set, `app/profilo/page.tsx`).** Luka: *"nel profilo di tutti anche il
tasto ELIMINA IL MIO ACCOUNT, così ognuno si può cancellare quando vuole"*. C'era già, ma era una
scrittina grigia al 40% di opacità in fondo alla pagina: nessuno la trovava. Ora è un bottone
bordato di rosso, con scritto cosa sparisce. **E se il database rifiuta, adesso lo dice**: prima
la pagina faceva `signOut` e rimbalzava in home comunque, quindi uno usciva convinto di essersi
cancellato mentre il profilo era ancora lì. `delete_my_profile` (in `volti_fix.sql`) anonimizza il
profilo e cancella il pass, non tocca la contabilità dei PR: un PR con soldi a suo nome riesce a
cancellarsi e il registro resta intero.

**STATO DEL DATABASE AL 25 SET, verificato uno per uno.** Si controlla senza essere admin e senza
service key: `POST /rest/v1/rpc/<nome>` con la chiave anon e i **parametri giusti** — `PGRST202`
significa che la funzione non c'è, "Non autorizzato"/`42501` significa che c'è (chiamarla senza
parametri dà PGRST202 anche se esiste: è il trabocchetto). Risultato: **26, 27, 28, 29, 30 sono
dentro** (ritiri in blocco, dotazione iniziale, consegna a tutti, ingresso PR, fix lista).
**Mancano `22_delega_per_serata.sql`** (ora inglobato nel 31) **e `iscrizioni.sql`**
(`signups_open`/`admin_set_signups`: l'interruttore iscrizioni non esiste e il sito tira dritto —
va bene finché le iscrizioni devono restare aperte a tutti).

**L'INGRESSO DEL PR SE LO GUADAGNA (24 set, `supabase/30_ingresso_pr.sql`).** Luka: *"un QR che si
attiva solo quando il PR vende il numero richiesto, fissato a 10; poi io posso fare eccezione e
attivarglielo anche a 8, ma decido io; lui vede ATTIVO o NON ANCORA ATTIVO e lo sa"*. È il patto
scritto invece che a voce: niente più discussioni in porta.
Tabella **`pr_ingressi`** (un pass **per PR e per serata** — quello di sabato non apre venerdì), il
token nasce alla prima occhiata e non cambia più, così chi se l'è salvato in galleria lo ritrova.
**Attivo** a `prevendite_config.ingresso_soglia` (10 di serie, si cambia dal pannello) **oppure**
acceso a mano con `admin_pr_ingresso_forza` — e resta scritto chi l'ha deciso. Vale **una volta
sola**: in porta si brucia come un biglietto.
⚠️ **Si conta il VENDUTO, non il saldato** (`stato <> 'annullata'`): chi ha fatto i nominativi ha
fatto il suo lavoro anche se i contanti arrivano domani. Per legarlo ai soldi incassati basta
aggiungere `and ps.stato in ('attiva','usata')` — la riga è segnata nello script.
`porta_checkin` ora, se il codice non è di un biglietto, guarda fra i pass PR: **`pr_ok`** (verde
"PASSA · PR"), **`pr_non_attivo`** (ambra, con scritto a quanto sta) e `gia_usato`. Nel pannello ogni
PR mostra lo stato del suo ingresso col tasto per l'eccezione; nella sua pagina il PR vede il QR
(spento finché non è attivo) e **quante gliene mancano**.
**PENDING Luka: incollare `30_ingresso_pr.sql`.**

**ALL'AREA PR NON CI ARRIVAVA NESSUN LINK (24 set, `app/page.tsx`, `components/NavBasso.tsx`).**
Il PR: *"non c'è proprio il pulsante, non so dove accedere al portale delle prevendite — zero, c'è
eventi foto il muro privacy il tuo profilo qr code la tua tessera crew e basta"*. Aveva ragione:
`/pr` era nata **volutamente invisibile** a settembre ("nessun link porta qui finché non è provata")
e quando l'area è stata aperta nessuno ha rimesso la porta. Si entrava solo scrivendo l'indirizzo.
Ora: bottone **"Le tue prevendite"** in home per chi è `crew` (solo se l'area è aperta, se no
sbatterebbe su "Non ancora") e voce **PR** nella barra in fondo, che `prevendite_stato` accende solo
per chi è PR. **Lezione: quando una cosa nasce nascosta, il giorno che la si accende va rimesso il
link — l'interruttore nel database non crea la strada per arrivarci.**

**CHI DIVENTA PR PARTE CON I SUOI BLOCCHETTI (24 set, `supabase/28_dotazione_iniziale.sql`).**
Luka: *"ogni volta che attivo un PR mettigli le prime 5 prevendite di default"*. Prima un approvato
restava a zero, apriva `/pr`, non vedeva niente e scriveva "non funziona" — successo davvero.
`_pr_dotazione_iniziale()` consegna `prevendite_config.blocchetti_iniziali` (5 di serie, si cambia
dal pannello, 0 = spento) sulla **prossima serata in programma**; niente serate future = niente
consegna, e la funzione lo dice invece di far finta. **Non raddoppia**: se quel PR ha già movimenti
su quella serata non tocca nulla, quindi riapprovare qualcuno non gli regala blocchetti ogni volta.
Aggangiata alle due porte per diventare PR: `admin_approve_crew` (che ora torna `ok:<quanti>:<serata>`
e il pannello lo dice a schermo) e `admin_set_role(.., 'crew')`. Con più serate in parallelo va solo
sulla prima. **PENDING Luka: incollare `28_dotazione_iniziale.sql`.**

**RIPARAZIONE del 24 set (`supabase/27_fix_lista_pr.sql`) — E LA LEZIONE.** `/admin/pr` si apriva su
*"column reference pr_id is ambiguous"*: per aggiungere il numero di tessera avevo riscritto
`admin_pr_lista` copiandola da `09_prevendite.sql` invece che dalla sua correzione in
`11_prevendite_fix.sql`. **Regola: prima di rifare una funzione, cercarla in TUTTI gli script, non
solo in quello che la crea** — l'ultima definizione vince, e in questo progetto le correzioni stanno
in file separati e numerati più avanti. Le funzioni con `returns table` che dichiarano `pr_id` o
`alias` ora hanno `#variable_conflict use_column`, così l'equivoco non può più nascere.
**Nello stesso giro: il pannello non aveva i collegamenti** a Prevendite, Porta e Foto — né in home
né nella dashboard, dove non c'era nessun link. Ecco perché "il PR non si trovava": l'indirizzo
andava scritto a mano. Ora ci sono in tutte e due.
**Controllo fatto sulle 122 RPC chiamate dal sito: 118 esistono.** Mancano solo quelle di due script
mai incollati — `22_delega_per_serata.sql` (`admin_set_event_delega`, `admin_set_event_qr`: nella
scheda Grafica il modulo under-16 e la posizione del QR non si salvano) e `iscrizioni.sql`
(`signups_open`, `admin_set_signups`: l'interruttore iscrizioni non esiste, e il sito tira dritto).
Il controllo si rifà con lo script in `~/.../scratchpad` o riestraendo i nomi con una regex da
`app/` e `lib/`: vale la pena rifarlo dopo ogni tornata di script.

**SEI CORREZIONI ALL'AREA PR (24 settembre 2026, `supabase/26_ritiri_in_blocco.sql`).** Chieste da
Luka mentre provava il modulo con un PR vero.
1. **Consegna parziale**: accanto a "ho ricevuto i soldi" c'è il quadratino della cifra. Vuoto =
   tutto il dovuto; con un numero dentro si segna quello e diventano validi solo i biglietti che
   copre (`admin_pr_incassa` lo sapeva già fare, mancava il campo). Il tasto "attiva al volo" ora
   si chiama **"attiva lo stesso · resta a debito"**, che è quello che fa.
2. **Ritiri in blocco**: `admin_pr_ritira_tutto` (un PR) e `admin_pr_ritira_tutti(event, tranne[])`
   (tutti, con la lista di chi resta acceso). Serve a chiudere le vendite lasciando lavorare due o
   tre persone **senza spegnere l'interruttore generale**, che fermerebbe anche loro. Si ritira solo
   ciò che è **in mano**: le prevendite già vendute non si toccano, e ogni ritiro resta una riga nel
   registro. Il conto delle residue lo rifà il server, non lo schermo.
3. **Tasto "← indietro" ovunque** (`components/Torna.tsx`, montato nel layout): sta nel flusso e non
   sopra la pagina, e si nasconde da solo dove il ritorno c'è già (l'elenco è nel file). Se la pagina
   è stata aperta da un link di WhatsApp non c'è storia dietro, quindi va in home.
4. **La pagina del PR dice i suoi conti**, grande e sopra il modulo: prevendite fatte, **da
   consegnare**, ancora in mano, quanto ha già portato — più la riga sul **giorno della consegna**
   ("te lo comunichiamo noi, comunque prima della serata; quelle non saldate non vengono
   convalidate").
5. **Ricerca PR per nome o numero** nel pannello. `admin_pr_lista` ha la colonna `numero`
   (member_number) — cambia forma, quindi lo script la butta e la rifà.
6. **Le serate passate non si scelgono per sbaglio**: restano nell'elenco marcate "GIÀ FATTA" ma
   disabilitate, con una spunta che le sblocca per rivedere i conti.
**PENDING Luka: incollare `26_ritiri_in_blocco.sql`** — finché non lo fa, ricerca e ritiri in blocco
dicono cosa manca; il resto (cifra parziale, tasto indietro, conti del PR) funziona già.

**LA PORTA SI APRE A TUTTI, E CHI È DENTRO RIENTRA (24 settembre 2026, `lib/event.ts`,
`supabase/24_rientro.sql`).** Deciso da Luka: *"il sito adesso può essere aperto a chiunque, non
serve più la storia dell'invito, più utenti facciamo ora meglio è — e i PR devono essere
approvati"*. Quindi **`SOLO_SU_INVITO = false`** e **`SOLO_STAFF = false`**: da `/unisciti` entra
chiunque, i due percorsi (cliente / staff) sono tutti e due aperti. **Non cambia niente per i PR:**
chi sceglie "iscrizione come staff" fa le 6 domande e resta `in_attesa` finché non lo approvi da
`/admin/crew` — quella è una regola del database. I link `?ref=` continuano a segnare chi porta chi.
**E il bug sotto:** un PR scriveva *"mi ha fatto uscire e non riesco a rientrare"* e finiva sulla
schermata dell'invito. Il muro era solo dove cadeva. Chi si iscrive entra con una sessione anonima e
il profilo porta quell'id; al rientro dalla mail l'accesso è un altro e `link_email_account()` deve
riattaccare il profilo cambiandogli l'id — ma **nessuna delle 22 chiavi che puntano a `profiles`
aveva `on update cascade`**, quindi Postgres rifiutava, la funzione andava in errore e il sito
concludeva "non ti conosco". **Più uno aveva fatto sul sito, meno riusciva a rientrare: un PR con
biglietti assegnati non ce la faceva mai.** `24_rientro.sql` insegna a tutte le chiavi a seguire il
cambio di id (con un ciclo, così vale anche per le tabelle che nasceranno) e riscrive
`link_email_account()`: confronto della mail senza maiuscole né spazi, "sì" anche quando non c'è
niente da spostare, e i cancellati restano cancellati. **PENDING Luka: incollare `24_rientro.sql`.** **E non bastava: il secondo muro era il trigger dei soldi**
(`supabase/25_rientro_e_registro.sql`). `proteggi_consegne`/`proteggi_incassi` (19) rifiutano *ogni*
update su `pr_allocations` e `pr_settlements`; quando il rientro cambia l'id del profilo, la cascata
tocca quelle righe per aggiornare `pr_id` e il trigger la ferma. **Chi ha biglietti o soldi a suo
nome non rientrava mai** — trovato su Leonardo (`ceo`, crew approvata, 5 biglietti, profilo vivo e
mail giusta: la diagnosi "sarà la mail sbagliata" era falsa). Ora il trigger lascia passare **solo**
la riga in cui `to_jsonb(new) - 'pr_id' = to_jsonb(old) - 'pr_id'`: cambia la persona nominata, non
un centesimo della contabilità. Tutto il resto resta vietato, e lo script se lo verifica da solo
provando a cambiare un importo. **Lezione:** quando si blinda una tabella con un trigger, ricordarsi
che gli update non arrivano solo dalle mani di qualcuno — arrivano anche dalle cascate.
In fondo allo script c'è il controllo: deve stampare **0**.

**LE FOTO NON SI CARICAVANO — sharp senza binario (23 settembre 2026, `next.config.ts`).** Primo
caricamento vero della galleria: 119 foto su 119 respinte con **500**. Non erano le foto. Una
chiamata a `/api/foto/upload` **senza nessuna sessione** rispondeva 500 invece di 401: la route
moriva alla prima riga, prima ancora di guardare chi fosse. L'unica differenza fra le route rotte
(`/api/foto/upload`, `/api/volto`, `/api/locandina`) e quelle sane era `import sharp`.
**sharp non è JavaScript**: è un binario compilato per il sistema che lo ospita
(`@img/sharp-linux-x64` su Vercel, `darwin-arm64` sul Mac), e lo sceglie a runtime — quindi chi
prepara il pacchetto della funzione non lo vede e non se lo porta dietro. In locale il Mac trovava
il suo, su Vercel la funzione partiva senza. Fix: `serverExternalPackages: ["sharp"]` (fuori dal
bundler) + `outputFileTracingIncludes` con `./node_modules/@img/**` per le quattro route che lo
usano. **Come si controlla in mezzo minuto, senza log e senza essere admin:** `curl -X POST` sulla
route da fuori — se torna **401/403 in JSON** il modulo si carica, se torna **500 con una pagina
HTML** è morta all'avvio. Stesso trucco per ogni route che importa qualcosa di nativo.

**LA PORTA — Fase 2 delle prevendite, 22 settembre 2026 (`supabase/20_porta.sql`, `/admin/porta`).**
Il QR del biglietto adesso lo legge qualcuno. **Non è `/admin/scan`**: quello è lo scanner dello
STAND (i regali dentro il locale) ed è un altro mestiere — mescolarli avrebbe fatto estrarre un
regalo a chi entra. Pagina nuova, separata.
**Chi la usa:** admin **e operatori** (`is_staff()`), perché in porta ci stanno i collaboratori.
Una cosa sola resta di Luka: **far entrare un biglietto non pagato** (`porta_forza`, solo
`is_admin()`), e resta scritto in `entrata_da` che è passato così.
**La regola dura:** un biglietto entra **una volta sola**. L'`update ... where stato = 'attiva'`
è anche la difesa contro il doppio scan simultaneo: se due telefoni leggono lo stesso QR insieme,
il secondo trova zero righe aggiornate e riceve "già entrato".
Sei esiti, ognuno col suo colore a tutto schermo e **il suo suono** (`lib/suoni.ts`, generati dal
browser con Web Audio — nessun file da scaricare, funzionano con la linea a singhiozzo): passa /
già entrato / non pagato / annullato / **altra serata** (con due serate in parallelo è l'errore
più facile) / non è un biglietto. In più la **vibrazione** diversa per esito: in porta con la musica
alta si sente in mano.
**Pensata per chi ci sta davvero:** in piedi, al freddo, una mano sola. Esito a tutto schermo che si
legge da lontano, e il bottone grande **"cerca per nome"** per il telefono scarico o lo screenshot
cancellato. In testa il conto "entrati / attesi", in fondo l'avviso di quanti biglietti non sono
ancora stati pagati dai PR.
**E funziona senza rete (`supabase/21_porta_offline.sql`, `lib/porta-offline.ts`, `public/sw-porta.js`).**
Come Evently, e per lo stesso motivo: in porta il campo va e viene. **Prima** della serata si preme
"scarica lista" (`porta_lista`, che manda solo nome/cognome/fascia/stato/età — niente telefono né
prezzo: quel telefono può finire in mano a chiunque); durante la serata, se `navigator.onLine` è
falso **o se il server non risponde**, si valida contro la lista in `localStorage` e l'ingresso va in
coda; appena torna la rete la coda parte da sola (`porta_sync`, che scrive **l'orario vero della
porta**, non quello della sincronizzazione). Un service worker limitato a `/admin/porta` e a
`_next/static` tiene la pagina apribile offline — **network-first**, perché una porta che mostra una
versione vecchia è peggio di una lenta — e non tocca il resto del sito.
**Il limite, da conoscere:** due telefoni offline non si parlano, quindi lo stesso biglietto può
passare due volte. Non è evitabile; `porta_sync` però **lo dice**, con nome e ora, e la pagina lo
mostra in un avviso invece di nasconderlo. La lista scade da sé dopo 3 giorni e c'è "fine serata ·
cancella la lista dal telefono", perché dentro ci sono nomi di persone.
**PENDING Luka: incollare `20_porta.sql` e `21_porta_offline.sql`.**

**I SOLDI NON SI CANCELLANO (22 set, `supabase/19_soldi_al_sicuro.sql`).** Richiesta di Luka dopo il
controllo di sicurezza: *"non posso rischiare di perdere traccia dei soldi raccolti e da chi"* —
gli sforamenti di una prevendita e i link condivisi li accetta, la contabilità no.
`pr_settlements` e `pr_allocations` hanno un **trigger che rifiuta UPDATE e DELETE**: sono un
registro, si scrive in fondo e basta. Le correzioni si fanno con un **movimento contrario**
(`admin_pr_storna`, che scrive `-importo` con la nota "STORNO di <data>"), come in contabilità:
resta l'errore e resta la correzione. **Conseguenza voluta: una serata con dei soldi registrati
non si può più cancellare** — prima si storna.
`admin_registro_soldi(event)` = chi ha portato quanto, quando e chi l'ha segnato (incassi +
consegne/ritiri + vendite della direzione, in ordine di tempo). `admin_controllo_conti(event)`
**rifà le somme da zero partendo dalle righe**, non da un totale salvato, e segnala col ⚠️ chi ha
portato più di quanto ha venduto o ha biglietti validi senza soldi dietro (gli "attiva al volo").
Nel pannello è la scheda **Soldi**, con il bottone **scarica il registro** (CSV con `;` e BOM, per
Excel italiano): va scaricato dopo ogni serata e tenuto fuori dal sito, perché è l'unica copia che
non dipende da Supabase.

**CONTROLLO DI SICUREZZA del 22 settembre 2026 (`supabase/18_sicurezza.sql`).** Fatto attaccando il
sito da fuori con la sola chiave pubblica. **Reggono:** RLS su tutte le tabelle (nessuna riga esce
in lettura diretta), tutte le RPC `admin_*` respingono chi non è admin, `members_wall`/
`public_profile`/`my_profile`/`admin_stats` non danno niente agli sconosciuti, i depositi privati
sono chiusi. **Due buchi trovati e chiusi:**
1. **`_pr_applica_credito` era chiamabile da chiunque.** ⚠️ **In Postgres una funzione nasce
   eseguibile da PUBLIC**: `revoke ... from anon, authenticated` **non serve a niente** se non si
   toglie prima il permesso a `public`. Vale per ogni funzione interna: `revoke ... from public,
   anon, authenticated`. Le altre `admin_*` con lo stesso revoke incompleto sono salve solo perché
   hanno `is_admin()` in testa — la riga di difesa vera è quella, il revoke è la seconda.
2. **La percentuale del countdown si ribaltava.** `soglia_countdown()` era pubblica e diceva 13;
   sapendo il punto di partenza e che la scala era una riga dritta, da "91%" si ricavava "restano 5"
   — cioè esattamente ciò che Luka voleva impedire. Ora: `soglia_countdown`, `percentuale_countdown`
   e `scarto_fascia` sono **revocate a tutti** (le funzioni `security definer` che le usano girano
   come owner, quindi continuano a funzionare), `prevendite_stato` dà la soglia **solo all'admin**,
   e la scala ha **uno sfasamento per fascia** (da -3 a +3, da `md5(seme_segreto || tier_id)`, seme
   in `prevendite_config.countdown_seme`) più **scatti di 4 punti**: la stessa percentuale copre 2-3
   numeri diversi e due fasce mostrano percentuali diverse a parità di rimanenze.
Tolta anche `/api/diag/filigrana`, aperta a chiunque e non più utile da agosto.
**PENDING Luka: incollare `18_sicurezza.sql`.**

**GALLERIA FOTO — costruita il 22 settembre 2026 (`supabase/17_galleria.sql`).** Nata da una
richiesta di Luka: "ho le foto dell'ultimo evento che nessuno ha visto e tutti le vogliono vedere".
È la funzione che porta gente nuova nel sito.
**Decisioni sue:** le foto le vedono **solo gli iscritti, sempre** (non la preview 24h che
prevedeva il piano di luglio) · **download in alta qualità solo per gli iscritti** · storage
**Cloudflare R2**, come deciso a luglio, perché "sono tante foto che pesano" e spera in 1000
visitatori: su Supabase la banda del piano gratuito (5 GB) finirebbe in una sera, su R2 la banda
in uscita **non si paga mai**.
**Come regge il muro:** il deposito R2 è privato e nessun indirizzo pubblico esiste. Il sito chiede
una foto per volta a `/api/foto/[id]?f=thumb|medium|hd`, che interroga `foto_chiave()`: se chi
guarda non ha un profilo la risposta è `null` e la route dà 403. Chi ha diritto viene rimandato a
un URL firmato **con scadenza arrotondata all'ora**, così due persone che guardano la stessa foto
ricevono lo stesso indirizzo e la CDN può tenerlo in cache.
Tre formati generati all'upload (sharp, EXIF via — dentro c'è anche il luogo dello scatto):
thumb 500px per la griglia, medium 1400px per lo schermo pieno, 2400px per il download.
**L'upload** (`lib/foto-upload.ts`): le foto vengono **rimpicciolite nel browser a 2400px** prima di
partire — una reflex fa 10 MB, ne arriva mezzo, e 300 scatti passano da 3 GB a 150 MB; è anche la
misura del file scaricabile, quindi non si butta niente. Poi vanno **quattro alla volta**, con
quattro "corsie" che pescano dalla stessa fila: non tutte insieme (la rete di casa non regge 300
richieste e Vercel taglia sopra ~4,5 MB), non una per volta (troppo lento). La barra avanza a ogni
foto finita e i falliti sono elencati per nome, così si sa cosa rimandare.
Rotte: **`/foto`** (vetrina, aperta a tutti: nomi e numeri, non le immagini) · **`/foto/[album]`**
(la porta per chi non è iscritto, griglia + schermo pieno + download per chi lo è) ·
**`/admin/foto`**. C'è anche `chiedi_rimozione()`: "in questa foto ci sono io e non mi va" —
con le foto di una serata è il minimo.
**⚠️ LA PORTA ERA CHIUSA:** `SOLO_SU_INVITO` e `SOLO_STAFF` (impostazioni di agosto, per reclutare
i PR) impedivano a chiunque di iscriversi come cliente, il che avrebbe reso la galleria inutile.
Nuova costante **`FOTO_APRONO_LA_PORTA`** in `lib/event.ts`: chi arriva su `/unisciti?next=/foto/...`
entra come cliente senza link d'invito; **per tutti gli altri ingressi non cambia niente**.
Il `next` viaggia nella bozza in sessionStorage fino a `/benvenuto`, che rimanda alle foto.
**⚠️ GOTCHA — la firma nei `grant` deve combaciare alla virgola** con quella della funzione, tipi
e ordine: `grant execute on function f(uuid, text, uuid)` su una funzione `f(uuid, text, text, uuid)`
fa fallire lo script con *"function ... does not exist"*, e siccome il SQL Editor esegue tutto in
una transazione **annulla l'intero blocco**. Prima di consegnare uno script, controllare ogni grant
contro la sua funzione (si fa in venti righe di script, cercando le due forme con una regex).
**FATTO il 22 set, la galleria è accesa:** script incollato, **R2 configurato** (bucket
`1percent-foto`, Eastern Europe, **privato** — il *Public Development URL* va lasciato disabilitato,
accenderlo renderebbe le foto visibili senza iscrizione) e le quattro `R2_*` sono su Vercel in
All Environments. Verificato dal vivo: scrittura/lettura/cancellazione su R2 funzionano, e
`/api/foto/<id>` risponde **403** a chi non è iscritto.
**La copertina si sceglie (23 set, `supabase/23_copertina.sql`).** Era la prima foto arrivata:
con 119 foto spedite quattro alla volta, quale sia la prima è un sorteggio. Ora in `/admin/foto` la
miniatura si **apre** invece di togliere subito la foto (con 119 in griglia il colpo sbagliato era
troppo facile) e dalla scheda si sceglie *metti in copertina* o *togli dall'album*; la copertina ha
il bordo bianco. `admin_album_copertina` accetta solo una foto **di quell'album** e ancora al suo
posto, e `admin_foto_togli` ne prende un'altra se si toglie proprio quella in copertina.
**PENDING Luka: incollare `23_copertina.sql`** — finché non lo fa, il bottone dice cosa manca.
**Anche: la foto a schermo pieno non esce più dallo schermo.** `/foto/[album]` aveva la fascia
centrale senza `min-h-0`: in un flex verticale un figlio non si stringe sotto il proprio contenuto,
quindi la fascia cresceva fino alla foto intera (medium = lato lungo 1400px) e `max-h-full`
dell'immagine misurava quella, non la finestra. Su Mac la foto usciva dai bordi, sul telefono no
perché a limitare era la larghezza. Da ricordare per ogni visore a schermo pieno.
**Come si controlla senza fidarsi:** le RPC si interrogano dal terminale con la chiave anon —
`curl -X POST "$URL/rest/v1/rpc/<nome>" -H "apikey: $KEY" -d '<parametri veri>'`. Attenzione:
va passato il **parametro giusto**, con `{}` una funzione esistente risponde comunque
`PGRST202` e sembra mancante. `PGRST202` = non c'è · `P0001 Non autorizzato` = c'è e funziona.

**PREVENDITE / PR — Fase 1 costruita (22 settembre 2026).** Il modulo che sostituisce Evently.
Piano completo in `~/Desktop/ClaudeLukkins/PROPOSTE/proposta_prevendite_pr.md`.
Decisioni di Luka del 22 set: **niente import dei PR da Evently** — i PR sono la crew già
approvata su questo sito (`profiles.role = 'crew'`), nessun ruolo nuovo; **tavoli, omaggi e
delega under 16 rimandati**; l'area resta **invisibile finché non è provata**.
L'interruttore è nel database (`prevendite_config.aperta`, parte a **false**): con l'area chiusa
`/pr` la apre **solo l'admin**, i PR sbattono sulla porta. Nessun link al modulo esiste nel sito
pubblico, e `/pr` e `/biglietto` sono `noindex`.
Rotte: **`/pr`** (le sue serate) · **`/pr/<event_id>`** (contatori, nuovo nominativo, invio
WhatsApp, lista clienti) · **`/biglietto/<token>`** (pagina pubblica del cliente, si aggiorna da
sola ogni 20s) · **`/admin/pr`** (interruttore, blocchetti, incassi, fasce di prezzo, biglietti).
La regola che regge tutto: il biglietto nasce **in attesa** e diventa valido **solo quando Luka
segna che i contanti sono arrivati** (`admin_pr_incassa` attiva i biglietti dal più vecchio finché
l'importo li copre); in porta c'è "attiva al volo" per chi salda a serata iniziata.
Prezzo e fascia vengono **copiati dentro il biglietto** alla vendita: cambiare i prezzi dopo non
tocca quelli già fatti. **PENDING Luka: incollare `supabase/09_prevendite.sql`** — finché non lo
fa, `/pr` e `/admin/pr` dicono che il modulo non è installato e il resto del sito non cambia.
**Le prevendite della direzione (22 set, `supabase/10_prevendite_direzione.sql`).** Voluto da
Luka dopo aver visto la Fase 1: l'admin entra su `/pr` anche senza profilo crew, **vende sempre**
(niente blocchetti, niente scorta esaurita, niente vendite chiuse) e quello che vende **nasce già
valido**, perché i soldi li ha in mano lui. `presales.pr_id` è diventata nullable — vuota significa
"venduta dalla direzione", e c'è `da_admin` a dirlo; nel pannello quelle righe si leggono
`DIREZIONE`, e i loro soldi entrano fra i raccolti della serata. **Annullare un biglietto resta
solo dell'admin**: i PR non hanno nessuna funzione per farlo.
**PENDING Luka: incollare `10_prevendite_direzione.sql` dopo il 09.**

**⚠️ GOTCHA — i nomi delle colonne di ritorno sono variabili (22 set, `11_prevendite_fix.sql`).**
In una funzione `plpgsql` con `returns table (...)`, ogni colonna dichiarata diventa una variabile:
se una tabella interrogata ha una colonna con lo stesso nome, Postgres si ferma con
*"column reference ... is ambiguous"*. È successo con `event_id`, `pr_id` e `vendite_on`, e
l'effetto era subdolo — `/pr` diceva "nessuna serata", il pannello "nessuna crew approvata",
la vendita non partiva: il sito **ignorava l'errore** e mostrava una lista vuota.
Regola: dentro queste funzioni **ogni colonna va scritta `tabella.colonna`**, alias compresi nei
`lateral`. Nel sito, mai `const { data } = await rpc(...)` senza guardare `error`.
Il cruscotto della serata (`admin_pr_cruscotto` + `admin_pr_per_fascia`) rifà quello che Luka
guardava su Evently: consegnate, vendute, in attesa, valide, entrate, incasso, già in cassa,
da ritirare, e la divisione per fascia. Tavoli e omaggi restano Fase 3.
**PENDING Luka: incollare `11_prevendite_fix.sql` dopo il 10.**
**Secondo gotcha, stessa giornata:** in coda a uno script da incollare **non si chiama mai una RPC
protetta da `is_admin()`** per verificare che funzioni — il SQL Editor esegue come padrone del
database, non come utente del sito, quindi `is_admin()` è false e la riga solleva "Non autorizzato".
Il SQL Editor esegue tutto in **una transazione sola**: quella riga fa **annullare l'intero script**,
funzioni comprese, e sembra che non sia stato incollato niente. I controlli in fondo leggono le
tabelle (`select count(*) from public.profiles ...`), mai le funzioni.

**Il biglietto non parla di soldi (22 set, `12_biglietto_under16.sql`).** Luka, vedendolo dal vivo,
ha tolto "in attesa di conferma": per il cliente il biglietto è **valido dal momento in cui lo
riceve**, e gli unici stati che vede sono *valido* e *già usato* (rosso, "vale una volta sola: al
primo ingresso viene staccato" — serve a togliere l'idea di girare uno screenshot). Che il PR
abbia saldato resta **un fatto interno**, visibile solo nel pannello e nell'area PR.
**Conseguenza da tenere presente in porta:** un cliente può presentarsi convinto di essere a posto
mentre il suo PR non ha ancora consegnato i contanti — il controllo va fatto dal pannello, non dalla
faccia del cliente.
**Il QR si sposta sulla grafica (22 set, stesso script 22).** Luka: *"se si può mettere il quadrato
sotto la scritta halloween sarebbe top"*. Dove sta lo spazio libero dipende dalla locandina e non si
indovina dal codice, quindi `events.qr_pos` (0–100, distanza dal bordo alto) e un **cursore con
anteprima** nella scheda Grafica: si trascina guardando il risultato. Da 70 in su — e quando non è
impostato — il QR torna in fondo con la sfumatura nera; più in alto si appoggia su un velo scuro
sfocato, perché sopra una locandina chiara un QR bianco su bianco non si legge.

**Il modulo per gli under 16 è per serata (22 set, `22_delega_per_serata.sql`).** I due locali sono
**due società diverse** — PAPI ON THE BEACH è QFB SRL, PR1ME CLUB è EXO SRLS — quindi hanno due
moduli con due informative privacy diverse: un link unico per tutto il sito darebbe al cliente
l'informativa di un'altra società, che non vale niente. Colonna `events.delega_url`, si sceglie dalla
scheda **Grafica** di `/admin/pr`, e il biglietto usa quello della sua serata (`DELEGA_UNDER16_URL`
resta solo come ripiego). I PDF stanno in `public/moduli/`, sorgenti HTML in
`ClaudeLukkins/STAGIONE_INVERNALE_2026-27/PDF/` (si rigenerano con `weasyprint file.html file.pdf`).
Nel modulo PAPI-ON **P.IVA e PEC di QFB sono inserite dal 26 set** (01920690938,
qfbsrl@legalmail.it, dalla visura). Gli stessi dati, con REA e capitale, stanno nel piede della
home (`DATI_SOCIETA` in `lib/event.ts`): la P.IVA in home page è obbligatoria (art. 35 DPR 633/72).
**Il documento lo chiede a tutti**, non solo ai minorenni (correzione di Luka: "serve per chiunque"),
ed è ricordato anche nel messaggio WhatsApp che il PR manda al cliente; **sotto i 16 si aggiunge la
delega** firmata da chi accompagna, con il link preso da `DELEGA_UNDER16_URL` in `lib/event.ts` — **vuoto finché Luka non
manda il PDF**, e finché è vuoto la pagina dice di chiedere il modulo a chi ha venduto la prevendita.
**PENDING Luka: incollare `12_biglietto_under16.sql`, e mandare il link della delega.**

**La grafica del biglietto (22 set, `13_grafica_biglietto.sql`).** Luka la voleva come su Evently:
l'immagine della serata grande, col QR appoggiato sopra ("che la copra un po' non è un problema").
**Deposito nuovo e pubblico `biglietti`, separato dalle locandine**, perché la locandina nitida è
riservata ai membri e prima dello svelamento resta nascosta, mentre la grafica del biglietto finisce
su WhatsApp a centinaia di persone non iscritte: è pubblica per forza. Così Luka sceglie cosa far
girare senza scoprire la locandina. Colonne `events.ticket_key` / `ticket_updated_at`, RPC
`admin_set_event_ticket` e `admin_event_ticket`, upload da `/api/biglietto-grafica` (sharp, EXIF via,
`fit: inside` in 1080×1920), slot nella scheda **Grafica** di `/admin/pr` con l'anteprima di come
la vede il cliente. Senza grafica il biglietto esce col solo QR: funziona, ma è anonimo.
**PENDING Luka: incollare `13_grafica_biglietto.sql`.**

**IL COUNTDOWN DELLE ULTIME PREVENDITE (22 set, `14_countdown.sql`).** Regola voluta da Luka:
**il PR non deve mai sapere quante prevendite restano** — se sa che ne mancano 9 si organizza.
Le scorte residue sono sparite dalla sua schermata: `pr_fasce` restituisce i numeri veri (`stock`,
`rimaste`, `vendute`) **solo a chi è admin**, agli altri `null`. Al loro posto, quando Luka preme
**"ULTIME 13 · UOMO"** (un tasto per fascia, in cima a `/admin/pr`, il 13 è modificabile), parte
l'avviso: *"UOMO al 78%"* con la barra, sopra il modulo dei nuovi nominativi. La percentuale la
calcola `percentuale_countdown(base, rimaste)`: si parte da **75%** e si arriva a **99%** quando ne
resta una, 100% = finite. Accendere il countdown mette il tetto della fascia a `vendute + base`,
quindi a zero la fascia è chiusa **per i PR** (Luka continua a vendere, vedi il 10); spegnerlo
toglie tetto e avviso. Dalla percentuale non si ricava il numero: non sanno da quanti si parte né
con che passo sale.
**E parte anche da solo (`15_countdown_automatico.sql`).** Seconda richiesta di Luka, stessa sera:
"magari dormo e i PR continuano a vendere". Quindi l'avviso è acceso se `countdown_on` **oppure**
se la fascia ha un tetto e `rimaste <= soglia`: nessun job, è un calcolo fatto a ogni lettura, quindi
scatta anche alle quattro di notte. La soglia sta in `prevendite_config.soglia_countdown` (13 di
serie, si cambia dal pannello) e vale per tutte le fasce. Il tasto manuale funziona **con o senza
tetto**; se un tetto c'è già, accenderlo lo **abbassa** a `vendute + base`, e la conferma lo dice
esplicitamente perché è una decisione, non un incidente.
**PENDING Luka: incollare `14_countdown.sql` e poi `15_countdown_automatico.sql`.**

**Doppioni (22 set, `16_niente_doppioni.sql`).** Regole chieste da Luka: **stesso telefono sì**
(uno compra per tutto il gruppo e riceve lui i biglietti), **stesso nome+cognome nella stessa serata
no** (è la stessa persona due volte), **stesso solo cognome sì** (fratelli). Il confronto normalizza
maiuscole e spazi doppi, e i biglietti annullati non contano — quel nome torna libero. L'admin può
**forzare** con `p_forza`, perché gli omonimi veri esistono; il PR no, e gli si dice di chiedere a
Luka. `pr_vendi` ha un parametro in più, quindi la vecchia firma va eliminata (lo script lo fa).
**PENDING Luka: incollare `16_niente_doppioni.sql`.**

**Due serate insieme (22 set).** Luka: con la domenica pomeriggio in arrivo servono due serate in
parallelo. **Funzionava già**: prezzi, blocchetti, biglietti e incassi hanno tutti `event_id`, quindi
due serate sono due mondi separati e non serve un secondo sito. L'unico rischio vero era **umano** —
un PR di fretta che scrive il nominativo sulla serata sbagliata. Aggiunto: `giornoEData()` ("SAB 31
OTT", il giorno della settimana è ciò che distingue due serate vicine) e `accentoSerata(id)`, un
colore stabile per serata da una tavolozza che resta dentro il marchio (il rosso è sempre il primo).
Su `/pr/<serata>` c'è una **fascia sticky** che resta in alto mentre si scrive, il bottone dice
"Fai il biglietto · SAB 31 OTT" e la conferma ripete la serata; su `/pr` ogni serata ha la sua
striscia colorata; nel pannello il selettore è marcato con lo stesso colore e avvisa quando ci sono
più serate aperte. Nessuna modifica al database.

Restano da fare: **Fase 2** scanner porta offline (oggi `/admin/scan` non legge ancora i token
delle prevendite) e **Fase 3** tavoli, omaggi, stampe di fine serata.
Il biglietto mostra la locandina **sfocata** come sfondo: la nitida è riservata ai membri dalle
policy dello storage, servirebbe una route dedicata per darla a chi ha un token.

Il progetto è in **migrazione da serata a organizzazione**. Il piano completo, con
schema database, schermate e ordine di lavorazione, è in
[PIANO_ORGANIZZAZIONE.md](PIANO_ORGANIZZAZIONE.md). Leggilo prima di toccare qualsiasi cosa.

Lavoro sul ramo `organizzazione`. `main` è la vecchia versione, ancora online.

**Step 1 completato (28 lug):** ruoli crew/pubblico, candidatura staff all'iscrizione con
questionario dedicato e approvazione a mano, QR statico, tracciamento click referral,
registro azioni admin. Il blocco social (Muro, profilo, poke, Legami, messaggi) **resta
acceso**; congelato solo il Mosaico.

**FILIGRANA SULLA LOCANDINA (2 ago).** Fino allo svelamento dell'ospite solo i membri vedono
la locandina nitida, e devono tenere il segreto. Gli screenshot **non si possono bloccare** (sul
web non esiste, punto); si può risalire a chi li fa. `app/api/locandina/vista/route.tsx` scarica
la nitida **con la sessione di chi chiede** (quindi il permesso resta quello del deposito) e ci
fonde dentro alias + numero di tessera, inclinati di 30° e ripetuti su tutta l'immagine. Lo staff
senza profilo membro viene firmato con l'email. `Locandina.tsx` punta lì invece che all'URL
firmato; niente cache condivisa, ogni copia è personale.
**⚠️ GOTCHA COSTATO UN'ORA — non riscrivere la filigrana come SVG con dentro del `<text>`:** il
motore SVG dentro sharp cerca i font nel **sistema**, e sui server di Vercel non c'è installato
**nessun font**. Il testo non viene disegnato e **non arriva nessun errore**: l'immagine esce
identica all'originale. Verificato facendo disegnare la stessa funzione in locale (scriveva) e in
produzione (foglio bianco). La scritta la compone **`next/og`**, che il font se lo porta dietro
(Geist) e non chiede niente al sistema; poi sharp inclina il riquadro e lo ripete con `tile: true`.
Due copie sovrapposte, una scura e una chiara, perché la locandina ha zone nere **e** una fascia
bianca. Vale per qualunque immagine con testo generata dal server, non solo per questa.

**DA FARE DOPO IL 5 SETTEMBRE — link d'invito monouso.** Deciso con Luka il 2 ago, **non
costruito**: oggi resta il blocco attuale. Quando si farà: un codice per persona, si brucia al
primo uso, controllo **nel database** (non nel browser come `SOLO_SU_INVITO`, che è aggirabile);
li genera **la crew approvata**, non solo l'admin; il `?ref=` **resta** accanto agli inviti perché
è quello che dice chi ha portato chi (tessera crew e statistiche). Serve una tabella `invites` +
il controllo dentro `join_public`, quindi uno script da incollare.

**CANDIDATURE E SEGNO DELLA CREW (2 ago).** Tre correzioni volute da Luka.
1. **Chi si candida fa solo le sue 6 domande.** Prima faceva 4 (pubblico) + 6 (crew) = 10, ed
   erano troppe: ora `/unisciti` manda dritto a `/candidatura` chi sceglie "Voglio collaborare",
   e `/domande` (le 4 del pubblico) resta solo per i clienti. Conseguenza voluta: chi si candida
   **non ha archetipo**, perché l'archetipo nasce dal quiz del pubblico.
2. **L'approvazione si annuncia.** `components/StatoCrew.tsx`, montato nel layout: la prima volta
   che un approvato riapre il sito gli esce a tutto schermo "SEI DELLA CREW" con il bottone per la
   tessera. Il "già visto" sta in `localStorage` (chiave `crew_approvazione_vista` = id utente),
   non nel database: se cambia telefono lo rivede una volta, ed è meglio che non vederlo mai.
   Chi è stato **rifiutato non vede niente**, per scelta di Luka. Su `/card` chi è ancora
   `in_attesa` trova la striscia "candidatura in attesa", così lo sa anche giorni dopo.
3. **Il segno `(1%)` accanto al nome** (`components/SegnoCrew.tsx`). **L'alias nel database NON
   viene toccato**: resta unico ed è ancora l'indirizzo di `/u/<alias>`; il segno lo disegna il
   sito. Si vede su `/card` (anche nel PNG salvato, e in alto a sinistra c'è "Crew" invece di
   "Membro") **senza bisogno di SQL**; per vederlo **sul Muro e sulla pagina di un membro** serve
   **`supabase/07_crew_visibile.sql`** — aggiunge `role` a `members_wall()` e `public_profile()`
   (le due funzioni cambiano forma, quindi lo script le elimina e le ricrea identiche più una
   colonna). **PENDING Luka: incollarlo.** Finché non lo fa, sul Muro il segno semplicemente non
   compare: non si rompe niente.

**LA HOME NON CHIEDE PIÙ L'ISCRIZIONE A CHI È GIÀ DENTRO (2 ago).** Segnalato da Luka: loggato,
vedeva la locandina nitida e accanto "Iscriviti". Due cause, tutte e due sistemate in
`app/page.tsx`: (a) finché il controllo del profilo non era finito (`sonoMembro === null`) la
pagina mostrava già il blocco da visitatore → ora aspetta; (b) **l'account admin non ha una riga
in `profiles`**, quindi risultava "fuori" → ora `am_i_staff` conta quanto il profilo (`haAccesso`),
e allo staff senza profilo membro la home mostra il **pannello** (scanner, eventi, candidature,
regali, dashboard) invece dei bottoni da membro che non potrebbe usare.

**LA HOME È LA PARETE LED (2 ago).** La grafica "LEDWALL" non è più un'anteprima: è
`app/page.tsx`, cioè quello che si vede su unpercento.it. `/nuovo` ora rimanda alla home
(vecchi preferiti e schede aperte non restano indietro). Fuori sono rimaste, su decisione di
Luka, la **sequenza d'ingresso** (`EntrySequence`) e la **bacheca dei post-it**
(`PostitBoard`/`PostForm`): i componenti sono ancora nel repo, non li chiama più nessuno.
La **locandina sfocata del prossimo evento sta subito sotto la parete**, con lucchetto e
bottone d'iscrizione: è la prima cosa che si incontra scorrendo, ed è il motivo per iscriversi.
Ritrovata anche la barra in alto a destra di chi è già dentro (alias, scanner dello staff, esci).
**Taratura per il telefono:** la parete era stata calibrata su schermo largo e sul cellulare
il "1%" si sbriciolava — il filmato è verticale, quindi su uno schermo stretto si vede quasi
tutta la scena e la folla arrivava a toccare le lettere. In `LedWall.tsx` sotto i 560px il LED
scende da 8 a 6 px, il marchio prende l'86% della larghezza invece del 70%, e la sala accende
i LED fuori dal marchio a 0.19 invece di 0.34 (variabile `ambiente`). Sopra i 560px non cambia
niente.

**Anteprima grafica "LEDWALL" (30 lug):** direzione scelta da Luka per il restyling. La firma
è `components/LedWall.tsx`: una parete di
LED su canvas, la luminosità di ogni LED viene da `public/media/sala.mp4` (spezzone del locale,
muto e in bianco e nero, 600 KB) campionato a un pixel per LED — la serata si intravede ma
nessuno è riconoscibile. Il marchio è acceso a potenza piena con la sala visibile dentro le
lettere; il dito accende un alone. Esposizione automatica per frame, così il "1%" resta il
più luminoso con qualunque fotogramma; si spegne fuori schermo, a scheda nascosta e con
"riduci movimento". Font tecnico nuovo: **JetBrains Mono** (`font-tech`) per numeri, orari ed
etichette. Classi `.led-*` in fondo a `globals.css`. Su quella pagina le aurore/glitch/griglia
dello sfondo globale restano coperte da un fondo pieno.

**Step 3 — LOCANDINE (30 lug):** ogni evento può avere la sua locandina, **formato storia
1080×1920**. Due depositi come per i volti: `locandine` (nitida, PRIVATO) e `locandine-blur`
(sfocata a 180px, pubblico). **La nitida la vedono solo i membri** (e lo staff): il controllo è
nelle policy dello storage, il browser non c'entra. Chi non è iscritto vede la sfocata con il
lucchetto e l'invito a iscriversi. Upload da `/admin/eventi` (slot "Locandina" su ogni evento)
→ `app/api/locandina/route.ts` (sharp, EXIF strippati, niente tagli: `fit: inside`). Si mostra
su `/eventi/[slug]` e in home. Componente: `components/Locandina.tsx`.
**PENDING Luka: incollare `supabase/04_locandine.sql`** — finché non lo fa, il caricamento
risponde errore. Deciso di NON usare Cloudflare R2 per le locandine (una immagine per evento,
banda irrilevante): R2 resta per la galleria foto delle serate, dove le immagini sono centinaia.

**Step 4 — TESSERA DELLA CREW (30 lug):** la card del PR ora ha una funzione. Nuova pagina
**`/tessera`** (solo `role='crew'`, gli altri rimbalzano su `/card`, e da `/card` c'è il bottone).
È una **costellazione generata dall'alias** (`components/Costellazione.tsx`, canvas, seme FNV-1a
+ mulberry32 → sigillo con lati/rotazione/segni suoi e mai uguali): una stella per ogni persona
portata, **accesa solo se quella persona ha fatto il check-in a una serata**; puntini spenti =
iscritti che non si sono presentati. Anelli = livello (10/30/100 portati: nebulosa/stella/
costellazione/galassia), tacche = serate fatte da lui, in alto l'edizione della serata, il retro
si gira ed è il **QR del suo link invito**. Sotto: posizione del mese fra la crew.
**Le PRESENZE sono nuove**: tabella `checkins` (profilo+evento, una sola per serata), RPC
`registra_presenza(token)` chiamata dallo scanner **in parallelo a `draw_prize`** (se manca lo
script il regalo funziona lo stesso), `evento_in_corso()` trova da sola la serata (da 5h prima
a 6h dopo la fine), `my_crew_card()` costruisce tutta la tessera in una chiamata, `admin_presenze()`
per il pannello. **PENDING Luka: incollare `supabase/05_carta_crew.sql`.** Punti del mese =
presenze della gente che ha portato + le sue presenze.

**Step 5 — LO STAND UNPERCENTO (30 lug):** chiarito il modello e scritto ovunque. Lo stand è il
banchetto **dentro il locale**, non la porta: all'ingresso si entra normalmente. Allo stand si fa
scansionare il QR → **estrazione + presenza in un solo scan**. Si gioca **una volta per serata**
(prima era una volta per sempre): `supabase/06_estrazione_per_evento.sql` lega `prize_draws` a
`event_id` (nuova PK `id` + unique (profile,event)), `draw_prize` v2 registra da sé anche il
checkin e ritorna `evento`/`senza_evento`/`ruolo`, `my_prize` mostra la giocata della serata in
corso (fuori serata l'ultima, con `passata:true`), `admin_reset_prize` annulla solo quella della
serata. **Anche i PR giocano**, ogni evento. Le frasi stanno in `lib/event.ts`
(`STAND_NAME`/`STAND_FRASE`/`STAND_NON_INGRESSO`), usate da `/pass`, `/regalo`, `/tessera`,
`/invita` e dalla banda "LO STAND" in home. **PENDING Luka: incollare `05_carta_crew.sql` e
`06_estrazione_per_evento.sql`** (in quest'ordine).
`/unisciti`: la scelta cliente / "voglio lavorarci" ora è **due riquadri grandi**, non più una
casellina. `/invita` rifatta per l'uso dal vivo: QR grande da far inquadrare, messaggio già
scritto che spiega lo stand, link da copiare, e in fondo **"cosa dirgli"** in tre passi.
Sistemati anche due difetti: la home nuova mostrava "Iscriviti" anche a chi era già dentro (ora
riconosce il membro e gli dà i suoi bottoni), e il lucchetto sulla locandina proponeva "iscriviti"
anche a chi era loggato (ora gli dice di ricaricare).

**Step 2 completato (28 lug):** locali ed eventi nel database, calendario pubblico, nuova
home. L'iscrizione pubblica non ha più domande: chi si iscrive entra dritto, le 4 domande
sono solo per chi si candida allo staff (`/candidatura`, che ha sostituito `/test`).
Tolto ogni riferimento al mercoledì e alla serata singola.

## Cos'è questo progetto

**1% non è più una serata: è il marchio dell'organizzazione** che fa eventi in più locali.
Ogni festa tiene il proprio nome e la propria identità, 1% è la firma sopra tutte
("MALDITA by 1%"). Il portale è l'hub di tutti gli eventi.

Il mercoledì al Papi on the Beach è un capitolo chiuso: non va più nominato da nessuna parte.

Due livelli di utenza:

- **Crew** (PR, DJ, staff, fotografi) — ci si candida all'iscrizione, entra solo chi viene
  approvato a mano dall'admin
- **Pubblico** — si registra tramite il link personale di un membro crew, e resta attribuito
  a quel membro per sempre

---

## Stack tecnico

| Cosa | Strumento |
|---|---|
| Frontend | Next.js 16 (App Router) + TypeScript + Tailwind CSS v4 |
| Database + Auth | Supabase (Postgres + Auth anonima + Realtime) |
| Deploy | Vercel (auto-deploy ad ogni git push) |
| QR generazione | libreria `qrcode` (lato client) |
| QR scan admin | `html5-qrcode` (fotocamera browser) |
| Salvataggio card | `html2canvas` → PNG condivisibile |

---

## Credenziali e URL importanti

- **Sito live**: https://1percent-xi.vercel.app
- **GitHub repo**: https://github.com/Lukk1ns/1percent.git
- **Supabase project**: https://qlzyyzqgcdnicesfbkhh.supabase.co
- **Cartella locale**: `~/Desktop/ClaudeLukkins/1percent`

Le chiavi Supabase sono in `.env.local` (non versionato su GitHub).

---

## Identità visiva (NON modificare)

- Colori: **rosso #E0181F** su **nero #0A0A0A**. Testi secondari: grigio #A3A3A3
- Font display (wordmark "1%"): **Anton** (Google Fonts)
- Font corpo: **Inter** (Google Fonts)
- Estetica: dark, misteriosa, premium. Grain noise overlay su tutto. Glitch animato sul logo.
- Tono di voce: secco, sicuro, arrogante. Frasi corte. Sfida ("ci sei o no?"), non vende.

---

## Concept evento

- **Nome**: 1% · **Payoff**: "not for everyone"
- **Idea**: esclusività di attitudine, non di soldi. Il 99% resta a casa, l'1% si presenta.
- **Target**: 18-25 anni, musica urban/latino/reggaeton, infrasettimanale estivo
- **Locale**: Papi on the Beach, Roveredo in Piano (PN) — società QFB SRL
- **Contatto/titolare dati**: papionthebeach22@gmail.com

---

## Flusso utente (Fase 1 — costruita)

```
Landing (/) → "Ci sei o no?" → /unisciti (alias + avatar + consenso)
→ /test (quiz 4 domande) → /benvenuto (reveal animato)
→ /card (card membro, salva come immagine) → /pass (QR ingresso)
→ /invita (link referral personale)
```

**Login utente esistente**: Landing → "Già dell'1%? Rientra →" → /login (magic link email) → /card

**Admin check-in all'ingresso**: /admin/login → /admin/scan (fotocamera QR scanner)

---

## Tutte le rotte

| Route | Descrizione |
|---|---|
| `/` | Home: parete LED, locandina sfocata del prossimo evento, stand, contatore |
| `/nuovo` | Vecchio indirizzo dell'anteprima: rimanda a `/` |
| `/unisciti?ref=CODE` | Registrazione in un passo solo: alias + avatar + email + privacy + **casella "voglio entrare nello staff"** (con nome vero). Chi non si candida entra subito, senza domande |
| `/candidatura` | Le 4 domande di chi si candida allo staff. Ha sostituito `/test` |
| `/eventi` | Calendario: in programma e già successe. I non svelati compaiono come `?????` |
| `/eventi/[slug]` | Scheda di un evento svelato: nome, locale, data, countdown, descrizione |
| `/benvenuto` | Reveal animato "Benvenuto nell'1%" |
| `/card` | Card membro digitale (screenshottabile, salvabile) |
| `/pass` | QR pass ingresso |
| `/invita` | Link referral personale + contatore inviti |
| `/membri` | Il Muro: volti sfocati di tutti i membri, classifica poke 👊, poke 1/giorno |
| `/profilo` | Il proprio profilo: upload foto (sfocata per gli altri), bio |
| `/u/[alias]` | Profilo pubblico di un membro (solo per membri) |
| `/legami` | Chi ti ha ricambiato il poke: foto nitide |
| `/messaggi` · `/messaggi/[id]` | Inbox e chat, con richiesta+accettazione, blocco e segnalazione |
| `/messaggi/direzione` | La conversazione con la direzione (la apre solo l'admin dalla posta) |
| `/login` | Accesso per membri esistenti (magic link email) |
| `/privacy` | Privacy policy GDPR + cancellazione dati |
| `/admin/login` | Login staff |
| `/admin/dashboard` | Lista membri, modifica alias, elimina (solo admin) |
| `/admin/crew` | **Staff**: candidature in attesa con le risposte, approva/rifiuta, Missione 150, crew attuale |
| `/admin/eventi` | **Eventi e locali**: crea locali, crea eventi, decidi quando svelarli, pubblica |
| `/admin/regali` | Scorte premi, pesi, vincitori, operatori |
| `/admin/scan` | Scanner QR per validare ingressi |
| `/auth/callback` | Handler redirect magic link email |

### Come si entra nello staff

Una sola porta d'ingresso: `/unisciti`. Chi spunta **"Voglio entrare nello staff"** lascia
il nome vero e, dopo il quiz del pubblico, risponde a 4 domande in più (`CREW_QUESTIONS` in
`lib/quiz.ts`). Si iscrive comunque come **pubblico**, con `crew_request_status = 'in_attesa'`.
Nessuno diventa crew da solo: si approva a mano da `/admin/crew`. Chi viene rifiutato resta
pubblico e non riceve nessuna notifica — è Luka che scrive a chi gli interessa.

Il questionario è renderizzato dal componente condiviso `components/Questionario.tsx`, che
gestisce tre tipi di domanda: `choice` (solo opzioni), `hybrid` (tag obbligatorio + testo
libero) e `text` (solo testo libero, si può saltare).

### Rotte congelate

Solo `/mosaico`, in `app/_congelati/`. Next.js ignora le cartelle che iniziano con `_`:
il codice resta, la pagina non esiste online. Per riaccenderla basta rimettere la cartella
al suo posto.

---

## Database Supabase — tabelle

| Tabella | Cosa contiene |
|---|---|
| `profiles` | Ogni membro: alias, avatar, numero progressivo, email, referral_code, referred_by + **role** (`public`/`crew`), **nome** (vero, chiesto solo a chi si candida), **qr_token** (QR statico), **crew_request_status** (`nessuna`/`in_attesa`/`approvata`/`rifiutata`), crew_request_at, crew_answers, crew_since, crew_decided_at/by |
| `passes` | Pass d'ingresso. Il suo `qr_token` è **identico** a `profiles.qr_token`: allo step 4 lo scanner passa a leggere il profilo senza invalidare nessun QR già in giro |
| `pokes` | Poke 👊 tra membri, 1 al giorno per coppia. RLS: solo il ricevente legge i propri |
| `venues` | I locali in cui organizziamo: nome, città, indirizzo |
| `events` | Le feste: nome proprio, data, locale, `reveal_at` (fino a quando resta nascosta), `teaser`, `published` |
| `referral_clicks` | Un record per click su un link invito. Serve a distinguere "visto" da "iscritto" da "entrato" |
| `admin_log` | Registro di chi ha fatto cosa nel pannello |
| `admins` | Email degli amministratori |
| `operators` | Email di chi può solo scansionare (nessun accesso ai dati) |

### Ripartenza da zero

Un file solo: **`supabase/RESET.sql`**. Cancella tutti i dati (admin e operatori esclusi) e
subito dopo costruisce le fondamenta: ruoli, QR statico, candidature staff, click, log.
Prima di eseguirlo vanno svuotati a mano i bucket `volti` e `volti-blur` (Storage → ⋯ →
Empty bucket): i file non si cancellano da SQL, Supabase lo vieta.

`supabase/backup_prima_del_reset.sql` è opzionale: 4 query da eseguire una alla volta,
scaricando il CSV di ognuna, se si vogliono conservare i vecchi iscritti.

Poi **`supabase/03_eventi.sql`** per locali ed eventi.

### Il reveal degli eventi

`events.reveal_at` decide se una festa è già svelata. Finché quella data non è passata,
le funzioni pubbliche (`next_event`, `events_list`, `event_by_slug`) **non restituiscono
nome, locale, descrizione né slug**: esce solo la data e il teaser, e il sito mostra
`?????`. Il nome non arriva mai al browser, quindi non si può sbirciare dal codice della
pagina. `reveal_at` a null = già svelato. Il bottone "Svela adesso" nel pannello lo azzera.

### Identità del marchio

Sta tutta in `lib/event.ts`: `BRAND_CLAIM` è la riga sotto il wordmark in home
(oggi "Pordenone eventi"), `BRAND_AREA` la zona nel footer, `LEGAL_NAME` il titolare
privacy. Le singole feste non stanno qui: stanno nel database.

Gli script del social (`pokes.sql`, `volti.sql`, `legami.sql`, `messaggi.sql`, `volti_fix.sql`)
erano già stati eseguiti a luglio: il reset cancella le righe, non le tabelle. Se una pagina
social dà errore, ricontrolla che quel file sia stato incollato.

### Funzioni RPC nuove (step 1)

`my_profile()` · `crew_count()` · `my_referral_stats()` · `track_referral_click(code)` ·
`join_public(...)` · `admin_crew_requests()` · `admin_approve_crew(profile)` ·
`admin_reject_crew(profile)` · `admin_set_role(profile, role)` · `admin_crew_answers()`

`join_one_percent()` è sostituita da `join_public()`, che aggiunge `p_nome`,
`p_crew_request` e `p_crew_answers`. La vecchia viene eliminata dallo script.

**Storage** (SQL in `supabase/volti.sql`): bucket `volti` (foto nitide, PRIVATO) + `volti-blur` (foto sfocate generate dal server, PUBBLICO). Path sempre `<uuid>/volto.webp`. Il blur è fatto con sharp nell'API route `/api/volto` (mai CSS), EXIF strippati. Livello blur: `BLUR_SIGMA` in `lib/volto.ts`.

### Funzioni RPC (chiamate dal sito)
- `join_one_percent(...)` — crea profilo + pass in un colpo solo
- `member_count()` — numero totale membri (per il contatore live)
- `recent_members(limit)` — ultimi N alias+avatar (per il feed live)
- `referral_count()` — quante persone ha portato l'utente corrente
- `checkin(token)` — valida un QR all'ingresso (solo admin)
- `delete_my_profile()` — cancella i dati dell'utente (GDPR)
- `is_admin()` — controlla se chi chiama è nello staff
- `admin_members()` — tutti i membri (id, alias, avatar_id, member_number, created_at, email)
- `admin_delete_member(uuid)` — elimina un membro e il suo pass
- `admin_update_alias(uuid, text)` — modifica l'alias di un membro
- `send_poke(member_number)` — lascia un poke (ritorna ok/already/self/not_found/not_member)
- `members_wall()` — tutti i membri con conteggio poke + già-pokato-oggi (solo membri)
- `my_pokes_received(limit)` — chi mi ha pokato (solo il ricevente)
- `unseen_pokes_count()` / `mark_pokes_seen()` — badge notifiche poke
- `set_my_photo()` / `clear_my_photo()` — registra/rimuove la foto profilo (file inclusi)
- `update_my_bio(text)` — bio max 120 char
- `public_profile(alias)` — dati per /u/[alias] (solo membri, niente PII)
- `admin_remove_photo(uuid)` — staff rimuove una foto inappropriata
- `members_wall()` v2 — ora include photo_blur_path/photo_updated_at

---

## Come aggiornare il sito (deploy)

```bash
cd ~/Desktop/ClaudeLukkins/1percent
# ... modifica i file ...
git add -A
git commit -m "descrizione modifica"
git push
```
Vercel rideploya automaticamente in ~2 minuti.

---

## Come avviarlo in locale

```bash
cd ~/Desktop/ClaudeLukkins/1percent
npm run dev
# Apri http://localhost:3000
```

---

## Fase 2 — da costruire (quando sei pronto)

- Galleria foto/video della serata sul profilo
- Gamification: punti, badge, leaderboard
- Premi reali per i top (saltafila, drink, guest list)
- "Muro dei membri" — pagina esplorabile con tutti gli alias
- Badge "Founding Member" per chi si iscrive prima del 1 luglio
- Easter egg nascosti (digiti "1%" sulla tastiera → accesso segreto)

## Fase 3 — futuro (richiede moderazione)

- Messaggi privati tra membri
- Follow / profili pubblici
- Community con verifica età e segnalazioni

---

## Decisioni prese (non rimettere in discussione)

- Avatar: set curato di 12 emoji/simboli, NO upload foto (privacy/minori)
- Admin check-in: un solo account staff, scanner in-browser (no app nativa)
- Titolare dati GDPR: Papi on the Beach / QFB SRL
- Sessione: anonima Supabase con opzione email per persistenza cross-device
- Nessun messaggio privato in Fase 1 (sicurezza minori)

---

## Fase A social "I Volti" (6 luglio 2026) — SUPERA due decisioni Fase 1

Progetto completo in `~/Desktop/ClaudeLukkins/PROPOSTE/proposta_social_1percent.md`.
Foto profilo OPZIONALE e sfocata (consenso esplicito + autodichiarazione 16+ al caricamento).
La foto nitida non lascia mai il server verso terzi: bucket privato + URL firmati (solo proprietario; in Fase B i "Legami" da poke reciproco).
⚠️ Dopo il deploy serve incollare `supabase/volti.sql` nel SQL Editor (colonne profiles: photo_blur_path, photo_updated_at, photo_consent_at, bio). Finché non è fatto: /profilo rimbalza a /unisciti (colonne mancanti), /u/[alias] dà "Nessuno qui", il muro resta a emoji.
Prossime fasi: B = Legami (reveal foto con poke reciproco), C = messaggi richiesta+accetta.
