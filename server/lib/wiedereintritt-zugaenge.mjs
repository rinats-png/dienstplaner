/* ==========================================================================
   WIEDEREINTRITT UND RÜCKKEHR: ALTE ZUGÄNGE ENDEN ENDGÜLTIG

   Gilt eine Person wieder (Wiedereintritt, rueckkehr.mjs), fällt weg, woran bisher jeder ihrer Zugänge scheiterte. Deshalb
   wird VOR dem Speichern alles zurückgezogen, was noch an der Person hängt: Zugangscodes, Konto-Mitgliedschaften, offene
   Einladungen, Sitzungen, Sicherungsschlüssel, Kalender-Feed, bestätigte Mail-Adresse und Push-Anmeldungen. Ein Fehler wird
   weitergereicht (fail-closed): dann wird nicht gespeichert.
   ========================================================================== */
import { alleKontenStreng, kontoAendern, kontoSchreiben } from "./konten.mjs";
import { widerrufen as widerrufbuchEintragen, gesperrtesKonto, kettenHuelle, nachtragAufnehmen } from "./widerrufbuch.mjs";
import { vorbehaltMerken } from "./fruehere-kennungen.mjs";
import { mitgliedschaftenDesRaums, mitgliedschaftEntziehen } from "./accounts.mjs";
import { einladungenDerPersonenWiderrufen } from "./einladungen.mjs";
import { sitzungenBeendenWenn, sitzungsSpeicher } from "./sitzungen.mjs";
import { schluesselDerZugaenge, schluesselWiderrufenWenn } from "./sicherungsschluessel.mjs";
import { herkunftsloseFeedsWiderrufen } from "./feedwiderruf.mjs";
import { bestaetigungEntfernen } from "./mailbestaetigung.mjs";
import { pushSchluessel } from "./versand.mjs";

/** Beendigungsgrund für Zugänge eines entfernten Betriebs: ein bewusster Akt, keine Rückkehr — das Betreiberwerkzeug
 *  erteilt sie nur mit ausdrücklicher Sperrübergehung neu. */
export const BETRIEB_ENTFERNT = "Betrieb entfernt";
/** Die Leitung lädt eine Person mit ruhendem Zugang neu ein: die alten Zugänge enden, nur der neue gilt. */
export const NEUE_EINLADUNG = "Neue Einladung nach Sperre";
/* `durch` (Codes) → Grund an Mitgliedschaft und Einladung. */
const entzugsGrund = (durch) => durch === "Rückkehr der Person" ? "rueckkehr"
  : durch === BETRIEB_ENTFERNT ? "betrieb-entfernt" : durch === NEUE_EINLADUNG ? "neu-eingeladen" : "wiedereintritt";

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

  /* Ein dauerhaft beschädigter Eintrag, gleich welchen Raums, hält die Rückkehr nicht auf: vorgemerkt, er endet, sobald er
     wieder lesbar ist und zu einer dieser Personen gehört. */
  /** @type {Set<string>} */ const beschaedigt = new Set();
  const alle = await alleKontenStreng(store, { beschaedigt });
  await vorbehaltMerken(store, raum, beschaedigt, personen, durch === BETRIEB_ENTFERNT ? durch : undefined);
  const ziele = Object.keys(alle).filter((h) => alle[h] && alle[h].bestand === raum && alle[h].rolle !== "betreiber" && gemeint(alle[h]));
  const kette = [...kettenHuelle(alle, ziele)];
  const hashes = new Set([...ziele, ...kette]);
  let codes = 0;
  for (const h of hashes) {
    if (!alle[h] || alle[h].gesperrt) continue;
    /* Einzeln beschädigt, aber im Sammelblob: Die Anmeldung fiele auf diese Kopie zurück — gesperrt darüberschreiben. */
    if (beschaedigt.has(`konto:${h}`)) await kontoSchreiben(store, h, gesperrtesKonto(alle[h], durch));
    else await kontoAendern(store, h, (f) => {
      const basis = f || alle[h];
      return basis.gesperrt ? basis : gesperrtesKonto(basis, durch);
    });
    codes++;
    merken(alle[h]);
  }

  let konten = 0;
  for (const m of await mitgliedschaftenDesRaums(store, raum, { streng: true })) {
    if (m.status === "entzogen" || !gemeint(m)) continue;
    const erg = await mitgliedschaftEntziehen(store, m.accountId, raum, { grund: entzugsGrund(durch) });
    if (!erg || !erg.ok) throw new Error("Mitgliedschaft nicht entziehbar");
    konten++;
    merken(m);
  }

  let einladungen = 0;
  for (const mandantId of new Set(personen.map((x) => x.mandantId))) {
    const ids = personen.filter((x) => x.mandantId === mandantId).map((x) => String(x.personId));
      const widerrufene = await einladungenDerPersonenWiderrufen(store,
      { raum, mandantId, personen: ids, grund: entzugsGrund(durch) });
    einladungen += widerrufene.length;
    for (const id of widerrufene) beendet.add(id);
  }
  /* Jeder gemeldete Fehler bricht ab: dann wird nicht gespeichert, ein neuer Versuch holt den Rest nach. */
  const vollstaendig = (r) => { if (r && r.fehler) throw new Error("Zurückziehen unvollständig"); };
  vollstaendig(await sitzungenBeendenWenn((s) => s.bestand === raum && (hashes.has(s.konto) || gemeint(s)),
    { beschaedigteUebergehen: true }));
  if (hashes.size) vollstaendig(await schluesselWiderrufenWenn(schluesselDerZugaenge(hashes), "zugang-gesperrt",
    { ablage: sitzungsSpeicher(), beschaedigteUebergehen: true }));
  vollstaendig(await herkunftsloseFeedsWiderrufen(store, personen.map((x) => ({ raum, mandantId: x.mandantId, personId: String(x.personId) }))));
  for (const x of personen) {
    vollstaendig(await bestaetigungEntfernen(store, raum, x.mandantId, String(x.personId)));
    /* Push-Anmeldungen, auch unter dem alten Schlüssel ohne Betrieb. */
    await store.delete(pushSchluessel(raum, x.mandantId, String(x.personId)));
    await store.delete(`push:${raum}:${x.personId}`);
  }
  if (kette.length) await insBuch(store, kette, beschaedigt.size > 0);
  return { codes, konten, einladungen, betroffen: personen.filter((x) => beendet.has(String(x.personId))) };
}

