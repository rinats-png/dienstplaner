/* ==========================================================================
   Testhilfe W78 F4 Nacharbeit (Opus „ja nach Korrektur“ 1): Über die Zeit von Leitung und Planung entscheidet nur, wessen
   Person (Serverstempel angelegtAm) und persönlicher Zugang mit zweitem Faktor seit 30 Tagen bestehen. Tests, in denen eine
   andere Leitung/Planung über die Zeit einer Leitung entscheidet, richten diese Person damit „alt“ ein.
   Nur erfundene Daten, Wegwerfablage; braucht CENTRIC_PFEFFER (Verschlüsselung des Faktors) und die Ablage des Tests.
   ========================================================================== */
import { createHash } from "node:crypto";

/** Serverstempel einer lange bestehenden Person (in den Personendatensatz des Testbestands). */
export const ALT_ANGELEGT = "2020-01-01T00:00:00.000Z";

/**
 * Persönlicher Zugang (Code) mit eingerichtetem zweitem Faktor, beides `tage` alt. Gibt den Zugangsschlüssel zurück; die
 * Sitzung trägt ihn als `konto`.
 * @param {() => any} laden  Ablage des Tests
 * @param {{ raum: string, person: string, rolle: string, mandantId?: string, tage?: number, jetzt?: number }} o
 */
export async function alterZugang(laden, { raum, person, rolle, mandantId = "m1", tage = 60, jetzt = Date.now() }) {
  const K = await import("../server/lib/konten.mjs");
  const ZF = await import("../server/lib/zweifaktor.mjs");
  const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  const schluessel = `pruef-alt-${createHash("sha256").update(`${raum}/${person}/${rolle}`).digest("hex").slice(0, 16)}`;
  const am = new Date(jetzt - tage * 86400_000).toISOString();
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle, person, betrieb: 0, mandantId, name: `Testperson ${person}`, angelegt: am });
  const fid = BZ.rollenZweifaktorId(schluessel);
  await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from(`geheim-${raum}-${person}`), fid),
    generation: 1, aktiviert: am });
  return schluessel;
}
