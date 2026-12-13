/* ==========================================================================
   WIEDEREINTRITT: ALTE ZUGÄNGE ENDEN ENDGÜLTIG

   Mit dem neuen Zeitraum fällt der Austritt weg, an dem bisher jeder Zugang der Person scheiterte. Deshalb wird VOR dem
   Speichern alles zurückgezogen, was noch an der Person hängt: Zugangscodes, Konto-Mitgliedschaften, offene Einladungen,
   Sitzungen, Sicherungsschlüssel, Kalender-Feed, bestätigte Mail-Adresse und Push-Anmeldungen. Ein Fehler wird weitergereicht
   (fail-closed): dann gibt es keinen Wiedereintritt.
   ========================================================================== */
import { alleKontenStreng, kontoAendern } from "./konten.mjs";
import { widerrufen as widerrufbuchEintragen, gesperrtesKonto, kettenHuelle } from "./widerrufbuch.mjs";
import { mitgliedschaftenDesRaums, mitgliedschaftEntziehen } from "./accounts.mjs";
import { einladungenDerPersonWiderrufen } from "./einladungen.mjs";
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
  const person = String(personId);
  const gemeint = (k) => !!k && k.person !== null && k.person !== undefined && String(k.person) === person
    && (!k.mandantId || k.mandantId === mandantId);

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
  }

  let konten = 0;
  for (const m of await mitgliedschaftenDesRaums(store, raum, { streng: true })) {
    if (m.status === "entzogen" || !gemeint(m)) continue;
    const erg = await mitgliedschaftEntziehen(store, m.accountId, raum);
    if (!erg || !erg.ok) throw new Error("Mitgliedschaft nicht entziehbar");
    konten++;
  }

  const einladungen = await einladungenDerPersonWiderrufen(store, { raum, mandantId, person });
  /* Jeder gemeldete Fehler bricht ab: dann gibt es keinen Wiedereintritt, ein neuer Versuch holt den Rest nach. */
  const vollstaendig = (r) => { if (r && r.fehler) throw new Error("Zurückziehen unvollständig"); };
  vollstaendig(await sitzungenBeendenWenn((s) => s.bestand === raum && (hashes.has(s.konto)
    || (String(s.person) === person && (!s.mandantId || s.mandantId === mandantId)))));
  if (hashes.size) vollstaendig(await schluesselWiderrufenWenn(schluesselDerZugaenge(hashes), "zugang-gesperrt", { ablage: sitzungsSpeicher() }));
  vollstaendig(await herkunftsloseFeedsWiderrufen(store, [{ raum, mandantId, personId: person }]));
  vollstaendig(await bestaetigungEntfernen(store, raum, mandantId, person));
  /* Push-Anmeldungen, auch unter dem alten Schlüssel ohne Betrieb. */
  await store.delete(pushSchluessel(raum, mandantId, person));
  await store.delete(`push:${raum}:${person}`);
  if (kette.length) await widerrufbuchEintragen(store, kette, "zugang-gesperrt");
  return { codes, konten, einladungen };
}
