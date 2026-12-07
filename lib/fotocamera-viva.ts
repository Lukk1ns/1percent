"use client";

import { useEffect, useRef } from "react";

/**
 * La fotocamera che non resta nera.
 *
 * Halloween al PR1ME (31/10), la cassiera: «ogni volta si piantava
 * l'applicazione, diventava nero lo schermo per inquadrare il QR e
 * dovevo uscire per rientrare». Su iPhone la fotocamera di una pagina
 * web si spegne da sola quando lo schermo si blocca, quando si apre
 * un'altra app, arriva una chiamata o si tira giù il centro di
 * controllo — e a volte senza motivo, soprattutto dall'icona sulla
 * schermata Home. Lo scanner non se ne accorge: resta lì, nero.
 *
 * Qui il video si guarda ogni 2 secondi. Se per 6 secondi di fila è
 * spento, muto o fermo sullo stesso fotogramma, si riaccende da solo.
 * Lo stesso appena si torna sulla pagina. Se dopo 3 tentativi in un
 * minuto è ancora nero, ci si arrende e si chiede un tocco (lì c'è
 * anche "ricarica la pagina", che rifà tutto senza perdere l'accesso).
 *
 * In più, finché la fotocamera è accesa, lo schermo non va in blocco
 * (dove il telefono lo permette): niente blocco, niente nero.
 */
