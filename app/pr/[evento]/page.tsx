"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { TornaA } from "@/components/Torna";
import QRCode from "qrcode";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { accentoSerata, dataLunga, giornoEData, ora } from "@/lib/eventi";
import { delegaPerLocale, forseUnder16 } from "@/lib/event";
import { PiuPunti } from "@/components/Stelle";
import { MandaBiglietto } from "@/components/MandaBiglietto";
import { Tavoli } from "@/components/Tavoli";
import { annullaBiglietto } from "@/lib/annulla-biglietto";
import {
  apriChatCliente,
  cercaBiglietti,
  copia,
  linkBiglietto,
  messaggioBiglietto,
  numeroCliente,
} from "@/lib/biglietto-cliente";

type Riepilogo = {
  assegnate: number;
  vendute: number;
  residue: number;
  in_attesa: number;
  attive: number;
  entrate: number;
  dovuto: number;
  consegnato: number;
  da_portare: number;
  vendite_on: boolean;
  /** L'admin vende senza blocchetti e senza scorte: niente lo ferma. */
  senza_limite: boolean;
};

type Fascia = {
  id: string;
  label: string;
  price: number;
  esaurita: boolean;
  countdown_on: boolean;
  /** Quanto è piena la fascia, da mostrare al PR. Niente numeri: solo questa. */
  percentuale: number | null;
  /** Spenta da Luka (script 45): ai PR non arriva, all'admin sì e qui si scarta. */
  nascosta?: boolean;
};

type Biglietto = {
  id: string;
  nome: string;
  cognome: string;
  anno_nascita: number;
  telefono: string | null;
  tier_label: string;
  prezzo: number;
  token: string;
  stato: "in_attesa" | "attiva" | "usata" | "annullata";
  minorenne: boolean;
  under16: boolean;
  created_at: string;
};

type Ingresso = {
  token: string;
  attivo: boolean;
  vendute: number;
  soglia: number;
  mancano: number;
  forzato: boolean;
  usato_at: string | null;
  /** Script 72: sotto la soglia quanto paga in cassa (null = niente prezzi PR, pass spento). */
  euro?: number | null;
};

type EventoPR = {
  event_id: string;
  nome: string;
  locale: string | null;
  starts_at: string;
  residue: number;
  /** Il modulo di delega scelto per questa serata. Se manca lo si indovina dal locale. */
  delega_url?: string | null;
  /** false = non agganciato a questa serata: niente vendite (script 39) */
  puo_vendere?: boolean;
};

const ANNO = new Date().getFullYear();

// pr_vendi e pr_prezzo_conferma rispondono così quando il database non vede
// chi preme il tasto: accesso scaduto o perso, oppure non è più un PR.
function nonAutorizzato(e: { message?: string } | null): boolean {
  return Boolean(e?.message?.includes("Non autorizzato"));
}

// Rinnova l'accesso salvato sul telefono. Vero = c'è di nuovo un accesso valido.
async function rinnovaAccesso(supabase: ReturnType<typeof createClient>): Promise<boolean> {
  try {
    const { data, error } = await supabase.auth.refreshSession();
    return !error && Boolean(data.session);
  } catch {
    return false;
  }
}

