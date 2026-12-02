"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import { accentoSerata, dataLunga, giornoEData, ora } from "@/lib/eventi";
import { delegaPerLocale, forseUnder16 } from "@/lib/event";
import { MandaBiglietto } from "@/components/MandaBiglietto";
import { messaggioBiglietto } from "@/lib/biglietto-cliente";

/**
 * I TAVOLI CON I BIGLIETTI (`supabase/70_tavoli.sql`, 2 dic 2026).
 *
 * Luka: *"solo io o i miei collaboratori possono aprire e segnare un tavolo
 * dal pannello: nome, numero, persone e soldi... una volta fatto lo assegno
 * a un PR, che aggiunge i nomi e invia le prevendite speciali tavolo"*.
 *
 * Stesso componente in tre posti, cambia quello che si può fare:
 *   · `/admin/pr` (Luka) e `/manager` (account manager): aprono, cambiano,
 *     assegnano al PR, mettono e tolgono nomi, vedono i soldi;
 *   · `/pr/<serata>` (il PR del tavolo): solo i suoi tavoli, mette i nomi,
 *     manda i biglietti e sceglie chi paga per tutti. Dei soldi vede solo
 *     cosa si paga in cassa. A tavolo pieno chiede a Luka o a un manager.
 *
 * Chi può cosa lo decide il database (`tavoli_info` dice se chi guarda è
 * gestore): qui si nascondono solo i tasti.
 */

type Info = {
  nome: string;
  starts_at: string;
  locale: string | null;
  delega_url: string | null;
  gestore: boolean;
  admin: boolean;
};

type Tavolo = {
  id: string;
  numero: string;
  nome: string;
  posti: number;
  nomi: number;
  entrati: number;
  totale: number | null;
  gia_incassato: number | null;
  /** Script 71: soldi del tavolo presi dai PR. Undefined = 71 non incollato. */
  preso_pr?: number | null;
  soldi_pr?: SoldiPr[] | null;
  in_cassa: "ognuno" | "uno";
  quota: number;
  pagante_nome: string | null;
  pagante_entrato: boolean | null;
  incassato_cassa: number | null;
  atteso_cassa: number | null;
  scoperto: number | null;
  pr_id: string | null;
  pr_alias: string | null;
  pr_nome: string | null;
  note: string | null;
  creato_da: string | null;
  created_at: string;
  cambiato_da: string | null;
  cambiato_at: string | null;
};

type Nome = {
  id: string;
  nome: string;
  cognome: string;
  anno_nascita: number;
  telefono: string | null;
  token: string;
  stato: "attiva" | "usata" | "in_attesa" | "annullata";
  tier_label: string;
  quota: number;
  pagante: boolean;
  minorenne: boolean;
  under16: boolean;
  created_at: string;
  usata_at: string | null;
};

type SoldiPr = { pr_id: string; alias: string; preso: number; in_mano: number };

type SceltaPr = { pr_id: string; alias: string; nome: string | null; agganciato?: boolean };

type Storia = { quando: string; chi: string | null; cosa: string; dati: Record<string, unknown> | null };

type Modulo = {
  id: string | null;
  numero: string;
  nome: string;
  posti: string;
  totale: string;
  gia: string;
  in_cassa: "ognuno" | "uno";
  pr: string;
  note: string;
};

const MODULO_VUOTO: Modulo = {
  id: null,
  numero: "",
  nome: "",
  posti: "",
  totale: "",
  gia: "",
  in_cassa: "ognuno",
  pr: "",
  note: "",
};

const ANNO = new Date().getFullYear();
const euro = (n: number | null | undefined) => `${Number(n ?? 0).toFixed(0)} €`;

const CAMPO =
  "w-full border-b border-white/20 bg-transparent pb-2 text-sm text-white placeholder-brand-gray/50 outline-none transition-colors focus:border-brand-red";
const ETICHETTA = "font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray";
const TASTO =
  "border border-white/20 px-3 py-2.5 font-tech text-[10px] uppercase tracking-[0.15em] text-white transition-colors hover:border-brand-red disabled:opacity-40";

const ESITI: Record<string, string> = {
  dati_mancanti: "Manca qualcosa: numero e nome del tavolo, oppure nome e cognome della persona.",
  numero_lungo: "Il numero del tavolo è troppo lungo (al massimo 10 caratteri).",
  posti_sbagliati: "Le persone vanno da 1 a 200.",
  soldi_sbagliati: "Controlla i soldi: non possono essere negativi.",
  pr_sconosciuto: "Quel PR non risulta più nello staff.",
  serata_sconosciuta: "Serata non trovata.",
  numero_preso: "C'è già un tavolo con questo numero in questa serata.",
  posti_pochi: "Al tavolo ci sono già più nomi di così: togline prima qualcuno.",
  annullato: "Questo tavolo è stato annullato.",
  sconosciuto: "Tavolo non trovato.",
  pieno: "Il tavolo è pieno.",
  gia_presente: "C'è già un biglietto con questo nome e cognome in questa serata.",
  anno_sbagliato: "Controlla l'anno di nascita.",
  non_paga_uno: "Questo tavolo non ha uno che paga per tutti.",
  non_valido: "Questa persona è già entrata o è stata tolta.",
  gia_pagato: "Chi pagava è già entrato e ha pagato: non si cambia più.",
  gia_entrato: "È già entrato: non si toglie.",
  gia_entrati: "Qualcuno è già entrato: il tavolo non si annulla più.",
  non_trovato: "Non trovato.",
  sotto_consegnato: "Non puoi scendere sotto quello che hai già consegnato.",
  troppo: "È più di quello che ha in mano.",
  da_te: "I soldi che hai preso tu li porti tu a Luka: li segna lui.",
  soldi_pr: "Un PR ha ancora in mano soldi di questo tavolo: prima segnali ricevuti (o il PR li corregge).",
};

function spiega(esito: string): string {
  return ESITI[esito] ?? esito;
}