/**
 * Ruhe (rueckkehr.mjs): Sitzungen und Sicherungsschlüssel dieser Personen beenden und ihre Push-Anmeldung entfernen.
 * Codes, Mitgliedschaften und Einladungen bleiben. Beim Sperren und vor jedem Aufheben der Ruhe; vor dem Aufheben auch
 * der Kalender-Feed (`feeds`; während der Ruhe widerruft ihn schon jeder Abruf, kalender.mjs).
 * Wirft, wenn etwas nicht vollständig beendet ist.
 * @param {any} store @param {{raum: string, personen: {mandantId: string, personId: string}[], feeds?: boolean}} wo
 */
export async function sitzungenDerPersonenBeenden(store, { raum, personen, feeds = false }) {
  /** @type {Map<string, Set<string>>} */ const ziel = new Map();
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
  const alle = await alleKontenStreng(store, { beschaedigt: new Set() });
  const ziele = Object.keys(alle).filter((h) => alle[h] && alle[h].bestand === raum && alle[h].rolle !== "betreiber" && gemeint(alle[h]));
  const hashes = new Set([...ziele, ...kettenHuelle(alle, ziele)]);
  const vollstaendig = (r) => { if (r && r.fehler) throw new Error("Beenden unvollständig"); };
  vollstaendig(await sitzungenBeendenWenn((s) => s.bestand === raum && (hashes.has(s.konto) || gemeint(s)),
    { beschaedigteUebergehen: true }));
  if (hashes.size) vollstaendig(await schluesselWiderrufenWenn(schluesselDerZugaenge(hashes), "zugang-gesperrt",
    { ablage: sitzungsSpeicher(), beschaedigteUebergehen: true }));
  if (feeds) vollstaendig(await herkunftsloseFeedsWiderrufen(store,
    personen.map((x) => ({ raum, mandantId: x.mandantId, personId: String(x.personId) }))));
  for (const x of personen) {
    const index = `feedperson:${raum}:${x.mandantId}:${x.personId}`;
    const idx = feeds ? await store.get(index, { type: "json" }) : null;
    if (idx && typeof idx.hash === "string" && idx.hash) {
      await store.delete(`feed:${idx.hash}`);
      await store.delete(`feeddaten:${idx.hash}`);
      await store.delete(index);
    }
    await store.delete(pushSchluessel(raum, x.mandantId, String(x.personId)));
    await store.delete(`push:${raum}:${x.personId}`);
  }
}

/* Das Widerrufbuch liest alle Zugänge streng. Ist einer beschädigt, hält es den Widerruf als Nachtrag fest (wirkt in der
   Ablage schon; das Buch holt ihn beim nächsten gelungenen Schreiben nach). */
async function insBuch(store, kette, beschaedigt) {
  try { await widerrufbuchEintragen(store, kette, "zugang-gesperrt"); }
  catch (e) {
    if (!beschaedigt) throw e;
    await nachtragAufnehmen(store, kette, "zugang-gesperrt");
  }
}

/**
 * Ein Zugangseintrag, der während der Rückkehr seiner Person nicht lesbar war und es jetzt wieder ist
 * (fruehere-kennungen.mjs): nur ihn beenden, samt dem, was aus ihm entstand. Später neu Vergebenes bleibt.
 * @param {any} store @param {string} key Ablageschlüssel @param {any} x Inhalt @param {string} [durch]
 */
export async function vorbehaltenenZugangBeenden(store, key, x, durch = "Rückkehr der Person") {
  if (key.startsWith("konto:")) {
    const h0 = key.slice("konto:".length);
    /** @type {Set<string>} */ const beschaedigt = new Set();
    const alle = await alleKontenStreng(store, { beschaedigt });
    const kette = [...kettenHuelle(alle, [h0])];
    const hashes = new Set([h0, ...kette]);
    for (const h of hashes)
      if (alle[h] && !alle[h].gesperrt) await kontoAendern(store, h, (f) => (!f || f.gesperrt ? f : gesperrtesKonto(f, durch)));
    const s = await sitzungenBeendenWenn((y) => hashes.has(y.konto));
    const k = await schluesselWiderrufenWenn(schluesselDerZugaenge(hashes), "zugang-gesperrt", { ablage: sitzungsSpeicher() });
    if (s.fehler || k.fehler) console.warn("Zugangsvorbehalt: Sitzungen oder Schlüssel nicht vollständig beendet (Zugang ist gesperrt)");
    await insBuch(store, kette.length ? kette : [h0], beschaedigt.size > 0);
  } else if (key.startsWith("mitglied:")) {
    if (x.status === "entzogen") return;
    const erg = await mitgliedschaftEntziehen(store, x.accountId, x.raum, { grund: entzugsGrund(durch) });
    if (!erg || !erg.ok) throw new Error("Mitgliedschaft nicht entziehbar");
  } else {
    await einladungenDerPersonenWiderrufen(store,
      { raum: x.raum, mandantId: x.mandantId, personen: [String(x.person)], nur: x.id, grund: entzugsGrund(durch) });
  }
}
