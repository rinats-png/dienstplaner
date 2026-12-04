/* ==========================================================================
   Befüllte synthetische Testumgebung für die Wiederherstellungsprobe (S-6, Betreiberentscheidung 04.12. Nr. 10:
   „0/0 Konten reicht nicht“) — NUR Test/CI, nie gegen echte Daten.

   Schreibt über die echte Anwendungsschicht (server/lib), damit jede Datei das gültige Umschlagformat hat:

     3 Räume       je ein Mandant mit Personen, Dienstarten, Plan (Zyklus und Abweichungen), Abwesenheiten,
                   je zwei Stände (Standvermerke)
     6 Konten      E-Mail-Konten (account:*), bestätigt, mit Passwort und Mitgliedschaft; eines gesperrt
                   (Ablage) und im Konto-Widerrufbuch (Zustand) vermerkt
     6 Zugänge     Codezugänge (konto:*), je Raum Leitung und Pflege
     5 Faktoren    zweiter Faktor aktiv: 3 Codezugänge, 2 Konten
     Zustand       Schlüsselepoche und Konto-Widerrufbuch unter CENTRIC_ZUSTAND

   Alle Namen, Adressen, Codes und Passwörter sind erfunden bzw. zufällig und verlassen den Prozess nie.
   Die Erwartung (--erwartung DATEI) enthält nur Zahlen, Raumnamen, Kennungen (Prüfsummen) und je Faktor die
   Prüfsumme seines Geheimnisses — kein Geheimnis selbst.

   Aufruf: node befuellte-testdaten.mjs --erwartung DATEI
   Umgebung: CENTRIC_DATEN, CENTRIC_ZUSTAND, CENTRIC_PFEFFER; CENTRIC_APP_WURZEL (Vorgabe /app = im Bild)
   ========================================================================== */
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const APP = process.env.CENTRIC_APP_WURZEL || "/app";
const ziel = process.argv[process.argv.indexOf("--erwartung") + 1];
if (!process.argv.includes("--erwartung") || !ziel) {
  console.error("Aufruf: node befuellte-testdaten.mjs --erwartung DATEI");
  process.exit(2);
}

const { getStore } = await import(`${APP}/server/lib/ablage.mjs`);
const B = await import(`${APP}/server/lib/bestand.mjs`);
const A = await import(`${APP}/server/lib/accounts.mjs`);
const P = await import(`${APP}/server/lib/passwoerter.mjs`);
const K = await import(`${APP}/server/lib/konten.mjs`);
const C = await import(`${APP}/server/lib/codes.mjs`);
const ZF = await import(`${APP}/server/lib/zweifaktor.mjs`);
const BZ = await import(`${APP}/server/lib/betreiber-zweifaktor.mjs`);
const KF = await import(`${APP}/server/lib/kontofaktor.mjs`);
const KB = await import(`${APP}/server/lib/kontowiderrufbuch.mjs`);

const store = getStore({ name: "centric", consistency: "strong" });
const sha = (x) => createHash("sha256").update(x).digest("hex");

const person = (id, vorname, nachname, rolle) => ({
  id, vorname, nachname, rolle, status: "aktiv", bereich: "ALLE", geburtstag: "1985-03-01", personalnummer: `PN-${id}`,
  zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
});
const RAEUME = [
  ["probe-nord", "Haus Nord (Probe)", [["n1", "Anna", "Adler", "leitung"], ["n2", "Bernd", "Berg", "pflege"],
    ["n3", "Cora", "Clausen", "pflege"], ["n4", "Dirk", "Dahl", "pflege"]]],
  ["probe-sued", "Haus Süd (Probe)", [["s1", "Eva", "Ernst", "leitung"], ["s2", "Falk", "Frey", "pflege"],
    ["s3", "Gina", "Gold", "pflege"]]],
  ["probe-west", "Haus West (Probe)", [["w1", "Hugo", "Hahn", "leitung"], ["w2", "Ines", "Iske", "pflege"],
    ["w3", "Jan", "Jung", "pflege"], ["w4", "Kai", "Kern", "pflege"], ["w5", "Lea", "Lutz", "pflege"]]],
];
/* Fachrolle im Bestand → Zugangsrolle (rollenvergabe.mjs RANG). */
const ZUGANG = (rolle) => (rolle === "leitung" ? "leitung" : "mitarbeiter");
const TAGE = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];

const erwartung = { raeume: [], konten: 0, gesperrt: 0, mitgliedschaften: 0, zugaenge: 0, zweifaktor: [] };

