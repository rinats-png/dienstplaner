/* ==========================================================================
   WIEDEREINTRITT UND RÜCKKEHR: ALTE ZUGÄNGE ENDEN ENDGÜLTIG

   Gilt eine Person wieder (Wiedereintritt, rueckkehr.mjs), fällt weg, woran bisher jeder ihrer Zugänge scheiterte. Deshalb
   wird VOR dem Speichern alles zurückgezogen, was noch an der Person hängt: Zugangscodes, Konto-Mitgliedschaften, offene
   Einladungen, Sitzungen, Sicherungsschlüssel, Kalender-Feed, bestätigte Mail-Adresse und Push-Anmeldungen. Ein Fehler wird
   weitergereicht (fail-closed): dann wird nicht gespeichert.
   ========================================================================== */
import { alleKontenStreng, kontoAendern } from "./konten.mjs";
import { widerrufen as widerrufbuchEintragen, gesperrtesKonto, kettenHuelle } from "./widerrufbuch.mjs";
import { mitgliedschaftenDesRaums, mitgliedschaftEntziehen } from "./accounts.mjs";
import { einladungenDerPersonenWiderrufen } from "./einladungen.mjs";
import { sitzungenBeendenWenn, sitzungsSpeicher } from "./sitzungen.mjs";
import { schluesselDerZugaenge, schluesselWiderrufenWenn } from "./sicherungsschluessel.mjs";
import { herkunftsloseFeedsWiderrufen } from "./feedwiderruf.mjs";
import { bestaetigungEntfernen } from "./mailbestaetigung.mjs";
import { pushSchluessel } from "./versand.mjs";

/**
 * @param {any} store @param {{raum: string, mandantId: string, personId: string, durch: string}} wo
 * @returns {Promise<{codes: number, konten: number, einladungen: number}>}
 */
export async function zugaengeDerPersonZurueckziehen(store, { raum, mandantId, personId, durch }) {
  const { codes, konten, einladungen } = await zugaengeDerPersonenZurueckziehen(store, { raum, personen: [{ mandantId, personId }], durch });
  return { codes, konten, einladungen };
}

/**
 * Dasselbe für mehrere Personen eines Raums, mit einem Durchgang je Ablage (Rücksicherung, Import).
 * @param {any} store @param {{raum: string, personen: {mandantId: string, personId: string}[], durch: string}} wo
 * @returns {Promise<{codes: number, konten: number, einladungen: number, betroffen: {mandantId: string, personId: string}[]}>}
 *   `betroffen`: die Personen, bei denen ein Code, ein Konto oder eine Einladung tatsächlich geendet hat
 */
export async function zugaengeDerPersonenZurueckziehen(store, { raum, personen, durch }) {
  /** @type {Map<string, Set<string>>} Personenkennung → Betriebe */ const ziel = new Map();
  for (const x of personen) {
    const id = String(x.personId);
    if (!ziel.has(id)) ziel.set(id, new Set());
    ziel.get(id).add(x.mandantId);
  }
  const gemeint = (k) => {
    if (!k || k.person === null || k.person === undefined) return false;
    const betriebe = ziel.get(String(k.person));
    return !!betriebe && (!k.mandantId || betriebe.has(k.mandantId));
  };
  const beendet = new Set();
  const merken = (k) => { if (gemeint(k)) beendet.add(String(k.person)); };

  const alle = await alleKontenStreng(store);
  const ziele = Object.keys(alle).filter((h) => alle[h] && alle[h].bestand === raum && alle[h].rolle !== "betreiber" && gemeint(alle[h]));
  const kette = [...kettenHuelle(alle, ziele)];
  const hashes = new Set([...ziele, ...kette]);
  let codes = 0;
  for (const h of hashes) {
    if (!alle[h] || alle[h].gesperrt) continue;
    await kontoAendern(store, h, (f) => {
      const basis = f || alle[h];
      return basis.gesperrt ? basis : gesperrtesKonto(basis, durch);
    });
    codes++;
    merken(alle[h]);
  }

  let konten = 0;
  for (const m of await mitgliedschaftenDesRaums(store, raum, { streng: true })) {
    if (m.status === "entzogen" || !gemeint(m)) continue;
    const erg = await mitgliedschaftEntziehen(store, m.accountId, raum);
    if (!erg || !erg.ok) throw new Error("Mitgliedschaft nicht entziehbar");
    konten++;
    merken(m);
  }

  let einladungen = 0;
  for (const mandantId of new Set(personen.map((x) => x.mandantId))) {
    const ids = personen.filter((x) => x.mandantId === mandantId).map((x) => String(x.personId));
    const widerrufene = await einladungenDerPersonenWiderrufen(store, { raum, mandantId, personen: ids });
    einladungen += widerrufene.length;
    for (const id of widerrufene) beendet.add(id);
  }
  /* Jeder gemeldete Fehler bricht ab: dann wird nicht gespeichert, ein neuer Versuch holt den Rest nach. */
  const vollstaendig = (r) => { if (r && r.fehler) throw new Error("Zurückziehen unvollständig"); };
  vollstaendig(await sitzungenBeendenWenn((s) => s.bestand === raum && (hashes.has(s.konto) || gemeint(s))));
  if (hashes.size) vollstaendig(await schluesselWiderrufenWenn(schluesselDerZugaenge(hashes), "zugang-gesperrt", { ablage: sitzungsSpeicher() }));
  vollstaendig(await herkunftsloseFeedsWiderrufen(store, personen.map((x) => ({ raum, mandantId: x.mandantId, personId: String(x.personId) }))));
  for (const x of personen) {
    vollstaendig(await bestaetigungEntfernen(store, raum, x.mandantId, String(x.personId)));
    /* Push-Anmeldungen, auch unter dem alten Schlüssel ohne Betrieb. */
    await store.delete(pushSchluessel(raum, x.mandantId, String(x.personId)));
    await store.delete(`push:${raum}:${x.personId}`);
  }
  if (kette.length) await widerrufbuchEintragen(store, kette, "zugang-gesperrt");
  return { codes, konten, einladungen, betroffen: personen.filter((x) => beendet.has(String(x.personId))) };
}
