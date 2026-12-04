"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { accentoSerata, dataLunga, giornoEData, ora } from "@/lib/eventi";
import { delegaPerLocale, forseUnder16 } from "@/lib/event";
import { graficaBigliettoUrl } from "@/lib/biglietto";
import { downscaleImage } from "@/lib/downscale";
import { CinqueStelle } from "@/components/Stelle";
import { MandaBiglietto } from "@/components/MandaBiglietto";
import { annullaBiglietto } from "@/lib/annulla-biglietto";
import { Tavoli } from "@/components/Tavoli";
import {
  apriChatCliente,
  cercaBiglietti,
  inCassa,
  linkBiglietto,
  tavoloDaEtichetta,
  messaggioBiglietto,
  numeroCliente,
} from "@/lib/biglietto-cliente";
import { ORDINALI, PUNTI_PER_VENDITA, SOGLIE_STELLE, fmtPunti, statoStelle } from "@/lib/punti";
import { conSerateAperte } from "@/lib/serata-aperta";
import { apriWhatsapp, messaggioSoldiPR, mostraNumero } from "@/lib/whatsapp";

type EventoAdmin = {
  event_id: string;
  nome: string;
  locale: string | null;
  starts_at: string;
  passato: boolean;
  fasce: number;
  assegnate: number;
  vendute: number;
  attive: number;
  entrate: number;
  incasso: number;
  raccolto: number;
};

type RigaPR = {
  pr_id: string;
  alias: string;
  nome: string | null;
  email: string | null;
  /** numero di tessera (#0055): arriva con supabase/26_ritiri_in_blocco.sql */
  numero?: number | null;
  assegnate: number;
  vendute: number;
  residue: number;
  in_attesa: number;
  attive: number;
  entrate: number;
  dovuto: number;
  consegnato: number;
  mancante: number;
  /** agganciato a questa serata (supabase/39_pr_per_serata.sql). Mancante = script non incollato */
  agganciato?: boolean;
};

type RigaIngresso = {
  pr_id: string;
  alias: string;
  vendute: number;
  attivo: boolean;
  forzato: boolean;
  usato_at: string | null;
};

type Fascia = {
  id: string;
  label: string;
  price: number;
  esaurita: boolean;
  countdown_on: boolean;
  percentuale: number | null;
  stock: number | null;
  rimaste: number | null;
  vendute: number | null;
  /** Spenta ai PR (script 45): i suoi biglietti restano, di nuovi non ne nascono. */
  nascosta?: boolean;
};

type BigliettoAdmin = {
  id: string;
  nome: string;
  cognome: string;
  anno_nascita: number;
  telefono: string | null;
  tier_label: string;
  prezzo: number;
  token: string;
  stato: string;
  minorenne: boolean;
  under16: boolean;
  pr_alias: string;
  pr_nome: string | null;
  created_at: string;
};

type Config = { aperta: boolean; vendite_on: boolean; soglia: number };

type Movimento = {
  quando: string;
  tipo: string;
  pr_alias: string;
  pr_nome: string | null;
  importo: number | null;
  biglietti: number | null;
  nota: string | null;
  segnato_da: string | null;
  id: string;
};

type Conto = {
  pr_alias: string;
  pr_nome: string | null;
  biglietti: number;
  valore_venduto: number;
  soldi_portati: number;
  differenza: number;
  attivi_coperti: boolean;
  nota: string;
};

type Cruscotto = {
  consegnate: number;
  vendute: number;
  da_vendere: number;
  in_attesa: number;
  valide: number;
  entrate: number;
  persone: number;
  incasso: number;
  raccolto: number;
  da_incassare: number;
  pr_attivi: number;
  pr_in_debito: number;
};

type PerFascia = {
  id: string;
  label: string;
  prezzo: number;
  vendute: number;
  incasso: number;
  stock: number | null;
  rimaste: number | null;
  countdown_on: boolean;
  /** Partito da sé perché il tetto è agli sgoccioli. */
  countdown_auto: boolean;
  countdown_base: number | null;
  percentuale: number | null;
};

const euro = (n: number) => `${Number(n ?? 0).toFixed(0)} €`;

/**
 * La grafica che il cliente vede sul biglietto.
 *
 * È un'immagine a parte dalla locandina dell'evento: quella nitida la
 * vedono solo i membri iscritti, mentre questa finisce su WhatsApp a
 * gente che non è iscritta a niente. Tenendole separate, si decide cosa
 * far girare senza scoprire la locandina prima del tempo.
 */
function SlotGrafica({
  evento,
  chiave,
  versione,
  pos,
  onSposta,
  onSalvaPos,
  onFatto,
}: {
  evento: string;
  chiave: string | null;
  versione: number | null;
  pos: number;
  onSposta: (v: number) => void;
  /** Torna il messaggio del database se non è andata, `null` se è salvata. */
  onSalvaPos: (v: number) => Promise<string | null>;
  onFatto: () => void | Promise<void>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [lavorando, setLavorando] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  // Il cursore salva da solo quando lo lasci: senza questo non si vede
  // che è successo qualcosa, e si resta col dubbio di aver perso tutto.
  const [posStato, setPosStato] = useState<"fermo" | "salvo" | "ok" | "no">("fermo");

  async function salvaPos(v: number) {
    setPosStato("salvo");
    const male = await onSalvaPos(v);
    setPosStato(male ? "no" : "ok");
    if (!male) setTimeout(() => setPosStato("fermo"), 2500);
  }

  async function carica(f: File) {
    setLavorando(true);
    setErrore(null);
    // Comprimo nel browser: le grafiche esportate (PNG 2160x3840) pesano oltre 4,5 MB
    // e Vercel le respinge con 413 prima ancora di arrivare al server.
    // 1920 sul lato lungo = già la misura finale del server (1080x1920).
    const piccola = await downscaleImage(f, 1920, 0.92);
    const fd = new FormData();
    fd.append("file", piccola, "grafica.jpg");
    fd.append("event_id", evento);
    const res = await fetch("/api/biglietto-grafica", { method: "POST", body: fd });
    setLavorando(false);
    if (fileRef.current) fileRef.current.value = "";
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      setErrore(
        j?.error === "troppo-grande" || res.status === 413
          ? "Immagine troppo pesante."
          : j?.error === "non-e-un-immagine"
            ? "Questo file non è un'immagine."
            : `Non caricata (${j?.error ?? res.status}).`,
      );
      return;
    }
    await onFatto();
  }

  async function rimuovi() {
    if (!window.confirm("Togliere la grafica dai biglietti di questa serata?")) return;
    setLavorando(true);
    await fetch("/api/biglietto-grafica", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event_id: evento }),
    });
    setLavorando(false);
    await onFatto();
  }

  return (
    <div className="mt-5">
      <div className="border border-white/10 px-4 py-4">
        <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray">
          grafica del biglietto
        </p>
        <p className="mt-2 text-[11px] leading-relaxed text-brand-gray/70">
          È l&apos;immagine che il cliente si trova sul biglietto, con il QR appoggiato
          sopra. Formato storia (1080×1920) come le locandine: non viene tagliata, quindi
          se è di un altro formato ci sta dentro intera. Il QR copre la parte bassa: tienici
          conto se ci metti scritte.
        </p>
        <p className="mt-2 text-[11px] leading-relaxed text-brand-gray/70">
          Non è la locandina dell&apos;evento: quella resta riservata ai membri. Questa la
          vede chiunque riceva un biglietto.
        </p>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) carica(f);
          }}
        />

        {errore && <p className="mt-3 text-[11px] text-brand-red">{errore}</p>}

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={() => fileRef.current?.click()}
            disabled={lavorando}
            className="border border-white/20 px-4 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-white transition-colors hover:border-brand-red disabled:opacity-50"
          >
            {lavorando ? "Carico…" : chiave ? "Sostituisci" : "Carica la grafica"}
          </button>
          {chiave && (
            <button
              onClick={rimuovi}
              disabled={lavorando}
              className="border border-white/10 px-4 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray transition-colors hover:border-brand-red/40 hover:text-brand-red disabled:opacity-50"
            >
              togli
            </button>
          )}
        </div>
      </div>

      {chiave ? (
        <div className="mt-4">
          <div className="flex items-baseline justify-between gap-3">
            <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray">
              come la vede il cliente
            </p>
            <p className="font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
              QR al {pos}% dall&apos;alto
              {posStato === "salvo" && <span className="ml-2 text-white">salvo…</span>}
              {posStato === "ok" && <span className="ml-2 text-emerald-400">salvato ✓</span>}
              {posStato === "no" && <span className="ml-2 text-brand-red">non salvato</span>}
            </p>
          </div>

          <div className="relative mt-2 overflow-hidden border border-white/10 bg-black">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={graficaBigliettoUrl(chiave, versione)}
              alt="Grafica del biglietto"
              className="block w-full"
            />
            {pos >= 70 ? (
              <div className="absolute inset-x-0 bottom-0 flex flex-col items-center bg-gradient-to-t from-black via-black/90 to-transparent px-4 pb-5 pt-16">
                <div className="h-24 w-24 bg-white/90" aria-hidden />
                <p className="mt-3 font-display text-xl uppercase leading-none text-white">
                  nome cognome
                </p>
              </div>
            ) : (
              <div
                className="absolute inset-x-0 flex flex-col items-center px-4"
                style={{ top: `${pos}%`, transform: `translateY(-${pos}%)` }}
              >
                <div className="rounded-sm bg-black/75 px-5 py-4 backdrop-blur-sm">
                  <div className="mx-auto h-24 w-24 bg-white/90" aria-hidden />
                  <p className="mt-3 text-center font-display text-xl uppercase leading-none text-white">
                    nome cognome
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="mt-3">
            <input
              type="range"
              min={0}
              max={85}
              step={1}
              value={pos}
              onChange={(e) => onSposta(Number(e.target.value))}
              onPointerUp={() => salvaPos(pos)}
              onTouchEnd={() => salvaPos(pos)}
              onKeyUp={() => salvaPos(pos)}
              className="w-full accent-[#e0181f]"
            />
            <p className="mt-1.5 text-[11px] leading-relaxed text-brand-gray/70">
              Trascina per appoggiare il quadrato dove la locandina ha spazio — per esempio
              sotto il titolo. Tutto a destra torna in fondo, con la sfumatura nera.
              <strong className="text-white"> Non c&apos;è niente da confermare</strong>: si
              salva da solo quando lasci il cursore, e qui sopra ti dice &quot;salvato&quot;.
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-4 border border-white/10 px-4 py-6 text-center text-[12px] text-brand-gray">
          Nessuna grafica: il biglietto esce con il solo QR su sfondo nero. Funziona
          lo stesso, ma è anonimo.
        </p>
      )}
    </div>
  );
}

/** Un numero grande con la sua etichetta sotto. */
function Riquadro({
  n,
  etichetta,
  colore,
  forte,
}: {
  n: number | string;
  etichetta: string;
  colore?: string;
  forte?: boolean;
}) {
  return (
    <div className="border border-white/10 px-3 py-3">
      <p
        className={`font-display leading-none ${forte ? "text-3xl" : "text-2xl"} ${
          colore ?? "text-white"
        }`}
      >
        {n}
      </p>
      <p className="mt-1 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
        {etichetta}
      </p>
    </div>
  );
}

/**
 * La tessera dei numeri grossi.
 *
 * Luka guarda questa pagina col telefono in mano in mezzo alla gente:
 * quello che decide la serata deve leggersi da lontano. Il `Riquadro`
 * qui sopra resta per i numeri di contorno.
 */
function Tessera({
  n,
  etichetta,
  nota,
  colore,
  bordo,
}: {
  n: number | string;
  etichetta: string;
  nota?: string;
  colore?: string;
  bordo?: string;
}) {
  return (
    <div className={`border px-4 py-4 ${bordo ?? "border-white/10"}`}>
      <p className={`font-display text-4xl leading-none ${colore ?? "text-white"}`}>{n}</p>
      <p className="mt-2 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
        {etichetta}
      </p>
      {nota && <p className="mt-1 text-[10px] leading-tight text-brand-gray/60">{nota}</p>}
    </div>
  );
}

/**
 * Prevendite: il pannello di Luka.
 *
 * Qui si consegnano i blocchetti ai PR, si segnano i contanti che
 * arrivano (è quello che rende validi i biglietti) e si tiene il conto
 * di chi deve ancora portare quanto.
 */
type RigaManager = {
  profile_id: string;
  alias: string;
  nome: string | null;
  numero: number | null;
  attivo: boolean;
  dal: string;
  in_mano: number;
  raccolto: number;
  consegnato: number;
};

/** I punti dei PR (38_punti_pr.sql): vendite valide, a pagamento. */
type RigaPunti = {
  pr_id: string;
  alias: string;
  nome: string | null;
  numero: number | null;
  /** Da sempre: fanno le stelle. */
  vendite: number;
  /** Solo la serata scelta qui sopra. */
  vendite_serata: number;
};

type MovimentoAm = {
  id: string;
  quando: string;
  manager: string;
  tipo: string;
  da: string;
  importo: number;
  nota: string | null;
  segnato_da: string | null;
};

/**
 * Un biglietto nell'elenco: nella scheda Biglietti e dentro la scheda di
 * ogni PR. Nella scheda del PR il suo nome non si ripete (`conPr`).
 */
function RigaBiglietto({
  b,
  onAnnulla,
  messaggio,
  conPr = true,
}: {
  b: BigliettoAdmin;
  onAnnulla: (b: BigliettoAdmin) => void;
  /** Il messaggio col link, uguale a quello che manda il PR. */
  messaggio: (b: BigliettoAdmin) => string;
  conPr?: boolean;
}) {
  return (
    <div className="border border-white/10 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm text-white">
            {b.nome} {b.cognome}
            {b.under16 && (
              <span className="ml-2 font-tech text-[9px] uppercase tracking-[0.15em] text-amber-300">
                under 16 · delega
              </span>
            )}
          </p>
          <p className="mt-1 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
            {Number(b.prezzo) > 0
              ? `${b.tier_label} · ${euro(b.prezzo)}${conPr ? ` · ${b.pr_alias}` : ""}`
              : inCassa(b.tier_label) !== null || tavoloDaEtichetta(b.tier_label)
                ? b.tier_label
                : `${b.tier_label} · regalato da te`}
            {b.telefono ? ` · ${b.telefono}` : ""}
            {!conPr &&
              ` · ${new Date(b.created_at).toLocaleString("it-IT", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}`}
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
          {b.stato !== "annullata" && b.stato !== "usata" && (
            <button
              onClick={() => onAnnulla(b)}
              className="border border-brand-red/40 px-2.5 py-1.5 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-red/80 hover:border-brand-red hover:text-brand-red"
            >
              annulla
            </button>
          )}
        </div>
      </div>
      {b.stato !== "annullata" && (
        <MandaBiglietto token={b.token} telefono={b.telefono} testo={messaggio(b)} />
      )}
    </div>
  );
}

/**
 * Sotto un PR che deve ancora dei soldi: il tasto per scrivergli su
 * WhatsApp col promemoria già scritto, e per chiamarlo (29 nov, Luka:
 * "sui pr che non hanno consegnato i soldi dovrei avere modo di
 * scrivergli sul cel"). "scritto ✓" lo ricorda il telefono di Luka, per
 * serata, così scorrendo la lista sa a chi l'ha già mandato.
 */