/** Cosa succede ai soldi con questi numeri: la riga sotto il modulo. */
function anteprimaSoldi(m: Modulo): string {
  const posti = Number(m.posti) || 0;
  const resto = Math.max(Math.ceil((Number(m.totale) || 0) - (Number(m.gia) || 0)), 0);
  if (!m.totale || resto === 0) return "Niente da pagare in cassa: entrano e basta.";
  if (m.in_cassa === "uno")
    return `In cassa uno paga ${resto} € per tutti (lo scegli tu o il PR; se no il primo messo in lista).`;
  if (!posti) return `In cassa restano ${resto} €, divisi per le persone.`;
  return `In cassa ognuno paga ${Math.ceil(resto / posti)} € (${resto} € diviso ${posti}, arrotondato all'euro in su).`;
}

/** Una riga del registro del tavolo, detta a parole. */
function rigaStoria(s: Storia): string {
  const d = (s.dati ?? {}) as Record<string, unknown>;
  if (s.cosa === "apre")
    return `aperto · ${d.posti} persone · ${euro(Number(d.totale))}, già presi ${euro(Number(d.gia_incassato))}`;
  if (s.cosa === "nome") return `+ ${d.nome} ${d.cognome}`;
  if (s.cosa === "toglie") return `− tolto ${d.nome} ${d.cognome}`;
  if (s.cosa === "pagante") return "cambiato chi paga per tutti";
  if (s.cosa === "pagamento")
    return `il pr: ha preso ${euro(Number(d.preso))} (prima ${euro(Number(d.preso_prima))}) · in cassa ${
      d.in_cassa === "uno" ? "paga tutto uno" : "ognuno la sua parte"
    }`;
  if (s.cosa === "ricevuti")
    return `ricevuti ${euro(Number(d.importo))} dal pr${d.manager ? " (da un manager)" : ""}`;
  if (s.cosa === "annulla") return `tavolo annullato${d.motivo ? `: ${d.motivo}` : ""}`;
  if (s.cosa === "cambia") {
    const prima = (d.prima ?? {}) as Record<string, unknown>;
    const dopo = (d.dopo ?? {}) as Record<string, unknown>;
    const nomi: Record<string, string> = {
      numero: "numero",
      nome: "nome",
      posti: "persone",
      totale: "soldi",
      gia_incassato: "già presi",
      in_cassa: "in cassa",
      pr: "pr",
      note: "note",
    };
    const cambi = Object.keys(nomi)
      .filter((k) => String(prima[k] ?? "") !== String(dopo[k] ?? ""))
      .map((k) =>
        k === "pr" ? "pr cambiato" : `${nomi[k]} ${String(prima[k] ?? "—")} → ${String(dopo[k] ?? "—")}`,
      );
    return cambi.length ? `cambiato: ${cambi.join(" · ")}` : "salvato senza cambi";
  }
  return s.cosa;
}