export default function PrEventoPage({ params }: { params: Promise<{ evento: string }> }) {
  const { evento } = use(params);
  const router = useRouter();

  const [ev, setEv] = useState<EventoPR | null>(null);
  const [r, setR] = useState<Riepilogo | null>(null);
  const [fasce, setFasce] = useState<Fascia[]>([]);
  const [biglietti, setBiglietti] = useState<Biglietto[]>([]);
  const [loading, setLoading] = useState(true);
  const [errore, setErrore] = useState<string | null>(null);

  // Il modulo di vendita
  const [nome, setNome] = useState("");
  const [cognome, setCognome] = useState("");
  const [anno, setAnno] = useState("");
  const [telefono, setTelefono] = useState("");
  const [fascia, setFascia] = useState<string>("");
  const [salvando, setSalvando] = useState(false);
  const [esito, setEsito] = useState<string | null>(null);
  // Nome già presente: all'admin si offre di insistere, al PR no.
  const [omonimo, setOmonimo] = useState(false);
  // Persona che paga di più (script 63/64/65): il PR incassa il prezzo
  // giusto e conferma. Vale solo per quel nome e quella fascia.
  const [prezzoSpeciale, setPrezzoSpeciale] = useState<{
    prezzo: number;
    testo: string;
    nome: string;
    cognome: string;
    fascia: string;
  } | null>(null);
  const [appenaFatto, setAppenaFatto] = useState<Biglietto | null>(null);
  // Il telefono ha perso l'accesso fra l'apertura della pagina e il tasto
  // (pagina aperta da ore, campo debole mentre il sito rinnova il login):
  // la vendita parte "da sconosciuto" e il database risponde "Non
  // autorizzato". Prima si riprova da soli; se non basta, tasto per rientrare.
  const [fuori, setFuori] = useState(false);
  const [copiato, setCopiato] = useState(false);
  // Con cinquanta nomi in lista, chi ha perso il link si cerca.
  const [cercaNome, setCercaNome] = useState("");
  // Il pass del PR: esiste per serata e si accende con le vendite.
  const [ingresso, setIngresso] = useState<Ingresso | null>(null);
  // Senza campo (in porta capita): niente rimando al login, e il pass
  // dall'ultima copia sul telefono.
  const [senzaRete, setSenzaRete] = useState(false);
  const qrRef = useRef<HTMLCanvasElement>(null);
  // Le vendite che contano per le stelle, prima e dopo l'ultima vendita:
  // la differenza è il "+10 punti" della schermata "fatto".
  const [puntiVendite, setPuntiVendite] = useState<number | null>(null);
  const [puntiPrima, setPuntiPrima] = useState<number | null>(null);

  const carica = useCallback(async () => {
    const supabase = createClient();
    // La sessione salvata sul telefono, non quella chiesta al server:
    // senza campo getUser() torna vuoto e mandava al login un PR che
    // voleva solo mostrare il suo pass in porta.
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      router.replace(`/login?next=/pr/${evento}`);
      return;
    }

    // pr_punti viaggia insieme alle altre: se 38_punti_pr.sql non è
    // ancora incollato torna un errore, non un'eccezione, e il resto va.
    const [evRes, rRes, fRes, bRes, ptRes] = await Promise.all([
      supabase.rpc("pr_eventi"),
      supabase.rpc("pr_riepilogo", { p_event: evento }),
      supabase.rpc("pr_fasce", { p_event: evento }),
      supabase.rpc("pr_miei_biglietti", { p_event: evento }),
      supabase.rpc("pr_punti"),
    ]);
    setPuntiVendite(ptRes.error ? null : (ptRes.data?.[0]?.vendite ?? null));

    const copiaPass = `pr_ingresso_${evento}`;
    // Un errore senza codice è la rete, non il database.
    if (rRes.error && !rRes.error.code) {
      try {
        const c = JSON.parse(localStorage.getItem(copiaPass) ?? "null") as Ingresso | null;
        if (c) setIngresso((prima) => prima ?? c);
      } catch {}
      setSenzaRete(true);
      setLoading(false);
      return;
    }
    setSenzaRete(false);

    if (rRes.error) {
      // Non lo riconosce come PR: quasi sempre è un accesso non ancora
      // ricollegato al profilo. /pr lo ricollega o gli dice come rientrare.
      if (rRes.error.message?.includes("Non autorizzato")) {
        router.replace("/pr");
        return;
      }
      setErrore(rRes.error.message);
      setLoading(false);
      return;
    }

    // Il pass non fa parte del blocco di sopra: se manca lo script
    // non deve portarsi dietro il resto della pagina.
    const { data: ing, error: errIng } = await supabase.rpc("pr_ingresso", { p_event: evento });
    if (!errIng) {
      const pass = (ing?.[0] as Ingresso) ?? null;
      if (pass && !pass.attivo) {
        // Script 72: sotto la soglia il pass vale lo stesso, pagando in cassa.
        const { data: euro, error: errEuro } = await supabase.rpc("pr_ingresso_paga", { p_event: evento });
        pass.euro = !errEuro && euro !== null && euro !== undefined ? Number(euro) : null;
      }
      setIngresso(pass);
      try {
        if (pass) localStorage.setItem(copiaPass, JSON.stringify(pass));
      } catch {}
    }

    const mio = (evRes.data ?? []).find((x: EventoPR) => x.event_id === evento) ?? null;
    setEv(mio);
    setR(rRes.data?.[0] ?? null);
    // Una fascia nascosta non si vende più, nemmeno dalla direzione.
    const vendibili = ((fRes.data ?? []) as Fascia[]).filter((x) => !x.nascosta);
    setFasce(vendibili);
    setBiglietti(bRes.data ?? []);
    // Preselezionata solo se è l'unica: con UOMO e DONNA allo stesso prezzo
    // chi vende di fretta lascerebbe la prima, e non si saprebbe più chi è chi.
    setFascia((f) =>
      vendibili.some((x) => x.id === f) ? f : vendibili.length === 1 ? vendibili[0].id : "",
    );

    // Rientrato dopo "sei uscito dall'account": i dati che aveva scritto
    // tornano nel modulo. Solo qui, a pagina caricata davvero: prima del
    // giro dal login la bozza deve restare dov'è. Vale mezz'ora.
    try {
      const chiave = `pr_bozza_${evento}`;
      const b = JSON.parse(localStorage.getItem(chiave) ?? "null");
      localStorage.removeItem(chiave);
      if (b && Date.now() - b.at < 30 * 60 * 1000) {
        setNome(b.nome ?? "");
        setCognome(b.cognome ?? "");
        setAnno(b.anno ?? "");
        setTelefono(b.telefono ?? "");
        if (vendibili.some((x) => x.id === b.fascia)) setFascia(b.fascia);
      }
    } catch {}

    setLoading(false);
  }, [evento, router]);

  useEffect(() => {
    carica();
  }, [carica]);

  function rientra() {
    try {
      localStorage.setItem(
        `pr_bozza_${evento}`,
        JSON.stringify({ nome, cognome, anno, telefono, fascia, at: Date.now() }),
      );
    } catch {}
    // Ricarica vera: se l'accesso non c'è più, la pagina manda al login
    // e poi riporta qui; se non è più PR, /pr gli dice perché.
    window.location.href = `/pr/${evento}`;
  }

  // Il QR contiene il token nudo, come quello dei biglietti: è quello
  // che lo scanner della porta si aspetta di leggere.
  useEffect(() => {
    if (!ingresso?.token || !qrRef.current) return;
    QRCode.toCanvas(qrRef.current, ingresso.token, {
      width: 200,
      margin: 2,
      color: { dark: "#000000", light: "#ffffff" },
    });
    // Il canvas rinasce a ogni cambio di schermata (dopo una vendita,
    // senza rete): con il solo token il riquadro restava bianco.
  }, [ingresso?.token, loading, senzaRete, appenaFatto]);

  // "Ho incassato 20 € · fai il biglietto": la conferma (script 65), poi la vendita.
  async function confermaEVendi(e: React.FormEvent) {
    e.preventDefault();
    setSalvando(true);
    setFuori(false);
    const supabase = createClient();
    const conferma = () =>
      supabase.rpc("pr_prezzo_conferma", {
        p_event: evento,
        p_nome: nome,
        p_cognome: cognome,
        p_tier: fascia,
      });
    let { data, error } = await conferma();
    if (nonAutorizzato(error) && (await rinnovaAccesso(supabase))) {
      ({ data, error } = await conferma());
    }
    if (nonAutorizzato(error)) {
      setSalvando(false);
      setFuori(true);
      return;
    }
    if (error) {
      setSalvando(false);
      setPrezzoSpeciale(null);
      setEsito(
        (error as { code?: string }).code === "PGRST202"
          ? "Manca ancora un pezzo sul database: avvisa Luka (script 65)."
          : error.message,
      );
      return;
    }
    await vendi(e, false, typeof data === "number" ? data : null);
  }

  async function vendi(e: React.FormEvent, forza = false, prezzoOk: number | null = null) {
    e.preventDefault();
    setSalvando(true);
    setEsito(null);
    setOmonimo(false);
    setPrezzoSpeciale(null);
    setPuntiPrima(puntiVendite);
    setFuori(false);

    const supabase = createClient();
    const chiama = () =>
      supabase.rpc("pr_vendi", {
        p_event: evento,
        p_tier: fascia,
        p_nome: nome,
        p_cognome: cognome,
        p_anno: Number(anno),
        p_telefono: telefono,
        p_forza: forza,
      });
    let { data, error } = await chiama();
    // "Non autorizzato" esce prima di scrivere qualsiasi cosa: riprovare
    // non fa biglietti doppi.
    if (nonAutorizzato(error) && (await rinnovaAccesso(supabase))) {
      ({ data, error } = await chiama());
    }
    setSalvando(false);

    if (nonAutorizzato(error)) {
      setFuori(true);
      return;
    }
    if (error) {
      // Senza numero WhatsApp non si vende (script 41): torna a /pr, che glielo chiede.
      if (error.message?.includes("serve_numero")) {
        router.replace("/pr");
        return;
      }
      // Pagina aperta da prima che Luka spegnesse la fascia (script 45):
      // si rileggono i prezzi, così il bottone vecchio sparisce.
      if (error.message?.includes("fascia_nascosta")) {
        setEsito("Questa fascia non c'è più. Scegli fra quelle qui sopra e rifai il biglietto.");
        await carica();
        return;
      }
      // Persona che paga di più: si era fatta rimborsare (63) o è segnata (64).
      // Il PR incassa il prezzo giusto e conferma col tasto giallo (65).
      const rimborsato = error.message?.match(/rimborsato:(\d+)/);
      const segnata = error.message?.match(/sovrapprezzo:(\d+):(\d+)/);
      if (rimborsato || segnata) {
        const prezzo = Number(segnata ? segnata[2] : rimborsato![1]);
        const chi = `${nome.trim()} ${cognome.trim()}`;
        setPrezzoSpeciale({
          prezzo,
          testo: segnata
            ? `Per ${chi} la prevendita costa ${segnata[1]} € in più: ${prezzo} €.`
            : `${chi} aveva chiesto il rimborso della prevendita: per questa serata adesso costa ${prezzo} €.`,
          nome,
          cognome,
          fascia,
        });
        return;
      }
      setEsito(error.message);
      return;
    }

    const res = data?.[0];
    if (res?.esito === "gia_presente") {
      setEsito(
        `${nome.trim()} ${cognome.trim()} ha già un biglietto per questa serata. ` +
          (r?.senza_limite
            ? "Se è un omonimo davvero diverso, puoi farlo lo stesso."
            : "Se è un'altra persona con lo stesso nome, chiedi a Luka."),
      );
      setOmonimo(true);
      return;
    }
    if (res?.esito !== "ok") {
      setEsito(
        {
          chiuso: "Le prevendite non sono ancora aperte.",
          vendite_ferme: "Le vendite sono state chiuse da Luka.",
          fascia_sconosciuta: "Fascia non valida. Ricarica la pagina.",
          finite: "Hai finito le prevendite che ti sono state date.",
          fascia_esaurita: "Questa fascia è esaurita.",
          dati_mancanti: "Servono nome e cognome.",
          non_agganciato:
            "Questa serata non è tra le tue: vendi solo per quelle a cui ti ha agganciato Luka.",
        }[res?.esito as string] ?? "Non è andata. Riprova.",
      );
      return;
    }

    setAppenaFatto({
      id: "",
      nome: nome.trim(),
      cognome: cognome.trim(),
      anno_nascita: Number(anno),
      telefono: telefono.trim() || null,
      tier_label: fasce.find((f) => f.id === fascia)?.label ?? "",
      // pr_vendi risponde il prezzo della fascia: se il PR ha confermato
      // un prezzo più alto, il biglietto vale quello (script 65).
      prezzo: prezzoOk ?? Number(res.prezzo),
      token: res.token,
      stato: r?.senza_limite ? "attiva" : "in_attesa",
      minorenne: Boolean(res.minorenne),
      under16: Boolean(res.under16),
      created_at: new Date().toISOString(),
    });
    setNome("");
    setCognome("");
    setAnno("");
    setTelefono("");
    // La fascia si sceglie a ogni biglietto, come il nome.
    if (fasce.length > 1) setFascia("");
    setCopiato(false);
    await carica();
  }

  if (loading) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <div className="font-display text-6xl text-brand-red animate-pulse-glow">1%</div>
      </main>
    );
  }

  // Senza campo e niente da mostrare: almeno il pass, se c'è la copia.
  if (senzaRete && !r) {
    const passBuono =
      ingresso && (ingresso.attivo || (ingresso.euro ?? 0) > 0) && !ingresso.usato_at;
    return (
      <main className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <h1 className="mb-3 text-xl font-semibold text-white">Niente connessione</h1>
        <p className="max-w-xs text-sm leading-relaxed text-brand-gray">
          Spostati dove prende e riprova. Le prevendite si fanno solo con la rete.
        </p>
        {passBuono && (
          <div className="mt-8 flex flex-col items-center">
            <p className="mb-3 font-tech text-[10px] uppercase tracking-[0.3em] text-emerald-400">
              il tuo ingresso · ultima copia
            </p>
            <div className="bg-white p-2">
              <canvas ref={qrRef} className="block" />
            </div>
          </div>
        )}
        <button
          onClick={() => {
            setLoading(true);
            carica();
          }}
          className="btn btn-primary mt-8"
        >
          Riprova
        </button>
      </main>
    );
  }

  if (errore || !r) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <p className="max-w-sm text-sm leading-relaxed text-brand-gray">
          {errore ?? "Non riesco a leggere questa serata."}
        </p>
        <TornaA
          a="/pr"
          etichetta="← le tue serate"
          className="mt-8 font-tech text-[10px] uppercase tracking-[0.25em] text-brand-gray hover:text-white"
        />
      </main>
    );
  }

  const quando = ev ? `${dataLunga(ev.starts_at)} ore ${ora(ev.starts_at)}` : "";
  const bigliettiTrovati = cercaBiglietti(biglietti, cercaNome, (b) => `${b.nome} ${b.cognome}`);
  const accento = accentoSerata(evento);

  /**
   * Chi va avvisato della delega, e con quale modulo.
   *
   * Il modulo è quello scelto per la serata nel pannello; finché
   * `31_delega_automatica.sql` non è incollato la serata non ce l'ha e
   * lo si riconosce dal nome del locale, che è sempre uno dei due.
   */
  function delegaPer(b: { anno_nascita?: number; under16?: boolean }) {
    return {
      serve: forseUnder16(b.anno_nascita, ev?.starts_at) || Boolean(b.under16),
      url: ev?.delega_url || delegaPerLocale(ev?.locale),
    };
  }

  // Appena venduto: la cosa da fare adesso è una sola, mandarlo su WhatsApp.
  // Una serata non sua: non agganciato (o sganciato) da Luka. L'admin
  // vende sempre. Se pr_eventi non la restituisce proprio, non è sua.
  const nonMia = !r.senza_limite && (ev === null || ev.puo_vendere === false);

  if (appenaFatto) {
    const num = numeroCliente(appenaFatto.telefono);
    const testo = messaggioBiglietto(appenaFatto, ev?.nome ?? "la serata", quando, delegaPer(appenaFatto));
    return (
      <main className="flex-1 px-5 py-10">
        <div className="mx-auto w-full max-w-sm">
          <p className="font-tech text-[10px] uppercase tracking-[0.35em] text-emerald-400">
            fatto
          </p>
          <p
            className="mt-2 font-tech text-[10px] uppercase tracking-[0.25em]"
            style={{ color: accento }}
          >
            {ev ? `${giornoEData(ev.starts_at)} · ${ev.nome}` : ""}
          </p>
          <h1 className="mt-2 font-display text-3xl uppercase leading-none text-white">
            {appenaFatto.nome} {appenaFatto.cognome}
          </h1>
          <p className="mt-2 text-xs text-brand-gray">
            {appenaFatto.tier_label} · {Number(appenaFatto.prezzo).toFixed(0)} € da incassare
          </p>

          {/* I punti appena presi: le vendite della direzione non ne danno. */}
          {!r.senza_limite && <PiuPunti prima={puntiPrima} dopo={puntiVendite} />}

          {delegaPer(appenaFatto).serve && (
            <div className="mt-4 border border-amber-400/40 bg-amber-400/5 px-4 py-3">
              <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-amber-300">
                nato nel {appenaFatto.anno_nascita} · delega
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-white/70">
                Se non ha ancora compiuto 16 anni gli serve la delega firmata da un
                genitore. <strong className="text-white">Il link è già dentro al messaggio</strong>
                : non devi mandarlo tu.
              </p>
            </div>
          )}

          <button
            onClick={() => apriChatCliente(num, testo)}
            className="mt-6 w-full bg-brand-red py-4 text-sm font-semibold uppercase tracking-widest text-white"
          >
            {num ? "Mandaglielo su WhatsApp" : "Apri WhatsApp"}
          </button>
          {!num && (
            <p className="mt-2 text-center text-[11px] text-brand-gray">
              Non hai messo il numero: scegli tu il contatto dentro WhatsApp.
            </p>
          )}

          <button
            onClick={async () => {
              if (await copia(linkBiglietto(appenaFatto.token))) setCopiato(true);
            }}
            className="mt-3 w-full border border-white/20 py-3 text-[10px] uppercase tracking-[0.25em] text-white transition-colors hover:border-brand-red"
          >
            {copiato ? "link copiato" : "copia solo il link"}
          </button>

          <div className="mt-6 border border-white/10 px-4 py-3">
            {r.senza_limite ? (
              <p className="text-[11px] leading-relaxed text-brand-gray">
                Questo biglietto è <strong className="text-emerald-400">già valido</strong>:
                l&apos;hai fatto tu, i soldi sono in cassa. In porta passa subito.
              </p>
            ) : (
              <p className="text-[11px] leading-relaxed text-brand-gray">
                Il biglietto è <strong className="text-white">in attesa</strong> finché non
                consegni l&apos;incasso a Luka. Prima di allora in porta non passa.
              </p>
            )}
          </div>

          <button
            onClick={() => setAppenaFatto(null)}
            className="mt-6 w-full border border-white/20 py-4 font-tech text-[10px] uppercase tracking-[0.25em] text-white transition-colors hover:border-brand-red"
          >
            un altro nominativo →
          </button>

          <Link
            href={r.senza_limite ? "/admin/pr" : "/pr"}
            className="mt-3 block w-full py-3 text-center font-tech text-[10px] uppercase tracking-[0.25em] text-brand-gray hover:text-white"
          >
            {r.senza_limite ? "← ho finito, torno al pannello" : "← ho finito, torno alle serate"}
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 px-5 py-10">
      <div className="mx-auto w-full max-w-lg">
        <TornaA
          a="/pr"
          etichetta="← le tue serate"
          className="font-tech text-[10px] uppercase tracking-[0.25em] text-brand-gray hover:text-white"
        />

        {/* Con due serate aperte insieme — il sabato notte e la domenica
            pomeriggio — questa fascia resta in alto mentre si scrive, così
            non si sbaglia serata di fretta. */}
        <div
          className="sticky top-0 z-30 -mx-5 mt-4 border-b border-l-4 bg-black/95 px-5 py-3 backdrop-blur"
          style={{ borderLeftColor: accento, borderBottomColor: `${accento}44` }}
        >
          <p
            className="font-tech text-[10px] uppercase tracking-[0.3em]"
            style={{ color: accento }}
          >
            {ev ? giornoEData(ev.starts_at) : "serata"} · stai lavorando qui
          </p>
          <p className="mt-1 font-display text-2xl uppercase leading-none text-white">
            {ev?.nome ?? "Serata"}
          </p>
        </div>

        {ev && <p className="mt-3 text-xs text-brand-gray">{quando}</p>}

        {/* Chi vende come direzione non ha blocchetti da consumare */}
        {r.senza_limite ? (
          <>
            <div className="mt-6 border border-brand-red/40 bg-brand-red/5 px-4 py-3">
              <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-red">
                stai vendendo come direzione
              </p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-white/70">
                Nessun limite: vendi anche a vendite chiuse e a fascia esaurita. Quello che
                fai tu nasce già valido, perché i soldi li hai in mano.
              </p>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="border border-white/10 px-3 py-4">
                <p className="font-display text-3xl leading-none text-white">{r.vendute}</p>
                <p className="mt-1 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                  fatte da te
                </p>
              </div>
              <div className="border border-white/10 px-3 py-4">
                <p className="font-display text-3xl leading-none text-white">
                  {Number(r.dovuto).toFixed(0)}€
                </p>
                <p className="mt-1 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                  incassati
                </p>
              </div>
            </div>
          </>
        ) : (
          <div className="mt-6 grid grid-cols-3 gap-3">
            <div className="border border-white/10 px-3 py-4">
              <p className="font-display text-3xl leading-none text-brand-red">{r.residue}</p>
              <p className="mt-1 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                da vendere
              </p>
            </div>
            <div className="border border-white/10 px-3 py-4">
              <p className="font-display text-3xl leading-none text-white">{r.vendute}</p>
              <p className="mt-1 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                fatte
              </p>
            </div>
            <div className="border border-white/10 px-3 py-4">
              <p className="font-display text-3xl leading-none text-white">
                {Number(r.da_portare).toFixed(0)}€
              </p>
              <p className="mt-1 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                da portare
              </p>
            </div>
          </div>
        )}

        {/* Il tasto che serve davvero, in cima e grosso. Il modulo per
            fare i nominativi sta in fondo alla pagina, sotto conti e
            avvisi: da telefono non lo trovava nessuno — un PR ha
            scritto "non trovo dove vendere le prevendite". */}
        {!nonMia && !(r.residue <= 0 && !r.senza_limite) && r.vendite_on !== false && (
          <a
            href="#nuovo"
            className="mt-6 block bg-brand-red py-4 text-center text-sm font-semibold uppercase tracking-widest text-white"
          >
            + fai un biglietto
          </a>
        )}

        {/* Il secondo tasto, più piccolo e spento: porta alla lista di
            chi hai messo dentro e a quanto vale. Chiesto dai PR — da
            lì si rimanda il link a chi l'ha perso, che era la domanda
            che arrivava ogni sera su WhatsApp. */}
        <a
          href="#tuoi"
          className="mt-2 block border border-white/20 bg-white/[0.03] py-3 text-center font-tech text-[11px] uppercase tracking-[0.2em] text-brand-gray transition-colors hover:border-white/40 hover:text-white"
        >
          i tuoi biglietti · rimanda il link
          {(biglietti.length > 0 || (!r.senza_limite && Number(r.dovuto) > 0)) && (
            <span className="mt-1 block text-[10px] text-brand-gray/70">
              {biglietti.length} {biglietti.length === 1 ? "nome" : "nomi"}
              {!r.senza_limite && Number(r.dovuto) > 0
                ? ` · ${Number(r.dovuto).toFixed(0)}€`
                : ""}
            </span>
          )}
        </a>

        {/* Il conto della serata, scritto grande: è la cosa che un PR
            deve sapere sempre, senza doverla ricavare da tre numeri.
            Sta qui sopra il modulo, così la vede ogni volta che scrive
            un nominativo. */}
        {!r.senza_limite && (
          <div
            className={`mt-4 border px-4 py-5 ${
              Number(r.da_portare) > 0
                ? "border-brand-red/50 bg-brand-red/[0.07]"
                : "border-emerald-400/40 bg-emerald-400/5"
            }`}
          >
            {/* Luka, 4 ott 2026: quanto deve portare va scritto in grande,
                e subito sotto la regola, con le sue parole. */}
            <p className="font-tech text-[10px] uppercase tracking-[0.25em] text-brand-gray">
              i tuoi conti per questa serata
            </p>

            <p className="mt-4 font-tech text-[11px] uppercase tracking-[0.25em] text-white">
              {Number(r.da_portare) > 0 ? "soldi da consegnare" : "soldi da consegnare: niente"}
            </p>
            <p
              className={`mt-1 font-display leading-none ${
                Number(r.da_portare) > 0 ? "text-brand-red" : "text-emerald-400"
              }`}
              style={{ fontSize: "clamp(3.5rem, 18vw, 5.5rem)" }}
            >
              {Number(r.da_portare).toFixed(0)}€
            </p>
            {Number(r.da_portare) <= 0 && Number(r.vendute) > 0 && (
              <p className="mt-1 font-tech text-[11px] uppercase tracking-[0.2em] text-emerald-300">
                sei a posto ✓
              </p>
            )}

            <p className="mt-4 text-[15px] font-semibold leading-snug text-white">
              Le prevendite non sono valide finché non consegni i soldi prima dell&apos;evento,
              quando ti verrà indicato.
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-white/60">
              Chi le ha comprate, in porta, non entra.
            </p>

            <div className="mt-5 flex flex-wrap items-end gap-x-8 gap-y-3 border-t border-white/10 pt-4">
              <div>
                <p className="font-display text-2xl leading-none text-white">{r.vendute}</p>
                <p className="mt-1 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                  prevendite fatte
                </p>
              </div>
              <div>
                <p className="font-display text-2xl leading-none text-white">{r.residue}</p>
                <p className="mt-1 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                  ancora in mano
                </p>
              </div>
              {Number(r.consegnato) > 0 && (
                <div>
                  <p className="font-display text-2xl leading-none text-white">
                    {Number(r.consegnato).toFixed(0)}€
                  </p>
                  <p className="mt-1 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                    già consegnati su {Number(r.dovuto).toFixed(0)}€
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Il suo ingresso alla festa. Sta qui, sotto i conti: è la
            cosa che un PR guarda più spesso dopo quanto deve portare. */}
        {ingresso && !r.senza_limite && (() => {
          // Script 72: sotto la soglia entra pagando (5 € con almeno una vendita, 10 € a zero).
          const paga = !ingresso.attivo && (ingresso.euro ?? 0) > 0 ? (ingresso.euro as number) : null;
          return (
          <div
            className={`mt-4 border px-4 py-5 ${
              ingresso.usato_at
                ? "border-white/15 bg-white/[0.02]"
                : ingresso.attivo
                  ? "border-emerald-400/50 bg-emerald-400/[0.07]"
                  : paga !== null
                    ? "border-sky-400/50 bg-sky-400/[0.07]"
                    : "border-white/15 bg-white/[0.02]"
            }`}
          >
            <p className="font-tech text-[10px] uppercase tracking-[0.25em] text-brand-gray">
              il tuo ingresso
            </p>
            <p
              className={`mt-1 font-display text-2xl uppercase leading-none ${
                ingresso.usato_at
                  ? "text-brand-gray"
                  : ingresso.attivo
                    ? "text-emerald-400"
                    : paga !== null
                      ? "text-sky-300"
                      : "text-white"
              }`}
            >
              {ingresso.usato_at
                ? "Già usato"
                : ingresso.attivo
                  ? "Attivo · entri gratis"
                  : paga !== null
                    ? `Attivo · paghi ${paga} € in cassa`
                    : "Non ancora attivo"}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-5">
              <div
                className={`bg-white p-2 transition-opacity ${
                  (ingresso.attivo || paga !== null) && !ingresso.usato_at ? "" : "opacity-25"
                }`}
              >
                <canvas ref={qrRef} />
              </div>

              <div className="min-w-[12rem] flex-1">
                {ingresso.usato_at ? (
                  <p className="text-[12px] leading-relaxed text-brand-gray">
                    Sei già entrato con questo pass: vale una volta sola.
                  </p>
                ) : ingresso.attivo ? (
                  <>
                    <p className="text-[12px] leading-relaxed text-white">
                      {ingresso.forzato
                        ? "Te l'ha acceso Luka."
                        : `Hai fatto ${ingresso.vendute} prevendite: l'ingresso è tuo.`}
                    </p>
                    <p className="mt-2 text-[11px] leading-relaxed text-brand-gray">
                      Fallo scansionare in porta. Vale una volta sola e solo per questa
                      serata.
                    </p>
                  </>
                ) : paga !== null ? (
                  <>
                    <p className="text-[12px] leading-relaxed text-white">
                      {ingresso.vendute > 0
                        ? `Hai fatto ${ingresso.vendute} ${ingresso.vendute === 1 ? "prevendita" : "prevendite"}: in cassa paghi ${paga} €.`
                        : `Non hai ancora fatto prevendite: in cassa paghi ${paga} €.`}
                    </p>
                    <p className="mt-2 text-[12px] leading-relaxed text-white">
                      Con {ingresso.soglia} entri gratis: te ne{" "}
                      {ingresso.mancano === 1 ? "manca" : "mancano"}{" "}
                      <span className="text-brand-red">{ingresso.mancano}</span>.
                    </p>
                    <p className="mt-2 text-[11px] leading-relaxed text-brand-gray">
                      Il QR è solo tuo: fallo scansionare in porta. Vale una volta sola e solo per
                      questa serata.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-display text-3xl leading-none text-white">
                      {ingresso.vendute}
                      <span className="text-brand-gray">/{ingresso.soglia}</span>
                    </p>
                    <p className="mt-1 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                      prevendite fatte
                    </p>
                    <p className="mt-3 text-[12px] leading-relaxed text-white">
                      Ti {ingresso.mancano === 1 ? "manca" : "mancano"}{" "}
                      <span className="text-brand-red">{ingresso.mancano}</span>{" "}
                      {ingresso.mancano === 1 ? "prevendita" : "prevendite"} e il tuo
                      ingresso si accende da solo.
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>
          );
        })()}

        {/* L'avviso che evita la gente bloccata in porta */}
        {r.in_attesa > 0 && !r.senza_limite && (
          <div className="mt-4 border border-amber-400/40 bg-amber-400/5 px-4 py-4">
            <p className="font-display text-xl uppercase leading-none text-amber-300">
              {r.in_attesa} {r.in_attesa === 1 ? "biglietto" : "biglietti"} in attesa
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-white/70">
              Diventano validi quando porti a Luka {Number(r.da_portare).toFixed(0)} €.
              Finché non lo fai, quelle persone in porta non entrano.
            </p>
          </div>
        )}

        {/* L'avviso delle ultime prevendite: lo accende Luka, fascia per
            fascia. Il PR vede quanto è piena, mai quante ne restano. */}
        {fasce.some((f) => f.countdown_on) && (
          <div className="mt-6 flex flex-col gap-3">
            {fasce
              .filter((f) => f.countdown_on)
              .map((f) => {
                const pct = f.percentuale ?? 0;
                const finita = f.esaurita || pct >= 100;
                return (
                  <div
                    key={f.id}
                    className={`border px-4 py-4 ${
                      finita
                        ? "border-brand-red/50 bg-brand-red/10"
                        : "border-amber-400/50 bg-amber-400/5"
                    }`}
                  >
                    <p
                      className={`font-display text-2xl uppercase leading-none ${
                        finita ? "text-brand-red" : "text-amber-300"
                      }`}
                    >
                      {finita ? `${f.label}: finite` : `${f.label} al ${pct}%`}
                    </p>
                    <div className="mt-3 h-1.5 w-full bg-white/10">
                      <div
                        className={finita ? "h-full bg-brand-red" : "h-full bg-amber-400"}
                        style={{ width: `${Math.min(pct, 100)}%` }}
                      />
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-white/70">
                      {finita
                        ? "Per questa fascia non ci sono più prevendite. Chi vuole entrare paga in cassa."
                        : "Siamo alle ultime. Chi ce l'ha in mano la chiuda adesso."}
                    </p>
                  </div>
                );
              })}
          </div>
        )}

        {/* Nuovo nominativo */}
        <div id="nuovo" className="mt-8 scroll-mt-4 border border-brand-red/40 px-4 py-5">
          <p className="font-tech text-[10px] uppercase tracking-[0.25em] text-brand-gray">
            qui si vende
          </p>
          <p className="mt-1 font-display text-2xl uppercase leading-none text-white">
            Nuovo nominativo
          </p>

          {nonMia ? (
            <p className="mt-3 text-sm leading-relaxed text-white">
              Questa serata non è tra le tue: vendi solo per quelle a cui ti ha agganciato
              Luka. Se pensi che sia un errore, scrivigli.
            </p>
          ) : r.residue <= 0 && !r.senza_limite ? (
            <p className="mt-3 text-sm leading-relaxed text-white">
              {r.assegnate === 0
                ? "Per questa serata non ti hanno ancora dato prevendite: chiedile a Luka e qui sotto comparirà il modulo per fare i nominativi."
                : "Hai usato tutte le prevendite che ti sono state date. Chiedine altre a Luka."}
            </p>
          ) : !r.vendite_on && !r.senza_limite ? (
            <p className="mt-3 text-sm leading-relaxed text-white">
              Le vendite sono chiuse in questo momento.
            </p>
          ) : (
            <form onSubmit={vendi} className="mt-4 flex flex-col gap-4">
              {/* Luka, 4 ott 2026: i soldi prima, perché indietro non si torna. */}
              <p className="border-l-2 border-amber-400/70 bg-amber-400/10 px-3 py-2 text-[12px] leading-snug text-amber-100">
                ⚠️ <strong>Ritira i soldi prima di fare la prevendita.</strong> Non è
                rimborsabile, ma si può cedere a un&apos;altra persona.
              </p>
              <div className="flex gap-3">
                <input
                  placeholder="nome"
                  value={nome}
                  onChange={(e) => {
                    setNome(e.target.value);
                    setOmonimo(false);
                  }}
                  required
                  className="w-1/2 border-b border-white/20 bg-transparent pb-2 text-sm text-white placeholder-brand-gray/50 outline-none transition-colors focus:border-brand-red"
                />
                <input
                  placeholder="cognome"
                  value={cognome}
                  onChange={(e) => {
                    setCognome(e.target.value);
                    setOmonimo(false);
                  }}
                  required
                  className="w-1/2 border-b border-white/20 bg-transparent pb-2 text-sm text-white placeholder-brand-gray/50 outline-none transition-colors focus:border-brand-red"
                />
              </div>

              <div className="flex gap-3">
                <input
                  type="number"
                  placeholder="anno di nascita"
                  value={anno}
                  onChange={(e) => setAnno(e.target.value)}
                  required
                  min={ANNO - 90}
                  max={ANNO - 12}
                  className="w-1/2 border-b border-white/20 bg-transparent pb-2 text-sm text-white placeholder-brand-gray/50 outline-none transition-colors focus:border-brand-red"
                />
                <input
                  type="tel"
                  placeholder="telefono"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  className="w-1/2 border-b border-white/20 bg-transparent pb-2 text-sm text-white placeholder-brand-gray/50 outline-none transition-colors focus:border-brand-red"
                />
              </div>

              {fasce.length === 0 ? (
                r.senza_limite ? (
                  <div className="border border-amber-400/40 bg-amber-400/5 px-4 py-4">
                    <p className="font-display text-lg uppercase leading-none text-amber-300">
                      Mancano i prezzi
                    </p>
                    <p className="mt-2 text-[11px] leading-relaxed text-white/70">
                      Senza almeno una fascia di prezzo non si può fare nessun biglietto:
                      è il prezzo che finisce dentro al biglietto.
                    </p>
                    <Link
                      href="/admin/pr"
                      className="mt-3 inline-block border border-amber-400/60 px-4 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-amber-200"
                    >
                      metti i prezzi →
                    </Link>
                  </div>
                ) : (
                  <p className="text-[11px] leading-relaxed text-brand-gray">
                    Per questa serata non ci sono ancora i prezzi. Avvisa Luka.
                  </p>
                )
              ) : (
                <div className="flex flex-wrap gap-2">
                  {fasce.map((f) => {
                    const bloccata = f.esaurita && !r.senza_limite;
                    const scelta = fascia === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        disabled={bloccata}
                        onClick={() => setFascia(f.id)}
                        className={`border px-4 py-3 text-left transition-colors ${
                          scelta
                            ? "border-brand-red bg-brand-red/10"
                            : "border-white/15 hover:border-white/40"
                        } ${bloccata ? "opacity-30" : ""}`}
                      >
                        <span className="block text-sm text-white">{f.label}</span>
                        <span className="block font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                          {Number(f.price).toFixed(0)} €
                          {f.esaurita ? " · esaurita" : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* L'errore deve saltare agli occhi: prima era una riga
                  rossa piccola sotto il modulo e chi vendeva di fretta
                  non la vedeva, concludendo "non funziona". */}
              {fuori && (
                <div className="border border-brand-red bg-brand-red/10 px-4 py-3">
                  <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-red">
                    sei uscito dall&apos;account
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed text-white">
                    Il biglietto <strong>non</strong> è stato fatto: il telefono ti ha fatto uscire
                    dal sito (succede se la pagina resta aperta a lungo o prende poco).
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed text-white">
                    Premi qui sotto e rientra con la tua mail: nome, cognome, anno e numero restano
                    scritti, poi rifai il biglietto.
                  </p>
                  <button
                    type="button"
                    onClick={rientra}
                    className="mt-3 w-full border border-white bg-white px-4 py-3 font-tech text-xs uppercase tracking-[0.2em] text-black"
                  >
                    Rientra e rifai il biglietto →
                  </button>
                </div>
              )}
              {esito && (
                <div className="border border-brand-red bg-brand-red/10 px-4 py-3">
                  <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-red">
                    non è andata
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed text-white">{esito}</p>
                  <p className="mt-2 text-[11px] leading-relaxed text-brand-gray">
                    Se non si sblocca, manda questa schermata a Luka: c&apos;è scritto il motivo.
                  </p>
                </div>
              )}
              {prezzoSpeciale &&
                prezzoSpeciale.nome === nome &&
                prezzoSpeciale.cognome === cognome &&
                prezzoSpeciale.fascia === fascia && (
                  <div className="border border-amber-400 bg-amber-400/10 px-4 py-3">
                    <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-amber-300">
                      prezzo diverso
                    </p>
                    <p className="mt-1.5 text-sm leading-relaxed text-white">
                      {prezzoSpeciale.testo} Fatti dare{" "}
                      <strong>{prezzoSpeciale.prezzo} €</strong> e poi premi qui sotto.
                    </p>
                    <button
                      type="button"
                      disabled={salvando}
                      onClick={confermaEVendi}
                      className="mt-3 w-full bg-amber-400 py-3 text-sm font-semibold uppercase tracking-widest text-black disabled:opacity-40"
                    >
                      {salvando
                        ? "Salvo…"
                        : `Ho incassato ${prezzoSpeciale.prezzo} € · fai il biglietto`}
                    </button>
                  </div>
                )}
              {omonimo && r.senza_limite && (
                <button
                  type="button"
                  disabled={salvando}
                  onClick={(e) => vendi(e, true)}
                  className="border border-amber-400/60 px-4 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-amber-200 disabled:opacity-40"
                >
                  è un&apos;altra persona · fallo lo stesso
                </button>
              )}

              {fasce.length > 0 && (
                <button
                  type="submit"
                  disabled={salvando || !fascia}
                  className="mt-1 bg-brand-red py-4 text-sm font-semibold uppercase tracking-widest text-white disabled:opacity-40"
                >
                  {salvando
                    ? "Salvo…"
                    : ev
                      ? `Fai il biglietto · ${giornoEData(ev.starts_at)}`
                      : "Fai il biglietto"}
                </button>
              )}
              {fasce.length > 0 && !fascia && (
                <p className="text-[11px] text-amber-300">
                  Scegli una fascia qui sopra: è quella che decide il prezzo.
                </p>
              )}

              {!r.senza_limite && (
                <p className="text-[10px] leading-relaxed text-brand-gray/60">
                  Inserisci il nominativo solo quando hai in mano i soldi: il biglietto non si
                  cancella e la cifra resta a tuo carico.
                </p>
              )}
            </form>
          )}
        </div>

        {/* I tavoli che Luka o un manager gli hanno assegnato (script 70).
            Per la direzione no: i tavoli stanno nel pannello. */}
        {!r.senza_limite && <Tavoli key={evento} evento={evento} soloMiei onCambio={carica} />}

        {/* I suoi clienti */}
        <div id="tuoi" className="mt-8 scroll-mt-4">
          <p className="font-tech text-[10px] uppercase tracking-[0.25em] text-brand-gray">
            chi hai messo in lista · da qui rimandi il link
          </p>
          <p className="mt-1 font-display text-2xl uppercase leading-none text-white">
            {biglietti.length}{" "}
            {biglietti.length === 1 ? "nominativo" : "nominativi"}
            {!r.senza_limite && Number(r.dovuto) > 0 && (
              <span className="text-brand-gray"> · {Number(r.dovuto).toFixed(0)}€</span>
            )}
          </p>

          {biglietti.length > 5 && (
            <input
              value={cercaNome}
              onChange={(e) => setCercaNome(e.target.value)}
              placeholder="cerca per nome o cognome…"
              className="mt-3 w-full border border-white/15 bg-black px-3 py-3 text-sm text-white placeholder-brand-gray/50 outline-none focus:border-brand-red"
            />
          )}

          <div className="mt-3 flex flex-col gap-2">
            {bigliettiTrovati.map((b) => {
              return (
                <div key={b.id} className="border border-white/10 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-white">
                        {b.nome} {b.cognome}
                        {delegaPer(b).serve && (
                          <span className="ml-2 font-tech text-[9px] uppercase tracking-[0.15em] text-amber-300">
                            under 16 · delega
                          </span>
                        )}
                      </p>
                      <p className="mt-1 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                        {b.tier_label} · {Number(b.prezzo).toFixed(0)} €
                      </p>
                    </div>
                    <div className="flex flex-shrink-0 flex-col items-end gap-2">
                      <span
                        className={`font-tech text-[9px] uppercase tracking-[0.15em] ${
                          b.stato === "attiva"
                            ? "text-emerald-400"
                            : b.stato === "usata"
                              ? "text-brand-gray"
                              : b.stato === "annullata"
                                ? "text-brand-gray/40 line-through"
                                : "text-amber-300"
                        }`}
                      >
                        {b.stato === "attiva"
                          ? "valido"
                          : b.stato === "usata"
                            ? "entrato"
                            : b.stato === "annullata"
                              ? "annullato"
                              : "in attesa"}
                      </span>
                      {/* Annullare è solo della direzione: ai PR il tasto non c'è. */}
                      {r.senza_limite && b.stato !== "annullata" && b.stato !== "usata" && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (await annullaBiglietto(b)) await carica();
                          }}
                          className="border border-brand-red/40 px-2.5 py-1.5 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-red/80 hover:border-brand-red hover:text-brand-red"
                        >
                          annulla
                        </button>
                      )}
                    </div>
                  </div>

                  {b.stato !== "annullata" && (
                    <MandaBiglietto
                      token={b.token}
                      telefono={b.telefono}
                      testo={messaggioBiglietto(b, ev?.nome ?? "la serata", quando, delegaPer(b))}
                    />
                  )}
                </div>
              );
            })}

            {biglietti.length > 0 && bigliettiTrovati.length === 0 && (
              <p className="border border-white/10 px-4 py-6 text-center text-[12px] text-brand-gray">
                Nessuno con «{cercaNome.trim()}» nella tua lista.
              </p>
            )}

            {biglietti.length === 0 && (
              <p className="border border-white/10 px-4 py-6 text-center text-[12px] text-brand-gray">
                Ancora nessuno. Il primo nominativo lo scrivi qui sopra.
              </p>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
