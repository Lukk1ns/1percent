"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { accentoSerata, giornoEData, ora } from "@/lib/eventi";
import { preparaAudio, suonaAttenzione, suonaNo, suonaOk } from "@/lib/suoni";
import { euroInCassa, tavoloDaEtichetta } from "@/lib/biglietto-cliente";
import { OGNI_EXTRA, QR_PAPION } from "@/lib/papion-pr";
import { spegniScanner, useFotocameraViva } from "@/lib/fotocamera-viva";
import {
  type BigliettoLocale,
  cercaOffline,
  codaDaMandare,
  contatoreLocale,
  daMandare,
  depositoAttuale,
  salvaLista,
  segnaMandati,
  svuota,
  validaOffline,
} from "@/lib/porta-offline";

type Serata = { event_id: string; nome: string; starts_at: string; biglietti: number };

type Esito = {
  esito:
    | "ok"
    | "gia_usato"
    | "non_pagato"
    | "annullato"
    | "altra_serata"
    | "sconosciuto"
    // omaggio donna dopo le 00:30 (script 42): non passa, paga
    | "scaduto"
    // il pass del PR: passa solo se ha fatto i suoi numeri
    | "pr_ok"
    | "pr_non_attivo"
    // sotto la soglia ma la serata ha i prezzi PR (script 72): passa e paga `prezzo`
    | "pr_paga"
    // il server non ha risposto e la lista non c'è: solo sul telefono
    | "rete"
    // nessuna serata col sito stasera: si leggono solo i PR del PAPI-ON
    | "senza_serata";
  nome: string | null;
  cognome: string | null;
  tier_label: string | null;
  prezzo: number | null;
  minorenne: boolean | null;
  under16: boolean | null;
  pr_alias: string | null;
  evento: string | null;
  entrata_at: string | null;
  presale_id: string | null;
};

/** Il PR del PAPI-ON in cassa (script 61): entra gratis, si segna la presenza. */
type EsitoPapion = {
  esito: "ok" | "gia" | "disattivo" | "sconosciuto" | "rete" | "errore";
  nome: string | null;
  cognome: string | null;
  numero: number | null;
  shot: boolean | null;
  extra: boolean | null;
  entrato_at: string | null;
  da: string | null;
  messaggio?: string;
};

type Riepilogo = {
  entrati: number;
  attesi: number;
  non_pagati: number;
  ultimi: { nome: string; cognome: string; usata_at: string }[];
};

type Trovato = {
  id: string;
  nome: string;
  cognome: string;
  tier_label: string;
  stato: string;
  pr_alias: string;
  minorenne: boolean;
  under16: boolean;
  token: string;
};

type Scanner = {
  start: (
    camera: { facingMode: string },
    config: object,
    onSuccess: (t: string) => void,
    onError: (e: string) => void,
  ) => Promise<void>;
  stop: () => Promise<void>;
  clear: () => void;
};

const NIENTE_CAMPO =
  "Il telefono non riesce a parlare col sito: qui il campo è troppo debole. Spostati dove prende e tocca «riprova». Non serve rimettere la mail.";

/** Il token nudo: il QR del biglietto lo contiene già, ma può arrivare come link. */
function tokenDa(letto: string): string {
  try {
    const u = new URL(letto);
    const pezzi = u.pathname.split("/").filter(Boolean);
    return pezzi[pezzi.length - 1] || letto;
  } catch {
    return letto.trim();
  }
}

/**
 * LA PORTA.
 *
 * Non è lo scanner dello stand (quello dei regali, `/admin/scan`): qui
 * si valida l'ingresso, e un biglietto entra una volta sola.
 *
 * Pensata per chi la usa: si sta in piedi, al freddo, con una mano
 * sola, con la musica alta. Quindi l'esito prende tutto lo schermo,
 * i colori si capiscono da lontano e ogni esito ha il suo suono.
 */