export function Tavoli({
  evento,
  soloMiei = false,
  apriSubito = false,
  onCambio,
}: {
  evento: string;
  /** Dal tasto grande "Apri un tavolo" del pannello: parte col modulo aperto. */
  apriSubito?: boolean;
  /** Pagina del PR: se non ha tavoli non mostra niente. */
  soloMiei?: boolean;
  /** Dopo un cambio: il pannello rilegge i suoi numeri. */
  onCambio?: () => void;
}) {
  const supabase = createClient();

  const [info, setInfo] = useState<Info | null>(null);
  const [tavoli, setTavoli] = useState<Tavolo[]>([]);
  const [manca, setManca] = useState(false);
  const [caricando, setCaricando] = useState(true);
  const [errore, setErrore] = useState<string | null>(null);
  const [prLista, setPrLista] = useState<SceltaPr[]>([]);

  const [modulo, setModulo] = useState<Modulo | null>(apriSubito ? { ...MODULO_VUOTO } : null);
  const [salvando, setSalvando] = useState(false);
  const [esitoModulo, setEsitoModulo] = useState<string | null>(null);

  const [aperto, setAperto] = useState<string | null>(null);
  const [nomi, setNomi] = useState<Record<string, Nome[]>>({});
  const [storia, setStoria] = useState<Record<string, Storia[] | undefined>>({});

  const leggi = useCallback(async () => {
    const { data: inf, error: errInf } = await supabase.rpc("tavoli_info", { p_event: evento });
    setErrore(null);
    if (errInf) {
      if (errInf.code === "PGRST202") setManca(true);
      else if (!errInf.message?.includes("Non autorizzato")) setErrore(errInf.message);
      setCaricando(false);
      return;
    }
    setManca(false);
    const i = (inf?.[0] as Info) ?? null;
    setInfo(i);

    const { data, error } = await supabase.rpc("tavoli_lista", { p_event: evento });
    if (error) {
      setErrore(error.message);
      setCaricando(false);
      return;
    }
    let lista = (data ?? []) as Tavolo[];
    // Nella pagina del PR solo i tavoli assegnati a lui: un manager, che
    // dal database li riceve tutti, qui vede solo i suoi come gli altri.
    if (soloMiei) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      lista = lista.filter((t) => t.pr_id === session?.user.id);
    }
    setTavoli(lista);

    // A chi si può assegnare un tavolo: la crew, quelli della serata in cima.
    if (i?.gestore) {
      const { data: prs } = await supabase.rpc(i.admin ? "admin_pr_lista" : "am_pr_lista", {
        p_event: evento,
      });
      const lista = ((prs ?? []) as SceltaPr[])
        .map((p) => ({ pr_id: p.pr_id, alias: p.alias, nome: p.nome, agganciato: p.agganciato }))
        .sort(
          (a, b) =>
            Number(b.agganciato !== false) - Number(a.agganciato !== false) ||
            a.alias.localeCompare(b.alias),
        );
      setPrLista(lista);
    }
    setCaricando(false);
    // supabase è stabile per la vita del componente
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evento, soloMiei]);

  const leggiNomi = useCallback(
    async (tavolo: string) => {
      const { data, error } = await supabase.rpc("tavolo_nomi", { p_tavolo: tavolo });
      if (!error) setNomi((n) => ({ ...n, [tavolo]: (data ?? []) as Nome[] }));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Cambiando serata il componente rinasce (chi lo usa gli dà `key={evento}`):
  // qui si legge e basta.
  useEffect(() => {
    const t = setTimeout(() => void leggi(), 0);
    return () => clearTimeout(t);
  }, [leggi]);

  async function dopoCambio(tavolo?: string) {
    await leggi();
    if (tavolo) await leggiNomi(tavolo);
    onCambio?.();
  }

  // ---------------------------------------------------------------
  // Aprire / cambiare un tavolo
  // ---------------------------------------------------------------
  function nuovo() {
    setEsitoModulo(null);
    setModulo({ ...MODULO_VUOTO });
  }

  function modifica(t: Tavolo) {
    setEsitoModulo(null);
    setModulo({
      id: t.id,
      numero: t.numero,
      nome: t.nome,
      posti: String(t.posti),
      totale: String(Number(t.totale ?? 0)),
      gia: String(Number(t.gia_incassato ?? 0)),
      in_cassa: t.in_cassa,
      pr: t.pr_id ?? "",
      note: t.note ?? "",
    });
  }

  async function salva(m: Modulo): Promise<boolean> {
    setSalvando(true);
    setEsitoModulo(null);
    const { data, error } = await supabase.rpc("tavolo_salva", {
      p_event: evento,
      p_id: m.id,
      p_numero: m.numero,
      p_nome: m.nome,
      p_posti: Number(m.posti) || 0,
      p_totale: Number(m.totale) || 0,
      p_gia: Number(m.gia) || 0,
      p_in_cassa: m.in_cassa,
      p_pr: m.pr || null,
      p_note: m.note || null,
    });
    setSalvando(false);
    if (error) {
      setEsitoModulo(error.message);
      return false;
    }
    const r = data?.[0] as { esito: string; id: string } | undefined;
    if (r?.esito !== "ok") {
      setEsitoModulo(spiega(r?.esito ?? "errore"));
      return false;
    }
    setModulo(null);
    await dopoCambio(r.id);
    setAperto(r.id);
    if (!nomi[r.id]) await leggiNomi(r.id);
    return true;
  }

  async function unPostoInPiu(t: Tavolo) {
    const quanto = window.prompt(
      `TAVOLO ${t.numero}: un posto in più (${t.posti} → ${t.posti + 1}).\n\nQuanti € in più per il tavolo? (0 = niente)`,
      t.in_cassa === "ognuno" && t.quota > 0 ? String(t.quota) : "0",
    );
    if (quanto === null) return;
    const piu = Number(quanto.replace(",", "."));
    if (Number.isNaN(piu) || piu < 0) {
      window.alert("Scrivi un numero, 0 se non cambia niente.");
      return;
    }
    const { data, error } = await supabase.rpc("tavolo_salva", {
      p_event: evento,
      p_id: t.id,
      p_numero: t.numero,
      p_nome: t.nome,
      p_posti: t.posti + 1,
      p_totale: Number(t.totale ?? 0) + piu,
      p_gia: Number(t.gia_incassato ?? 0),
      p_in_cassa: t.in_cassa,
      p_pr: t.pr_id,
      p_note: t.note,
    });
    const esito = error ? error.message : (data?.[0]?.esito as string);
    if (esito !== "ok") window.alert(spiega(esito));
    await dopoCambio(t.id);
  }

  async function annullaTavolo(t: Tavolo) {
    const motivo = window.prompt(
      `Annullare il TAVOLO ${t.numero} (${t.nome})?\nTutti i suoi biglietti smettono di valere.\n\nPerché? (facoltativo)`,
      "",
    );
    if (motivo === null) return;
    const { data, error } = await supabase.rpc("tavolo_annulla", {
      p_tavolo: t.id,
      p_motivo: motivo || null,
    });
    const esito = error ? error.message : (data as string);
    if (esito !== "ok") window.alert(spiega(esito));
    setAperto(null);
    await dopoCambio();
  }

  async function apriStoria(t: Tavolo) {
    if (storia[t.id]) {
      setStoria((s) => ({ ...s, [t.id]: undefined }));
      return;
    }
    const { data } = await supabase.rpc("tavolo_storia", { p_tavolo: t.id });
    setStoria((s) => ({ ...s, [t.id]: (data ?? []) as Storia[] }));
  }

  // ---------------------------------------------------------------
  // Quello che si vede
  // ---------------------------------------------------------------
  if (caricando) {
    return soloMiei ? null : <p className="text-[12px] text-brand-gray">Carico i tavoli…</p>;
  }

  if (manca) {
    return soloMiei ? null : (
      <div className="border border-amber-400/40 px-4 py-3 text-[12px] leading-relaxed text-white/80">
        I tavoli non sono ancora attivi: va incollato <strong>supabase/70_tavoli.sql</strong> nel SQL
        Editor di Supabase.
      </div>
    );
  }

  if (!info) return null;
  if (soloMiei && tavoli.length === 0) return null;

  const gestore = info.gestore && !soloMiei;
  const quando = `${dataLunga(info.starts_at)} ore ${ora(info.starts_at)}`;
  const delegaUrl = info.delega_url || delegaPerLocale(info.locale);

  const totali = tavoli.reduce(
    (s, t) => ({
      soldi: s.soldi + Number(t.totale ?? 0),
      presi: s.presi + Number(t.gia_incassato ?? 0) + Number(t.preso_pr ?? 0),
      inManoPr: s.inManoPr + (t.soldi_pr ?? []).reduce((x, p) => x + Number(p.in_mano), 0),
      cassa: s.cassa + Number(t.incassato_cassa ?? 0),
      attesi: s.attesi + Number(t.atteso_cassa ?? 0),
      scoperti: s.scoperti + Number(t.scoperto ?? 0),
      persone: s.persone + t.nomi,
      posti: s.posti + t.posti,
      entrati: s.entrati + t.entrati,
    }),
    { soldi: 0, presi: 0, inManoPr: 0, cassa: 0, attesi: 0, scoperti: 0, persone: 0, posti: 0, entrati: 0 },
  );

  return (
    <div id="tavoli" className={soloMiei ? "mt-8 scroll-mt-4" : ""}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className={ETICHETTA}>{soloMiei ? "i tuoi tavoli · nomi e biglietti" : "tavoli della serata"}</p>
          <p className="mt-1 font-display text-2xl uppercase leading-none text-white">
            {tavoli.length} {tavoli.length === 1 ? "tavolo" : "tavoli"}
            <span className="text-brand-gray">
              {" "}
              · {totali.persone}/{totali.posti} persone
            </span>
          </p>
        </div>
        <button type="button" onClick={() => void dopoCambio(aperto ?? undefined)} className={TASTO}>
          aggiorna
        </button>
      </div>

      {errore && <p className="mt-3 text-[12px] text-brand-red">{errore}</p>}

      {gestore && tavoli.length > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Numero n={euro(totali.soldi)} e="valore dei tavoli" />
          <Numero n={euro(totali.presi)} e="già presi prima" />
          <Numero n={euro(totali.cassa)} e="presi in cassa" colore="text-emerald-400" />
          <Numero
            n={euro(totali.attesi)}
            e={`da prendere in cassa · ${totali.entrati} entrati`}
            colore={totali.attesi > 0 ? "text-sky-300" : undefined}
          />
          {totali.inManoPr > 0 && (
            <p className="col-span-2 text-[12px] leading-relaxed text-brand-red sm:col-span-4">
              {euro(totali.inManoPr)} dei tavoli sono ancora in mano ai PR: aprite il tavolo e segnateli
              «ricevuti» quando ve li danno.
            </p>
          )}
          {totali.scoperti > 0 && (
            <p className="col-span-2 text-[12px] leading-relaxed text-amber-300 sm:col-span-4">
              {euro(totali.scoperti)} non coperti da nessun biglietto (posti ancora senza nome, o tavoli
              cambiati dopo che chi pagava è entrato).
            </p>
          )}
        </div>
      )}

      {gestore && !modulo && (
        <button type="button" onClick={nuovo} className="btn btn-primary mt-5 w-full">
          + apri un tavolo
        </button>
      )}

      {gestore && modulo && (
        <ModuloTavolo
          m={modulo}
          setM={setModulo}
          prLista={prLista}
          salvando={salvando}
          esito={esitoModulo}
          onSalva={() => void salva(modulo)}
          onChiudi={() => setModulo(null)}
        />
      )}

      <div className="mt-5 flex flex-col gap-3">
        {tavoli.map((t) => (
          <SchedaTavolo
            key={t.id}
            t={t}
            gestore={gestore}
            admin={info.admin && !soloMiei}
            aperto={aperto === t.id}
            nomi={nomi[t.id]}
            storia={storia[t.id]}
            evento={info.nome}
            quando={quando}
            startsAt={info.starts_at}
            delegaUrl={delegaUrl}
            onApri={async () => {
              if (aperto === t.id) {
                setAperto(null);
                return;
              }
              setAperto(t.id);
              await leggiNomi(t.id);
            }}
            onModifica={() => {
              modifica(t);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            onPiuUno={() => void unPostoInPiu(t)}
            onAnnulla={() => void annullaTavolo(t)}
            onStoria={() => void apriStoria(t)}
            onCambio={() => dopoCambio(t.id)}
          />
        ))}

        {tavoli.length === 0 && (
          <p className="border border-white/10 px-4 py-6 text-center text-[12px] text-brand-gray">
            Ancora nessun tavolo su questa serata.
          </p>
        )}
      </div>
    </div>
  );
}

function Numero({ n, e, colore }: { n: string; e: string; colore?: string }) {
  return (
    <div className="border border-white/10 px-3 py-3">
      <p className={`font-display text-2xl leading-none ${colore ?? "text-white"}`}>{n}</p>
      <p className="mt-1.5 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">{e}</p>
    </div>
  );
}

// -----------------------------------------------------------------
// Il modulo per aprire o cambiare un tavolo (Luka e i manager)
// -----------------------------------------------------------------
function ModuloTavolo({
  m,
  setM,
  prLista,
  salvando,
  esito,
  onSalva,
  onChiudi,
}: {
  m: Modulo;
  setM: (m: Modulo) => void;
  prLista: SceltaPr[];
  salvando: boolean;
  esito: string | null;
  onSalva: () => void;
  onChiudi: () => void;
}) {
  const cambia = (k: keyof Modulo, v: string) => setM({ ...m, [k]: v });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSalva();
      }}
      className="mt-5 border border-brand-red/40 bg-brand-red/5 px-4 py-4"
    >
      <p className={ETICHETTA}>{m.id ? `cambia il tavolo ${m.numero}` : "apri un tavolo"}</p>

      <div className="mt-4 flex gap-4">
        <label className="w-1/3">
          <span className={ETICHETTA}>numero</span>
          <input
            value={m.numero}
            onChange={(e) => cambia("numero", e.target.value)}
            placeholder="7"
            maxLength={10}
            required
            className={`${CAMPO} mt-1`}
          />
        </label>
        <label className="w-2/3">
          <span className={ETICHETTA}>a nome di</span>
          <input
            value={m.nome}
            onChange={(e) => cambia("nome", e.target.value)}
            placeholder="Giulia · compleanno"
            required
            className={`${CAMPO} mt-1`}
          />
        </label>
      </div>

      <div className="mt-4 flex gap-4">
        <label className="w-1/3">
          <span className={ETICHETTA}>persone</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={200}
            value={m.posti}
            onChange={(e) => cambia("posti", e.target.value)}
            placeholder="10"
            required
            className={`${CAMPO} mt-1`}
          />
        </label>
        <label className="w-1/3">
          <span className={ETICHETTA}>soldi €</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            value={m.totale}
            onChange={(e) => cambia("totale", e.target.value)}
            placeholder="300"
            className={`${CAMPO} mt-1`}
          />
        </label>
        <label className="w-1/3">
          <span className={ETICHETTA}>già presi €</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            value={m.gia}
            onChange={(e) => cambia("gia", e.target.value)}
            placeholder="0"
            className={`${CAMPO} mt-1`}
          />
        </label>
      </div>
      <p className="mt-1.5 text-[11px] text-brand-gray">
        «Già presi» = caparra o tutto, presi da te o da un manager. Quelli presi dal PR li segna lui.
      </p>

      <p className={`${ETICHETTA} mt-5`}>il resto si paga in cassa</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {(
          [
            ["ognuno", "ognuno la sua parte"],
            ["uno", "paga tutto uno"],
          ] as const
        ).map(([k, t]) => (
          <button
            key={k}
            type="button"
            onClick={() => setM({ ...m, in_cassa: k })}
            className={`border px-3 py-3 font-tech text-[10px] uppercase tracking-[0.15em] transition-colors ${
              m.in_cassa === k
                ? "border-brand-red bg-brand-red/15 text-white"
                : "border-white/15 text-brand-gray hover:text-white"
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-white/80">{anteprimaSoldi(m)}</p>

      <label className="mt-5 block">
        <span className={ETICHETTA}>pr che mette i nomi</span>
        <select
          value={m.pr}
          onChange={(e) => cambia("pr", e.target.value)}
          className="mt-1 w-full border-b border-white/20 bg-black pb-2 text-sm text-white outline-none focus:border-brand-red"
        >
          <option value="">nessuno · i nomi li metti tu</option>
          {prLista.map((p) => (
            <option key={p.pr_id} value={p.pr_id}>
              {p.alias}
              {p.nome ? ` · ${p.nome}` : ""}
              {p.agganciato === false ? " (non su questa serata)" : ""}
            </option>
          ))}
        </select>
      </label>

      <label className="mt-5 block">
        <span className={ETICHETTA}>note (bottiglie, orario…)</span>
        <input
          value={m.note}
          onChange={(e) => cambia("note", e.target.value)}
          placeholder="2 grey goose"
          className={`${CAMPO} mt-1`}
        />
      </label>

      {esito && <p className="mt-4 text-[12px] text-brand-red">{esito}</p>}

      <div className="mt-5 flex gap-2">
        <button type="submit" disabled={salvando} className="btn btn-primary flex-1">
          {salvando ? "salvo…" : m.id ? "salva il tavolo" : "apri il tavolo"}
        </button>
        <button type="button" onClick={onChiudi} className={TASTO}>
          lascia stare
        </button>
      </div>
    </form>
  );
}

// -----------------------------------------------------------------
// Un tavolo: i numeri, i nomi, i biglietti
// -----------------------------------------------------------------
function SchedaTavolo({
  t,
  gestore,
  admin,
  aperto,
  nomi,
  storia,
  evento,
  quando,
  startsAt,
  delegaUrl,
  onApri,
  onModifica,
  onPiuUno,
  onAnnulla,
  onStoria,
  onCambio,
}: {
  t: Tavolo;
  gestore: boolean;
  admin: boolean;
  aperto: boolean;
  nomi: Nome[] | undefined;
  storia: Storia[] | undefined;
  evento: string;
  quando: string;
  startsAt: string;
  delegaUrl: string;
  onApri: () => void;
  onModifica: () => void;
  onPiuUno: () => void;
  onAnnulla: () => void;
  onStoria: () => void;
  onCambio: () => Promise<void>;
}) {
  const supabase = createClient();
  const pieno = t.nomi >= t.posti;

  // Il modulo per un nome nuovo
  const [nome, setNome] = useState("");
  const [cognome, setCognome] = useState("");
  const [anno, setAnno] = useState("");
  const [telefono, setTelefono] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [esito, setEsito] = useState<string | null>(null);
  const [omonimo, setOmonimo] = useState(false);
  const [appenaFatto, setAppenaFatto] = useState<string | null>(null);

  // Script 71: il PR segna quanto ha preso lui e come si paga il resto.
  const mioPreso = Number(t.soldi_pr?.find((p) => p.pr_id === t.pr_id)?.preso ?? 0);
  const mioInMano = Number(t.soldi_pr?.find((p) => p.pr_id === t.pr_id)?.in_mano ?? 0);
  const [preso, setPreso] = useState(mioPreso ? String(mioPreso) : "");
  const [modo, setModo] = useState<"ognuno" | "uno">(t.in_cassa);
  const [salvandoPag, setSalvandoPag] = useState(false);
  const [esitoPag, setEsitoPag] = useState<string | null>(null);

  async function salvaPagamento() {
    setSalvandoPag(true);
    setEsitoPag(null);
    const { data, error } = await supabase.rpc("pr_tavolo_pagamento", {
      p_tavolo: t.id,
      p_in_cassa: modo,
      p_preso: Number(preso.replace(",", ".")) || 0,
    });
    setSalvandoPag(false);
    const esito = error ? error.message : (data as string);
    if (esito !== "ok") {
      setEsitoPag(spiega(esito));
      return;
    }
    setEsitoPag("salvato ✓ · i biglietti si sono aggiornati da soli");
    await onCambio();
  }

  async function ricevuti(p: SoldiPr) {
    const quanto = window.prompt(
      `TAVOLO ${t.numero}: quanti € ti ha dato ${p.alias}? (ne ha in mano ${Number(p.in_mano).toFixed(0)})`,
      String(Number(p.in_mano)),
    );
    if (quanto === null) return;
    const { data, error } = await supabase.rpc("tavolo_soldi_ricevuti", {
      p_tavolo: t.id,
      p_pr: p.pr_id,
      p_importo: Number(quanto.replace(",", ".")) || 0,
    });
    const esito = error ? error.message : (data as string);
    if (esito !== "ok") window.alert(spiega(esito));
    await onCambio();
  }

  // Cosa resterebbe da pagare in cassa con quello che sta scrivendo il PR
  const restoPrevisto = Math.max(
    Math.ceil(Number(t.totale ?? 0) - Number(t.gia_incassato ?? 0) - (Number(preso.replace(",", ".")) || 0)),
    0,
  );

  const delega = (n: { anno_nascita: number; under16?: boolean }) => ({
    serve: forseUnder16(n.anno_nascita, startsAt) || Boolean(n.under16),
    url: delegaUrl,
  });

  async function aggiungi(e: React.FormEvent, forza = false) {
    e.preventDefault();
    setSalvando(true);
    setEsito(null);
    const { data, error } = await supabase.rpc("tavolo_aggiungi", {
      p_tavolo: t.id,
      p_nome: nome,
      p_cognome: cognome,
      p_anno: Number(anno) || 0,
      p_telefono: telefono || null,
      p_forza: forza,
    });
    setSalvando(false);
    if (error) {
      setEsito(error.message);
      return;
    }
    const r = data?.[0] as { esito: string; token: string } | undefined;
    if (r?.esito !== "ok") {
      setEsito(spiega(r?.esito ?? "errore"));
      setOmonimo(r?.esito === "gia_presente" && gestore);
      return;
    }
    setOmonimo(false);
    setNome("");
    setCognome("");
    setAnno("");
    setTelefono("");
    setAppenaFatto(r.token);
    await onCambio();
  }

  async function pagaLui(n: Nome) {
    const { data, error } = await supabase.rpc("tavolo_pagante", { p_presale: n.id });
    const esito = error ? error.message : (data as string);
    if (esito !== "ok") window.alert(spiega(esito));
    await onCambio();
  }

  async function togli(n: Nome) {
    if (!window.confirm(`Togliere ${n.nome} ${n.cognome} dal TAVOLO ${t.numero}? Il suo biglietto smette di valere.`))
      return;
    const { data, error } = await supabase.rpc("tavolo_togli", { p_presale: n.id });
    const esito = error ? error.message : (data as string);
    if (esito !== "ok") window.alert(spiega(esito));
    if (appenaFatto === n.token) setAppenaFatto(null);
    await onCambio();
  }

  // Cosa si paga in cassa, detto in una riga
  const rigaCassa =
    t.quota <= 0
      ? t.in_cassa === "uno" && t.pagante_entrato
        ? `pagato in cassa da ${t.pagante_nome ?? "chi pagava"} ✓`
        : "in cassa niente: entrano e basta"
      : t.in_cassa === "uno"
        ? `in cassa paga tutto ${t.pagante_nome ?? "il primo in lista"}: ${euro(t.quota)}`
        : `in cassa ${euro(t.quota)} a testa`;

  const nuovo = nomi?.find((n) => n.token === appenaFatto);

  return (
    <div className={`border ${aperto ? "border-white/30" : "border-white/10"}`}>
      <button type="button" onClick={onApri} className="block w-full px-4 py-3 text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-display text-2xl uppercase leading-none text-white">
              tavolo {t.numero}
              <span className="ml-2 font-sans text-sm normal-case text-white/80">{t.nome}</span>
            </p>
            <p className="mt-1.5 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
              {t.nomi}/{t.posti} nomi · entrati {t.entrati}
              {gestore && ` · ${t.pr_alias ? `pr ${t.pr_alias}` : "nessun pr"}`}
            </p>
          </div>
          <span
            className={`flex-shrink-0 font-tech text-[10px] uppercase tracking-[0.15em] ${
              pieno ? "text-amber-300" : "text-brand-gray"
            }`}
          >
            {pieno ? "pieno" : `${t.posti - t.nomi} liberi`} {aperto ? "▴" : "▾"}
          </span>
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-white/80">
          {t.totale !== null && Number(t.totale) > 0 && (
            <>
              tavolo {euro(t.totale)}
              {Number(t.gia_incassato) > 0 && ` · già presi ${euro(t.gia_incassato)}`}
              {Number(t.preso_pr) > 0 && ` · presi dal pr ${euro(t.preso_pr)}`} ·{" "}
            </>
          )}
          {rigaCassa}
        </p>
        {gestore && (Number(t.incassato_cassa) > 0 || Number(t.atteso_cassa) > 0) && (
          <p className="mt-1 text-[12px] leading-relaxed text-white/70">
            presi in cassa <strong className="text-emerald-400">{euro(t.incassato_cassa)}</strong> · da
            prendere <strong className="text-sky-300">{euro(t.atteso_cassa)}</strong>
          </p>
        )}
        {gestore && Number(t.scoperto) > 0 && (
          <p className="mt-1 text-[12px] leading-relaxed text-amber-300">
            {euro(t.scoperto)} non coperti{" "}
            {t.in_cassa === "uno" && t.pagante_entrato
              ? "(il tavolo è cambiato dopo che chi pagava è entrato: prendili a mano e segnali in «già presi»)"
              : "(posti senza nome)"}
          </p>
        )}
        {t.note && <p className="mt-1 text-[12px] italic text-brand-gray">{t.note}</p>}
      </button>

      {aperto && (
        <div className="border-t border-white/10 px-4 pb-4 pt-3">
          {gestore && (
            <div className="mb-4 flex flex-wrap gap-2">
              <button type="button" onClick={onModifica} className={TASTO}>
                cambia
              </button>
              <button type="button" onClick={onPiuUno} className={TASTO}>
                + 1 posto
              </button>
              <button type="button" onClick={onStoria} className={TASTO}>
                {storia ? "chiudi storia" : "storia"}
              </button>
              {admin && (
                <button
                  type="button"
                  onClick={onAnnulla}
                  className="border border-brand-red/50 px-3 py-2.5 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-red transition-colors hover:bg-brand-red/10"
                >
                  annulla tavolo
                </button>
              )}
            </div>
          )}

          {/* I soldi del tavolo in mano ai PR (script 71): Luka o un manager li ritirano */}
          {gestore &&
            (t.soldi_pr ?? [])
              .filter((p) => Number(p.in_mano) !== 0)
              .map((p) => (
                <div
                  key={p.pr_id}
                  className="mb-4 flex items-center justify-between gap-3 border border-brand-red/40 bg-brand-red/5 px-3 py-3"
                >
                  <p className="text-[12px] leading-relaxed text-white/90">
                    <strong>{p.alias}</strong> ha in mano{" "}
                    <strong className="text-brand-red">{euro(p.in_mano)}</strong> di questo tavolo
                    {Number(p.preso) !== Number(p.in_mano) && (
                      <span className="text-brand-gray"> (presi {euro(p.preso)})</span>
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => void ricevuti(p)}
                    className="flex-shrink-0 border border-emerald-400/50 px-3 py-2 font-tech text-[10px] uppercase tracking-[0.15em] text-emerald-300"
                  >
                    ricevuti
                  </button>
                </div>
              ))}

          {/* Il PR: quanto ha preso lui e come si paga il resto (script 71) */}
          {!gestore && t.soldi_pr !== undefined && (
            <div className="mb-4 border border-violet-400/40 px-3 py-3">
              <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-violet-300">
                come si paga · tavolo {euro(t.totale)}
                {Number(t.gia_incassato) > 0 && ` · già dati a Luka ${euro(t.gia_incassato)}`}
              </p>
              <label className="mt-3 block">
                <span className={ETICHETTA}>soldi che hai già preso tu €</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={preso}
                  onChange={(e) => setPreso(e.target.value)}
                  placeholder="0"
                  className={`${CAMPO} mt-1`}
                />
              </label>
              <p className={`${ETICHETTA} mt-4`}>il resto si paga in cassa</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(
                  [
                    ["ognuno", "ognuno la sua parte"],
                    ["uno", "paga tutto uno"],
                  ] as const
                ).map(([k, testo]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setModo(k)}
                    className={`border px-3 py-3 font-tech text-[10px] uppercase tracking-[0.15em] transition-colors ${
                      modo === k
                        ? "border-violet-400 bg-violet-400/15 text-white"
                        : "border-white/15 text-brand-gray hover:text-white"
                    }`}
                  >
                    {testo}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[12px] leading-relaxed text-white/80">
                {restoPrevisto === 0
                  ? "In cassa niente: entrano e basta."
                  : modo === "uno"
                    ? `In cassa uno paga ${restoPrevisto} € per tutti.`
                    : `In cassa ognuno paga circa ${Math.ceil(restoPrevisto / Math.max(t.posti, 1))} € (${restoPrevisto} € diviso ${t.posti}).`}
              </p>
              {esitoPag && (
                <p
                  className={`mt-2 text-[12px] ${esitoPag.startsWith("salvato") ? "text-emerald-300" : "text-brand-red"}`}
                >
                  {esitoPag}
                </p>
              )}
              <button
                type="button"
                disabled={salvandoPag}
                onClick={() => void salvaPagamento()}
                className="mt-3 w-full border border-violet-400 bg-violet-400/15 px-3 py-3 font-tech text-[11px] uppercase tracking-[0.2em] text-white disabled:opacity-40"
              >
                {salvandoPag ? "salvo…" : "salva come si paga"}
              </button>
              {mioInMano > 0 && (
                <p className="mt-3 text-[12px] leading-relaxed text-white/80">
                  Hai in mano <strong className="text-brand-red">{euro(mioInMano)}</strong> di questo
                  tavolo: li consegni a Luka o a un manager.
                </p>
              )}
            </div>
          )}

          {storia && (
            <div className="mb-4 border border-white/10 px-3 py-2">
              {storia.length === 0 && <p className="text-[12px] text-brand-gray">Niente.</p>}
              {storia.map((s, i) => (
                <p key={i} className="py-1 text-[11px] leading-relaxed text-white/80">
                  <span className="font-tech text-[10px] text-brand-gray">
                    {new Date(s.quando).toLocaleString("it-IT", {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}{" "}
                    · {s.chi ?? "?"}
                  </span>
                  <br />
                  {rigaStoria(s)}
                </p>
              ))}
            </div>
          )}

          {/* Il biglietto appena fatto: va mandato subito */}
          {nuovo && (
            <div className="mb-4 border border-emerald-400/40 bg-emerald-400/5 px-3 py-3">
              <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-emerald-300">
                fatto · mandalo a {nuovo.nome}
              </p>
              {delega(nuovo).serve && (
                <p className="mt-1 text-[11px] text-amber-300">
                  Potrebbe avere meno di 16 anni: nel messaggio c&apos;è già la delega da far firmare.
                </p>
              )}
              <MandaBiglietto
                token={nuovo.token}
                telefono={nuovo.telefono}
                testo={messaggioBiglietto(nuovo, evento, quando, delega(nuovo))}
              />
            </div>
          )}

          {/* Un nome nuovo */}
          {pieno ? (
            <p className="mb-4 border border-amber-400/40 px-3 py-3 text-[12px] leading-relaxed text-white/80">
              Tavolo pieno.{" "}
              {gestore
                ? "Per aggiungere qualcuno premi «+ 1 posto»."
                : "Se si aggiunge qualcuno chiedi a Luka o a un manager di mettere un posto in più."}
            </p>
          ) : (
            <form onSubmit={(e) => void aggiungi(e)} className="mb-4">
              <p className={ETICHETTA}>metti un nome al tavolo</p>
              <div className="mt-3 flex gap-4">
                <input
                  placeholder="nome"
                  value={nome}
                  onChange={(e) => {
                    setNome(e.target.value);
                    setOmonimo(false);
                  }}
                  required
                  className={`${CAMPO} w-1/2`}
                />
                <input
                  placeholder="cognome"
                  value={cognome}
                  onChange={(e) => {
                    setCognome(e.target.value);
                    setOmonimo(false);
                  }}
                  required
                  className={`${CAMPO} w-1/2`}
                />
              </div>
              <div className="mt-4 flex gap-4">
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="anno di nascita"
                  value={anno}
                  onChange={(e) => setAnno(e.target.value)}
                  required
                  min={ANNO - 90}
                  max={ANNO - 12}
                  className={`${CAMPO} w-1/2`}
                />
                <input
                  type="tel"
                  placeholder="telefono"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  className={`${CAMPO} w-1/2`}
                />
              </div>
              {esito && <p className="mt-3 text-[12px] text-brand-red">{esito}</p>}
              {omonimo && (
                <button
                  type="button"
                  onClick={(e) => void aggiungi(e, true)}
                  className="mt-2 border border-amber-400/50 px-3 py-2 font-tech text-[10px] uppercase tracking-[0.15em] text-amber-300"
                >
                  è un&apos;altra persona · fallo lo stesso
                </button>
              )}
              <button type="submit" disabled={salvando} className="btn btn-primary mt-4 w-full">
                {salvando ? "faccio il biglietto…" : `fai il biglietto · tavolo ${t.numero}`}
              </button>
            </form>
          )}

          {/* I nomi già messi */}
          {nomi === undefined && <p className="text-[12px] text-brand-gray">Carico i nomi…</p>}
          {nomi && nomi.length === 0 && (
            <p className="text-[12px] text-brand-gray">Ancora nessun nome a questo tavolo.</p>
          )}
          <div className="flex flex-col gap-2">
            {nomi?.map((n) => (
              <div key={n.id} className="border border-white/10 px-3 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-white">
                      {n.nome} {n.cognome}
                      {n.pagante && t.in_cassa === "uno" && (
                        <span className="ml-2 font-tech text-[9px] uppercase tracking-[0.15em] text-sky-300">
                          paga per tutti
                        </span>
                      )}
                      {n.under16 && (
                        <span className="ml-2 font-tech text-[9px] uppercase tracking-[0.15em] text-amber-300">
                          under 16 · delega
                        </span>
                      )}
                    </p>
                    <p className="mt-1 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                      {n.stato === "usata"
                        ? `entrato ${n.usata_at ? ora(n.usata_at) : ""}${Number(n.quota) > 0 ? ` · ha pagato ${euro(n.quota)}` : ""}`
                        : Number(n.quota) > 0
                          ? `in cassa ${euro(n.quota)}`
                          : "in cassa niente"}
                      {n.telefono ? ` · ${n.telefono}` : ""}
                    </p>
                  </div>
                  {n.stato === "usata" && (
                    <span className="flex-shrink-0 font-tech text-[10px] uppercase tracking-[0.15em] text-emerald-400">
                      dentro ✓
                    </span>
                  )}
                </div>
                {n.stato !== "usata" && (
                  <>
                    <MandaBiglietto
                      token={n.token}
                      telefono={n.telefono}
                      testo={messaggioBiglietto(n, evento, quando, delega(n))}
                    />
                    <div className="mt-2 flex flex-wrap gap-2">
                      {t.in_cassa === "uno" && !n.pagante && !t.pagante_entrato && t.quota > 0 && (
                        <button
                          type="button"
                          onClick={() => void pagaLui(n)}
                          className="border border-sky-400/40 px-3 py-2 font-tech text-[10px] uppercase tracking-[0.15em] text-sky-300"
                        >
                          paga lui per tutti
                        </button>
                      )}
                      {gestore && (
                        <button
                          type="button"
                          onClick={() => void togli(n)}
                          className="border border-brand-red/40 px-3 py-2 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-red"
                        >
                          togli dal tavolo
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
          {!gestore && nomi && nomi.length > 0 && (
            <p className="mt-3 text-[11px] leading-relaxed text-brand-gray">
              Per togliere un nome chiedi a Luka o a un manager.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------
// Su /pr: i tavoli assegnati al PR in tutte le serate in arrivo, così
// li trova anche su una serata dove non ha prevendite.
// -----------------------------------------------------------------
type MioTavolo = {
  tavolo_id: string;
  event_id: string;
  evento: string;
  starts_at: string;
  numero: string;
  nome: string;
  posti: number;
  nomi: number;
};

export function MieiTavoli() {
  const [lista, setLista] = useState<MioTavolo[]>([]);

  useEffect(() => {
    const supabase = createClient();
    // Senza lo script 70 la funzione non c'è: niente riquadro, niente errore.
    supabase.rpc("pr_miei_tavoli").then(({ data, error }) => {
      if (!error) setLista((data ?? []) as MioTavolo[]);
    });
  }, []);

  if (lista.length === 0) return null;

  return (
    <div className="mb-6 border border-violet-400/40 px-4 py-3">
      <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-violet-300">
        i tuoi tavoli · metti i nomi e manda i biglietti
      </p>
      <div className="mt-2 flex flex-col">
        {lista.map((t) => (
          <Link
            key={t.tavolo_id}
            href={`/pr/${t.event_id}#tavoli`}
            className="flex items-center justify-between gap-3 border-t border-white/10 py-2.5 first:border-t-0"
          >
            <span className="min-w-0">
              <span
                className="block font-tech text-[10px] uppercase tracking-[0.2em]"
                style={{ color: accentoSerata(t.event_id) }}
              >
                {giornoEData(t.starts_at)} · {t.evento}
              </span>
              <span className="mt-0.5 block truncate text-sm text-white">
                Tavolo {t.numero} · {t.nome}
              </span>
            </span>
            <span className="flex-shrink-0 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
              {t.nomi}/{t.posti} →
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
