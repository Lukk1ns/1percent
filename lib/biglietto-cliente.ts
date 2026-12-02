/**
 * Il biglietto che parte verso il cliente: link, messaggio, chat.
 *
 * Stava solo nella pagina del PR. Dal 13 ott lo usa anche il pannello,
 * perché Luka deve poter rimandare il link a chi l'ha perso senza
 * chiederlo al PR: le due copie del messaggio non devono separarsi.
 */

/** Il link che finisce su WhatsApp: assoluto, perché esce dal sito. */
export function linkBiglietto(token: string): string {
  if (typeof window === "undefined") return `/biglietto/${token}`;
  return `${window.location.origin}/biglietto/${token}`;
}

export function linkAssoluto(percorso: string): string {
  if (typeof window === "undefined") return percorso;
  return `${window.location.origin}${percorso}`;
}

/**
 * Il numero del cliente come lo vuole WhatsApp: solo cifre, col prefisso.
 * Un cellulare italiano scritto "347 123 4567" diventa "393471234567".
 * Più largo di `normalizzaNumero`: il numero del cliente lo scrive il PR
 * di fretta e non passa da nessun controllo.
 */
export function numeroCliente(grezzo: string | null): string | null {
  if (!grezzo) return null;
  const conPiu = grezzo.trim().startsWith("+");
  // Via spazi, trattini, punti e parentesi: wa.me vuole solo cifre
  let n = grezzo.replace(/\D/g, "");
  if (!conPiu && n.startsWith("00")) n = n.slice(2);
  // Cellulare italiano senza prefisso (9-10 cifre); "39347…" ce l'ha già
  else if (!conPiu && n.startsWith("3") && n.length >= 9 && n.length <= 10) n = "39" + n;
  return n.length >= 10 ? n : null;
}

/**
 * La prenotazione (`supabase/50_prenotazioni.sql`): un biglietto della
 * direzione a zero euro che in porta si paga. Quanto, sta scritto nel
 * nome della fascia — "PRENOTAZIONE · 15 € IN CASSA" — così la porta lo
 * legge anche dalla lista scaricata, senza campo. Se cambia la scritta
 * nello script, va cambiata anche qui.
 *
 * Torna gli euro da pagare, o null se non è una prenotazione.
 */
export function inCassa(tierLabel: string | null | undefined): number | null {
  const m = tierLabel?.match(/^PRENOTAZIONE · (\d+) € IN CASSA$/);
  return m ? Number(m[1]) : null;
}

/**
 * Il biglietto di un tavolo (`supabase/70_tavoli.sql`). Come la
 * prenotazione, quello che si paga in porta sta nel nome della fascia,
 * così la porta lo legge anche dalla lista scaricata senza campo:
 *
 *   TAVOLO 7                                     niente da pagare
 *   TAVOLO 7 · 20 € IN CASSA                     ognuno la sua parte
 *   TAVOLO 7 · 200 € IN CASSA · TUTTO IL TAVOLO  chi paga per tutti
 *   TAVOLO 7 · PAGA GIULIA ROSSI                 gli altri, se paga uno
 *
 * Le scritte le fa `_tavolo_ricalcola` nello script: se cambiano lì,
 * vanno cambiate qui. Il numero del tavolo non contiene mai "·".
 */
export type InfoTavolo = {
  numero: string;
  /** Quanto paga in cassa questa persona; null = niente. */
  euro: number | null;
  /** Paga lei per tutto il tavolo. */
  tutto: boolean;
  /** Il tavolo lo paga un altro: il suo nome. */
  paga: string | null;
};

export function tavoloDaEtichetta(tierLabel: string | null | undefined): InfoTavolo | null {
  if (!tierLabel?.startsWith("TAVOLO ")) return null;
  let m = tierLabel.match(/^TAVOLO (.+?) · (\d+) € IN CASSA · TUTTO IL TAVOLO$/);
  if (m) return { numero: m[1], euro: Number(m[2]), tutto: true, paga: null };
  m = tierLabel.match(/^TAVOLO (.+?) · (\d+) € IN CASSA$/);
  if (m) return { numero: m[1], euro: Number(m[2]), tutto: false, paga: null };
  m = tierLabel.match(/^TAVOLO (.+?) · PAGA (.+)$/);
  if (m) return { numero: m[1], euro: null, tutto: false, paga: m[2] };
  return { numero: tierLabel.slice("TAVOLO ".length), euro: null, tutto: false, paga: null };
}