for (const [raum, name, roh] of RAEUME) {
  const personen = roh.map((p) => person(...p));
  const abwesenheiten = personen.slice(1, 3).map((p, i) => ({
    id: `ab-${p.id}`, personId: p.id, art: i ? "urlaub" : "krank", von: TAGE[i], bis: TAGE[i + 1], notiz: "",
  }));
  const abweichungen = {};
  personen.forEach((p, i) => TAGE.forEach((d, j) => { abweichungen[`${p.id}|${d}`] = ["F", "S", "N", "-"][(i + j) % 4]; }));
  const mandant = {
    id: "m1", name, status: "aktiv",
    einheiten: [{ id: "e1", name: "Wohnbereich 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
      { id: "S", name: "Spät", start: "13:30", ende: "21:30", pause: 30 },
      { id: "N", name: "Nacht", start: "21:15", ende: "06:15", pause: 45 }],
    qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6 },
    zyklus: { wochen: 1, tage: ["F", "F", "S", "S", "N", "-", "-"], vorlage: null },
    personen, abweichungen, abwesenheiten, erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [],
  };
  const e1 = await B.bestandSchreiben(store, raum, { version: 5, mandanten: [{ ...mandant, name: `${name} – Entwurf` }] },
    { durch: "Probe-Testdaten" });
  if (!e1.ok) throw new Error(`Bestand ${raum}: ${JSON.stringify(e1)}`);
  const e2 = await B.bestandSchreiben(store, raum, { version: 5, mandanten: [mandant] },
    { erwarteterStand: e1.stand, durch: "Probe-Testdaten" });
  if (!e2.ok) throw new Error(`Zweiter Stand ${raum}: ${JSON.stringify(e2)}`);
  const gelesen = await B.bestandLesen(store, raum);
  erwartung.raeume.push({
    raum, name, personen: personen.length, abwesenheiten: abwesenheiten.length,
    abweichungen: Object.keys(abweichungen).length, pruefsumme: sha(JSON.stringify(gelesen.bestand.mandanten)),
  });
}

/* Ein Code je Leitung und je erster Pflegekraft; zufällig, verlässt den Prozess nie. */
const jetzt = Date.now();
const faktor = async (id, etikett, art) => {
  const b = await ZF.zweifaktorBeginnen(store, id, etikett);
  if (!b.geheimnis) throw new Error(`Faktor ${art}: ${JSON.stringify(b)}`);
  const roh = ZF.base32Dekodieren(b.geheimnis);
  const f = await ZF.zweifaktorBestaetigen(store, id, ZF.hotp(roh, ZF.schrittZu(jetzt)), jetzt);
  if (f.fehler) throw new Error(`Faktor ${art} bestätigen: ${f.fehler}`);
  erwartung.zweifaktor.push({ id, art, geheimnis_sha256: sha(roh) });
};
let codeNr = 0;
for (const [raum, , roh] of RAEUME) {
  for (const [pid, , , rolle] of [roh[0], roh[1]]) {
    const code = `PRB-${randomBytes(6).toString("hex").toUpperCase()}`;
    const schl = C.ablageSchluessel(code);
    await K.kontoSchreiben(store, schl, { name: `Probe ${pid}`, bestand: raum, rolle: ZUGANG(rolle), person: pid, betrieb: 0,
      mandantId: "m1", angelegt: "2026-11-01T00:00:00.000Z" });
    erwartung.zugaenge++;
    if (codeNr++ % 2 === 0) await faktor(BZ.rollenZweifaktorId(schl), `Probe ${pid}`, "zugang");
  }
}

const pw = await P.passwortAblegen(randomBytes(18).toString("base64"));
const kontoIds = [];
for (let i = 1; i <= 6; i++) {
  const e = await A.accountAnlegen(store, { email: `probe-konto-${i}@example.org` });
  if (!e.ok) throw new Error(`Konto ${i}: ${e.grund}`);
  const id = e.account.id;
  await A.emailBestaetigen(store, id);
  if (!(await A.passwortSetzen(store, id, pw)).ok) throw new Error(`Passwort ${i}`);
  await A.accountAendern(store, id, { status: "aktiv" });
  /* je Raum zwei Konten, jede Person höchstens einmal (die letzten beiden Personen des Raums) */
  const [raum, , roh] = RAEUME[(i - 1) % RAEUME.length];
  const p = roh[roh.length - 1 - Math.floor((i - 1) / RAEUME.length)];
  const m = await A.mitgliedschaftAnlegen(store, { accountId: id, raum, betrieb: 0, mandantId: "m1", person: p[0],
    rolle: ZUGANG(p[3]), status: "aktiv" });
  if (!m.ok) throw new Error(`Mitgliedschaft ${i}: ${m.grund}`);
  erwartung.mitgliedschaften++;
  kontoIds.push(id);
}
erwartung.konten = kontoIds.length;
await faktor(KF.kontoFaktorId(kontoIds[0]), "Konto", "konto");
await faktor(KF.kontoFaktorId(kontoIds[1]), "Konto", "konto");
await A.accountSperren(store, kontoIds[5]);
await KB.kontoSperreVermerken(store, kontoIds[5]);
erwartung.gesperrt = 1;

writeFileSync(ziel, `${JSON.stringify(erwartung)}\n`, { mode: 0o600 });
console.log(JSON.stringify({ raeume: erwartung.raeume.length, konten: erwartung.konten, zugaenge: erwartung.zugaenge,
  zweifaktor: erwartung.zweifaktor.length, mitgliedschaften: erwartung.mitgliedschaften }));