export default function PortaPage() {
  const router = useRouter();

  const [serate, setSerate] = useState<Serata[]>([]);
  // Letta la lista delle serate (anche vuota): serve a spiegare perché
  // la porta è ferma invece di lasciare uno schermo nero.
  const [serateLette, setSerateLette] = useState(false);
  const [prossima, setProssima] = useState<{ nome: string; starts_at: string } | null>(null);
  const [serata, setSerata] = useState<string>("");
  const [riepilogo, setRiepilogo] = useState<Riepilogo | null>(null);
  const [esito, setEsito] = useState<Esito | null>(null);
  const [papion, setPapion] = useState<EsitoPapion | null>(null);
  const [autorizzato, setAutorizzato] = useState<boolean | null>(null);
  const [sonoAdmin, setSonoAdmin] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [camErrore, setCamErrore] = useState<string | null>(null);
  // Un tocco in più per riprovare: su certi telefoni il permesso della
  // fotocamera arriva solo se parte da un gesto.
  const [tentativoCam, setTentativoCam] = useState(0);

  // ricerca per nome, per chi arriva senza QR
  const [cerca, setCerca] = useState("");
  const [trovati, setTrovati] = useState<Trovato[]>([]);
  const [modoCerca, setModoCerca] = useState(false);

  const scannerRef = useRef<Scanner | null>(null);
  // Lo spegnimento della fotocamera di prima: quella nuova parte solo dopo,
  // se no su iPhone si pestano i piedi e resta nero.
  const fermando = useRef<Promise<void>>(Promise.resolve());
  const occupato = useRef(false);
  const [controllo, setControllo] = useState(false);
  // La fotocamera resta accesa fra una persona e l'altra: lo stesso QR,
  // ancora davanti all'obiettivo, non deve ripassare come "già entrato".
  const ultimoQR = useRef<{ token: string; at: number }>({ token: "", at: 0 });
  const timerEsito = useRef<ReturnType<typeof setTimeout> | null>(null);

  const chiudiEsito = useCallback(() => {
    if (timerEsito.current) clearTimeout(timerEsito.current);
    timerEsito.current = null;
    ultimoQR.current = { ...ultimoQR.current, at: Date.now() };
    setEsito(null);
    setPapion(null);
    occupato.current = false;
  }, []);

  /**
   * Il QR di un PR del PAPI-ON (PPR-…): non è un biglietto e non dipende
   * dalla serata del sito. Entra gratis, si segna la presenza e gli si
   * carica il drink (lo dà il bar). Serve la rete: senza, si fa passare
   * e la presenza non si conta.
   */
  const validaPapion = useCallback(
    async (qr: string) => {
      occupato.current = true;
      ultimoQR.current = { token: qr, at: Date.now() };
      setControllo(true);
      let r: EsitoPapion;
      const vuoto = { nome: null, cognome: null, numero: null, shot: null, extra: null, entrato_at: null, da: null };
      try {
        const freno = new AbortController();
        const scade = setTimeout(() => freno.abort(), 6000);
        const { data, error } = await createClient()
          .rpc("papion_pr_cassa", { p_qr: qr })
          .abortSignal(freno.signal);
        clearTimeout(scade);
        r = error
          ? error.code === "PGRST202"
            ? { esito: "errore", ...vuoto, messaggio: "Manca lo script 61 sul database: chiama Luka." }
            : { esito: error.code ? "errore" : "rete", ...vuoto, messaggio: error.message }
          : ((data?.[0] as EsitoPapion | undefined) ?? { esito: "rete", ...vuoto });
      } catch {
        r = { esito: "rete", ...vuoto };
      } finally {
        setControllo(false);
      }

      if (r.esito === "ok") suonaOk();
      else if (r.esito === "gia") suonaAttenzione();
      else suonaNo();
      if (navigator.vibrate) navigator.vibrate(r.esito === "ok" ? 60 : r.esito === "gia" ? [80, 60, 80] : [250]);

      setPapion(r);
      if (timerEsito.current) clearTimeout(timerEsito.current);
      timerEsito.current = setTimeout(chiudiEsito, r.esito === "ok" ? 1800 : 4200);
    },
    [chiudiEsito],
  );

  // ── senza rete ──────────────────────────────────────────────
  const [inRete, setInRete] = useState(true);
  const [listaPronta, setListaPronta] = useState<{ quanti: number; quando: string } | null>(null);
  const [inCoda, setInCoda] = useState(0);
  const [scaricando, setScaricando] = useState(false);
  const [localeEntrati, setLocaleEntrati] = useState<{ entrati: number; totali: number } | null>(null);
  // Chi è dentro: si apre toccando il numero degli entrati (Luka, 13/11).
  // Mentre è aperta lo scanner non legge, così un QR inquadrato per caso
  // non passa "di nascosto" dietro la lista.
  const [chiAperta, setChiAperta] = useState(false);
  const listaAperta = useRef(false);

  const aggiornaRiepilogo = useCallback(async (ev: string) => {
    if (!ev) return;
    const supabase = createClient();
    const { data } = await supabase.rpc("porta_riepilogo", { p_event: ev });
    setRiepilogo(data?.[0] ?? null);
  }, []);

  // Il guardiano che tiene la pagina in cassaforte, e l'orecchio sulla rete
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw-porta.js", { scope: "/admin/porta" }).catch(() => {});
    }
    const su = () => setInRete(true);
    const giu = () => setInRete(false);
    setInRete(navigator.onLine);
    window.addEventListener("online", su);
    window.addEventListener("offline", giu);

    const d = depositoAttuale();
    if (d) {
      setListaPronta({ quanti: d.biglietti.length, quando: d.scaricata });
      setLocaleEntrati(contatoreLocale());
    }
    setInCoda(daMandare());

    return () => {
      window.removeEventListener("online", su);
      window.removeEventListener("offline", giu);
    };
  }, []);

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      // In porta ci stanno anche gli account manager: il permesso è
      // lo stesso delle funzioni porta_* (is_staff OPPURE manager).
      const chiedi = () =>
        Promise.all([
          supabase.rpc("is_staff"),
          supabase.rpc("is_admin"),
          supabase.rpc("is_account_manager"),
        ]);
      let risposte = await chiedi();
      // Campo debole: la domanda non è arrivata. Non è un "no", si riprova.
      for (let i = 0; i < 3 && risposte.some((r) => r.error && !r.error.code); i++) {
        await new Promise((ok) => setTimeout(ok, 1500));
        risposte = await chiedi();
      }
      const [{ data: staff, error: e1 }, { data: admin }, { data: manager, error: e3 }] = risposte;
      if (!staff && !manager) {
        const { data: sess } = await supabase.auth.getSession();
        if (sess.session && ((e1 && !e1.code) || (e3 && !e3.code))) {
          // Senza rete ma con l'accesso sul telefono: si resta in porta.
          // Prima qui si finiva sulla pagina della mail (Halloween, 31/10).
          setAutorizzato(true);
          const d = depositoAttuale();
          if (!d) {
            setErrore(NIENTE_CAMPO);
            return;
          }
          setSerate([{ event_id: d.eventId, nome: d.nomeEvento, starts_at: d.scaricata, biglietti: d.biglietti.length }]);
          setSerata(d.eventId);
          setSerateLette(true);
          return;
        }
        router.replace("/login?next=/admin/porta");
        return;
      }
      setAutorizzato(true);
      setSonoAdmin(Boolean(admin));

      const { data, error } = await supabase.rpc("porta_serate");
      if (error && !error.code) {
        // rete: si lavora con la lista sul telefono, se c'è
        const d = depositoAttuale();
        if (!d) {
          setErrore(NIENTE_CAMPO);
          return;
        }
        setSerate([{ event_id: d.eventId, nome: d.nomeEvento, starts_at: d.scaricata, biglietti: d.biglietti.length }]);
        setSerata(d.eventId);
        setSerateLette(true);
        return;
      }
      if (error) {
        setErrore(
          "La porta non è installata sul database: incolla supabase/20_porta.sql. (" +
            error.message +
            ")",
        );
        return;
      }
      const lista: Serata[] = data ?? [];
      setSerate(lista);
      setSerateLette(true);
      if (lista.length === 0) {
        const { data: pr } = await supabase.rpc("next_event");
        if (pr?.starts_at) setProssima({ nome: pr.nome ?? "prossima serata", starts_at: pr.starts_at });
      }
      const scelta = lista[0]?.event_id ?? "";
      setSerata(scelta);
      if (scelta) aggiornaRiepilogo(scelta);
    })();
  }, [router, aggiornaRiepilogo]);

  const valida = useCallback(
    async (token: string) => {
      if (occupato.current) return;
      if (QR_PAPION.test(token)) {
        void validaPapion(token);
        return;
      }
      if (!serata) {
        // Stasera il sito non ha prevendite: lo scanner è acceso per i PR del PAPI-ON
        occupato.current = true;
        ultimoQR.current = { token, at: Date.now() };
        suonaNo();
        setEsito({
          esito: "senza_serata",
          nome: null, cognome: null, tier_label: null, prezzo: null,
          minorenne: null, under16: null, pr_alias: null, evento: null,
          entrata_at: null, presale_id: null,
        });
        if (timerEsito.current) clearTimeout(timerEsito.current);
        timerEsito.current = setTimeout(chiudiEsito, 3200);
        return;
      }
      occupato.current = true;
      ultimoQR.current = { token, at: Date.now() };
      // Halloween 31/10, in porta: "quando scannerizzano non esce la
      // conferma". Col campo che va e viene la chiamata poteva restare
      // appesa per sempre: niente esito, `occupato` mai sbloccato e ogni
      // QR dopo ignorato. Adesso si vede subito che il QR è stato letto,
      // dopo 6 secondi si molla, e qualunque intoppo finisce in un esito.
      setControllo(true);

      let r: Esito;

      try {
      // Senza campo si lavora sulla lista scaricata prima
      if (!navigator.onLine && depositoAttuale()) {
        const loc = validaOffline(token);
        r = {
          esito:
            loc.esito === "senza_lista"
              ? "sconosciuto"
              : (loc.esito as Esito["esito"]),
          nome: loc.biglietto?.nome ?? null,
          cognome: loc.biglietto?.cognome ?? null,
          tier_label: loc.biglietto?.tier_label ?? null,
          prezzo: null,
          minorenne: loc.biglietto?.minorenne ?? null,
          under16: loc.biglietto?.under16 ?? null,
          pr_alias: loc.biglietto?.pr_alias ?? null,
          evento: null,
          entrata_at: loc.esito === "scaduto" ? (loc.biglietto?.valido_fino ?? null) : null,
          presale_id: null,
        };
        setInCoda(daMandare());
        setLocaleEntrati(contatoreLocale());
      } else {
        const supabase = createClient();
        const freno = new AbortController();
        const scade = setTimeout(() => freno.abort(), 6000);
        const { data, error } = await supabase
          .rpc("porta_checkin", {
            p_token: token,
            p_event: serata,
          })
          .abortSignal(freno.signal);
        clearTimeout(scade);

        if (error && depositoAttuale()) {
          // il server non risponde ma la lista ce l'abbiamo: si va avanti
          const loc = validaOffline(token);
          r = {
            esito: loc.esito === "senza_lista" ? "sconosciuto" : (loc.esito as Esito["esito"]),
            nome: loc.biglietto?.nome ?? null,
            cognome: loc.biglietto?.cognome ?? null,
            tier_label: loc.biglietto?.tier_label ?? null,
            prezzo: null,
            minorenne: loc.biglietto?.minorenne ?? null,
            under16: loc.biglietto?.under16 ?? null,
            pr_alias: loc.biglietto?.pr_alias ?? null,
            evento: null,
            entrata_at: loc.esito === "scaduto" ? (loc.biglietto?.valido_fino ?? null) : null,
            presale_id: null,
          };
          setInCoda(daMandare());
          setLocaleEntrati(contatoreLocale());
        } else {
          // Errore senza codice = rete (postgrest-js): non è "non è un
          // biglietto", è "non ho sentito il server".
          r = error
            ? {
                esito: error.code ? "sconosciuto" : "rete",
                nome: null, cognome: null, tier_label: null, prezzo: null,
                minorenne: null, under16: null, pr_alias: null, evento: null,
                entrata_at: null, presale_id: null,
              }
            : ((data?.[0] as Esito | undefined) ?? {
                esito: "rete",
                nome: null, cognome: null, tier_label: null, prezzo: null,
                minorenne: null, under16: null, pr_alias: null, evento: null,
                entrata_at: null, presale_id: null,
              });
        }
      }
        // Pass del PR sotto la soglia: se la serata ha i prezzi PR (script 72)
        // passa pagando 5/10 €. `porta_checkin` (70) non è toccato: la seconda
        // chiamata brucia il pass e dice quanto. Senza script resta ambra.
        if (r.esito === "pr_non_attivo") {
          const freno2 = new AbortController();
          const scade2 = setTimeout(() => freno2.abort(), 6000);
          const { data: pp, error: errPP } = await createClient()
            .rpc("porta_pr_paga", { p_token: token, p_event: serata })
            .abortSignal(freno2.signal);
          clearTimeout(scade2);
          const x = (pp as { esito: string; euro: number | null; pr_alias: string | null; entrata_at: string | null }[] | null)?.[0];
          if (!errPP && x) {
            if (x.esito === "paga")
              r = { ...r, esito: "pr_paga", prezzo: Number(x.euro), tier_label: "PASS PR", nome: x.pr_alias ?? r.nome };
            else if (x.esito === "omaggio") r = { ...r, esito: "pr_ok", tier_label: "PASS PR" };
            else if (x.esito === "gia_usato")
              r = { ...r, esito: "gia_usato", tier_label: "PASS PR", entrata_at: x.entrata_at };
          }
        }
      } catch {
        r = {
          esito: "rete",
          nome: null, cognome: null, tier_label: null, prezzo: null,
          minorenne: null, under16: null, pr_alias: null, evento: null,
          entrata_at: null, presale_id: null,
        };
      } finally {
        setControllo(false);
      }

      if (r.esito === "ok" || r.esito === "pr_ok" || r.esito === "pr_paga") suonaOk();
      else if (r.esito === "non_pagato" || r.esito === "pr_non_attivo") suonaAttenzione();
      else suonaNo();

      // vibrazione diversa: si sente anche in tasca
      if (navigator.vibrate) {
        navigator.vibrate(
          r.esito === "ok" || r.esito === "pr_ok" || r.esito === "pr_paga"
            ? 60
            : r.esito === "non_pagato" || r.esito === "pr_non_attivo"
              ? [80, 60, 80]
              : [250],
        );
      }

      setEsito(r);
      // il conto in alto si aggiorna dopo: la porta non lo aspetta
      if (navigator.onLine) void aggiornaRiepilogo(serata);

      // quanto resta sullo schermo: se passa, un attimo; se c'è da leggere
      // (o da incassare, la prenotazione), di più
      const analcolico = r.esito === "ok" && r.tier_label === "SHOT OMAGGIO" && r.minorenne === true;
      const quanto =
        (r.esito === "ok" && euroInCassa(r.tier_label) === null && !analcolico) || r.esito === "pr_ok" ? 1200 : 5200;
      if (timerEsito.current) clearTimeout(timerEsito.current);
      timerEsito.current = setTimeout(chiudiEsito, quanto);
    },
    [serata, aggiornaRiepilogo, chiudiEsito, validaPapion],
  );

  // La fotocamera: sempre accesa (spegnerla e riaccenderla a ogni persona
  // costava un secondo buono). L'esito le si mette sopra.
  useEffect(() => {
    // Senza serata la fotocamera resta accesa lo stesso: legge i PR del PAPI-ON
    if (!autorizzato || errore || modoCerca || (!serata && !serateLette)) return;

    let annullato = false;
    setCamErrore(null);

    (async () => {
      const { Html5Qrcode } = await import("html5-qrcode");
      await fermando.current;
      if (annullato) return;
      // avanzi di una fotocamera morta male
      const box = document.getElementById("porta-reader");
      if (box) box.innerHTML = "";
      const inst = new Html5Qrcode("porta-reader", {
        verbose: false,
        experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      }) as unknown as Scanner;
      scannerRef.current = inst;

      try {
        await inst.start(
          { facingMode: "environment" },
          {
            fps: 14,
            qrbox: (w: number, h: number) => {
              const s = Math.floor(Math.min(w, h) * 0.8);
              return { width: s, height: s };
            },
          },
          (letto: string) => {
            if (occupato.current || listaAperta.current) return;
            const token = tokenDa(letto);
            const u = ultimoQR.current;
            if (token === u.token && Date.now() - u.at < 4000) return;
            valida(token);
          },
          () => {},
        );
        // Spenta mentre partiva: questa è rimasta orfana e terrebbe
        // occupata la fotocamera a quella nuova.
        if (annullato) void spegniScanner(inst, "porta-reader");
      } catch (e) {
        if (!annullato) {
          const err = e as { name?: string; message?: string };
          setCamErrore(
            err?.name === "NotAllowedError"
              ? "Permesso alla fotocamera negato."
              : err?.name === "NotReadableError"
                ? "La fotocamera è occupata da un'altra app."
                : `${err?.name ?? "Errore"}: ${err?.message ?? "non si accende"}`,
          );
        }
      }
    })();

    return () => {
      annullato = true;
      const inst = scannerRef.current;
      scannerRef.current = null;
      if (inst) fermando.current = spegniScanner(inst, "porta-reader");
    };
  }, [autorizzato, errore, modoCerca, serata, serateLette, valida, tentativoCam]);

  // Se la fotocamera diventa nera (telefono bloccato, chiamata, un'altra
  // app, o iPhone che la spegne da solo) si riaccende da sola.
  const fotocameraAccesa =
    Boolean(autorizzato) && !errore && !modoCerca && !camErrore && (Boolean(serata) || serateLette);
  useFotocameraViva({
    contenitore: "porta-reader",
    accesa: fotocameraAccesa,
    giro: tentativoCam,
    riaccendi: () => setTentativoCam((n) => n + 1),
    arresa: () => setCamErrore("La fotocamera si è fermata e non riparte da sola."),
  });

  // Ricerca per nome
  useEffect(() => {
    if (!modoCerca || cerca.trim().length < 2 || !serata) {
      setTrovati([]);
      return;
    }
    const t = setTimeout(async () => {
      if (!navigator.onLine && depositoAttuale()) {
        setTrovati(
          cercaOffline(cerca).map((b) => ({
            id: b.token,
            nome: b.nome,
            cognome: b.cognome,
            tier_label: b.tier_label,
            stato: b.stato,
            pr_alias: b.pr_alias,
            minorenne: b.minorenne,
            under16: b.under16,
            token: b.token,
          })),
        );
        return;
      }
      const supabase = createClient();
      const { data } = await supabase.rpc("porta_cerca", {
        p_event: serata,
        p_testo: cerca.trim(),
      });
      setTrovati(data ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [cerca, modoCerca, serata]);

  /** Portarsi dietro la lista: si fa PRIMA, con la rete buona. */
  async function scaricaLista() {
    if (!serata) return;
    setScaricando(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc("porta_lista", { p_event: serata });
    setScaricando(false);

    if (error) {
      window.alert(
        "Non riesco a scaricare la lista. Se manca supabase/21_porta_offline.sql, va incollato.\n\n" +
          error.message,
      );
      return;
    }

    try {
      salvaLista(serata, ev?.nome ?? "serata", (data ?? []) as BigliettoLocale[]);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Non riesco a salvare la lista.");
      return;
    }

    const d = depositoAttuale();
    if (d) setListaPronta({ quanti: d.biglietti.length, quando: d.scaricata });
    setLocaleEntrati(contatoreLocale());
    window.alert(
      `Lista pronta: ${(data ?? []).length} biglietti sul telefono.\n\n` +
        `Da adesso la porta funziona anche senza campo.`,
    );
  }

  /** Riportare al server gli ingressi fatti senza rete. */
  const mandaCoda = useCallback(async () => {
    const coda = codaDaMandare();
    if (coda.length === 0) return;

    const supabase = createClient();
    const { data, error } = await supabase.rpc("porta_sync", { p_scansioni: coda });
    if (error) return;

    const esiti = (data ?? []) as { token: string; esito: string; nome: string; cognome: string }[];
    segnaMandati(esiti.map((e) => e.token));
    setInCoda(daMandare());
    if (serata) aggiornaRiepilogo(serata);

    // I doppi ingressi si dicono, non si nascondono
    const doppi = esiti.filter((e) => e.esito === "gia_entrato");
    if (doppi.length > 0) {
      window.alert(
        `⚠️ ${doppi.length} ${doppi.length === 1 ? "persona era" : "persone erano"} già entrata prima:\n\n` +
          doppi.map((d) => `· ${d.nome} ${d.cognome}`).join("\n") +
          `\n\nSuccede quando due telefoni lavorano senza rete e non si parlano.`,
      );
    }
  }, [serata, aggiornaRiepilogo]);

  // Appena torna il campo, la coda parte da sola
  useEffect(() => {
    if (inRete && inCoda > 0) mandaCoda();
  }, [inRete, inCoda, mandaCoda]);

  async function faiEntrareLoStesso(id: string) {
    if (
      !window.confirm(
        "Farlo entrare senza che il PR abbia consegnato i soldi?\n\n" +
          "Resta scritto che è passato così, e il debito del PR non cambia.",
      )
    )
      return;
    const supabase = createClient();
    const { data, error } = await supabase.rpc("porta_forza", { p_id: id });
    if (error) {
      window.alert(error.message);
      return;
    }
    if (data?.[0]?.esito === "ok") {
      suonaOk();
      chiudiEsito();
      await aggiornaRiepilogo(serata);
      window.alert(`${data[0].nome} ${data[0].cognome} può entrare.`);
    } else if (data?.[0]?.esito === "gia_usato") {
      window.alert("Questo biglietto è già entrato.");
    }
  }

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
          {errore === NIENTE_CAMPO && (
            <button
              onClick={() => window.location.reload()}
              className="mt-4 w-full bg-brand-red px-6 py-4 text-sm font-semibold uppercase tracking-widest text-white"
            >
              Riprova
            </button>
          )}
        </div>
      </main>
    );
  }

  const ev = serate.find((s) => s.event_id === serata);
  const accento = serata ? accentoSerata(serata) : "#e0181f";

  return (
    <main className="flex min-h-[100dvh] flex-1 flex-col" onTouchStart={preparaAudio}>
      {/* Testa: serata e conteggio, sempre visibili */}
      <div
        className="border-b border-l-4 bg-black px-4 py-3"
        style={{ borderLeftColor: accento, borderBottomColor: "#ffffff15" }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p
              className="font-tech text-[10px] uppercase tracking-[0.25em]"
              style={{ color: accento }}
            >
              {ev ? giornoEData(ev.starts_at) : "porta"}
            </p>
            <p className="truncate font-display text-xl uppercase leading-none text-white">
              {ev?.nome ?? "—"}
            </p>
          </div>
          <button
            onClick={() => {
              if (!serata) return;
              listaAperta.current = true;
              setChiAperta(true);
            }}
            className="flex-shrink-0 text-right"
            aria-label="Vedi chi è entrato"
          >
            <p className="font-display text-3xl leading-none text-white">
              {riepilogo?.entrati ?? 0}
            </p>
            <p className="font-tech text-[9px] uppercase tracking-[0.15em] text-brand-gray">
              entrati / {riepilogo?.attesi ?? 0} ›
            </p>
          </button>
        </div>

        {/* Com'è messa la porta adesso: rete, lista, cose da mandare */}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span
            className={`font-tech text-[9px] uppercase tracking-[0.15em] ${
              inRete ? "text-brand-gray" : "text-amber-300"
            }`}
          >
            {inRete ? "in rete" : "⚠ senza rete"}
          </span>

          {listaPronta ? (
            <span className="font-tech text-[9px] uppercase tracking-[0.15em] text-emerald-400">
              lista pronta · {listaPronta.quanti}
              {localeEntrati ? ` · ${localeEntrati.entrati} entrati` : ""}
            </span>
          ) : (
            <span className="font-tech text-[9px] uppercase tracking-[0.15em] text-amber-300">
              nessuna lista sul telefono
            </span>
          )}

          {inCoda > 0 && (
            <span className="font-tech text-[9px] uppercase tracking-[0.15em] text-amber-300">
              {inCoda} da mandare
            </span>
          )}

          <button
            onClick={scaricaLista}
            disabled={scaricando || !inRete || !serata}
            className="ml-auto border border-white/20 px-2.5 py-1.5 font-tech text-[9px] uppercase tracking-[0.15em] text-white disabled:opacity-40"
          >
            {scaricando ? "scarico…" : listaPronta ? "aggiorna lista" : "scarica lista"}
          </button>
        </div>

        {!listaPronta && inRete && serata && (
          <p className="mt-2 text-[11px] leading-relaxed text-amber-300">
            Scarica la lista adesso, finché il campo è buono: se durante la serata cade la
            rete, senza lista la porta si ferma.
          </p>
        )}

        {serate.length > 1 && (
          <select
            value={serata}
            onChange={(e) => {
              setSerata(e.target.value);
              aggiornaRiepilogo(e.target.value);
            }}
            className="mt-2 w-full border border-white/15 bg-black px-2 py-2 text-xs text-white outline-none"
          >
            {serate.map((s) => (
              <option key={s.event_id} value={s.event_id}>
                {giornoEData(s.starts_at)} — {s.nome}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Il grosso dello schermo */}
      <div className="relative flex-1">
        {modoCerca ? (
          <div className="px-4 py-5">
            <input
              autoFocus
              placeholder="cognome o nome…"
              value={cerca}
              onChange={(e) => setCerca(e.target.value)}
              className="w-full border-b border-white/25 bg-transparent pb-3 text-lg text-white placeholder-brand-gray/50 outline-none focus:border-brand-red"
            />
            <div className="mt-4 flex flex-col gap-2">
              {trovati.map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setModoCerca(false);
                    setCerca("");
                    valida(t.token);
                  }}
                  className="border border-white/10 px-4 py-3 text-left"
                >
                  <p className="text-sm text-white">
                    {t.nome} {t.cognome}
                  </p>
                  <p className="mt-1 font-tech text-[10px] uppercase tracking-[0.15em] text-brand-gray">
                    {t.tier_label} · {t.pr_alias} ·{" "}
                    <span
                      className={
                        t.stato === "usata"
                          ? "text-brand-red"
                          : t.stato === "attiva"
                            ? "text-emerald-400"
                            : "text-amber-300"
                      }
                    >
                      {t.stato === "usata"
                        ? "già entrato"
                        : t.stato === "attiva"
                          ? "può entrare"
                          : "non pagato"}
                    </span>
                  </p>
                </button>
              ))}
              {cerca.trim().length >= 2 && trovati.length === 0 && (
                <p className="px-2 py-6 text-center text-sm text-brand-gray">
                  Nessuno con questo nome in lista.
                </p>
              )}
            </div>
          </div>
        ) : (
          <>
            <div id="porta-reader" className="h-full w-full [&_video]:h-full [&_video]:object-cover" />
            {serateLette && serate.length === 0 && !camErrore && (
              // Nessuna serata vicina sul sito: niente biglietti da leggere, ma i PR
              // del PAPI-ON entrano ogni sera (script 61)
              <div className="pointer-events-none absolute inset-x-0 top-0 z-[5] bg-black/80 px-4 py-3 text-center">
                <p className="font-display text-xl uppercase leading-none text-white">Nessuna prevendita stasera</p>
                <p className="mt-1.5 text-[11px] leading-snug text-brand-gray">
                  Lo scanner legge i PR del PAPI-ON.
                  {prossima && (
                    <>
                      {" "}Prossima serata col sito: <span className="text-white">{prossima.nome}</span>,{" "}
                      {giornoEData(prossima.starts_at)} (la lista si apre 10 giorni prima).
                    </>
                  )}
                </p>
              </div>
            )}
            {camErrore && (
              <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
                <button
                  onClick={() => setTentativoCam((n) => n + 1)}
                  className="w-full max-w-xs bg-brand-red px-6 py-4 text-sm font-semibold uppercase tracking-widest text-white"
                >
                  Accendi la fotocamera
                </button>
                <button
                  onClick={() => window.location.reload()}
                  className="mt-3 w-full max-w-xs border border-white/25 px-6 py-3 text-[11px] font-semibold uppercase tracking-widest text-white"
                >
                  Ricarica la pagina
                </button>
                <p className="mt-3 text-[12px] leading-relaxed text-brand-gray">{camErrore}</p>
                <p className="mt-2 text-[11px] leading-relaxed text-brand-gray/70">
                  Ricaricare non fa uscire: non serve rimettere la mail. Intanto si può
                  cercare per nome, qui sotto.
                </p>
              </div>
            )}
          </>
        )}
        {controllo && !esito && (
          <div className="absolute inset-x-0 bottom-0 z-10 bg-black/80 px-4 py-4 text-center">
            <p className="font-display text-3xl uppercase leading-none text-white">
              QR letto · controllo…
            </p>
          </div>
        )}
        {papion && <RispostaPapion r={papion} onChiudi={chiudiEsito} />}
        {esito && (
          <Risposta
            esito={esito}
            sonoAdmin={sonoAdmin}
            onForza={faiEntrareLoStesso}
            onChiudi={chiudiEsito}
          />
        )}
      </div>

      {/* Piede: il bottone grande per chi non ha il QR */}
      <div className="border-t border-white/10 bg-black px-4 py-3">
        <div className="flex gap-2">
          <button
            onClick={() => {
              setModoCerca((v) => !v);
              setCerca("");
              setTrovati([]);
              chiudiEsito();
            }}
            className={`flex-1 py-4 text-[11px] font-semibold uppercase tracking-widest ${
              modoCerca ? "bg-white/10 text-white" : "bg-brand-red text-white"
            }`}
          >
            {modoCerca ? "torna alla fotocamera" : "cerca per nome"}
          </button>
          {!modoCerca && (
            <button
              onClick={() => {
                setCamErrore(null);
                setTentativoCam((n) => n + 1);
              }}
              aria-label="Riaccendi la fotocamera"
              className="flex items-center border border-white/15 px-4 font-tech text-[16px] leading-none text-white"
            >
              ↻
            </button>
          )}
          <a
            href="/admin/bar"
            className="flex items-center border border-white/15 px-4 font-tech text-[10px] uppercase tracking-[0.2em] text-white"
          >
            bar
          </a>
          {/* Solo per Luka: a una cassiera portava fuori, sulla pagina della mail */}
          {sonoAdmin && (
          <Link
            href="/admin/pr"
            className="flex items-center border border-white/15 px-4 font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray"
          >
            esci
          </Link>
          )}
        </div>
        {listaPronta && inCoda === 0 && (
          <button
            onClick={() => {
              if (
                window.confirm(
                  "Cancellare la lista dal telefono?\n\n" +
                    "Falla a fine serata: dentro ci sono i nomi delle persone, ed è giusto " +
                    "che non restino sul telefono di nessuno.",
                )
              ) {
                svuota();
                setListaPronta(null);
                setLocaleEntrati(null);
              }
            }}
            className="mt-2 w-full py-2 font-tech text-[9px] uppercase tracking-[0.2em] text-brand-gray hover:text-white"
          >
            fine serata · cancella la lista dal telefono
          </button>
        )}

        {(riepilogo?.non_pagati ?? 0) > 0 && (
          <p className="mt-2 text-center text-[11px] text-amber-300">
            {riepilogo?.non_pagati} biglietti non ancora pagati dai PR: se arrivano, chiama Luka.
          </p>
        )}
      </div>

      {chiAperta && serata && (
        <ChiDentro
          serata={serata}
          nomeSerata={ev?.nome ?? "serata"}
          onChiudi={() => {
            listaAperta.current = false;
            setChiAperta(false);
            aggiornaRiepilogo(serata);
          }}
        />
      )}
    </main>
  );
}

/**
 * Chi è entrato, e chi deve ancora arrivare. La lista è quella dei
 * biglietti della serata (prevendite, omaggi, prenotazioni): con la
 * rete si chiede al server, senza si guarda quella scaricata sul telefono.
 */
function ChiDentro({
  serata,
  nomeSerata,
  onChiudi,
}: {
  serata: string;
  nomeSerata: string;
  onChiudi: () => void;
}) {
  const [righe, setRighe] = useState<BigliettoLocale[] | null>(null);
  const [daTelefono, setDaTelefono] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [vista, setVista] = useState<"dentro" | "fuori">("dentro");
  const [tipo, setTipo] = useState<string | null>(null);
  const [cerca, setCerca] = useState("");
  const [giro, setGiro] = useState(0);

  useEffect(() => {
    let annullato = false;
    (async () => {
      setErrore(null);
      const locale = depositoAttuale();
      const usaLocale = () => {
        if (locale && locale.eventId === serata) {
          setRighe(locale.biglietti);
          setDaTelefono(true);
          return true;
        }
        return false;
      };
      if (!navigator.onLine) {
        if (!usaLocale()) setErrore("Senza rete, e sul telefono non c'è la lista di stasera.");
        return;
      }
      const { data, error } = await createClient().rpc("porta_lista", { p_event: serata });
      if (annullato) return;
      if (error) {
        if (!usaLocale()) setErrore(error.message);
        return;
      }
      setRighe((data ?? []) as BigliettoLocale[]);
      setDaTelefono(false);
    })();
    return () => {
      annullato = true;
    };
  }, [serata, giro]);

  const validi = (righe ?? []).filter((b) => b.stato !== "in_attesa");
  const dentro = validi.filter((b) => b.stato === "usata");
  const fuori = validi.filter((b) => b.stato !== "usata");
  const base = vista === "dentro" ? dentro : fuori;

  // Per tipo di biglietto (prevendita, omaggio donna, tavolo…): si toccano e filtrano
  const tipi = Array.from(
    base.reduce((m, b) => m.set(b.tier_label || "—", (m.get(b.tier_label || "—") ?? 0) + 1), new Map<string, number>()),
  ).sort((a, b) => b[1] - a[1]);

  const q = cerca.trim().toLowerCase();
  const visibili = base.filter(
    (b) =>
      (!tipo || (b.tier_label || "—") === tipo) &&
      (!q || `${b.nome} ${b.cognome} ${b.pr_alias}`.toLowerCase().includes(q)),
  );

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-black" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
        <div className="min-w-0">
          <p className="font-tech text-[10px] uppercase tracking-[0.25em] text-brand-gray">chi è entrato</p>
          <p className="truncate font-display text-xl uppercase leading-none text-white">{nomeSerata}</p>
        </div>
        <button
          onClick={onChiudi}
          className="flex-shrink-0 border border-white/20 px-4 py-2.5 font-tech text-[11px] uppercase tracking-[0.15em] text-white"
        >
          ✕ chiudi
        </button>
      </div>

      <div className="border-b border-white/10 px-4 py-3">
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["dentro", "entrati", dentro.length],
              ["fuori", "da entrare", fuori.length],
            ] as const
          ).map(([v, t, n]) => (
            <button
              key={v}
              onClick={() => {
                setVista(v);
                setTipo(null);
              }}
              className={`px-3 py-2.5 text-left ${
                vista === v ? "bg-white text-black" : "border border-white/15 text-white/70"
              }`}
            >
              <span className="font-display text-2xl leading-none">{righe ? n : "…"}</span>{" "}
              <span className="font-tech text-[10px] uppercase tracking-[0.15em]">{t}</span>
            </button>
          ))}
        </div>

        {tipi.length > 1 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {tipi.map(([t, n]) => (
              <button
                key={t}
                onClick={() => setTipo(tipo === t ? null : t)}
                className={`border px-2.5 py-1.5 font-tech text-[10px] uppercase tracking-[0.1em] ${
                  tipo === t ? "border-brand-red bg-brand-red/15 text-white" : "border-white/10 text-brand-gray"
                }`}
              >
                {t} <span className="text-white/80">{n}</span>
              </button>
            ))}
          </div>
        )}

        <input
          type="search"
          value={cerca}
          onChange={(e) => setCerca(e.target.value)}
          placeholder="cerca nome o PR"
          className="mt-2 w-full border border-white/15 bg-black px-3 py-2.5 text-base text-white placeholder-brand-gray/50 outline-none focus:border-brand-red"
        />
        {daTelefono && (
          <p className="mt-2 text-[11px] text-amber-300">
            Senza rete: è la lista sul telefono, vede solo gli ingressi fatti qui.
          </p>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {errore && (
          <p className="m-4 border border-brand-red/50 bg-brand-red/10 p-3 text-xs text-brand-red">{errore}</p>
        )}
        {!righe && !errore && (
          <p className="px-4 py-10 text-center font-tech text-[11px] uppercase tracking-[0.3em] text-brand-gray">
            un attimo…
          </p>
        )}
        {righe && visibili.length === 0 && (
          <p className="px-4 py-10 text-center text-[13px] text-white/50">
            {q ? "Nessuno con questo nome." : vista === "dentro" ? "Ancora nessuno entrato." : "Sono entrati tutti."}
          </p>
        )}
        <ul className="divide-y divide-white/[0.07]">
          {visibili.map((b) => (
            <li key={b.token} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-[15px] font-semibold text-white">
                  {b.cognome} {b.nome}
                </p>
                <p className="truncate text-[12px] text-white/50">
                  {b.tier_label || "—"} · {b.pr_alias}
                </p>
              </div>
              {b.minorenne && (
                <span className="flex-shrink-0 font-tech text-[9px] uppercase tracking-[0.15em] text-amber-300">
                  {b.under16 ? "under 16" : "minorenne"}
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>

      <button
        onClick={() => {
          setRighe(null);
          setGiro((g) => g + 1);
        }}
        className="border-t border-white/10 py-3.5 font-tech text-[10px] uppercase tracking-[0.2em] text-brand-gray"
        style={{ paddingBottom: "calc(0.875rem + env(safe-area-inset-bottom))" }}
      >
        ↻ aggiorna
      </button>
    </div>
  );
}

/** L'esito a tutto schermo: si deve capire da lontano e di fretta. */
function Risposta({
  esito,
  sonoAdmin,
  onForza,
  onChiudi,
}: {
  esito: Esito;
  sonoAdmin: boolean;
  onForza: (id: string) => void;
  onChiudi: () => void;
}) {
  const nome = [esito.nome, esito.cognome].filter(Boolean).join(" ");
  // La prenotazione passa, ma prima paga: schermo azzurro, cifra gigante,
  // così chi sta alla cassa non la scambia per un verde qualsiasi.
  const euro =
    esito.esito === "ok"
      ? euroInCassa(esito.tier_label)
      : esito.esito === "pr_paga"
        ? esito.prezzo
        : null;
  // Il tavolo (script 70) passa allo stesso modo: chi paga per tutti lo dice.
  const tavolo = tavoloDaEtichetta(esito.tier_label);

  if (euro !== null) {
    return (
      <button
        onClick={onChiudi}
        className="absolute inset-0 z-20 flex w-full flex-col items-center justify-center bg-sky-400 px-6 text-center text-black"
      >
        <p className="font-tech text-xs uppercase tracking-[0.25em]">
          {esito.esito === "pr_paga"
            ? "pr · passa"
            : tavolo
              ? `tavolo ${tavolo.numero} · passa`
              : "prenotazione · passa"}
        </p>
        <p className="mt-3 font-display text-7xl uppercase leading-none">PAGA {euro} €</p>
        <p className="mt-2 font-display text-2xl uppercase leading-none">
          {tavolo?.tutto ? "tutto il tavolo · in cassa" : "in cassa"}
        </p>
        {nome && (
          <p className="mt-6 font-display text-3xl uppercase leading-tight">{nome}</p>
        )}
        <p className="mt-8 font-tech text-[10px] uppercase tracking-[0.25em] opacity-60">
          tocca per continuare
        </p>
      </button>
    );
  }

  // Lo shot a un minorenne (dal 7/11 lo shot è anche per loro): analcolico. Sulle pagine
  // pubbliche non è scritto, lo sa solo il barista: schermo viola, resta finché non lo legge.
  if (esito.esito === "ok" && esito.tier_label === "SHOT OMAGGIO" && esito.minorenne) {
    return (
      <button
        onClick={onChiudi}
        className="absolute inset-0 z-20 flex w-full flex-col items-center justify-center bg-violet-400 px-6 text-center text-black"
      >
        <p className="font-tech text-xs uppercase tracking-[0.25em]">shot omaggio · minorenne</p>
        <p className="mt-3 font-display text-7xl uppercase leading-none">ANALCOLICO</p>
        <p className="mt-2 font-display text-2xl uppercase leading-none">niente alcol</p>
        {nome && (
          <p className="mt-6 font-display text-3xl uppercase leading-tight">{nome}</p>
        )}
        <p className="mt-8 font-tech text-[10px] uppercase tracking-[0.25em] opacity-60">
          tocca per continuare
        </p>
      </button>
    );
  }

  const stile = {
    ok: { sfondo: "bg-emerald-500", testo: "PASSA", colore: "text-black" },
    gia_usato: { sfondo: "bg-brand-red", testo: "GIÀ ENTRATO", colore: "text-white" },
    non_pagato: { sfondo: "bg-amber-400", testo: "NON PAGATO", colore: "text-black" },
    annullato: { sfondo: "bg-brand-red", testo: "ANNULLATO", colore: "text-white" },
    altra_serata: { sfondo: "bg-amber-400", testo: "ALTRA SERATA", colore: "text-black" },
    scaduto: { sfondo: "bg-brand-red", testo: "SCADUTO", colore: "text-white" },
    sconosciuto: { sfondo: "bg-neutral-700", testo: "NON È UN BIGLIETTO", colore: "text-white" },
    rete: { sfondo: "bg-neutral-700", testo: "NESSUNA RISPOSTA", colore: "text-white" },
    senza_serata: { sfondo: "bg-neutral-700", testo: "NESSUNA SERATA", colore: "text-white" },
    // Verde come un biglietto valido, ma la scritta dice che è uno
    // della crew: in porta si capisce chi sta entrando e con che
    // diritto, senza chiedere niente a nessuno.
    pr_ok: { sfondo: "bg-emerald-500", testo: "PASSA · PR", colore: "text-black" },
    pr_paga: { sfondo: "bg-sky-400", testo: "PAGA", colore: "text-black" },
    pr_non_attivo: {
      sfondo: "bg-amber-400",
      testo: "PR SENZA INGRESSO",
      colore: "text-black",
    },
  }[esito.esito];

  // Lo shot (BACK TO 2010, MALDITA 7/11) lo scansiona il barista, non la porta:
  // stesse risposte, parole da bar.
  const shot = esito.tier_label === "SHOT OMAGGIO";
  const testo =
    shot && esito.esito === "ok"
      ? "DAI LO SHOT 🥃"
      : shot && esito.esito === "gia_usato"
        ? "SHOT GIÀ DATO"
        : stile.testo;

  return (
    <button
      onClick={onChiudi}
      className={`absolute inset-0 z-20 flex w-full flex-col items-center justify-center px-6 text-center ${stile.sfondo} ${stile.colore}`}
    >
      <p className="font-display text-5xl uppercase leading-none">{testo}</p>

      {nome && (
        <p className="mt-5 font-display text-3xl uppercase leading-tight">{nome}</p>
      )}

      {esito.tier_label && (
        <p className="mt-2 font-tech text-xs uppercase tracking-[0.2em] opacity-80">
          {esito.tier_label}
          {esito.pr_alias ? ` · ${esito.pr_alias}` : ""}
        </p>
      )}

      {esito.esito === "gia_usato" && esito.entrata_at && (
        <p className="mt-4 text-sm opacity-90">
          {shot ? "Dato alle" : "È passato alle"} {ora(esito.entrata_at)}
        </p>
      )}

      {esito.esito === "altra_serata" && esito.evento && (
        <p className="mt-4 max-w-xs text-sm opacity-90">
          Questo biglietto è per <strong>{esito.evento}</strong>, non per stasera.
        </p>
      )}

      {esito.esito === "scaduto" && (
        <p className="mt-4 max-w-[26ch] text-sm leading-relaxed">
          {shot ? "Lo shot valeva fino alle" : "L’omaggio valeva fino alle"}{" "}
          <strong>{esito.entrata_at ? ora(esito.entrata_at) : "00:30"}</strong>.
          {shot ? "" : " Adesso l’ingresso si paga."}
        </p>
      )}

      {esito.esito === "sconosciuto" && (
        <p className="mt-4 max-w-xs text-sm opacity-80">
          Questo QR non è una prevendita. Se è il pass di un membro, si entra normalmente.
        </p>
      )}

      {esito.esito === "senza_serata" && (
        <p className="mt-4 max-w-[28ch] text-sm leading-relaxed opacity-90">
          Stasera sul sito non ci sono prevendite: questo QR non vale. Lo scanner legge solo i PR del PAPI-ON.
        </p>
      )}

      {esito.esito === "rete" && (
        <p className="mt-4 max-w-[26ch] text-sm leading-relaxed opacity-90">
          Il telefono non ha campo o il server è lento. Scansiona di nuovo, oppure cercalo per
          nome.
        </p>
      )}

      {esito.esito === "pr_non_attivo" && (
        <p className="mt-4 max-w-[24ch] text-sm leading-relaxed">
          Non ha ancora fatto le prevendite che servono ({esito.tier_label}). Paga
          l&apos;ingresso o lo sblocca Luka dal pannello.
        </p>
      )}

      {esito.esito === "pr_ok" && (
        <p className="mt-4 max-w-[24ch] text-sm leading-relaxed">
          È della crew e ha fatto i suoi numeri. Il pass vale una volta sola.
        </p>
      )}

      {esito.esito === "non_pagato" && (
        <>
          <p className="mt-4 max-w-xs text-sm leading-relaxed">
            Il suo PR non ha ancora consegnato i soldi. Il cliente probabilmente ha pagato:
            non è colpa sua.
          </p>
          {sonoAdmin && esito.presale_id && (
            <span
              onClick={(e) => {
                e.stopPropagation();
                onForza(esito.presale_id!);
              }}
              className="mt-5 border-2 border-black px-6 py-4 text-[12px] font-semibold uppercase tracking-widest"
            >
              fallo entrare lo stesso
            </span>
          )}
          {!sonoAdmin && (
            <p className="mt-4 font-display text-xl uppercase">Chiama Luka</p>
          )}
        </>
      )}

      <p className="mt-8 font-tech text-[10px] uppercase tracking-[0.25em] opacity-60">
        tocca per continuare
      </p>
    </button>
  );
}

/**
 * Il PR del PAPI-ON in cassa. Verde: entra gratis, presenza segnata,
 * il drink gliel'ha caricato l'app (lo dà il bar).
 */
function RispostaPapion({ r, onChiudi }: { r: EsitoPapion; onChiudi: () => void }) {
  const nome = [r.nome, r.cognome].filter(Boolean).join(" ");
  const stile = {
    ok: { sfondo: "bg-emerald-500 text-black", titolo: "PASSA · PR PAPI-ON" },
    gia: { sfondo: "bg-amber-400 text-black", titolo: "PR · GIÀ DENTRO" },
    disattivo: { sfondo: "bg-brand-red text-white", titolo: "PR NON ATTIVO" },
    sconosciuto: { sfondo: "bg-brand-red text-white", titolo: "QR PR NON VALIDO" },
    rete: { sfondo: "bg-neutral-700 text-white", titolo: "NESSUNA RISPOSTA" },
    errore: { sfondo: "bg-neutral-700 text-white", titolo: "ERRORE" },
  }[r.esito];

  return (
    <button
      onClick={onChiudi}
      className={`absolute inset-0 z-20 flex w-full flex-col items-center justify-center px-6 text-center ${stile.sfondo}`}
    >
      <p className="font-display text-5xl uppercase leading-none">{stile.titolo}</p>
      {nome && <p className="mt-4 font-display text-3xl uppercase leading-tight">{nome}</p>}

      {r.esito === "ok" && (
        <p className="mt-3 max-w-[28ch] text-sm leading-relaxed">
          Entra gratis. Serata n. {r.numero}: il drink omaggio lo prende al bar
          {r.extra ? (
            <strong>. Premio dei {OGNI_EXTRA}: stasera 2 drink e 2 shot</strong>
          ) : r.shot ? (
            <strong>, e stasera anche lo shot</strong>
          ) : null}
          .
        </p>
      )}
      {r.esito === "gia" && (
        <p className="mt-3 max-w-[28ch] text-sm leading-relaxed">
          È già passato stasera alle {r.entrato_at ? ora(r.entrato_at) : "—"}
          {r.da === "bar" ? " (segnato dal bar)" : ""}. Se è uscito e rientra, passa: la presenza resta una.
        </p>
      )}
      {(r.esito === "ok" || r.esito === "gia") && (
        <a
          href="/admin/bar"
          onClick={(e) => e.stopPropagation()}
          className="mt-6 border-2 border-current px-6 py-3 text-[12px] font-semibold uppercase tracking-widest"
        >
          sei al bar? apri il bar →
        </a>
      )}
      {r.esito === "disattivo" && (
        <p className="mt-3 max-w-[28ch] text-sm leading-relaxed">Luka l&apos;ha tolto dai PR: paga l&apos;ingresso o chiama Luka.</p>
      )}
      {r.esito === "sconosciuto" && (
        <p className="mt-3 max-w-[28ch] text-sm leading-relaxed">
          QR vecchio o non suo. Il PR riapra l&apos;app con il link nuovo, oppure chiama Luka.
        </p>
      )}
      {r.esito === "rete" && (
        <p className="mt-3 max-w-[28ch] text-sm leading-relaxed">
          Niente campo: se lo conosci fallo passare, la presenza stasera non si segna. Riprova appena c&apos;è rete.
        </p>
      )}
      {r.esito === "errore" && r.messaggio && <p className="mt-3 max-w-[30ch] text-sm leading-relaxed">{r.messaggio}</p>}

      <p className="mt-8 font-tech text-[10px] uppercase tracking-[0.25em] opacity-60">tocca per continuare</p>
    </button>
  );
}