export function useFotocameraViva(opts: {
  /** id del div in cui lo scanner mette il video */
  contenitore: string;
  /** la fotocamera dovrebbe essere accesa adesso */
  accesa: boolean;
  /** cambia ogni volta che la fotocamera riparte (anche a mano) */
  giro: number;
  /** la fa ripartire */
  riaccendi: () => void;
  /** troppi tentativi a vuoto: si chiede di toccare */
  arresa: () => void;
}) {
  const { contenitore, accesa, giro } = opts;
  const riaccendi = useRef(opts.riaccendi);
  const arresa = useRef(opts.arresa);
  useEffect(() => {
    riaccendi.current = opts.riaccendi;
    arresa.current = opts.arresa;
  });

  // Le ripartenze automatiche dell'ultimo minuto
  const tentativi = useRef<number[]>([]);
  const ferma = useRef(false);
  // la ripartenza in corso l'ha chiesta questa guardia (non un tocco)
  const mia = useRef(false);

  useEffect(() => {
    if (!accesa) return;
    ferma.current = false;
    let male = 0;
    let ultimoTempo = -1;
    // Il fotogramma fermo conta solo se il video si è già visto andare
    // avanti: un telefono che non aggiorna l'orologio del video non deve
    // far ripartire una fotocamera sana all'infinito.
    let siMuove = false;
    // appena acceso si lascia il tempo di partire
    let calmaFino = Date.now() + 7000;

    function riparti() {
      const adesso = Date.now();
      tentativi.current = tentativi.current.filter((t) => adesso - t < 60_000);
      if (tentativi.current.length >= 3) {
        ferma.current = true;
        arresa.current();
        return;
      }
      tentativi.current.push(adesso);
      male = 0;
      ultimoTempo = -1;
      calmaFino = adesso + 7000;
      mia.current = true;
      riaccendi.current();
    }

    const guardia = setInterval(() => {
      if (ferma.current || document.visibilityState !== "visible") return;
      if (Date.now() < calmaFino) return;

      const v = document.querySelector<HTMLVideoElement>(`#${contenitore} video`);
      const flusso = v?.srcObject instanceof MediaStream ? v.srcObject : null;
      const traccia = flusso?.getVideoTracks()[0];
      const tempo = v ? v.currentTime : -1;
      const fermo = tempo === ultimoTempo;
      if (!fermo && ultimoTempo > 0) siMuove = true;
      const nero =
        !v ||
        !traccia ||
        traccia.readyState === "ended" ||
        traccia.muted ||
        v.readyState < 2 ||
        (siMuove && fermo);
      ultimoTempo = tempo;

      male = nero ? male + 1 : 0;
      if (male >= 3) riparti();
    }, 2000);

    // Tornati sulla pagina (sblocco, chiamata finita, app chiusa e riaperta
    // dal multitasking): su iPhone la fotocamera di prima è quasi sempre
    // morta, quindi si riaccende subito senza aspettare la guardia.
    let nascostaDa = 0;
    function cambioVista() {
      if (document.visibilityState === "hidden") {
        nascostaDa = Date.now();
        return;
      }
      if (nascostaDa && Date.now() - nascostaDa > 800 && !ferma.current) {
        nascostaDa = 0;
        male = 0;
        ultimoTempo = -1;
        calmaFino = Date.now() + 7000;
        riaccendi.current();
      }
    }
    function tornataDallaCache(e: PageTransitionEvent) {
      if (e.persisted) riaccendi.current();
    }
    document.addEventListener("visibilitychange", cambioVista);
    window.addEventListener("pageshow", tornataDallaCache);

    return () => {
      clearInterval(guardia);
      document.removeEventListener("visibilitychange", cambioVista);
      window.removeEventListener("pageshow", tornataDallaCache);
    };
    // giro: a ogni ripartenza (anche a mano) si ricomincia a contare
  }, [accesa, contenitore, giro]);

  // Una ripartenza a mano (il tasto ↻, "accendi la fotocamera") azzera i
  // tentativi a vuoto; quelle chieste dalla guardia no.
  useEffect(() => {
    if (mia.current) {
      mia.current = false;
      return;
    }
    tentativi.current = [];
  }, [giro]);

  // Schermo sempre acceso mentre si scansiona
  useEffect(() => {
    if (!accesa) return;
    type Blocco = { release: () => Promise<void> };
    type ConBlocco = Navigator & {
      wakeLock?: { request: (t: "screen") => Promise<Blocco> };
    };
    const nav = navigator as ConBlocco;
    if (!nav.wakeLock) return;
    let blocco: Blocco | null = null;
    let finito = false;

    async function tieniAcceso() {
      if (finito || document.visibilityState !== "visible") return;
      try {
        blocco = await nav.wakeLock!.request("screen");
      } catch {
        // batteria scarica o non concesso: pazienza
      }
    }
    // il blocco si perde ogni volta che la pagina va in secondo piano
    const alRitorno = () => {
      if (document.visibilityState === "visible") void tieniAcceso();
    };
    void tieniAcceso();
    document.addEventListener("visibilitychange", alRitorno);
    return () => {
      finito = true;
      document.removeEventListener("visibilitychange", alRitorno);
      blocco?.release().catch(() => {});
    };
  }, [accesa]);
}

/**
 * Spegne lo scanner senza mai far crollare la pagina.
 *
 * `html5-qrcode` lancia un errore *subito* (non nella promessa) se gli si
 * chiede di fermarsi mentre sta ancora partendo o dopo che non è partito:
 * dentro la pulizia di React quell'errore butta giù tutta la pagina, e lo
 * schermo resta nero. Qui l'errore si prende, e i video rimasti accesi si
 * spengono a mano, così la fotocamera è libera per quella dopo.
 */
export function spegniScanner(
  inst: { stop: () => Promise<void>; clear: () => void },
  contenitore: string,
): Promise<void> {
  const aMano = () => {
    document.querySelectorAll<HTMLVideoElement>(`#${contenitore} video`).forEach((v) => {
      const s = v.srcObject instanceof MediaStream ? v.srcObject : null;
      s?.getTracks().forEach((t) => t.stop());
    });
  };
  try {
    return inst
      .stop()
      .then(() => {
        try {
          inst.clear();
        } catch {
          // già pulito
        }
      })
      .catch(aMano);
  } catch {
    aMano();
    return Promise.resolve();
  }
}