function ScriviSoldi({
  riga,
  telefono,
  telefoniLetti,
  testo,
  scrittoAt,
  onScritto,
}: {
  riga: RigaPR;
  telefono: string | null;
  telefoniLetti: boolean;
  testo: string;
  scrittoAt: string | null;
  onScritto: () => void;
}) {
  if (riga.mancante <= 0) return null;
  if (!telefono) {
    return (
      <p className="font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray/60">
        {telefoniLetti
          ? "numero whatsapp non lasciato · si mette da Staff → correggi"
          : "numero whatsapp: non riesco a leggerlo adesso"}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        onClick={() => {
          apriWhatsapp(telefono, testo);
          onScritto();
        }}
        className="border border-emerald-400/60 px-4 py-2.5 font-tech text-[10px] uppercase tracking-[0.15em] text-emerald-300 transition-colors hover:bg-emerald-400/10"
      >
        whatsapp · chiedi {euro(riga.mancante)}
      </button>
      <a
        href={`tel:${telefono}`}
        className="border border-white/15 px-4 py-2.5 font-tech text-[10px] uppercase tracking-[0.15em] text-white/80 transition-colors hover:border-white/40"
      >
        chiama
      </a>
      <span className="font-tech text-[10px] text-brand-gray/70">
        {mostraNumero(telefono)}
        {scrittoAt && <span className="ml-2 text-emerald-400">scritto ✓ {ora(scrittoAt)}</span>}
      </span>
    </div>
  );
}

export default function AdminPrPage() {
  const router = useRouter();
  const [autorizzato, setAutorizzato] = useState<boolean | null>(null);
  const [errore, setErrore] = useState<string | null>(null);

  const [config, setConfig] = useState<Config | null>(null);
  const [eventi, setEventi] = useState<EventoAdmin[]>([]);
  const [evento, setEvento] = useState<string>("");
  const [pr, setPr] = useState<RigaPR[]>([]);
  // Le serate a cui è agganciato ogni PR: pr_id → event_id[]. Un PR vende
  // solo lì (script 39). null = script non ancora incollato.
  const [agganci, setAgganci] = useState<Record<string, string[]> | null>(null);
  // I non agganciati a questa serata stanno chiusi in fondo alla lista.
  const [mostraNonAgganciati, setMostraNonAgganciati] = useState(false);
  // Il numero WhatsApp di ogni PR (profiles.phone, da admin_crew_answers
  // dello script 41): pr_id → "+39…". null = non ancora letto.
  const [telefoni, setTelefoni] = useState<Record<string, string> | null>(null);
  // Solo chi deve ancora portare soldi su questa serata.
  const [soloDebito, setSoloDebito] = useState(false);
  // A chi Luka ha già scritto per i soldi: "<serata>:<pr>" → ora. Sta nel
  // suo telefono (localStorage), non nel database.
  const [scrittiSoldi, setScrittiSoldi] = useState<Record<string, string>>({});
  // Iscrizione libera dei PR a questa serata (script 59). `manca` = lo
  // script non è incollato: il riquadro c'è, il tasto dice cosa manca.
  // `omaggio` = serata con free entry / shot (script 60): niente interruttore.
  const [libera, setLibera] = useState<{
    aperta: boolean;
    da_soli: number;
    manca?: boolean;
    omaggio?: boolean;
  } | null>(null);
  const [fasce, setFasce] = useState<Fascia[]>([]);
  const [biglietti, setBiglietti] = useState<BigliettoAdmin[]>([]);
  const [cruscotto, setCruscotto] = useState<Cruscotto | null>(null);
  const [grafica, setGrafica] = useState<{ key: string | null; v: number | null }>({
    key: null,
    v: null,
  });
  const [delega, setDelega] = useState<string | null>(null);
  const [qrPos, setQrPos] = useState<number>(80);
  const [perFascia, setPerFascia] = useState<PerFascia[]>([]);
  const [scheda, setScheda] = useState<
    "pr" | "classifica" | "biglietti" | "tavoli" | "registro" | "manager" | "prezzi" | "grafica"
  >("pr");
  // Il tasto grande "Apri un tavolo": ogni tocco fa rinascere la scheda
  // Tavoli col modulo già aperto.
  const [apriTavolo, setApriTavolo] = useState(0);
  // Le stelle dei PR (30 set). Null finché 38_punti_pr.sql non è
  // incollato: la classifica della serata va avanti come prima.
  const [punti, setPunti] = useState<RigaPunti[] | null>(null);
  const [vistaClassifica, setVistaClassifica] = useState<"serata" | "stelle">("serata");
  // Gli account manager: chi sono e quanti soldi hanno addosso adesso.
  const [managers, setManagers] = useState<RigaManager[]>([]);
  const [movAm, setMovAm] = useState<MovimentoAm[]>([]);
  // Quello che manca all'appello: i PR che non hanno portato i soldi
  // **più** quelli che i manager hanno raccolto e non consegnato. Il
  // secondo pezzo prima non si vedeva da nessuna parte.
  const [daRicevere, setDaRicevere] = useState<{
    dai_pr: number;
    dai_manager: number;
    totale: number;
  } | null>(null);
  const [ricevo, setRicevo] = useState<Record<string, string>>({});
  const [registro, setRegistro] = useState<Movimento[]>([]);
  const [conti, setConti] = useState<Conto[]>([]);
  const [aperto, setAperto] = useState<string | null>(null);
  const [lavorando, setLavorando] = useState(false);
  // Cercare un PR per nome o per numero di tessera: con venti PR,
  // scorrere la lista mentre uno ti aspetta davanti non si fa.
  const [cerca, setCerca] = useState("");
  // Lo stesso nella scheda Biglietti: si cerca la persona, non il PR.
  const [cercaNomi, setCercaNomi] = useState("");
  // Quanto ha portato, scritto qui dentro invece che in una finestrella
  // di sistema: una per PR, così due schede aperte non si pestano.
  const [importi, setImporti] = useState<Record<string, string>>({});

  // L'omaggio della direzione: un biglietto vero a zero euro.
  const [om, setOm] = useState({ nome: "", cognome: "", anno: "", telefono: "" });
  const [omErrore, setOmErrore] = useState<string | null>(null);
  const [omFatto, setOmFatto] = useState<{
    nome: string;
    cognome: string;
    token: string;
    under16: boolean;
    telefono: string;
    /** prenotazione: quanto paga in cassa; null = omaggio */
    euro: number | null;
    /** vendita del PR segnata da Luka (script 52): di chi è e se è già valida */
    vendita?: { alias: string; valida: boolean; prezzo: number };
  } | null>(null);
  // Stesso modulo, tre cose: l'omaggio (non paga), la prenotazione
  // (paga in porta il prezzo della serata, script 50) o la vendita che un
  // PR ha fatto fuori dal sito, segnata da Luka a nome suo (script 52).
  const [omTipo, setOmTipo] = useState<"omaggio" | "prenotazione" | "pr">("omaggio");
  // La vendita del PR: chi l'ha fatta, a quanto e con che scritta.
  // Partono dal caso per cui è nata: chi aveva la prevendita di Nabi, 8 €.
  const [prVenditore, setPrVenditore] = useState("");
  const [prezzoPr, setPrezzoPr] = useState("8");
  const [scrittaPr, setScrittaPr] = useState("EX NABI");
  // Il prezzo in cassa scritto a mano, per serata. Se non l'hai toccato
  // vale quello dell'ultima prenotazione della serata, o 15.
  const [prezziCassa, setPrezziCassa] = useState<Record<string, string>>({});
  const [omDoppio, setOmDoppio] = useState(false);
  // Le serate passate restano visibili ma non si scelgono, per non
  // segnare un incasso sulla serata sbagliata. Questa le sblocca.
  const [mostraPassate, setMostraPassate] = useState(false);
  // Quante prevendite riceve un PR appena approvato, senza doverci
  // pensare. Sta nel database, qui si legge e si cambia.
  const [iniziali, setIniziali] = useState<string>("");
  // L'ingresso omaggio dei PR: quante prevendite servono per la serata
  // scelta (ognuna ha il suo numero), e chi ce l'ha.
  const [sogliaIngresso, setSogliaIngresso] = useState<string>("");
  const [ingressi, setIngressi] = useState<RigaIngresso[]>([]);

  // Nuova fascia
  const [nuovaLabel, setNuovaLabel] = useState("");
  const [nuovoPrezzo, setNuovoPrezzo] = useState("");
  const [nuovoStock, setNuovoStock] = useState("");

  // Il pannello si aggiorna da solo (4 dic, Luka: "che si aggiorni da sola se
  // sta ferma sulla pagina"). Ogni lettura prende un numero di giro: una
  // lettura silenziosa che arriva dopo un giro più nuovo (vendita, cambio di
  // serata) si butta, così non rimette numeri vecchi o di un'altra serata.
  const giroRef = useRef(0);
  const ultimoAggiornamentoRef = useRef(0);
  const [aggiornatoAlle, setAggiornatoAlle] = useState<Date | null>(null);

  const caricaEvento = useCallback(async (id: string) => {
    if (!id) return;
    giroRef.current++;
    ultimoAggiornamentoRef.current = Date.now();
    setAggiornatoAlle(new Date());
    const supabase = createClient();
    const [prRes, fRes, bRes, cRes, pfRes, gRes, regRes, contiRes] = await Promise.all([
      supabase.rpc("admin_pr_lista", { p_event: id }),
      supabase.rpc("pr_fasce", { p_event: id }),
      supabase.rpc("admin_presales", { p_event: id }),
      supabase.rpc("admin_pr_cruscotto", { p_event: id }),
      supabase.rpc("admin_pr_per_fascia", { p_event: id }),
      supabase.rpc("admin_event_ticket", { p_event: id }),
      supabase.rpc("admin_registro_soldi", { p_event: id }),
      supabase.rpc("admin_controllo_conti", { p_event: id }),
    ]);
    // Stessa regola del resto: se il database si lamenta, si legge.
    const primoErrore = [prRes, fRes, bRes, cRes, pfRes, gRes, regRes, contiRes].find(
      (r) => r.error,
    )?.error;
    setErrore(primoErrore ? primoErrore.message : null);

    // A parte, e senza far fallire il resto: finché 30_ingresso_pr.sql
    // non è incollato questa semplicemente non c'è.
    supabase
      .rpc("admin_pr_ingressi", { p_event: id })
      .then(({ data }) => setIngressi((data as RigaIngresso[]) ?? []));
    // Il numero di questa serata. Finché 40_ingresso_pr_per_serata.sql
    // non è incollato si legge quello unico di prima.
    setSogliaIngresso("");
    supabase
      .rpc("admin_ingresso_soglia_serata", { p_event: id })
      .then(async ({ data, error }) => {
        if (error) ({ data } = await supabase.rpc("admin_ingresso_soglia"));
        if (typeof data === "number") setSogliaIngresso(String(data));
      });

    // Idem per i manager: finché 32_account_manager.sql non è incollato
    // queste due non esistono e la scheda lo dice.
    supabase
      .rpc("admin_am_lista", { p_event: id })
      .then(({ data }) => setManagers((data as RigaManager[]) ?? []));
    supabase
      .rpc("admin_am_registro", { p_event: id })
      .then(({ data }) => setMovAm((data as MovimentoAm[]) ?? []));
    supabase
      .rpc("admin_da_ricevere", { p_event: id })
      .then(({ data }) => setDaRicevere(data?.[0] ?? null));
    // Gli agganci PR ↔ serata (script 39): finché non c'è, niente bollini.
    supabase.rpc("admin_pr_serate").then(({ data, error }) => {
      if (error) {
        setAgganci(null);
        return;
      }
      const mappa: Record<string, string[]> = {};
      for (const r of (data ?? []) as { pr_id: string; event_id: string }[]) {
        (mappa[r.pr_id] ??= []).push(r.event_id);
      }
      setAgganci(mappa);
    });
    setLibera(null);
    supabase.rpc("admin_pr_iscrizione_libera", { p_event: id }).then(({ data, error }) => {
      if (error) setLibera({ aperta: false, da_soli: 0, manca: true });
      else
        setLibera({
          aperta: Boolean(data?.[0]?.aperta),
          da_soli: Number(data?.[0]?.da_soli ?? 0),
          omaggio: Boolean(data?.[0]?.omaggio),
        });
    });
    // E per i punti: finché 38_punti_pr.sql non è incollato niente stelle.
    supabase
      .rpc("admin_pr_punti", { p_event: id })
      .then(({ data, error }) => setPunti(error ? null : ((data as RigaPunti[]) ?? [])));

    setPr(prRes.data ?? []);
    setFasce(fRes.data ?? []);
    setBiglietti(bRes.data ?? []);
    setCruscotto(cRes.data?.[0] ?? null);
    setPerFascia(pfRes.data ?? []);
    setGrafica({
      key: gRes.data?.[0]?.ticket_key ?? null,
      v: gRes.data?.[0]?.ticket_v ?? null,
    });
    setDelega(gRes.data?.[0]?.delega_url ?? null);
    setQrPos(gRes.data?.[0]?.qr_pos ?? 80);
    setRegistro(regRes.data ?? []);
    setConti(contiRes.data ?? []);
  }, []);

  const carica = useCallback(async () => {
    const supabase = createClient();
    const { data: isAdmin } = await supabase.rpc("is_admin");
    if (!isAdmin) {
      router.replace("/admin/login");
      return;
    }
    setAutorizzato(true);

    const [cfgRes, evRes] = await Promise.all([
      supabase.rpc("prevendite_stato"),
      supabase.rpc("admin_pr_eventi"),
    ]);

    if (cfgRes.error || evRes.error) {
      setErrore(
        "Il modulo non è installato sul database: incolla supabase/09_prevendite.sql " +
          "nel SQL Editor di Supabase. (" +
          (cfgRes.error?.message ?? evRes.error?.message) +
          ")",
      );
      return;
    }

    // I numeri WhatsApp dei PR, per scrivergli dei soldi.
    createClient()
      .rpc("admin_crew_answers")
      .then(({ data, error }) => {
        if (error) return;
        const mappa: Record<string, string> = {};
        for (const r of (data ?? []) as { id: string; telefono?: string | null }[]) {
          if (r.telefono) mappa[r.id] = r.telefono;
        }
        setTelefoni(mappa);
      });
    try {
      setScrittiSoldi(JSON.parse(localStorage.getItem("pr_soldi_scritti") ?? "{}"));
    } catch {
      /* telefono senza memoria: niente "scritto ✓", il resto va */
    }

    createClient()
      .rpc("admin_blocchetti_iniziali")
      .then(({ data }) => {
        if (typeof data === "number") setIniziali(String(data));
      });

    setConfig({
      aperta: Boolean(cfgRes.data?.[0]?.aperta),
      vendite_on: Boolean(cfgRes.data?.[0]?.vendite_on),
      soglia: Number(cfgRes.data?.[0]?.soglia ?? 13),
    });
    // Il database le manda dalla più lontana, e così si apriva sempre
    // l'ultima in calendario: in cima va quella che arriva prima, poi le
    // altre in ordine di data, in fondo le già fatte dalla più recente.
    // "Già fatta" solo 12 ore dopo l'inizio (lib/serata-aperta.ts): senza
    // ora di fine il database la chiude appena comincia.
    const lista: EventoAdmin[] = conSerateAperte([...((evRes.data ?? []) as EventoAdmin[])]).sort((a, b) =>
      a.passato !== b.passato
        ? Number(a.passato) - Number(b.passato)
        : a.passato
          ? b.starts_at.localeCompare(a.starts_at)
          : a.starts_at.localeCompare(b.starts_at),
    );
    setEventi(lista);

    setEvento((e) => {
      const scelto = e || lista.find((x) => !x.passato)?.event_id || lista[0]?.event_id || "";
      if (scelto) caricaEvento(scelto);
      return scelto;
    });
  }, [router, caricaEvento]);

  useEffect(() => {
    carica();
  }, [carica]);

  /**
   * Rilegge SOLO i numeri della serata: PR, fasce, biglietti, cruscotto,
   * soldi, manager, ingressi, punti. Non tocca le impostazioni (soglia
   * ingresso, grafica, QR, delega, iscrizione libera), che caricaEvento
   * rimette da capo e cancellerebbero quello che Luka sta scrivendo.
   * Un errore (campo che va e viene) lascia a schermo i numeri di prima.
   */
  const aggiornaNumeri = useCallback(async (id: string) => {
    if (!id) return;
    const mio = ++giroRef.current;
    const supabase = createClient();
    const [prRes, fRes, bRes, cRes, pfRes, regRes, contiRes, ingRes, amRes, movRes, dovRes, puntiRes] =
      await Promise.all([
        supabase.rpc("admin_pr_lista", { p_event: id }),
        supabase.rpc("pr_fasce", { p_event: id }),
        supabase.rpc("admin_presales", { p_event: id }),
        supabase.rpc("admin_pr_cruscotto", { p_event: id }),
        supabase.rpc("admin_pr_per_fascia", { p_event: id }),
        supabase.rpc("admin_registro_soldi", { p_event: id }),
        supabase.rpc("admin_controllo_conti", { p_event: id }),
        supabase.rpc("admin_pr_ingressi", { p_event: id }),
        supabase.rpc("admin_am_lista", { p_event: id }),
        supabase.rpc("admin_am_registro", { p_event: id }),
        supabase.rpc("admin_da_ricevere", { p_event: id }),
        supabase.rpc("admin_pr_punti", { p_event: id }),
      ]);
    if (mio !== giroRef.current) return;
    if (cRes.error && bRes.error) return; // niente rete: restano i numeri di prima

    if (!prRes.error) setPr(prRes.data ?? []);
    if (!fRes.error) setFasce(fRes.data ?? []);
    if (!bRes.error) setBiglietti(bRes.data ?? []);
    if (!cRes.error) setCruscotto(cRes.data?.[0] ?? null);
    if (!pfRes.error) setPerFascia(pfRes.data ?? []);
    if (!regRes.error) setRegistro(regRes.data ?? []);
    if (!contiRes.error) setConti(contiRes.data ?? []);
    if (!ingRes.error) setIngressi((ingRes.data as RigaIngresso[]) ?? []);
    if (!amRes.error) setManagers((amRes.data as RigaManager[]) ?? []);
    if (!movRes.error) setMovAm((movRes.data as MovimentoAm[]) ?? []);
    if (!dovRes.error) setDaRicevere(dovRes.data?.[0] ?? null);
    if (!puntiRes.error) setPunti((puntiRes.data as RigaPunti[]) ?? []);
    ultimoAggiornamentoRef.current = Date.now();
    setAggiornatoAlle(new Date());
  }, []);

  // Ogni 30 secondi, solo con la pagina davanti (schermo acceso, scheda in
  // primo piano) e mai mentre un tasto sta lavorando. Tornando sulla pagina
  // dopo averla lasciata (telefono riacceso, altra app) si aggiorna subito.
  useEffect(() => {
    if (!autorizzato || !evento || lavorando) return;
    const giro = () => {
      if (document.visibilityState !== "visible") return;
      aggiornaNumeri(evento);
    };
    const timer = window.setInterval(giro, 30_000);
    const tornato = () => {
      if (Date.now() - ultimoAggiornamentoRef.current > 10_000) giro();
    };
    document.addEventListener("visibilitychange", tornato);
    window.addEventListener("focus", tornato);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tornato);
      window.removeEventListener("focus", tornato);
    };
  }, [autorizzato, evento, lavorando, aggiornaNumeri]);

  async function cambiaConfig(patch: Partial<Config>) {
    if (!config) return;
    const nuovo = { ...config, ...patch };
    setConfig(nuovo);
    const supabase = createClient();
    await supabase.rpc("admin_prevendite_config", {
      p_aperta: nuovo.aperta,
      p_vendite_on: nuovo.vendite_on,
    });
  }

  /** Da quante prevendite in giù l'avviso parte da solo. */
  async function cambiaSoglia() {
    const risposta = window.prompt(
      "Quando il tetto di una fascia sta per finire, l'avviso ai PR parte da solo.\n\n" +
        "Da quante prevendite rimaste deve partire?",
      String(config?.soglia ?? 13),
    );
    if (risposta === null) return;
    const n = Number(risposta);
    if (!Number.isInteger(n) || n < 1) {
      window.alert("Serve un numero intero, almeno 1.");
      return;
    }
    const supabase = createClient();
    await supabase.rpc("admin_set_soglia_countdown", { p_soglia: n });
    await carica();
    await caricaEvento(evento);
  }

  async function salvaSogliaIngresso() {
    const n = Number(sogliaIngresso);
    if (!Number.isInteger(n) || n < 0) {
      window.alert("Serve un numero intero, anche zero.");
      return;
    }
    const nome = eventi.find((e) => e.event_id === evento)?.nome ?? "questa serata";
    const { error } = await createClient().rpc("admin_set_ingresso_soglia_serata", {
      p_event: evento,
      p_n: n,
    });
    window.alert(
      error
        ? error.message.includes("admin_set_ingresso_soglia_serata")
          ? "Manca un pezzo sul database: incolla supabase/40_ingresso_pr_per_serata.sql nel SQL Editor."
          : error.message
        : `Fatto: per ${nome} l'ingresso del PR si accende a ${n} prevendite vendute.`,
    );
    await caricaEvento(evento);
  }

  // L'eccezione: glielo accendi tu anche se non ci è arrivato.
  async function forzaIngresso(riga: RigaIngresso) {
    const spegni = riga.forzato;
    if (
      !window.confirm(
        spegni
          ? `Togliere l'ingresso acceso a mano a ${riga.alias}?\n\nSe ha fatto i numeri resta attivo lo stesso.`
          : `Accendere l'ingresso di ${riga.alias} adesso?\n\nHa fatto ${riga.vendute} prevendite. Resta scritto che l'hai deciso tu.`,
      )
    )
      return;
    const { error } = await createClient().rpc("admin_pr_ingresso_forza", {
      p_event: evento,
      p_pr: riga.pr_id,
      p_on: !spegni,
    });
    if (error) {
      window.alert(
        error.message.includes("admin_pr_ingresso_forza")
          ? "Manca un pezzo sul database: incolla supabase/30_ingresso_pr.sql nel SQL Editor."
          : error.message,
      );
      return;
    }
    await caricaEvento(evento);
  }

  async function cambiaIscrizioneLibera() {
    if (!libera || !evento) return;
    if (libera.manca) {
      window.alert(
        "Manca un pezzo sul database: incolla supabase/59_pr_iscrizione_libera.sql nel SQL Editor.",
      );
      return;
    }
    const nome = eventi.find((e) => e.event_id === evento)?.nome ?? "questa serata";
    const accendi = !libera.aperta;
    if (
      !window.confirm(
        accendi
          ? `Aprire ${nome} a tutti i PR?\n\nOgni PR approvato la trova in «Le tue prevendite» e si iscrive da solo con un tasto, ricevendo ${iniziali || 5} prevendite. Chi hai tolto tu da questa serata non può rientrare da solo.`
          : `Chiudere l'iscrizione libera a ${nome}?\n\nChi si è già iscritto resta agganciato con le sue prevendite; nessun altro può più iscriversi da solo.`,
      )
    )
      return;
    const { data, error } = await createClient().rpc("admin_set_pr_iscrizione_libera", {
      p_event: evento,
      p_on: accendi,
    });
    if (error) {
      window.alert(error.message);
      return;
    }
    if (data === "omaggio")
      window.alert("Questa serata ha una lista omaggio (free entry o shot): niente iscrizione libera.");
    await caricaEvento(evento);
  }

  async function salvaIniziali() {
    const n = Number(iniziali);
    if (!Number.isInteger(n) || n < 0) {
      window.alert("Serve un numero intero, anche zero.");
      return;
    }
    const { error } = await createClient().rpc("admin_set_blocchetti_iniziali", { p_n: n });
    window.alert(
      error
        ? error.message.includes("admin_set_blocchetti_iniziali")
          ? "Manca un pezzo sul database: incolla supabase/28_dotazione_iniziale.sql nel SQL Editor."
          : error.message
        : n === 0
          ? "Fatto: i nuovi PR non riceveranno niente in automatico."
          : `Fatto: chi approvi adesso parte con ${n} prevendite.`,
    );
  }

  async function assegna(prId: string, delta: number) {
    setLavorando(true);
    const supabase = createClient();
    const { data } = await supabase.rpc("admin_pr_assegna", {
      p_event: evento,
      p_pr: prId,
      p_delta: delta,
      p_nota: null,
    });
    setLavorando(false);
    if (data === "troppe") {
      window.alert("Non puoi ritirargliene più di quelle che ha ancora in mano.");
      return;
    }
    if (data === "non_agganciato") {
      window.alert(
        "Questo PR non è agganciato a questa serata.\n\nAgganciaglielo prima (aprendo la sua riga), poi consegnagli le prevendite.",
      );
      return;
    }
    await caricaEvento(evento);
    await carica();
  }

  // Aggancia o sgancia un PR da una serata: vende solo dove è agganciato.
  async function aggancia(riga: RigaPR, eventId: string, on: boolean) {
    const nomeSerata = eventi.find((e) => e.event_id === eventId)?.nome ?? "questa serata";
    if (
      !on &&
      !window.confirm(
        `Sganciare ${riga.alias} da ${nomeSerata}?\n\nNon potrà più vendere per quella serata. I biglietti che ha già venduto restano validi.`,
      )
    )
      return;
    setLavorando(true);
    const { data, error } = await createClient().rpc("admin_pr_aggancia", {
      p_pr: riga.pr_id,
      p_event: eventId,
      p_on: on,
    });
    setLavorando(false);
    if (error) {
      window.alert(
        error.message.includes("admin_pr_aggancia")
          ? "Manca un pezzo sul database: incolla supabase/39_pr_per_serata.sql nel SQL Editor."
          : error.message,
      );
      return;
    }
    const inMano = Number(String(data ?? "").split(":")[1] ?? 0);
    if (!on && inMano > 0) {
      window.alert(
        `${riga.alias} ha ancora ${inMano} prevendite in mano per ${nomeSerata}: non può più usarle, ritiragliele.`,
      );
    }
    await caricaEvento(evento);
  }

  // Quanto ha portato: se il quadratino è vuoto vale "tutto quello che
  // deve", che è il caso normale. Se ci scrive 50 su 120, si segnano 50
  // e diventano validi solo i biglietti che quei 50 coprono — il resto
  // resta scritto come debito suo.
  async function incassa(riga: RigaPR) {
    const scritto = (importi[riga.pr_id] ?? "").trim();
    const importo =
      scritto === ""
        ? Math.max(riga.mancante, 0)
        : Number(scritto.replace(",", "."));

    if (!Number.isFinite(importo) || importo === 0) {
      window.alert("Scrivi quanti euro ti ha portato, o lascia vuoto per l'intero.");
      return;
    }
    if (importo > riga.mancante + 0.01) {
      if (
        !window.confirm(
          `${riga.alias} deve ${euro(riga.mancante)}, tu stai segnando ${euro(importo)}.\n\n` +
            `Vuoi segnarlo lo stesso? Resterà a credito suo.`,
        )
      )
        return;
    }

    setLavorando(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc("admin_pr_incassa", {
      p_event: evento,
      p_pr: riga.pr_id,
      p_importo: importo,
      p_nota: null,
    });
    setLavorando(false);
    if (error) {
      window.alert(error.message);
      return;
    }
    const res = data?.[0];
    setImporti((v) => ({ ...v, [riga.pr_id]: "" }));
    window.alert(
      `Segnati ${euro(importo)}. Biglietti diventati validi adesso: ${res?.attivati ?? 0}.\n` +
        `Ancora in attesa: ${res?.ancora_in_attesa ?? 0} · deve ancora ${euro(res?.mancante ?? 0)}.`,
    );
    await caricaEvento(evento);
    await carica();
  }

  // Ritira tutti i blocchetti che ha ancora in mano. Quanti siano lo
  // conta il server: se nel frattempo ne ha venduta un'altra, il numero
  // sullo schermo è già vecchio.
  async function ritiraTutto(riga: RigaPR) {
    if (
      !window.confirm(
        `Ritirare a ${riga.alias} tutti i blocchetti che ha in mano (${riga.residue})?\n\n` +
          `Le prevendite già fatte non si toccano.`,
      )
    )
      return;
    setLavorando(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc("admin_pr_ritira_tutto", {
      p_event: evento,
      p_pr: riga.pr_id,
    });
    setLavorando(false);
    if (error) {
      window.alert(
        error.message.includes("admin_pr_ritira_tutto")
          ? "Manca un pezzo sul database: incolla supabase/26_ritiri_in_blocco.sql nel SQL Editor."
          : error.message,
      );
      return;
    }
    window.alert(`Ritirati ${data ?? 0} blocchetti a ${riga.alias}.`);
    await caricaEvento(evento);
    await carica();
  }

  // L'opposto del ritiro: fa partire tutta la squadra. Di default
  // serve solo chi è a zero, così chi ne ha già non si ritrova il
  // doppio senza motivo.
  async function consegnaATutti() {
    // solo chi è agganciato a questa serata (gli altri qui non vendono)
    const squadra = pr.filter((x) => x.agganciato !== false);
    const aZero = squadra.filter((x) => x.assegnate === 0).length;
    const risposta = window.prompt(
      `Quante prevendite a testa?\n\n` +
        `PR agganciati a questa serata: ${squadra.length} · senza niente in mano: ${aZero}.`,
      "5",
    );
    if (risposta === null) return;
    const n = Number(risposta);
    if (!Number.isInteger(n) || n <= 0) {
      window.alert("Serve un numero intero maggiore di zero.");
      return;
    }
    const soloAZero =
      aZero === squadra.length ||
      window.confirm(
        `Darle SOLO a chi è a zero (${aZero} PR)?\n\n` +
          `OK = solo a loro · Annulla = a tutti e ${squadra.length}, anche a chi ne ha già.`,
      );

    setLavorando(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc("admin_pr_consegna_tutti", {
      p_event: evento,
      p_quante: n,
      p_solo_a_zero: soloAZero,
    });
    setLavorando(false);
    if (error) {
      window.alert(
        error.message.includes("admin_pr_consegna_tutti")
          ? "Manca un pezzo sul database: incolla supabase/29_consegna_a_tutti.sql nel SQL Editor."
          : error.message,
      );
      return;
    }
    const righe: { alias: string; consegnate: number }[] = data ?? [];
    window.alert(
      righe.length === 0
        ? "Nessuno da servire: hanno già tutti qualcosa in mano."
        : `Consegnate ${n} a testa:\n${righe.map((x) => `· ${x.alias}`).join("\n")}`,
    );
    await caricaEvento(evento);
    await carica();
  }

  // Il ritiro generale: toglie i blocchetti a tutti in un colpo. Serve
  // per chiudere le vendite lasciando lavorare due o tre persone, senza
  // spegnere l'interruttore (che fermerebbe anche loro).
  async function ritiraATutti() {
    const conBlocchetti = pr.filter((x) => x.residue > 0);
    if (conBlocchetti.length === 0) {
      window.alert("Nessuno ha blocchetti in mano per questa serata.");
      return;
    }
    const totale = conBlocchetti.reduce((s, x) => s + x.residue, 0);
    if (
      !window.confirm(
        `Ritirare i blocchetti a TUTTI i PR di questa serata?\n\n` +
          `${conBlocchetti.length} PR, ${totale} prevendite ancora in mano.\n` +
          `Le prevendite già fatte non si toccano. Dopo potrai riconsegnarne a chi vuoi tenere acceso.`,
      )
    )
      return;

    setLavorando(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc("admin_pr_ritira_tutti", {
      p_event: evento,
      p_tranne: [],
    });
    setLavorando(false);
    if (error) {
      window.alert(
        error.message.includes("admin_pr_ritira_tutti")
          ? "Manca un pezzo sul database: incolla supabase/26_ritiri_in_blocco.sql nel SQL Editor."
          : error.message,
      );
      return;
    }
    const righe: { alias: string; ritirate: number }[] = data ?? [];
    window.alert(
      righe.length === 0
        ? "Non c'era niente da ritirare."
        : `Ritirati:\n${righe.map((r) => `· ${r.alias}: ${r.ritirate}`).join("\n")}`,
    );
    await caricaEvento(evento);
    await carica();
  }

  async function attivaTutto(riga: RigaPR) {
    if (
      !window.confirm(
        `Rendere validi TUTTI i ${riga.in_attesa} biglietti di ${riga.alias} senza aver preso i soldi?\n\n` +
          `Serve in porta, quando salda dopo. Resterà a debito di ${euro(riga.mancante)}.`,
      )
    )
      return;
    setLavorando(true);
    const supabase = createClient();
    await supabase.rpc("admin_pr_attiva_tutto", { p_event: evento, p_pr: riga.pr_id });
    setLavorando(false);
    await caricaEvento(evento);
    await carica();
  }

  async function salvaFascia(id: string | null, label: string, price: string, stock: string) {
    const supabase = createClient();
    await supabase.rpc("admin_tier_salva", {
      p_id: id,
      p_event: evento,
      p_label: label.trim(),
      p_price: Number(price.replace(",", ".")),
      p_stock: stock.trim() === "" ? null : Number(stock),
      p_sort: 0,
    });
    await caricaEvento(evento);
    await carica();
  }

  /** "ULTIME 13": da qui in poi i PR vedono una percentuale, non un numero. */
  async function accendiCountdown(f: PerFascia) {
    const avvisoTetto =
      f.rimaste !== null && f.rimaste > 0
        ? `\nATTENZIONE: questa fascia ha già un tetto e ne restano ${f.rimaste}.\n` +
          `Confermando, il tetto scende a quante ne scrivi qui sotto.\n`
        : "";

    const risposta = window.prompt(
      `Ultime prevendite ${f.label.toUpperCase()}.\n` +
        avvisoTetto +
        `\nQuante ne restano da adesso? Da questo momento i PR non vedono\n` +
        `nessun numero: gli compare solo "${f.label} al 75%", che sale mano a mano.\n` +
        `Quando finiscono, per loro la fascia è chiusa (tu continui a vendere).`,
      String(config?.soglia ?? 13),
    );
    if (risposta === null) return;
    const base = Number(risposta);
    if (!Number.isInteger(base) || base < 1) {
      window.alert("Serve un numero intero, almeno 1.");
      return;
    }

    setLavorando(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc("admin_tier_countdown", {
      p_tier: f.id,
      p_base: base,
    });
    setLavorando(false);
    if (error) {
      window.alert(error.message);
      return;
    }
    const res = data?.[0];
    if (res?.esito !== "ok") {
      window.alert("Non è andata. Riprova.");
      return;
    }
    window.alert(
      `Acceso. I PR adesso leggono "${f.label} al ${res.percentuale}%".\n` +
        `Il numero vero — ${base} — lo sai solo tu.`,
    );
    await caricaEvento(evento);
  }

  async function spegniCountdown(f: PerFascia) {
    if (
      !window.confirm(
        `Spegnere il countdown su ${f.label}?\n\n` +
          `L'avviso sparisce dalla schermata dei PR e la fascia torna senza tetto.`,
      )
    )
      return;
    setLavorando(true);
    const supabase = createClient();
    await supabase.rpc("admin_tier_countdown_off", { p_tier: f.id });
    setLavorando(false);
    await caricaEvento(evento);
  }

  /**
   * Alza, abbassa o toglie il tetto di una fascia già creata (4 dic, WINTER
   * MADNESS: "UOMO finite" e Luka voleva portarlo a 200). Il tetto è il totale,
   * comprese quelle già fatte. Se il countdown era acceso a mano si spegne
   * prima, perché il countdown riscriverebbe il tetto a modo suo.
   */
  async function cambiaTetto(f: Fascia) {
    const vendute = f.vendute ?? 0;
    const risposta = window.prompt(
      `Tetto di ${f.label.toUpperCase()}: quante prevendite IN TUTTO,\n` +
        `comprese le ${vendute} già fatte.\n\n` +
        `Lascia vuoto per togliere il tetto.` +
        (f.countdown_on ? `\n\nL'avviso "ultime" acceso da te su questa fascia si spegne.` : ""),
      f.stock !== null ? String(f.stock) : "",
    );
    if (risposta === null) return;
    const testo = risposta.trim();
    const tetto = testo === "" ? null : Number(testo);
    if (tetto !== null && (!Number.isInteger(tetto) || tetto < 1)) {
      window.alert("Serve un numero intero, oppure vuoto per nessun tetto.");
      return;
    }
    if (
      tetto !== null &&
      tetto <= vendute &&
      !window.confirm(
        `Ne sono già state fatte ${vendute}: con tetto ${tetto} la fascia resta chiusa ai PR.\n\nSalvare lo stesso?`,
      )
    )
      return;

    setLavorando(true);
    const supabase = createClient();
    if (f.countdown_on) {
      const { error } = await supabase.rpc("admin_tier_countdown_off", { p_tier: f.id });
      if (error) {
        setLavorando(false);
        window.alert(error.message);
        return;
      }
    }
    const { error } = await supabase.rpc("admin_tier_salva", {
      p_id: f.id,
      p_event: evento,
      p_label: f.label,
      p_price: Number(f.price),
      p_stock: tetto,
      p_sort: 0,
    });
    setLavorando(false);
    if (error) {
      window.alert(error.message);
      return;
    }
    const restano = tetto === null ? null : Math.max(tetto - vendute, 0);
    window.alert(
      tetto === null
        ? `${f.label}: senza tetto. I PR possono vendere di nuovo.`
        : `${f.label}: tetto ${tetto}, ne restano ${restano}.` +
            (restano !== null && restano > 0 ? " I PR possono vendere di nuovo." : "") +
            (restano !== null && restano > 0 && restano <= (config?.soglia ?? 13)
              ? `\nSono già sotto le ${config?.soglia ?? 13}: ai PR parte l'avviso delle ultime.`
              : ""),
    );
    await caricaEvento(evento);
    await carica();
  }

  /** La fascia sparisce dalla vendita ma i biglietti già fatti restano dove sono. */
  async function nascondiFascia(f: Fascia) {
    const nascondi = !f.nascosta;
    if (
      !window.confirm(
        nascondi
          ? `Nascondere ${f.label} ai PR?\n\n` +
              `Sparisce dalla pagina di vendita (anche dalla tua) e non se ne possono più fare.\n` +
              `I biglietti già fatti restano validi e contati qui.`
          : `Rimettere in vendita ${f.label}?`,
      )
    )
      return;
    setLavorando(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("admin_tier_nascondi", {
      p_tier: f.id,
      p_nascosta: nascondi,
    });
    setLavorando(false);
    if (error) {
      window.alert(
        error.code === "PGRST202"
          ? "Manca lo script 45_fascia_nascosta.sql su Supabase."
          : error.message,
      );
      return;
    }
    await caricaEvento(evento);
  }

  async function eliminaFascia(id: string) {
    const supabase = createClient();
    const { data } = await supabase.rpc("admin_tier_elimina", { p_id: id });
    if (data === "in_uso") {
      window.alert(
        "Ci sono già biglietti venduti su questa fascia: non si può togliere.\n\n" +
          "Se non vuoi che se ne facciano altre, usa «nascondi ai pr».",
      );
      return;
    }
    await caricaEvento(evento);
  }

  /** Correggere un incasso sbagliato senza cancellarlo: si scrive il contrario. */
  async function storna(m: Movimento) {
    const motivo = window.prompt(
      `Stornare l'incasso di ${euro(m.importo ?? 0)} da ${m.pr_alias}?\n\n` +
        `La riga NON viene cancellata: ne viene scritta una uguale e contraria,\n` +
        `così resta la storia di cos'è successo e i conti tornano.\n\nPerché lo storni?`,
      "",
    );
    if (motivo === null) return;
    setLavorando(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc("admin_pr_storna", {
      p_settlement: m.id,
      p_motivo: motivo,
    });
    setLavorando(false);
    if (error) {
      window.alert(error.message);
      return;
    }
    if (data?.[0]?.esito !== "ok") {
      window.alert("Movimento non trovato.");
      return;
    }
    await caricaEvento(evento);
    await carica();
  }

  // ---- Account manager ----

  /** "Leonardo mi ha portato 450 €": glieli scarico di dosso. */
  async function ricevoDa(m: RigaManager) {
    const grezzo = (ricevo[m.profile_id] ?? "").replace(",", ".");
    const importo = grezzo ? Number(grezzo) : Number(m.in_mano);
    if (!importo || importo <= 0) {
      window.alert("Quanto ti ha portato?");
      return;
    }
    if (
      !window.confirm(
        `Hai ricevuto ${euro(importo)} da ${m.alias}?\n\n` +
          "Gli resta addosso solo la differenza. La riga non si cancella più.",
      )
    )
      return;

    setLavorando(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("admin_am_ricevi", {
      p_am: m.profile_id,
      p_event: evento,
      p_importo: importo,
    });
    setLavorando(false);
    if (error) {
      window.alert(error.message);
      return;
    }
    setRicevo((r) => ({ ...r, [m.profile_id]: "" }));
    await caricaEvento(evento);
  }

  async function nominaManager(prId: string, on: boolean, come: string) {
    if (
      !window.confirm(
        on
          ? `Nominare ${come} account manager?\n\nPotrà stare in porta, dare prevendite a ` +
              "chiunque (anche a sé) e ritirare i contanti dagli altri PR."
          : `Togliere il ruolo a ${come}?\n\nI movimenti che ha già fatto restano scritti.`,
      )
    )
      return;
    setLavorando(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("admin_am_nomina", { p_profile: prId, p_on: on });
    setLavorando(false);
    if (error) {
      window.alert(error.message);
      return;
    }
    await caricaEvento(evento);
  }

  async function stornaAm(m: MovimentoAm) {
    const motivo = window.prompt(
      `Stornare ${euro(m.importo)} di ${m.manager}?\n\n` +
        "La riga non si cancella: ne viene scritta una uguale e contraria.\n\nPerché?",
      "",
    );
    if (motivo === null) return;
    setLavorando(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("admin_am_storna", {
      p_movimento: m.id,
      p_nota: motivo,
    });
    setLavorando(false);
    if (error) {
      window.alert(error.message);
      return;
    }
    await caricaEvento(evento);
  }

  /** Il registro su un file, da tenere fuori dal sito. */
  function scaricaRegistro() {
    const righe = [
      ["quando", "tipo", "pr", "nome", "importo", "biglietti", "nota", "segnato da"],
      ...registro.map((m) => [
        new Date(m.quando).toLocaleString("it-IT"),
        m.tipo,
        m.pr_alias,
        m.pr_nome ?? "",
        m.importo !== null ? String(m.importo) : "",
        m.biglietti !== null ? String(m.biglietti) : "",
        m.nota ?? "",
        m.segnato_da ?? "",
      ]),
    ];
    // il punto e virgola è quello che Excel italiano si aspetta
    const csv = righe
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";"))
      .join("\n");
    const nome = (ev?.nome ?? "serata").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `soldi-${nome}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  /**
   * Regala un ingresso.
   *
   * Non passa da `pr_vendi`: quella toglie un pezzo dal blocchetto di un
   * PR e gli mette addosso il debito. Qui non deve restare niente da
   * ritirare a nessuno, quindi il biglietto nasce a zero euro, intestato
   * alla direzione e già valido (`supabase/36_omaggi.sql`).
   */
  async function creaOmaggio(forza = false) {
    if (!evento) return;
    const anno = Number(om.anno);
    if (!om.nome.trim() || !om.cognome.trim()) {
      setOmErrore("Servono nome e cognome: in porta si controlla il documento.");
      return;
    }
    if (!anno || anno < 1900 || anno > 2100) {
      setOmErrore("Scrivi l'anno di nascita per intero, tipo 2004.");
      return;
    }
    const prenota = omTipo === "prenotazione";
    const vendita = omTipo === "pr";
    const importo = Number(vendita ? prezzoPr : prezzoCassa);
    if (vendita && !prVenditore) {
      setOmErrore("Scegli il PR che l'ha venduta.");
      return;
    }
    if (vendita && !scrittaPr.trim()) {
      setOmErrore("Scrivi cosa compare sul biglietto (tipo EX NABI).");
      return;
    }
    if ((prenota || vendita) && (!Number.isInteger(importo) || importo < 1 || importo > 500)) {
      setOmErrore(
        vendita
          ? "Scrivi a quanto l'ha venduta, in euro tondi (tipo 8)."
          : "Scrivi quanto paga in cassa, in euro tondi (tipo 15).",
      );
      return;
    }
    setLavorando(true);
    setOmErrore(null);
    const supabase = createClient();
    const dati = {
      p_event: evento,
      p_nome: om.nome,
      p_cognome: om.cognome,
      p_anno: anno,
      p_telefono: om.telefono || null,
      p_forza: forza,
    };
    const { data, error } = vendita
      ? await supabase.rpc("admin_vendita_pr", {
          ...dati,
          p_pr: prVenditore,
          p_importo: importo,
          p_scritta: scrittaPr,
        })
      : prenota
        ? await supabase.rpc("admin_prenotazione", { ...dati, p_importo: importo })
        : await supabase.rpc("admin_omaggio", dati);
    setLavorando(false);

    if (error) {
      const code = (error as { code?: string }).code;
      // Si era fatto rimborsare la prevendita (script 63).
      const rimborsato = error.message?.match(/rimborsato:(\d+)/);
      if (rimborsato) {
        setOmErrore(
          `${om.nome.trim()} ${om.cognome.trim()} si era fatto rimborsare la prevendita di questa serata: ` +
            `adesso paga ${rimborsato[1]} €. Fagli la prenotazione con «in cassa paga ${rimborsato[1]} €» ` +
            `(o un omaggio, se decidi tu).`,
        );
        return;
      }
      // Persona segnata (script 64): paga N € in più.
      const segnata = error.message?.match(/sovrapprezzo:(\d+):(\d+)/);
      if (segnata) {
        setOmErrore(
          `${om.nome.trim()} ${om.cognome.trim()} è segnata: paga ${segnata[1]} € in più. ` +
            `Fagli la prenotazione con «in cassa paga ${segnata[2]} €» (o un omaggio, se decidi tu).`,
        );
        return;
      }
      setOmErrore(
        code === "PGRST202"
          ? `Manca ancora lo script sul database: incolla supabase/${
              vendita
                ? "52_vendita_pr_prezzo_speciale"
                : prenota
                  ? "50_prenotazioni"
                  : "36_omaggi"
            }.sql su Supabase e riprova.`
          : error.message,
      );
      return;
    }

    const r = Array.isArray(data) ? data[0] : data;
    if (!r || r.esito !== "ok") {
      if (r?.esito === "gia_presente") {
        setOmDoppio(true);
        setOmErrore(
          `${om.nome} ${om.cognome} ha già un biglietto per questa serata. ` +
            "Se sono due persone diverse, insisti qui sotto.",
        );
        return;
      }
      setOmErrore(
        r?.esito === "anno_sbagliato"
          ? "L'anno di nascita non torna."
          : r?.esito === "dati_mancanti"
            ? "Servono nome e cognome."
            : r?.esito === "importo_sbagliato"
              ? vendita
                ? "Il prezzo non torna."
                : "Il prezzo in cassa non torna."
              : r?.esito === "non_agganciato"
                ? "Questo PR non è agganciato a questa serata: aggancialo dalla scheda PR qui sotto e riprova."
                : r?.esito === "pr_sconosciuto"
                  ? "Questo PR non è più nella crew."
                  : r?.esito === "scritta_sbagliata"
                    ? "La scritta sul biglietto non va bene (vuota, troppo lunga o comincia con PRENOTAZIONE)."
                    : "Non è andata. Riprova.",
      );
      return;
    }

    const venditore = vendita ? pr.find((x) => x.pr_id === prVenditore) : undefined;
    setOmFatto({
      nome: om.nome.trim(),
      cognome: om.cognome.trim(),
      token: r.token,
      under16: Boolean(r.under16),
      telefono: om.telefono,
      euro: prenota ? importo : null,
      vendita: vendita
        ? { alias: venditore?.alias ?? "il PR", valida: r.stato === "attiva", prezzo: importo }
        : undefined,
    });
    setOm({ nome: "", cognome: "", anno: "", telefono: "" });
    setOmDoppio(false);
    caricaEvento(evento);
  }

  /** Il messaggio pronto da mandare a chi riceve l'omaggio (o la prenotazione, o la vendita del PR). */
  function testoOmaggio(o: {
    nome: string;
    token: string;
    under16: boolean;
    euro: number | null;
    vendita?: unknown;
  }): string {
    const quando = ev ? `${giornoEData(ev.starts_at)} ${dataLunga(ev.starts_at)}` : "";
    const base =
      // Omaggio e vendita segnata: stesso testo di un biglietto qualsiasi.
      // Che sia un omaggio al cliente non si dice (Luka, 30 nov 2026).
      (o.vendita || o.euro === null
        ? `Ciao ${o.nome}! Ecco il tuo biglietto per ${ev?.nome ?? "la serata"}` +
          `${quando ? ` — ${quando}` : ""}.\n\n`
        : `Ciao ${o.nome}! Ecco la tua prenotazione per ${ev?.nome ?? "la serata"}` +
          `${quando ? ` — ${quando}` : ""}.\n` +
          `All'ingresso paghi ${o.euro} € in cassa.\n\n`) +
      `${linkBiglietto(o.token)}\n\n` +
      `Fallo scansionare all'ingresso, non serve stamparlo. ` +
      `Ricordati il documento fisico, non la foto sul telefono.`;
    if (!o.under16) return base;
    const modulo = delega ?? delegaPerLocale(ev?.locale);
    const linkModulo =
      typeof window === "undefined" ? modulo : `${window.location.origin}${modulo}`;
    return (
      base +
      `\n\n⚠️ SE HAI MENO DI 16 ANNI ti serve anche la delega firmata da un genitore. ` +
      `Scaricala qui, compilala e portala con te: senza quella non si entra.\n${linkModulo}`
    );
  }

  async function annulla(b: BigliettoAdmin) {
    // Annullare rende anche i soldi, se erano già arrivati: lo dice
    // annullaBiglietto (lib/annulla-biglietto.ts), uguale ovunque.
    if (!(await annullaBiglietto(b))) return;
    await caricaEvento(evento);
    await carica();
  }

  // Una fascia nascosta ai PR non ha avvisi da far partire.
  const avvisabili = perFascia.filter((f) => !fasce.find((x) => x.id === f.id)?.nascosta);

  if (autorizzato === null) {
    return (
      <main className="flex flex-1 items-center justify-center">
        <div className="font-display text-6xl text-brand-red animate-pulse-glow">1%</div>
      </main>
    );
  }

  if (errore) {
    return (
      <main className="flex-1 px-5 py-12">
        <div className="mx-auto max-w-lg border border-brand-red/40 px-5 py-6">
          <p className="text-sm leading-relaxed text-white">{errore}</p>
        </div>
      </main>
    );
  }

  const ev = eventi.find((e) => e.event_id === evento);

  // La ricerca guarda alias, nome vero e numero di tessera. Il numero
  // si può scrivere come viene: 55, #55 o 0055.
  const cercato = cerca.trim().toLowerCase().replace(/^#/, "");
  const prTrovati = cercato
    ? pr.filter((x) => {
        const numero = x.numero ?? null;
        return (
          x.alias.toLowerCase().includes(cercato) ||
          (x.nome ?? "").toLowerCase().includes(cercato) ||
          (numero !== null &&
            (String(numero) === String(Number(cercato)) ||
              String(numero).padStart(4, "0").includes(cercato)))
        );
      })
    : pr;
  // In lista prima chi è agganciato a questa serata; gli altri, chiusi in
  // fondo, si aprono a richiesta (o si trovano cercandoli).
  const prAgganciati = prTrovati.filter((x) => x.agganciato !== false);
  const prNonAgganciati = prTrovati.filter((x) => x.agganciato === false);
  // "Chi deve soldi" guarda anche i non agganciati: uno sganciato dopo
  // aver venduto può avere ancora i contanti in tasca. In cima chi deve di più.
  const prInDebito = pr.filter((x) => x.mancante > 0);
  const totaleDebito = prInDebito.reduce((s, x) => s + Number(x.mancante), 0);
  const prVisibili = soloDebito
    ? [...prTrovati.filter((x) => x.mancante > 0)].sort((a, b) => b.mancante - a.mancante)
    : cercato || mostraNonAgganciati
      ? [...prAgganciati, ...prNonAgganciati]
      : prAgganciati;

  // Il promemoria dei soldi per un PR, con il suo nome di battesimo.
  const quandoSerata = ev ? giornoEData(ev.starts_at) : "";
  const testoSoldi = (x: RigaPR) =>
    messaggioSoldiPR(
      (x.nome ?? "").trim().split(/\s+/)[0] || x.alias,
      ev?.nome ?? "la serata",
      quandoSerata,
      x.mancante,
      x.in_attesa,
    );
  const chiaveScritto = (x: RigaPR) => `${evento}:${x.pr_id}`;
  const segnaScritto = (x: RigaPR) => {
    const nuovo = { ...scrittiSoldi, [chiaveScritto(x)]: new Date().toISOString() };
    setScrittiSoldi(nuovo);
    try {
      localStorage.setItem("pr_soldi_scritti", JSON.stringify(nuovo));
    } catch {
      /* niente memoria: va bene lo stesso */
    }
  };
  const scriviSoldi = (x: RigaPR) => (
    <ScriviSoldi
      riga={x}
      telefono={telefoni?.[x.pr_id] ?? null}
      telefoniLetti={telefoni !== null}
      testo={testoSoldi(x)}
      scrittoAt={scrittiSoldi[chiaveScritto(x)] ?? null}
      onScritto={() => segnaScritto(x)}
    />
  );
  // I biglietti si cercano per nome e cognome, anche girati ("rossi mario"),
  // per PR o per telefono.
  const bigliettiTrovati = cercaBiglietti(
    biglietti,
    cercaNomi,
    (b) => `${b.nome} ${b.cognome} ${b.pr_alias} ${b.pr_nome ?? ""} ${b.telefono ?? ""}`,
  );
  // Lo stesso messaggio che manda il PR, delega compresa per i più giovani.
  const messaggioCliente = (b: BigliettoAdmin) =>
    messaggioBiglietto(
      b,
      ev?.nome ?? "la serata",
      ev ? `${dataLunga(ev.starts_at)} ore ${ora(ev.starts_at)}` : "",
      {
        serve: forseUnder16(b.anno_nascita, ev?.starts_at) || b.under16,
        url: delega ?? delegaPerLocale(ev?.locale),
      },
    );
  // Le serate che si possono agganciare: quelle che devono ancora succedere.
  const serateFuture = eventi
    .filter((e) => !e.passato)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const attesaTotale = pr.reduce((s, x) => s + x.in_attesa, 0);

  // Un omaggio si riconosce dal prezzo: zero euro vuol dire che non c'è
  // nessun soldo da ritirare a nessuno. Il cruscotto li conta dentro
  // "vendute" — sono biglietti a tutti gli effetti — ma nel pannello
  // vanno separati, altrimenti sembra che qualcuno debba dei contanti.
  // Le prenotazioni (script 50) sono anche loro a zero euro, ma pagano in
  // porta: si contano a parte, con quanto deve avere la cassa.
  const aZero = biglietti.filter((b) => Number(b.prezzo) === 0 && b.stato !== "annullata");
  const prenotazioni = aZero.filter((b) => inCassa(b.tier_label) !== null);
  // I biglietti dei tavoli (script 70) sono anche loro a zero euro: non
  // sono omaggi, i soldi del tavolo stanno nella scheda Tavoli.
  const aiTavoli = aZero.filter((b) => tavoloDaEtichetta(b.tier_label) !== null);
  const aiTavoliEntrati = aiTavoli.filter((b) => b.stato === "usata").length;
  const omaggiVivi = aZero.length - prenotazioni.length - aiTavoli.length;
  const prenotazioniEntrate = prenotazioni.filter((b) => b.stato === "usata");
  const incassatoInPorta = prenotazioniEntrate.reduce((s, b) => s + (inCassa(b.tier_label) ?? 0), 0);
  const vendutePagate = Math.max((cruscotto?.vendute ?? 0) - aZero.length, 0);
  // Il prezzo in cassa della serata: quello scritto, se no quello
  // dell'ultima prenotazione fatta, se no 15.
  const ultimaPrenotazione = [...prenotazioni].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  )[0];
  const prezzoCassa =
    prezziCassa[evento] ?? String(inCassa(ultimaPrenotazione?.tier_label) ?? 15);
  const percRaccolto =
    cruscotto && Number(cruscotto.incasso) > 0
      ? Math.min(100, Math.round((Number(cruscotto.raccolto) / Number(cruscotto.incasso)) * 100))
      : 0;

  // La classifica: **tutti** i PR della serata, anche quelli fermi a zero
  // (quelli agganciati; dei non agganciati solo chi ci ha venduto).
  const classifica = pr.filter((x) => x.agganciato !== false || x.vendute > 0).sort(
    (a, b) => b.vendute - a.vendute || a.alias.localeCompare(b.alias),
  );
  const migliore = classifica[0]?.vendute ?? 0;
  const vendutePr = pr.reduce((s, x) => s + x.vendute, 0);
  const prFermi = classifica.filter((x) => x.vendute === 0).length;

  // Le stelle: tutta la crew, da sempre. Per i premi serve sapere chi ha
  // raggiunto ALMENO una certa stella, quindi i conteggi sono "almeno".
  const puntiSerata = new Map((punti ?? []).map((x) => [x.pr_id, x.vendite_serata]));
  const conPunti = (punti ?? []).filter((x) => x.vendite > 0);
  const almeno = SOGLIE_STELLE.map(
    (_, i) => (punti ?? []).filter((x) => statoStelle(x.vendite).stelle > i).length,
  );

  return (
    <main className="flex-1 px-5 py-10">
      <div className="mx-auto w-full max-w-3xl">
        {/* In cima: dove torni, cosa stai guardando e — soprattutto — SU
            QUALE SERATA stai lavorando. Il selettore stava a metà pagina,
            sotto tre riquadri di impostazioni: con due serate aperte
            insieme era il modo più facile per segnare un incasso su
            quella sbagliata. */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <Link
              href="/admin/dashboard"
              className="font-tech text-[10px] uppercase tracking-[0.25em] text-brand-gray hover:text-white"
            >
              ← pannello
            </Link>
            <h1 className="mt-3 font-display text-4xl uppercase leading-none text-white">
              Prevendite
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-brand-gray">
              Un biglietto diventa valido quando segni che i contanti sono arrivati.
            </p>
          </div>

          <div className="w-full flex-shrink-0 sm:w-[19rem]">
            <p className="font-tech text-[10px] uppercase tracking-[0.25em] text-brand-gray">
              serata
            </p>
            <div
              className="mt-2 border-2 px-4 py-3"
              style={{ borderColor: evento ? accentoSerata(evento) : "rgba(255,255,255,0.15)" }}
            >
              {ev ? (
                <>
                  <p className="truncate font-display text-xl uppercase leading-none text-white">
                    {ev.nome}
                  </p>
                  <p
                    className="mt-1.5 font-tech text-[10px] uppercase tracking-[0.15em]"
                    style={{ color: accentoSerata(evento) }}
                  >
                    {giornoEData(ev.starts_at)} · {dataLunga(ev.starts_at)}
                    {ev.passato ? " · già fatta" : ""}
                  </p>
                </>
              ) : (
                <p className="font-display text-xl uppercase leading-none text-brand-gray">
                  nessuna serata
                </p>
              )}
              <select
                value={evento}
                onChange={(e) => {
                  setEvento(e.target.value);
                  caricaEvento(e.target.value);
                }}
                className="mt-3 w-full border border-white/15 bg-black px-2 py-2.5 text-xs text-white outline-none focus:border-brand-red"
              >
                {eventi.map((e) => (
                  <option
                    key={e.event_id}
                    value={e.event_id}
                    // Le serate finite restano scritte — servono a ritrovare i
                    // conti — ma non si scelgono per sbaglio mentre si segna
                    // un incasso di stasera. La spunta qui sotto le sblocca.
                    disabled={e.passato && !mostraPassate && e.event_id !== evento}
                  >
                    {giornoEData(e.starts_at)} — {e.nome}
                    {e.passato ? " — GIÀ FATTA" : ""}
                  </option>
                ))}
              </select>
              {aggiornatoAlle && (
                <p className="mt-2 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray/70">
                  si aggiorna da sola · ultimo{" "}
                  {aggiornatoAlle.toLocaleTimeString("it-IT", {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })}
                </p>
              )}
            </div>

            {eventi.some((e) => e.passato) && (
              <label className="mt-2 flex items-center gap-2 text-[11px] text-brand-gray">
                <input
                  type="checkbox"
                  checked={mostraPassate}
                  onChange={(e) => setMostraPassate(e.target.checked)}
                  className="accent-brand-red"
                />
                sblocca le serate già fatte
              </label>
            )}
            {eventi.filter((e) => !e.passato).length > 1 && (
              <p className="mt-2 text-[11px] leading-relaxed text-brand-gray/70">
                Ci sono più serate aperte: conti e incassi sono separati. Quello che segni qui
                vale solo per questa.
              </p>
            )}
          </div>
        </div>

        {ev && fasce.length === 0 && (
          <div className="mt-6 border border-amber-400/50 bg-amber-400/5 px-4 py-4">
            <p className="font-display text-xl uppercase leading-none text-amber-300">
              Prima i prezzi
            </p>
            <p className="mt-2 text-[12px] leading-relaxed text-white/70">
              Questa serata non ha ancora nessuna fascia di prezzo, e senza prezzo non si può
              fare nessun biglietto — né tu né i PR. Si mettono in fondo alla pagina, nella
              scheda &quot;Prezzi&quot;: nome (Donna, Uomo, Prevendita…) e quanto costa.
            </p>
            <button
              onClick={() => {
                setScheda("prezzi");
                document.getElementById("schede")?.scrollIntoView({ behavior: "smooth" });
              }}
              className="mt-3 border border-amber-400/60 px-4 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-amber-200"
            >
              portami ai prezzi →
            </button>
          </div>
        )}

        {/* ═══════════ I NUMERI ═══════════
            Prima di ogni altra cosa: è quello che Luka apre venti volte
            in una sera. L'incasso in grande, e sotto la barra che dice
            quanto di quell'incasso è davvero in cassa — perché il numero
            che conta non è quanto hai venduto, è quanto hai in mano. */}
        {cruscotto && (
          <section className="mt-7">
            <div
              className="border border-white/15 px-5 py-6"
              style={{
                borderTopWidth: 3,
                borderTopColor: evento ? accentoSerata(evento) : "#E0181F",
              }}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-tech text-[10px] uppercase tracking-[0.25em] text-brand-gray">
                  incasso della serata
                </p>
                <p className="font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                  {cruscotto.persone} persone in lista
                </p>
              </div>
              <p className="mt-2 font-display text-5xl leading-none text-white sm:text-6xl">
                {euro(cruscotto.incasso)}
              </p>

              <div className="mt-6 h-2.5 w-full bg-white/10">
                <div
                  className="h-2.5 bg-emerald-400 transition-all duration-500"
                  style={{ width: `${percRaccolto}%` }}
                />
              </div>
              {/* Luka voleva la cifra secca di quanto ha ritirato, non solo
                  quanto manca. "Ritirato" comprende anche quello che un
                  manager ha preso dai PR e non gli ha ancora portato: lo
                  dice la riga sotto, così non deve fare la sottrazione. */}
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div>
                  <p className="font-tech text-[10px] uppercase tracking-[0.15em] text-emerald-400">
                    ritirato
                  </p>
                  <p className="mt-1 font-display text-3xl leading-none text-emerald-400">
                    {euro(cruscotto.raccolto)}
                  </p>
                </div>
                <div className="text-right">
                  <p
                    className={`font-tech text-[10px] uppercase tracking-[0.15em] ${
                      cruscotto.da_incassare > 0 ? "text-brand-red" : "text-brand-gray"
                    }`}
                  >
                    da ritirare
                  </p>
                  <p
                    className={`mt-1 font-display text-3xl leading-none ${
                      cruscotto.da_incassare > 0 ? "text-brand-red" : "text-brand-gray"
                    }`}
                  >
                    {euro(cruscotto.da_incassare)}
                  </p>
                </div>
              </div>
              {daRicevere && Number(daRicevere.dai_manager) > 0 && (
                <p className="mt-3 text-[12px] leading-relaxed text-white/80">
                  In mano tua{" "}
                  <strong className="text-white">
                    {euro(Number(cruscotto.raccolto) - Number(daRicevere.dai_manager))}
                  </strong>
                  : gli altri <strong className="text-amber-300">{euro(daRicevere.dai_manager)}</strong>{" "}
                  li hanno ritirati i manager e non te li hanno ancora portati.
                </p>
              )}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Tessera n={vendutePagate} etichetta="prevendite vendute" bordo="border-white/25" />
              <Tessera n={cruscotto.entrate} etichetta="già entrate" />
              <Tessera
                n={omaggiVivi}
                etichetta="omaggi"
                colore={omaggiVivi > 0 ? "text-sky-300" : undefined}
                nota={omaggiVivi > 0 ? "entrano senza pagare" : undefined}
              />
              <Tessera
                n={cruscotto.in_attesa}
                etichetta="in attesa di soldi"
                colore={cruscotto.in_attesa > 0 ? "text-amber-300" : undefined}
                nota={cruscotto.in_attesa > 0 ? "così in porta non passano" : undefined}
                bordo={cruscotto.in_attesa > 0 ? "border-amber-400/40" : undefined}
              />
            </div>

            {aiTavoli.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setScheda("tavoli");
                  document.getElementById("schede")?.scrollIntoView({ behavior: "smooth" });
                }}
                className="mt-3 block w-full border border-violet-400/40 px-4 py-3 text-left hover:bg-violet-400/5"
              >
                <p className="font-tech text-[10px] uppercase tracking-[0.15em] text-violet-300">
                  {aiTavoli.length} person{aiTavoli.length === 1 ? "a" : "e"} ai tavoli · entrate{" "}
                  {aiTavoliEntrati}
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-white/80">
                  Non sono omaggi né prevendite: soldi e nomi nella scheda <strong>Tavoli</strong> →
                </p>
              </button>
            )}

            {prenotazioni.length > 0 && (
              <div className="mt-3 border border-sky-400/40 px-4 py-3">
                <p className="font-tech text-[10px] uppercase tracking-[0.15em] text-sky-300">
                  {prenotazioni.length} prenotazion{prenotazioni.length === 1 ? "e" : "i"} · pagano
                  in porta
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-white/80">
                  Entrate {prenotazioniEntrate.length}: la cassa deve avere{" "}
                  <strong className="text-white">{euro(incassatoInPorta)}</strong> da loro.
                </p>
              </div>
            )}

            <div className="mt-3 grid grid-cols-3 gap-3">
              <Riquadro n={cruscotto.consegnate} etichetta="consegnate ai pr" />
              <Riquadro n={cruscotto.da_vendere} etichetta="ancora in mano" />
              <Riquadro n={cruscotto.valide} etichetta="valide" colore="text-emerald-400" />
            </div>

            {daRicevere && Number(daRicevere.totale) > 0 && (
              <div className="mt-3 border border-brand-red/40 bg-brand-red/5 px-4 py-3">
                <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-red">
                  da ricevere in tutto · {euro(daRicevere.totale)}
                </p>
                <p className="mt-2 text-[12px] leading-relaxed text-white/80">
                  <strong>{euro(daRicevere.dai_pr)}</strong> li devono ancora portare i PR ·{" "}
                  <strong>{euro(daRicevere.dai_manager)}</strong> ce li hanno in mano i manager,
                  che li hanno già ritirati per te.
                </p>
                {Number(daRicevere.dai_manager) > 0 && (
                  <button
                    onClick={() => setScheda("manager")}
                    className="mt-3 border border-white/20 px-4 py-2.5 font-tech text-[10px] uppercase tracking-[0.15em] text-white transition-colors hover:border-brand-red"
                  >
                    chi ce li ha →
                  </button>
                )}
              </div>
            )}

            {/* Come si dividono: su Evently era Donne / Uomini */}
            {perFascia.length > 0 && (
              <div className="mt-3 border border-white/10 px-4 py-3">
                <p className="font-tech text-[9px] uppercase tracking-[0.2em] text-brand-gray">
                  per fascia
                </p>
                <div className="mt-2 flex flex-col gap-2">
                  {perFascia.map((f) => (
                    <div key={f.label} className="flex items-baseline justify-between gap-3">
                      <p className="text-sm text-white">
                        {f.label}
                        <span className="ml-2 font-tech text-[10px] text-brand-gray">
                          {euro(f.prezzo)}
                          {f.rimaste !== null ? ` · ne restano ${Math.max(f.rimaste, 0)}` : ""}
                        </span>
                      </p>
                      <p className="flex-shrink-0 font-tech text-[11px] text-white">
                        {f.vendute} <span className="text-brand-gray">· {euro(f.incasso)}</span>
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <p className="mt-3 text-[10px] leading-relaxed text-brand-gray/60">
              {cruscotto.pr_attivi} PR con prevendite in mano
              {cruscotto.pr_in_debito > 0 && `, di cui ${cruscotto.pr_in_debito} devono ancora portare i soldi`}
              . Omaggi, prenotazioni e tavoli sono contati a parte (i tavoli nella loro scheda).
            </p>
          </section>
        )}

        {/* ═══════════ VENDO IO ═══════════ */}
        {ev && fasce.length > 0 && (
          <Link
            href={`/pr/${evento}`}
            className="mt-6 block border-2 border-brand-red bg-brand-red/10 px-5 py-5 transition-colors hover:bg-brand-red/20"
          >
            <p className="font-display text-2xl uppercase leading-none text-white">
              Vendi una prevendita →
            </p>
            <p className="mt-2 text-[12px] leading-relaxed text-white/70">
              La fai tu, a prezzo pieno: niente blocchetti, niente scorte, e il biglietto è
              valido subito. I soldi finiscono già in cassa.
            </p>
          </Link>
        )}

        {/* ═══════════ TAVOLI ═══════════ Luka: "in grande, con un altro colore, così lo vedo subito" */}
        {ev && (
          <button
            type="button"
            onClick={() => {
              setApriTavolo((n) => n + 1);
              setScheda("tavoli");
              setTimeout(
                () => document.getElementById("schede")?.scrollIntoView({ behavior: "smooth" }),
                50,
              );
            }}
            className="mt-3 block w-full border-2 border-violet-400 bg-violet-400/10 px-5 py-5 text-left transition-colors hover:bg-violet-400/20"
          >
            <p className="font-display text-2xl uppercase leading-none text-white">Apri un tavolo →</p>
            <p className="mt-2 text-[12px] leading-relaxed text-white/70">
              Numero, nome, persone e soldi; poi lo dai a un PR che mette i nomi e manda un biglietto a
              testa.
              {aiTavoli.length > 0 && ` Stasera: ${aiTavoli.length} persone ai tavoli.`}
            </p>
          </button>
        )}

        {/* ═══════════ OMAGGI ═══════════
            Luka: *"si puo inserire solo questa opzione e solo per me, gli
            viene generata la prevendita e non serve segnare i soldi da
            nessuna parte"*. Biglietto vero, zero euro, nessun PR di mezzo. */}
        {ev && (
          <section
            className={`mt-3 border-2 px-5 py-5 ${
              omTipo === "prenotazione"
                ? "border-sky-400/50"
                : omTipo === "pr"
                  ? "border-amber-400/50"
                  : "border-emerald-400/40"
            }`}
          >
            <p className="font-display text-2xl uppercase leading-none text-white">
              {omTipo === "prenotazione"
                ? "Prenotazione · paga in cassa"
                : omTipo === "pr"
                  ? "Venduta da un PR · prezzo speciale"
                  : "Regala un ingresso"}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {(["omaggio", "prenotazione", "pr"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => {
                    setOmTipo(t);
                    setOmErrore(null);
                    setOmFatto(null);
                  }}
                  className={`border px-3 py-2.5 font-tech text-[10px] uppercase tracking-[0.15em] ${
                    t === "pr" ? "col-span-2" : ""
                  } ${
                    omTipo === t
                      ? t === "prenotazione"
                        ? "border-sky-400 bg-sky-400/15 text-sky-200"
                        : t === "pr"
                          ? "border-amber-400 bg-amber-400/15 text-amber-200"
                          : "border-emerald-400 bg-emerald-400/15 text-emerald-200"
                      : "border-white/15 text-brand-gray"
                  }`}
                >
                  {t === "omaggio"
                    ? "omaggio · gratis"
                    : t === "prenotazione"
                      ? "prenotazione · paga in cassa"
                      : "venduta da un pr · prezzo speciale"}
                </button>
              ))}
            </div>
            {omTipo === "pr" ? (
              <>
                <p className="mt-3 text-[12px] leading-relaxed text-brand-gray">
                  Per le prevendite che un PR ha venduto fuori dal sito (chi aveva quella di
                  Nabi a 8 €). Il biglietto va a nome del PR, come se l&apos;avesse fatto lui:
                  gli conta come vendita, i soldi li deve portare lui e diventa valido quando li
                  porta. Il suo blocchetto non cala.
                </p>
                <select
                  value={prVenditore}
                  onChange={(e) => setPrVenditore(e.target.value)}
                  className="mt-3 w-full border border-amber-400/50 bg-black px-3 py-3 text-sm text-white outline-none focus:border-amber-300"
                >
                  <option value="">chi l&apos;ha venduta?</option>
                  {pr
                    .filter((x) => x.agganciato !== false)
                    .sort((a, b) => a.alias.localeCompare(b.alias))
                    .map((x) => (
                      <option key={x.pr_id} value={x.pr_id}>
                        {x.alias}
                        {x.nome ? ` · ${x.nome}` : ""}
                      </option>
                    ))}
                </select>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2">
                    <span className="font-tech text-[10px] uppercase tracking-[0.15em] text-amber-300">
                      venduta a
                    </span>
                    <input
                      inputMode="numeric"
                      value={prezzoPr}
                      onChange={(e) => setPrezzoPr(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
                      className="w-16 border border-amber-400/50 bg-black px-2 py-2 text-center text-lg text-white outline-none focus:border-amber-300"
                    />
                    <span className="text-sm text-white">€</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="font-tech text-[10px] uppercase tracking-[0.15em] text-amber-300">
                      scritta
                    </span>
                    <input
                      value={scrittaPr}
                      onChange={(e) => setScrittaPr(e.target.value.toUpperCase().slice(0, 40))}
                      className="w-32 border border-amber-400/50 bg-black px-2 py-2 text-center text-sm text-white outline-none focus:border-amber-300"
                    />
                  </label>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-brand-gray/70">
                  Il PR resta scelto: puoi segnarne diverse di fila. La scritta compare sul
                  biglietto e in porta.
                </p>
              </>
            ) : omTipo === "omaggio" ? (
              <p className="mt-3 text-[12px] leading-relaxed text-brand-gray">
                Solo tu. Esce un biglietto vero, col suo QR, ma a zero euro: non tocca il
                blocchetto di nessun PR e non c&apos;è niente da ritirare. Nei numeri qui sopra
                lo trovi contato a parte, sotto &quot;omaggi&quot;.
              </p>
            ) : (
              <>
                <p className="mt-3 text-[12px] leading-relaxed text-brand-gray">
                  Biglietto vero col suo QR, ma i soldi li prende la cassa: quando lo scansiona
                  esce a tutto schermo &quot;PAGA {prezzoCassa || "…"} €&quot;. Non entra nei conti
                  delle prevendite.
                </p>
                <label className="mt-3 flex items-center gap-3">
                  <span className="font-tech text-[10px] uppercase tracking-[0.15em] text-sky-300">
                    in cassa paga
                  </span>
                  <input
                    inputMode="numeric"
                    value={prezzoCassa}
                    onChange={(e) =>
                      setPrezziCassa({
                        ...prezziCassa,
                        [evento]: e.target.value.replace(/[^0-9]/g, "").slice(0, 3),
                      })
                    }
                    className="w-20 border border-sky-400/50 bg-black px-3 py-2 text-center text-lg text-white outline-none focus:border-sky-300"
                  />
                  <span className="text-sm text-white">€</span>
                </label>
                <p className="mt-1 text-[11px] leading-relaxed text-brand-gray/70">
                  Uguale per tutta la serata. Se lo cambi vale per le prossime: quelle già fatte
                  restano col loro prezzo.
                </p>
              </>
            )}

            <div className="mt-4 grid grid-cols-2 gap-3">
              <input
                value={om.nome}
                onChange={(e) => setOm({ ...om, nome: e.target.value })}
                placeholder="nome"
                className="border border-white/20 bg-black px-3 py-3 text-sm text-white outline-none placeholder:text-brand-gray/40 focus:border-emerald-400"
              />
              <input
                value={om.cognome}
                onChange={(e) => setOm({ ...om, cognome: e.target.value })}
                placeholder="cognome"
                className="border border-white/20 bg-black px-3 py-3 text-sm text-white outline-none placeholder:text-brand-gray/40 focus:border-emerald-400"
              />
              <input
                inputMode="numeric"
                value={om.anno}
                onChange={(e) => setOm({ ...om, anno: e.target.value.replace(/[^0-9]/g, "").slice(0, 4) })}
                placeholder="anno di nascita"
                className="border border-white/20 bg-black px-3 py-3 text-sm text-white outline-none placeholder:text-brand-gray/40 focus:border-emerald-400"
              />
              <input
                inputMode="tel"
                value={om.telefono}
                onChange={(e) => setOm({ ...om, telefono: e.target.value })}
                placeholder="telefono (se vuoi)"
                className="border border-white/20 bg-black px-3 py-3 text-sm text-white outline-none placeholder:text-brand-gray/40 focus:border-emerald-400"
              />
            </div>

            {omErrore && <p className="mt-3 text-[12px] leading-relaxed text-brand-red">{omErrore}</p>}

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                onClick={() => creaOmaggio(false)}
                disabled={lavorando}
                className="border border-emerald-400/60 bg-emerald-400/10 px-5 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-emerald-300 transition-colors hover:bg-emerald-400/20 disabled:opacity-40"
              >
                {lavorando
                  ? "un attimo…"
                  : omTipo === "prenotazione"
                    ? "genera la prenotazione"
                    : omTipo === "pr"
                      ? "genera il biglietto"
                      : "genera l'omaggio"}
              </button>
              {omDoppio && (
                <button
                  onClick={() => creaOmaggio(true)}
                  disabled={lavorando}
                  className="border border-white/20 px-5 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-white transition-colors hover:border-brand-red disabled:opacity-40"
                >
                  è un&apos;altra persona, fallo lo stesso →
                </button>
              )}
            </div>

            {omFatto && (
              <div className="mt-5 border border-emerald-400/50 bg-emerald-400/5 px-4 py-4">
                <p className="font-display text-lg uppercase leading-none text-emerald-300">
                  Fatto · {omFatto.nome} {omFatto.cognome}
                </p>
                {omFatto.euro !== null && (
                  <p className="mt-2 text-[12px] leading-relaxed text-sky-300">
                    Prenotazione: in porta paga {omFatto.euro} €.
                  </p>
                )}
                {omFatto.vendita && (
                  <p className="mt-2 text-[12px] leading-relaxed text-amber-300">
                    {omFatto.vendita.valida
                      ? `Messa sul conto di ${omFatto.vendita.alias}: aveva già portato abbastanza, quindi è valida subito.`
                      : `Messa sul conto di ${omFatto.vendita.alias}: deve portare ${omFatto.vendita.prezzo} € in più. È valida appena li segni come ricevuti.`}
                  </p>
                )}
                {omFatto.under16 && (
                  <p className="mt-2 text-[12px] leading-relaxed text-amber-300">
                    Attenzione: potrebbe avere meno di 16 anni. Nel messaggio qui sotto c&apos;è
                    già la delega da far firmare a un genitore.
                  </p>
                )}
                <p className="mt-2 break-all font-tech text-[11px] text-white/70">
                  {linkBiglietto(omFatto.token)}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    // Col numero scritto sopra si apre la sua chat; senza, si sceglie
                    onClick={() =>
                      apriChatCliente(numeroCliente(omFatto.telefono), testoOmaggio(omFatto))
                    }
                    className="border border-emerald-400/60 px-4 py-2.5 font-tech text-[10px] uppercase tracking-[0.15em] text-emerald-300"
                  >
                    mandalo su whatsapp
                  </button>
                  <button
                    onClick={() => navigator.clipboard?.writeText(testoOmaggio(omFatto))}
                    className="border border-white/20 px-4 py-2.5 font-tech text-[10px] uppercase tracking-[0.15em] text-white"
                  >
                    copia il messaggio
                  </button>
                  <a
                    href={`/biglietto/${omFatto.token}`}
                    target="_blank"
                    rel="noreferrer"
                    className="border border-white/20 px-4 py-2.5 font-tech text-[10px] uppercase tracking-[0.15em] text-white"
                  >
                    vedi il biglietto ↗
                  </a>
                  <button
                    onClick={() => setOmFatto(null)}
                    className="px-2 py-2.5 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray hover:text-white"
                  >
                    fanne un altro
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {ev && fasce.length > 0 && (
          <Link
            href="/admin/porta"
            className="mt-3 block border border-white/20 px-5 py-4 transition-colors hover:border-brand-red"
          >
            <p className="font-display text-lg uppercase leading-none text-white">
              Apri la porta →
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-brand-gray">
              Lo scanner dell&apos;ingresso: valida i biglietti e tiene il conto di chi entra.
            </p>
          </Link>
        )}

        {cruscotto && perFascia.length > 0 && (
          <div className="mt-6">
            {/* I tasti delle ultime prevendite: è l'unico modo in cui un PR
                viene a sapere che si sta chiudendo, e lo sa in percentuale. */}
            {avvisabili.length > 0 && (
              <div className="mt-3 border border-white/10 px-4 py-4">
                <p className="font-tech text-[9px] uppercase tracking-[0.2em] text-brand-gray">
                  avviso ai pr
                </p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-brand-gray/70">
                  Finché non parte niente, i PR non sanno quante prevendite restano.
                  Quando parte, gli compare una percentuale — mai un numero. Lo accendi
                  tu quando vuoi, e se una fascia ha un tetto parte comunque da solo alle
                  ultime {config?.soglia ?? 13}, anche mentre dormi.
                </p>
                <div className="mt-3 flex flex-col gap-2">
                  {avvisabili.map((f) => {
                    const acceso = f.countdown_on || f.countdown_auto;
                    return (
                      <button
                        key={f.id}
                        disabled={lavorando}
                        onClick={() =>
                          f.countdown_on ? spegniCountdown(f) : accendiCountdown(f)
                        }
                        className={`border px-4 py-3 text-left transition-colors disabled:opacity-40 ${
                          acceso
                            ? "border-amber-400/60 bg-amber-400/10"
                            : "border-white/20 hover:border-brand-red"
                        }`}
                      >
                        <span className="block font-display text-lg uppercase leading-none text-white">
                          {acceso
                            ? `${f.label} · al ${f.percentuale}%`
                            : `ultime ${config?.soglia ?? 13} · ${f.label}`}
                        </span>
                        <span className="mt-1 block font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                          {f.countdown_auto
                            ? `partito da solo · ne restano ${Math.max(f.rimaste ?? 0, 0)}`
                            : f.countdown_on
                              ? `acceso da te · ne restano ${Math.max(f.rimaste ?? 0, 0)} · premi per spegnere`
                              : f.rimaste !== null
                                ? `tetto a ${f.stock}, ne restano ${f.rimaste} · premi per far partire l'avviso adesso`
                                : "nessun tetto · premi per far partire l'avviso adesso"}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <button
                  onClick={cambiaSoglia}
                  className="mt-3 font-tech text-[9px] uppercase tracking-[0.2em] text-brand-gray hover:text-white"
                >
                  parte da solo alle ultime {config?.soglia ?? 13} · cambia →
                </button>
              </div>
            )}
          </div>
        )}

        {attesaTotale > 0 && (
          <div className="mt-4 border border-amber-400/40 bg-amber-400/5 px-4 py-3">
            <p className="text-[12px] leading-relaxed text-amber-200">
              <strong>{attesaTotale}</strong> biglietti sono ancora in attesa: quelle persone,
              così, in porta non passano.
            </p>
          </div>
        )}

        {/* Schede */}
        <div id="schede" className="mt-8 flex gap-1 overflow-x-auto border-b border-white/10">
          {(
            [
              ["pr", "PR"],
              ["classifica", "Classifica"],
              ["biglietti", `Biglietti (${biglietti.length})`],
              ["tavoli", "Tavoli"],
              ["registro", "Soldi"],
              ["manager", "Manager"],
              ["prezzi", "Prezzi"],
              ["grafica", "Grafica"],
            ] as const
          ).map(([k, etichetta]) => (
            <button
              key={k}
              onClick={() => setScheda(k)}
              className={`-mb-px flex-shrink-0 whitespace-nowrap border-b-2 px-3 py-3 font-tech text-[10px] uppercase tracking-[0.15em] transition-colors ${
                scheda === k
                  ? "border-brand-red text-white"
                  : "border-transparent text-brand-gray hover:text-white"
              }`}
            >
              {etichetta}
            </button>
          ))}
        </div>

        {scheda === "tavoli" && evento && (
          <div className="mt-5">
            <Tavoli
              key={`${evento}-${apriTavolo}`}
              evento={evento}
              apriSubito={apriTavolo > 0}
              onCambio={carica}
            />
          </div>
        )}

        {scheda === "pr" && (
          <div className="mt-5 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={cerca}
                onChange={(e) => setCerca(e.target.value)}
                placeholder="cerca per nome o numero…"
                className="min-w-[10rem] flex-1 border border-white/15 bg-black px-3 py-3 text-sm text-white placeholder-brand-gray/50 outline-none focus:border-brand-red"
              />
              {cerca && (
                <button
                  onClick={() => setCerca("")}
                  className="border border-white/10 px-3 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray hover:text-white"
                >
                  pulisci
                </button>
              )}
              <button
                disabled={lavorando || !evento}
                onClick={consegnaATutti}
                className="border border-emerald-400/50 px-4 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-emerald-300 transition-colors hover:bg-emerald-400/10 disabled:opacity-30"
              >
                consegna a tutti
              </button>
              <button
                disabled={lavorando || pr.every((x) => x.residue <= 0)}
                onClick={ritiraATutti}
                className="border border-brand-red/50 px-4 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-brand-red transition-colors hover:bg-brand-red/10 disabled:opacity-30"
              >
                ritira a tutti
              </button>
            </div>

            {/* Chi deve ancora portare i soldi, con il tasto per scrivergli. */}
            {(prInDebito.length > 0 || soloDebito) && (
              <button
                onClick={() => setSoloDebito((v) => !v)}
                className={`flex items-center justify-between gap-3 border px-4 py-3 text-left transition-colors ${
                  soloDebito
                    ? "border-brand-red bg-brand-red/10"
                    : "border-brand-red/40 hover:bg-brand-red/5"
                }`}
              >
                <span className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-red">
                  {soloDebito
                    ? "← tutti i pr"
                    : `chi deve ancora i soldi · ${prInDebito.length} pr`}
                </span>
                <span className="font-display text-xl leading-none text-brand-red">
                  {euro(totaleDebito)}
                </span>
              </button>
            )}
            {soloDebito && (
              <p className="text-[11px] leading-relaxed text-brand-gray">
                Il tasto verde apre WhatsApp col promemoria già scritto: lo ritocchi e premi invio.
                {prInDebito.length === 0 && " Nessuno deve più niente su questa serata."}
              </p>
            )}

            {libera && !libera.omaggio && !soloDebito && ev && !ev.passato && (
              <div
                className={`mt-1 border px-4 py-3 ${
                  libera.aperta ? "border-emerald-400/50 bg-emerald-400/5" : "border-white/15"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p
                      className={`font-tech text-[10px] uppercase tracking-[0.2em] ${
                        libera.aperta ? "text-emerald-300" : "text-brand-gray"
                      }`}
                    >
                      iscrizione libera dei pr · {libera.aperta ? "accesa" : "spenta"}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-white/70">
                      {libera.aperta
                        ? `Ogni PR approvato si iscrive da solo a questa serata e riceve ${iniziali || 5} prevendite.`
                        : "Accendila e i PR approvati si iscrivono da soli, con le prime prevendite, senza che tu li agganci uno a uno."}
                      {libera.da_soli > 0 && (
                        <span className="text-emerald-300">
                          {" "}
                          Iscritti da soli: {libera.da_soli}.
                        </span>
                      )}
                    </p>
                  </div>
                  <button
                    onClick={cambiaIscrizioneLibera}
                    className={`flex-shrink-0 border px-4 py-3 font-tech text-[10px] uppercase tracking-[0.2em] transition-colors ${
                      libera.aperta
                        ? "border-white/20 text-brand-gray hover:text-white"
                        : "border-emerald-400/60 text-emerald-300 hover:bg-emerald-400/10"
                    }`}
                  >
                    {libera.aperta ? "spegni" : "accendi"}
                  </button>
                </div>
              </div>
            )}

            {agganci !== null && (
              <p className="font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                agganciati a questa serata:{" "}
                <span className="text-white">{pr.filter((x) => x.agganciato !== false).length}</span>{" "}
                su {pr.length} PR · vendono solo qui
              </p>
            )}

            {prVisibili.map((x, i) => (
              <div key={x.pr_id}>
                {!soloDebito && x.agganciato === false && prVisibili[i - 1]?.agganciato !== false && (
                  <p className="mb-2 mt-3 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                    non agganciati a questa serata · qui non vendono
                  </p>
                )}
              <div className={`border ${x.agganciato === false ? "border-white/5 opacity-60" : "border-white/10"}`}>
                <button
                  onClick={() => setAperto(aperto === x.pr_id ? null : x.pr_id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm text-white">
                      {x.alias}
                      {x.nome && <span className="ml-2 text-brand-gray">{x.nome}</span>}
                      {x.numero != null && (
                        <span className="ml-2 font-tech text-[10px] text-brand-gray/50">
                          #{String(x.numero).padStart(4, "0")}
                        </span>
                      )}
                    </p>
                    <p className="mt-1 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                      {x.agganciato === false && (
                        <span className="mr-2 text-brand-red">non agganciato</span>
                      )}
                      {x.vendute}/{x.assegnate} vendute
                      {x.in_attesa > 0 && (
                        <span className="ml-2 text-amber-300">{x.in_attesa} in attesa</span>
                      )}
                    </p>
                  </div>
                  <div className="flex-shrink-0 text-right">
                    <p
                      className={`font-display text-xl leading-none ${
                        x.mancante > 0 ? "text-brand-red" : "text-emerald-400"
                      }`}
                    >
                      {euro(x.mancante)}
                    </p>
                    <p className="font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                      da avere
                    </p>
                  </div>
                </button>

                {x.mancante > 0 && <div className="-mt-1 px-4 pb-3">{scriviSoldi(x)}</div>}

                {aperto === x.pr_id && (
                  <div className="border-t border-white/10 px-4 py-4">
                    {agganci !== null && (
                      <div className="mb-4 border-b border-white/5 pb-4">
                        <p className="mb-2 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                          vende per · tocca una serata per agganciarla o sganciarla
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {serateFuture.map((s) => {
                            const si = (agganci[x.pr_id] ?? []).includes(s.event_id);
                            return (
                              <button
                                key={s.event_id}
                                disabled={lavorando}
                                onClick={() => aggancia(x, s.event_id, !si)}
                                className={`border px-3 py-2 text-left font-tech text-[10px] uppercase tracking-[0.1em] transition-colors disabled:opacity-40 ${
                                  si
                                    ? "border-emerald-400/60 bg-emerald-400/10 text-emerald-200"
                                    : "border-white/15 text-brand-gray hover:border-white/40 hover:text-white"
                                }`}
                              >
                                {si ? "✓ " : "+ "}
                                {s.nome}
                                <span className="ml-1 text-white/40">
                                  {new Date(s.starts_at).toLocaleDateString("it-IT", {
                                    day: "numeric",
                                    month: "short",
                                  })}
                                </span>
                              </button>
                            );
                          })}
                          {serateFuture.length === 0 && (
                            <span className="text-[11px] text-brand-gray">
                              Nessuna serata in programma.
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                        consegna
                      </span>
                      {[5, 10, 20, 50].map((n) => (
                        <button
                          key={n}
                          disabled={lavorando || x.agganciato === false}
                          title={
                            x.agganciato === false
                              ? "Non è agganciato a questa serata: agganciaglielo qui sopra"
                              : undefined
                          }
                          onClick={() => assegna(x.pr_id, n)}
                          className="border border-white/20 px-3 py-2 font-tech text-[10px] text-white transition-colors hover:border-brand-red disabled:opacity-40"
                        >
                          +{n}
                        </button>
                      ))}
                      <button
                        disabled={lavorando || x.residue <= 0}
                        onClick={() => assegna(x.pr_id, -Math.min(5, x.residue))}
                        className="border border-white/10 px-3 py-2 font-tech text-[10px] text-brand-gray transition-colors hover:border-brand-red hover:text-white disabled:opacity-30"
                      >
                        ritira 5
                      </button>
                      <button
                        disabled={lavorando || x.residue <= 0}
                        onClick={() => ritiraTutto(x)}
                        className="border border-white/10 px-3 py-2 font-tech text-[10px] text-brand-gray transition-colors hover:border-brand-red hover:text-white disabled:opacity-30"
                      >
                        ritira tutte
                      </button>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-3 border-t border-white/5 pt-4">
                      <div>
                        <p className="font-display text-lg leading-none text-white">{x.residue}</p>
                        <p className="font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                          in mano
                        </p>
                      </div>
                      <div>
                        <p className="font-display text-lg leading-none text-white">
                          {euro(x.dovuto)}
                        </p>
                        <p className="font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                          ha venduto
                        </p>
                      </div>
                      <div>
                        <p className="font-display text-lg leading-none text-white">
                          {euro(x.consegnato)}
                        </p>
                        <p className="font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                          ha portato
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <div className="flex items-center border border-white/20 focus-within:border-brand-red">
                        <input
                          inputMode="decimal"
                          value={importi[x.pr_id] ?? ""}
                          onChange={(e) =>
                            setImporti((v) => ({ ...v, [x.pr_id]: e.target.value }))
                          }
                          placeholder={Math.max(x.mancante, 0).toFixed(0)}
                          className="w-24 bg-transparent px-3 py-3 text-sm text-white placeholder-brand-gray/40 outline-none"
                        />
                        <span className="pr-3 font-tech text-[11px] text-brand-gray">€</span>
                      </div>
                      <button
                        disabled={lavorando}
                        onClick={() => incassa(x)}
                        className="bg-brand-red px-4 py-3 text-[11px] font-semibold uppercase tracking-widest text-white disabled:opacity-40"
                      >
                        ho ricevuto i soldi
                      </button>
                      {x.in_attesa > 0 && (
                        <button
                          disabled={lavorando}
                          onClick={() => attivaTutto(x)}
                          className="border border-white/20 px-4 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-white transition-colors hover:border-brand-red disabled:opacity-40"
                        >
                          attiva lo stesso · resta a debito
                        </button>
                      )}
                    </div>

                    {(() => {
                      const ing = ingressi.find((i) => i.pr_id === x.pr_id);
                      if (!ing) return null;
                      return (
                        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-white/5 pt-4">
                          <div className="min-w-0 flex-1">
                            <p className="font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                              suo ingresso
                            </p>
                            <p
                              className={`mt-0.5 text-sm ${
                                ing.usato_at
                                  ? "text-brand-gray"
                                  : ing.attivo
                                    ? "text-emerald-400"
                                    : "text-white"
                              }`}
                            >
                              {ing.usato_at
                                ? "già entrato"
                                : ing.attivo
                                  ? ing.forzato
                                    ? "attivo (acceso da te)"
                                    : "attivo"
                                  : "non ancora attivo"}
                            </p>
                          </div>
                          <button
                            disabled={lavorando}
                            onClick={() => forzaIngresso(ing)}
                            className="border border-white/20 px-3 py-2 font-tech text-[10px] uppercase tracking-[0.2em] text-white transition-colors hover:border-brand-red disabled:opacity-40"
                          >
                            {ing.forzato ? "togli l'eccezione" : "accendi lo stesso"}
                          </button>
                        </div>
                      );
                    })()}

                    <p className="mt-3 text-[11px] leading-relaxed text-brand-gray/70">
                      Il quadratino vuoto vale tutto quello che deve ({euro(Math.max(x.mancante, 0))}).
                      Scrivici dentro una cifra se ti porta solo una parte: diventano validi i
                      biglietti che quella cifra copre, dal più vecchio, e il resto gli resta
                      segnato come debito.
                      {x.in_attesa > 0 &&
                        " Se ti fidi e vuoi farli valere subito senza aver preso niente, usa il tasto accanto: il debito resta scritto lo stesso."}
                    </p>

                    {(() => {
                      // L'alias è unico, e admin_presales porta quello.
                      const suoi = biglietti.filter((b) => b.pr_alias === x.alias);
                      const quanti = (stato: string) => suoi.filter((b) => b.stato === stato).length;
                      return (
                        <div className="mt-4 border-t border-white/5 pt-4">
                          <p className="font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                            i nomi che ha messo · questa serata ·{" "}
                            <span className="text-white">{suoi.length}</span>
                          </p>
                          {suoi.length > 0 && (
                            <p className="mt-1 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray/70">
                              <span className="text-emerald-400">{quanti("attiva")} validi</span>
                              {quanti("in_attesa") > 0 && (
                                <span className="text-amber-300"> · {quanti("in_attesa")} in attesa</span>
                              )}
                              {quanti("usata") > 0 && ` · ${quanti("usata")} entrati`}
                              {quanti("annullata") > 0 && ` · ${quanti("annullata")} annullati`}
                            </p>
                          )}
                          <div className="mt-3 flex flex-col gap-2">
                            {suoi.map((b) => (
                              <RigaBiglietto
                                key={b.id}
                                b={b}
                                onAnnulla={annulla}
                                messaggio={messaggioCliente}
                                conPr={false}
                              />
                            ))}
                            {suoi.length === 0 && (
                              <p className="text-[12px] text-brand-gray">
                                Ancora nessun nome su questa serata.
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
              </div>
            ))}

            {!cercato && !soloDebito && prNonAgganciati.length > 0 && (
              <button
                onClick={() => setMostraNonAgganciati((v) => !v)}
                className="border border-white/10 px-4 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray transition-colors hover:text-white"
              >
                {mostraNonAgganciati
                  ? "nascondi i non agganciati"
                  : `mostra i non agganciati a questa serata (${prNonAgganciati.length})`}
              </button>
            )}

            {pr.length === 0 && (
              <p className="border border-white/10 px-4 py-6 text-center text-[12px] text-brand-gray">
                Nessuna crew approvata: i PR escono da /admin/crew.
              </p>
            )}
          </div>
        )}

        {scheda === "prezzi" && (
          <div className="mt-5">
            <div className="flex flex-col gap-2">
              {fasce.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-3 border border-white/10 px-4 py-3"
                >
                  <div>
                    <p className={`text-sm ${f.nascosta ? "text-brand-gray line-through" : "text-white"}`}>
                      {f.label}
                    </p>
                    <p className="mt-1 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                      {euro(f.price)}
                      {f.nascosta
                        ? ` · nascosta ai pr · ${f.vendute ?? 0} già fatte`
                        : f.countdown_on
                        ? ` · countdown acceso, ne restano ${Math.max(f.rimaste ?? 0, 0)}`
                        : f.stock !== null
                          ? ` · tetto ${f.stock}, ne restano ${Math.max(f.rimaste ?? 0, 0)}`
                          : " · senza tetto"}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <button
                      disabled={lavorando}
                      onClick={() => nascondiFascia(f)}
                      className={`font-tech text-[10px] uppercase tracking-[0.15em] disabled:opacity-40 ${
                        f.nascosta ? "text-amber-300 hover:text-white" : "text-brand-gray hover:text-white"
                      }`}
                    >
                      {f.nascosta ? "rimetti in vendita" : "nascondi ai pr"}
                    </button>
                    <button
                      disabled={lavorando}
                      onClick={() => cambiaTetto(f)}
                      className={`font-tech text-[10px] uppercase tracking-[0.15em] disabled:opacity-40 ${
                        f.esaurita ? "text-amber-300 hover:text-white" : "text-brand-gray hover:text-white"
                      }`}
                    >
                      {f.stock !== null ? "cambia tetto" : "metti un tetto"}
                    </button>
                    <button
                      onClick={() => eliminaFascia(f.id)}
                      className="font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray hover:text-brand-red"
                    >
                      togli
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 border border-white/10 px-4 py-4">
              <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray">
                aggiungi una fascia
              </p>
              <div className="mt-3 flex flex-wrap gap-3">
                <input
                  placeholder="nome (es. Donna)"
                  value={nuovaLabel}
                  onChange={(e) => setNuovaLabel(e.target.value)}
                  className="min-w-[8rem] flex-1 border-b border-white/20 bg-transparent pb-2 text-sm text-white placeholder-brand-gray/50 outline-none focus:border-brand-red"
                />
                <input
                  placeholder="prezzo"
                  value={nuovoPrezzo}
                  onChange={(e) => setNuovoPrezzo(e.target.value)}
                  className="w-24 border-b border-white/20 bg-transparent pb-2 text-sm text-white placeholder-brand-gray/50 outline-none focus:border-brand-red"
                />
                <input
                  placeholder="tetto (vuoto = nessuno)"
                  value={nuovoStock}
                  onChange={(e) => setNuovoStock(e.target.value)}
                  className="w-40 border-b border-white/20 bg-transparent pb-2 text-sm text-white placeholder-brand-gray/50 outline-none focus:border-brand-red"
                />
              </div>
              <button
                disabled={!nuovaLabel.trim() || !nuovoPrezzo.trim()}
                onClick={async () => {
                  await salvaFascia(null, nuovaLabel, nuovoPrezzo, nuovoStock);
                  setNuovaLabel("");
                  setNuovoPrezzo("");
                  setNuovoStock("");
                }}
                className="mt-4 bg-brand-red px-4 py-3 text-[11px] font-semibold uppercase tracking-widest text-white disabled:opacity-40"
              >
                aggiungi
              </button>
              <p className="mt-3 text-[10px] leading-relaxed text-brand-gray/60">
                Il prezzo finisce dentro il biglietto al momento della vendita: se lo cambi
                dopo, i biglietti già fatti restano com&apos;erano.
              </p>
            </div>
          </div>
        )}

        {scheda === "grafica" && ev && (
          <>
            <SlotGrafica
              evento={evento}
              chiave={grafica.key}
              versione={grafica.v}
              pos={qrPos}
              onSposta={setQrPos}
              onSalvaPos={async (v) => {
                const supabase = createClient();
                const { error } = await supabase.rpc("admin_set_event_qr", {
                  p_id: evento,
                  p_pos: v,
                });
                return error ? error.message : null;
              }}
              onFatto={() => caricaEvento(evento)}
            />

            {/* Il modulo per gli under 16: cambia da locale a locale,
                perché cambia la società che tratta i dati. */}
            <div className="mt-5 border border-white/10 px-4 py-4">
              <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray">
                modulo per gli under 16
              </p>
              <p className="mt-2 text-[11px] leading-relaxed text-brand-gray/70">
                Chi compra una prevendita per un ragazzo sotto i 16 anni se lo scarica dal
                biglietto, già pronto da stampare. Scegli quello del locale dove si fa la
                serata: i due hanno società diverse, e l&apos;informativa privacy non è la stessa.
              </p>

              <div className="mt-3 flex flex-col gap-2">
                {[
                  { url: "/moduli/delega-papion.pdf", nome: "PAPI ON THE BEACH", soc: "QFB SRL" },
                  { url: "/moduli/delega-pr1me.pdf", nome: "PR1ME CLUB", soc: "EXO SRLS" },
                ].map((m) => (
                  <button
                    key={m.url}
                    disabled={lavorando}
                    onClick={async () => {
                      const supabase = createClient();
                      await supabase.rpc("admin_set_event_delega", {
                        p_id: evento,
                        p_url: delega === m.url ? null : m.url,
                      });
                      await caricaEvento(evento);
                    }}
                    className={`border px-4 py-3 text-left transition-colors ${
                      delega === m.url
                        ? "border-emerald-400/60 bg-emerald-400/5"
                        : "border-white/15 hover:border-white/40"
                    }`}
                  >
                    <span className="block text-sm text-white">
                      {m.nome}
                      {delega === m.url && (
                        <span className="ml-2 font-tech text-[9px] uppercase text-emerald-400">
                          in uso
                        </span>
                      )}
                    </span>
                    <span className="block font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                      {m.soc}
                    </span>
                  </button>
                ))}
              </div>

              {delega ? (
                <a
                  href={delega}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-block border border-white/20 px-4 py-2.5 font-tech text-[10px] uppercase tracking-[0.2em] text-white"
                >
                  guarda il modulo →
                </a>
              ) : (
                <p className="mt-3 text-[11px] text-amber-300">
                  Nessun modulo impostato: a un under 16 il biglietto dirà di chiederlo a chi
                  gliel&apos;ha venduto.
                </p>
              )}
            </div>
          </>
        )}

        {scheda === "manager" && (
          <div className="mt-5">
            <div className="border border-white/10 px-4 py-4">
              <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray">
                account manager
              </p>
              <p className="mt-2 text-[11px] leading-relaxed text-brand-gray/70">
                Le persone che lavorano al posto tuo: stanno in porta, consegnano prevendite ai
                PR (anche a sé stessi) e ritirano i contanti. Quello che ritirano resta scritto
                a loro nome finché non te lo portano, e tu lo segni qui. Non possono fare
                omaggi, annullare biglietti, né vedere il cruscotto o le scorte.
              </p>
            </div>

            <div className="mt-4 flex flex-col gap-2">
              {managers.map((m) => (
                <div
                  key={m.profile_id}
                  className={`border px-4 py-3 ${
                    m.attivo ? "border-white/15" : "border-white/5 opacity-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-white">
                        {m.alias}
                        {m.numero ? (
                          <span className="ml-2 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                            #{m.numero}
                          </span>
                        ) : null}
                        {!m.attivo && (
                          <span className="ml-2 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                            revocato
                          </span>
                        )}
                      </p>
                      {m.nome && <p className="truncate text-[11px] text-brand-gray">{m.nome}</p>}
                      <p className="mt-1 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                        ritirati {euro(m.raccolto ?? 0)} · portati {euro(m.consegnato ?? 0)}
                      </p>
                    </div>
                    <div className="flex-shrink-0 text-right">
                      <p
                        className={`font-display text-2xl leading-none ${
                          Number(m.in_mano) > 0 ? "text-amber-300" : "text-emerald-400"
                        }`}
                      >
                        {euro(m.in_mano ?? 0)}
                      </p>
                      <p className="font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                        ha in mano
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input
                      inputMode="decimal"
                      value={ricevo[m.profile_id] ?? ""}
                      onChange={(e) =>
                        setRicevo((r) => ({ ...r, [m.profile_id]: e.target.value }))
                      }
                      placeholder={`tutto (${Number(m.in_mano ?? 0).toFixed(0)})`}
                      className="w-32 border border-white/20 bg-transparent px-3 py-2.5 text-sm text-white placeholder:text-brand-gray/50"
                    />
                    <button
                      onClick={() => ricevoDa(m)}
                      disabled={lavorando || Number(m.in_mano ?? 0) <= 0}
                      className="bg-brand-red px-4 py-2.5 text-[11px] font-semibold uppercase tracking-widest text-white disabled:opacity-40"
                    >
                      me li ha portati
                    </button>
                    <button
                      onClick={() => nominaManager(m.profile_id, !m.attivo, m.alias)}
                      disabled={lavorando}
                      className="border border-white/10 px-3 py-2.5 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray transition-colors hover:border-brand-red/40 hover:text-brand-red"
                    >
                      {m.attivo ? "togli il ruolo" : "rimettilo"}
                    </button>
                  </div>
                </div>
              ))}

              {managers.length === 0 && (
                <p className="border border-white/10 px-4 py-6 text-center text-[12px] leading-relaxed text-brand-gray">
                  Nessun manager. Se hai appena incollato{" "}
                  <strong className="text-white">32_account_manager.sql</strong> e qui è vuoto,
                  vuol dire che i tre nomi non combaciavano con quelli scritti sul sito:
                  nominali qui sotto.
                </p>
              )}
            </div>

            {/* Nominarne uno: si sceglie fra i PR approvati */}
            <div className="mt-6 border border-white/10 px-4 py-4">
              <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray">
                nomina un manager
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const scelto = pr.find((x) => x.pr_id === e.target.value);
                    e.target.value = "";
                    if (scelto) nominaManager(scelto.pr_id, true, scelto.alias);
                  }}
                  className="flex-1 border border-white/20 bg-black px-3 py-2.5 text-sm text-white"
                >
                  <option value="">scegli un PR…</option>
                  {pr
                    .filter((x) => !managers.some((m) => m.profile_id === x.pr_id && m.attivo))
                    .map((x) => (
                      <option key={x.pr_id} value={x.pr_id}>
                        {x.alias}
                        {x.nome ? ` · ${x.nome}` : ""}
                        {x.numero ? ` · #${x.numero}` : ""}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {/* Il registro dei loro movimenti */}
            {movAm.length > 0 && (
              <div className="mt-6">
                <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray">
                  movimenti dei manager
                </p>
                <div className="mt-3 flex flex-col gap-1.5">
                  {movAm.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-baseline justify-between gap-3 border border-white/10 px-3 py-2"
                    >
                      <span className="min-w-0 truncate text-[12px] text-white">
                        {m.manager}
                        <span className="text-brand-gray">
                          {" "}
                          {m.tipo === "consegna" ? "→ direzione" : `← ${m.da}`}
                        </span>
                      </span>
                      <span
                        className={`flex-shrink-0 text-sm ${
                          Number(m.importo) > 0 ? "text-emerald-400" : "text-brand-gray"
                        }`}
                      >
                        {Number(m.importo) > 0 ? "+" : ""}
                        {euro(m.importo)}
                      </span>
                      <button
                        onClick={() => stornaAm(m)}
                        disabled={lavorando}
                        className="flex-shrink-0 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray hover:text-brand-red"
                      >
                        storna
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {scheda === "registro" && (
          <div className="mt-5">
            {/* Il controllo: i conti tornano? */}
            <div className="border border-white/10 px-4 py-4">
              <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray">
                i conti tornano?
              </p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-brand-gray/70">
                Rifatti da zero partendo dalle righe, non da un totale salvato. Da guardare
                a fine serata prima di chiudere la cassa.
              </p>

              <div className="mt-4 flex flex-col gap-2">
                {conti.map((c) => {
                  const allarme = c.nota.startsWith("⚠️");
                  return (
                    <div
                      key={c.pr_alias}
                      className={`border px-3 py-3 ${
                        allarme ? "border-brand-red/50 bg-brand-red/5" : "border-white/10"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="truncate text-sm text-white">
                          {c.pr_alias}
                          {c.pr_nome && (
                            <span className="ml-2 text-brand-gray">{c.pr_nome}</span>
                          )}
                        </p>
                        <p
                          className={`flex-shrink-0 font-display text-lg leading-none ${
                            c.differenza > 0
                              ? "text-brand-red"
                              : c.differenza < 0
                                ? "text-amber-300"
                                : "text-emerald-400"
                          }`}
                        >
                          {euro(c.differenza)}
                        </p>
                      </div>
                      <p className="mt-1 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                        {c.biglietti} biglietti · venduto {euro(c.valore_venduto)} · portato{" "}
                        {euro(c.soldi_portati)}
                      </p>
                      <p
                        className={`mt-1 text-[11px] ${
                          allarme ? "text-brand-red" : "text-brand-gray/70"
                        }`}
                      >
                        {c.nota}
                      </p>
                    </div>
                  );
                })}

                {conti.length === 0 && (
                  <p className="px-3 py-4 text-center text-[12px] text-brand-gray">
                    Ancora nessun movimento per questa serata.
                  </p>
                )}
              </div>
            </div>

            {/* Il registro vero e proprio */}
            <div className="mt-5 flex items-center justify-between gap-3">
              <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray">
                registro · {registro.length} movimenti
              </p>
              <button
                onClick={scaricaRegistro}
                disabled={registro.length === 0}
                className="border border-white/20 px-4 py-2.5 font-tech text-[10px] uppercase tracking-[0.2em] text-white transition-colors hover:border-brand-red disabled:opacity-40"
              >
                scarica il registro
              </button>
            </div>

            <p className="mt-2 text-[11px] leading-relaxed text-brand-gray/70">
              Niente qui dentro si cancella: gli sbagli si correggono scrivendo il movimento
              contrario, e resta scritto tutto. Scarica il file dopo ogni serata e tienilo
              fuori dal sito.
            </p>

            <div className="mt-4 flex flex-col gap-2">
              {registro.map((m) => (
                <div key={m.id + m.quando} className="border border-white/10 px-3 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-sm text-white">
                      <span
                        className={
                          m.tipo === "incasso"
                            ? "text-emerald-400"
                            : m.tipo === "vendita direzione"
                              ? "text-brand-red"
                              : "text-brand-gray"
                        }
                      >
                        {m.tipo}
                      </span>
                      <span className="ml-2">{m.pr_alias}</span>
                    </p>
                    <p className="flex-shrink-0 font-tech text-[12px] text-white">
                      {m.importo !== null
                        ? euro(m.importo)
                        : `${(m.biglietti ?? 0) > 0 ? "+" : ""}${m.biglietti} prev.`}
                    </p>
                  </div>
                  <p className="mt-1 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                    {new Date(m.quando).toLocaleString("it-IT")}
                    {m.segnato_da ? ` · ${m.segnato_da}` : ""}
                  </p>
                  {m.nota && (
                    <p className="mt-1 text-[11px] text-brand-gray/80">{m.nota}</p>
                  )}
                  {m.tipo === "incasso" && (
                    <button
                      onClick={() => storna(m)}
                      disabled={lavorando}
                      className="mt-2 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray hover:text-brand-red disabled:opacity-40"
                    >
                      storna
                    </button>
                  )}
                </div>
              ))}

              {registro.length === 0 && (
                <p className="border border-white/10 px-4 py-6 text-center text-[12px] text-brand-gray">
                  Nessun movimento. Compare tutto qui: consegne, incassi, vendite tue.
                </p>
              )}
            </div>
          </div>
        )}

        {/* La classifica: Luka la chiede da sempre, ed è anche il modo
            più veloce per vedere chi non ha ancora mosso un dito. Ci sono
            tutti i PR della serata, non solo quelli che hanno venduto. */}
        {scheda === "classifica" && (
          <div className="mt-5">
            {/* Due classifiche (30 set): la serata riparte da zero a ogni
                evento, le stelle non si azzerano mai. */}
            <div className="mb-4 grid grid-cols-2 gap-2">
              {(
                [
                  ["serata", "questa serata"],
                  ["stelle", "stelle · da sempre"],
                ] as const
              ).map(([k, etichetta]) => (
                <button
                  key={k}
                  onClick={() => setVistaClassifica(k)}
                  className={`border py-2.5 font-tech text-[10px] uppercase tracking-[0.2em] transition-colors ${
                    vistaClassifica === k
                      ? "border-brand-red bg-brand-red/10 text-white"
                      : "border-white/15 text-brand-gray hover:text-white"
                  }`}
                >
                  {etichetta}
                </button>
              ))}
            </div>

            {vistaClassifica === "stelle" ? (
              punti === null ? (
                <p className="border border-white/10 px-4 py-6 text-center text-[12px] leading-relaxed text-brand-gray">
                  Le stelle compaiono quando è incollato{" "}
                  <span className="text-white">supabase/38_punti_pr.sql</span> nel SQL Editor.
                </p>
              ) : (
                <>
                  <p className="text-[11px] leading-relaxed text-brand-gray">
                    {PUNTI_PER_VENDITA} punti a prevendita, tutte le serate. Ogni PR vede solo i
                    suoi: questa classifica la vedi solo tu.
                  </p>
                  <div className="mt-3 grid grid-cols-5 gap-2">
                    {SOGLIE_STELLE.map((s, i) => (
                      <div key={s} className="border border-white/10 px-1 py-3 text-center">
                        <p
                          className={`font-display text-2xl leading-none ${
                            almeno[i] > 0 ? "text-white" : "text-white/30"
                          }`}
                        >
                          {almeno[i]}
                        </p>
                        <p className="mt-1 font-tech text-[9px] uppercase tracking-[0.1em] text-brand-red">
                          {i + 1}ª ★
                        </p>
                        <p className="font-tech text-[8px] tabular-nums text-white/35">
                          {fmtPunti(s)}
                        </p>
                      </div>
                    ))}
                  </div>
                  <p className="mt-1.5 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                    quanti pr hanno preso almeno quella stella
                  </p>

                  {conPunti.length === 0 ? (
                    <p className="mt-4 border border-white/10 px-4 py-6 text-center text-[12px] text-brand-gray">
                      Nessun PR ha ancora punti.
                    </p>
                  ) : (
                    <div className="mt-4 flex flex-col gap-2">
                      {conPunti.map((x, i) => {
                        const st = statoStelle(x.vendite);
                        return (
                          <div key={x.pr_id} className="border border-white/10 px-4 py-3">
                            <div className="flex items-baseline justify-between gap-3">
                              <p className="min-w-0 truncate text-sm text-white">
                                <span className="mr-2 font-tech text-[11px] text-brand-gray">
                                  {i + 1}°
                                </span>
                                {x.alias}
                                {x.nome && (
                                  <span className="ml-2 text-[11px] text-brand-gray">{x.nome}</span>
                                )}
                              </p>
                              <p className="flex-shrink-0 font-display text-2xl leading-none text-white">
                                {fmtPunti(st.punti)}
                              </p>
                            </div>
                            <div className="mt-2 flex items-center justify-between gap-3">
                              <CinqueStelle vendite={x.vendite} grandezza="w-4" />
                              <p className="text-right font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                                {st.prossima === null
                                  ? "tutte e cinque"
                                  : `${ORDINALI[st.stelle]} a ${fmtPunti(st.prossima)} · mancano ${st.mancano}`}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {punti.length > conPunti.length && (
                    <p className="mt-3 text-[11px] text-brand-gray">
                      {punti.length - conPunti.length} PR ancora a zero punti.
                    </p>
                  )}
                </>
              )
            ) : classifica.length === 0 ? (
              <p className="border border-white/10 px-4 py-6 text-center text-[12px] text-brand-gray">
                Nessun PR su questa serata: consegna qualche blocchetto dalla scheda PR.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-3">
                  <Riquadro n={vendutePr} etichetta="vendute dai pr" forte />
                  <Riquadro
                    n={pr.length > 0 ? (vendutePr / pr.length).toFixed(1) : "0"}
                    etichetta="media a testa"
                  />
                  <Riquadro
                    n={prFermi}
                    etichetta="fermi a zero"
                    colore={prFermi > 0 ? "text-brand-red" : "text-emerald-400"}
                  />
                </div>

                <div className="mt-4 flex flex-col gap-2">
                  {classifica.map((x, i) => {
                    const quota = migliore > 0 ? Math.round((x.vendute / migliore) * 100) : 0;
                    const podio = i < 3 && x.vendute > 0;
                    return (
                      <div
                        key={x.pr_id}
                        className={`border px-4 py-3 ${
                          podio ? "border-brand-red/50 bg-brand-red/5" : "border-white/10"
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="min-w-0 truncate text-sm text-white">
                            <span
                              className={`mr-2 font-tech text-[11px] ${
                                podio ? "text-brand-red" : "text-brand-gray"
                              }`}
                            >
                              {i + 1}°
                            </span>
                            {x.alias}
                            {x.nome && (
                              <span className="ml-2 text-[11px] text-brand-gray">{x.nome}</span>
                            )}
                          </p>
                          <p className="flex-shrink-0 font-display text-2xl leading-none text-white">
                            {x.vendute}
                          </p>
                        </div>

                        <div className="mt-2.5 h-1.5 w-full bg-white/10">
                          <div
                            className={`h-1.5 ${podio ? "bg-brand-red" : "bg-white/30"}`}
                            style={{ width: `${quota}%` }}
                          />
                        </div>

                        <p className="mt-2 font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
                          {puntiSerata.has(x.pr_id) &&
                            `${fmtPunti((puntiSerata.get(x.pr_id) ?? 0) * PUNTI_PER_VENDITA)} punti · `}
                          {x.entrate} entrate · {euro(x.dovuto)} generati ·{" "}
                          {x.mancante > 0 ? (
                            <span className="text-brand-red">{euro(x.mancante)} da portare</span>
                          ) : (
                            <span className="text-emerald-400">in pari</span>
                          )}
                          {x.residue > 0 ? ` · ${x.residue} ancora in mano` : ""}
                        </p>
                        {x.mancante > 0 && <div className="mt-2.5">{scriviSoldi(x)}</div>}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {scheda === "biglietti" && (
          <div className="mt-5 flex flex-col gap-2">
            {biglietti.length > 0 && (
              <div className="flex items-center gap-2">
                <input
                  value={cercaNomi}
                  onChange={(e) => setCercaNomi(e.target.value)}
                  placeholder="cerca per nome, cognome, PR o telefono…"
                  className="min-w-0 flex-1 border border-white/15 bg-black px-3 py-3 text-sm text-white placeholder-brand-gray/50 outline-none focus:border-brand-red"
                />
                {cercaNomi && (
                  <button
                    onClick={() => setCercaNomi("")}
                    className="border border-white/10 px-3 py-3 font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray hover:text-white"
                  >
                    pulisci
                  </button>
                )}
              </div>
            )}
            {cercaNomi.trim() && (
              <p className="font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                trovati <span className="text-white">{bigliettiTrovati.length}</span> su{" "}
                {biglietti.length} · solo questa serata
              </p>
            )}

            {bigliettiTrovati.map((b) => (
              <RigaBiglietto key={b.id} b={b} onAnnulla={annulla} messaggio={messaggioCliente} />
            ))}

            {biglietti.length > 0 && bigliettiTrovati.length === 0 && (
              <p className="border border-white/10 px-4 py-6 text-center text-[12px] text-brand-gray">
                Nessun biglietto con «{cercaNomi.trim()}» su questa serata. Se è di
                un&apos;altra, scegli la serata in alto.
              </p>
            )}

            {biglietti.length === 0 && (
              <p className="border border-white/10 px-4 py-6 text-center text-[12px] text-brand-gray">
                Nessun biglietto per questa serata.
              </p>
            )}
          </div>
        )}

        {/* ═══════════ DA IMPOSTARE A MANO ═══════════
            Stava tutto in cima, prima ancora dei numeri: tre riquadri di
            roba che si tocca una volta al mese, davanti alla cosa che si
            guarda venti volte a sera. Ora sta in fondo, dove si cerca. */}
        <section className="mt-14 border-t border-white/10 pt-8">
          <p className="font-tech text-[10px] uppercase tracking-[0.25em] text-brand-gray">
            da impostare a mano
          </p>
          <p className="mt-2 text-[12px] leading-relaxed text-brand-gray/70">
            Si toccano una volta ogni tanto e poi restano lì.
          </p>

        {/* Quanto riceve chi entra adesso */}
        <div className="mt-6 flex flex-col gap-3 border border-white/10 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray">
              chi approvi adesso parte con
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-brand-gray/80">
              Appena fai entrare un PR da /admin/crew, gli finiscono in mano queste
              prevendite sulla <span className="text-white">prossima serata</span>, senza
              che tu debba tornare qui. Zero = niente in automatico.
            </p>
          </div>
          <div className="flex flex-shrink-0 items-center gap-2">
            <input
              inputMode="numeric"
              value={iniziali}
              onChange={(e) => setIniziali(e.target.value.replace(/[^0-9]/g, ""))}
              className="w-20 border border-white/20 bg-black px-3 py-2.5 text-center text-sm text-white outline-none focus:border-brand-red"
            />
            <button
              onClick={salvaIniziali}
              className="border border-white/20 px-4 py-2.5 font-tech text-[10px] uppercase tracking-[0.2em] text-white transition-colors hover:border-brand-red"
            >
              salva
            </button>
          </div>
        </div>

        {/* L'ingresso dei PR */}
        <div className="mt-3 flex flex-col gap-3 border border-white/10 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray">
              ingresso omaggio del PR · solo questa serata
            </p>
            {ev && <p className="mt-1 truncate text-sm text-white">{ev.nome}</p>}
            <p className="mt-1 text-[12px] leading-relaxed text-brand-gray/80">
              Il suo QR si accende da solo a questo numero di prevendite vendute, e lui
              vede a che punto è. Ogni serata ha il suo numero: per cambiare quello di
              un&apos;altra, sceglila in alto. Le eccezioni le fai nella scheda PR, PR per PR.
            </p>
          </div>
          <div className="flex flex-shrink-0 items-center gap-2">
            <input
              inputMode="numeric"
              value={sogliaIngresso}
              onChange={(e) => setSogliaIngresso(e.target.value.replace(/[^0-9]/g, ""))}
              className="w-20 border border-white/20 bg-black px-3 py-2.5 text-center text-sm text-white outline-none focus:border-brand-red"
            />
            <button
              onClick={salvaSogliaIngresso}
              className="border border-white/20 px-4 py-2.5 font-tech text-[10px] uppercase tracking-[0.2em] text-white transition-colors hover:border-brand-red"
            >
              salva
            </button>
          </div>
        </div>

        {/* L'interruttore */}
        <div className="mt-6 flex flex-col gap-3 border border-white/10 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray">
              area PR su /pr
            </p>
            <p className="mt-1 text-sm text-white">
              {config?.aperta ? "Aperta: i PR entrano" : "Chiusa: la vedi solo tu"}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => cambiaConfig({ aperta: !config?.aperta })}
              className={`border px-4 py-2.5 font-tech text-[10px] uppercase tracking-[0.2em] transition-colors ${
                config?.aperta
                  ? "border-emerald-400/50 text-emerald-300"
                  : "border-white/20 text-white hover:border-brand-red"
              }`}
            >
              {config?.aperta ? "chiudi l'area" : "apri l'area"}
            </button>
            <button
              onClick={() => cambiaConfig({ vendite_on: !config?.vendite_on })}
              className={`border px-4 py-2.5 font-tech text-[10px] uppercase tracking-[0.2em] transition-colors ${
                config?.vendite_on
                  ? "border-white/20 text-white hover:border-brand-red"
                  : "border-brand-red/60 text-brand-red"
              }`}
            >
              {config?.vendite_on ? "ferma le vendite" : "riapri le vendite"}
            </button>
          </div>
        </div>
        </section>
      </div>
    </main>
  );
}
