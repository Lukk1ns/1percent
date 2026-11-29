/**
 * Quando una serata diventa "già fatta" nei pannelli admin.
 *
 * Il database (admin_pr_eventi) la dà per finita a `coalesce(ends_at,
 * starts_at) < now()`: se la serata non ha un'ora di fine, è "già fatta"
 * nel minuto in cui comincia. Il 29/11 la DAY-OFF delle 15:00 è sparita
 * dal pannello Prevendite alle 15:00, mentre Luka stava ancora segnando
 * le prevendite in arrivo.
 *
 * Qui una serata resta aperta fino a 12 ore dopo l'inizio, con o senza
 * ora di fine: la sera stessa (e la notte dei conti) si sceglie e si
 * lavora come prima.
 */

export const ORE_SERATA_APERTA = 12;

export function serataGiaFatta(e: { passato: boolean; starts_at: string }): boolean {
  if (!e.passato) return false;
  const inizio = new Date(e.starts_at).getTime();
  if (!Number.isFinite(inizio)) return e.passato;
  return Date.now() > inizio + ORE_SERATA_APERTA * 3600 * 1000;
}

/** La stessa lista, con `passato` ricalcolato come sopra. */
export function conSerateAperte<T extends { passato: boolean; starts_at: string }>(lista: T[]): T[] {
  return lista.map((e) => ({ ...e, passato: serataGiaFatta(e) }));
}