/** Quanto si paga in porta: prenotazione o tavolo. null = niente. */
export function euroInCassa(tierLabel: string | null | undefined): number | null {
  return inCassa(tierLabel) ?? tavoloDaEtichetta(tierLabel)?.euro ?? null;
}

/**
 * Il messaggio col biglietto.
 *
 * Se il cliente potrebbe avere meno di 16 anni la sera della serata, il
 * modulo di delega ci finisce dentro da solo: chi lo manda non deve
 * ricordarsi di niente e il ragazzo se lo scarica subito, non la sera
 * stessa davanti alla porta.
 */
export function messaggioBiglietto(
  b: { nome: string; token: string; tier_label?: string | null },
  evento: string,
  quando: string,
  delega?: { serve: boolean; url: string },
): string {
  const euro = inCassa(b.tier_label);
  const tavolo = tavoloDaEtichetta(b.tier_label);
  const testa = tavolo
    ? `Ciao ${b.nome}! Ecco il tuo biglietto per ${evento} — ${quando}.\n` +
      `Sei al TAVOLO ${tavolo.numero}.\n` +
      (tavolo.euro !== null && tavolo.tutto
        ? `All'ingresso paghi tu per tutto il tavolo: ${tavolo.euro} € in cassa.\n`
        : tavolo.euro !== null
          ? `All'ingresso paghi ${tavolo.euro} € in cassa.\n`
          : "") +
      `Puoi entrare insieme agli altri o per conto tuo: il biglietto è solo tuo.\n\n`
    : euro === null
      ? `Ciao ${b.nome}! Ecco il tuo biglietto per ${evento} — ${quando}.\n\n`
      : `Ciao ${b.nome}! Ecco la tua prenotazione per ${evento} — ${quando}.\n` +
        `All'ingresso paghi ${euro} € in cassa.\n\n`;
  const base =
    testa +
    `${linkBiglietto(b.token)}\n\n` +
    `Fallo scansionare all'ingresso, non serve stamparlo. ` +
    `Ricordati il documento fisico, non la foto sul telefono: serve a tutti.`;

  if (!delega?.serve) return base;

  return (
    base +
    `\n\n⚠️ SE HAI MENO DI 16 ANNI ti serve anche la delega firmata da un genitore. ` +
    `Scaricala qui, compilala e portala con te: senza quella non si entra.\n` +
    `${linkAssoluto(delega.url)}`
  );
}

/** Apre WhatsApp col messaggio già scritto: senza numero si sceglie la chat. */
export function apriChatCliente(numero: string | null, testo: string) {
  const base = numero ? `https://wa.me/${numero}` : "https://wa.me/";
  window.open(`${base}?text=${encodeURIComponent(testo)}`, "_blank");
}

/**
 * Copia un testo. Se il telefono non lo permette (pagina vecchia, permessi)
 * lo mostra in una finestrella da cui copiarlo a mano: mai un tasto che
 * sembra aver fatto qualcosa e invece niente.
 */
export async function copia(testo: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(testo);
    return true;
  } catch {
    window.prompt("Tieni premuto qui sotto e copia:", testo);
    return false;
  }
}

/** Per cercare senza badare a maiuscole e accenti: "nicolò" = "nicolo". */
function normalizza(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

/**
 * Filtra un elenco di biglietti: ogni parola scritta deve esserci, quindi
 * "mario rossi" e "rossi mario" trovano la stessa persona. Vuoto = tutti.
 */
export function cercaBiglietti<T>(lista: T[], cerca: string, dove: (b: T) => string): T[] {
  const parole = normalizza(cerca).split(/\s+/).filter(Boolean);
  if (parole.length === 0) return lista;
  return lista.filter((b) => {
    const testo = normalizza(dove(b));
    return parole.every((p) => testo.includes(p));
  });
}
