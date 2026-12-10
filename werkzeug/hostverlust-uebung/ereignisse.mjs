// Hilfsskript von lauf.sh (Trockenuebung Hostverlust, nur synthetisch; nie gegen echte Daten). Aufruf: node ereignisse.mjs seed|nach <ausgabe.json>
// Umgebung: CENTRIC_DATEN, CENTRIC_ZUSTAND, CENTRIC_PFEFFER, CENTRIC_ABLAGE=dateien, APP (Repo-Wurzel)
import { writeFileSync, readFileSync } from "node:fs";
const APP = process.env.APP;
const [modus, aus] = process.argv.slice(2);
const { getStore } = await import(`${APP}/server/lib/ablage.mjs`);
const A = await import(`${APP}/server/lib/accounts.mjs`);
const P = await import(`${APP}/server/lib/passwoerter.mjs`);
const K = await import(`${APP}/server/lib/konten.mjs`);
const C = await import(`${APP}/server/lib/codes.mjs`);
const B = await import(`${APP}/server/lib/bestand.mjs`);
const WB = await import(`${APP}/server/lib/widerrufbuch.mjs`);
const KB = await import(`${APP}/server/lib/kontowiderrufbuch.mjs`);
const VB = await import(`${APP}/server/lib/verlustbuch.mjs`);
const ZF = await import(`${APP}/server/lib/zweifaktor.mjs`);
const BZ = await import(`${APP}/server/lib/betreiber-zweifaktor.mjs`);
const store = getStore({ name: "centric", consistency: "strong" });
const PW = "Uebung-Wegwerf-Passwort-1";
const CODE = "UEB-ZUGANG-0001";
const EMAIL = "uebung-konto@example.org";
if (modus === "seed") {
  const e = await A.accountAnlegen(store, { email: EMAIL });
  if (!e.ok) throw new Error(`Konto: ${e.grund}`);
  await A.emailBestaetigen(store, e.account.id);
  if (!(await A.passwortSetzen(store, e.account.id, await P.passwortAblegen(PW))).ok) throw new Error("Passwort");
  await A.accountAendern(store, e.account.id, { status: "aktiv" });
  const m = await A.mitgliedschaftAnlegen(store, { accountId: e.account.id, raum: "probe-nord", betrieb: 0, mandantId: "m1",
    person: "n2", rolle: "mitarbeiter", status: "aktiv" });
  if (!m.ok) throw new Error(`Mitgliedschaft: ${m.grund}`);
  const schl = C.ablageSchluessel(CODE);
  await K.kontoSchreiben(store, schl, { name: "Uebung n3", bestand: "probe-nord", rolle: "mitarbeiter", person: "n3", betrieb: 0,
    mandantId: "m1", angelegt: "2026-11-01T00:00:00.000Z" });
  /* Traeger mit aktivem Faktor fuer den Verlustfall: der erste Codezugang mit Faktor */
  const alle = await K.alleKonten(store);
  let traeger = null;
  for (const s of Object.keys(alle)) {
    const id = BZ.rollenZweifaktorId(s);
    const st = await ZF.zweifaktorStand(store, id);
    if (st.aktiv) { traeger = { id, faktorKennung: st.faktorKennung }; break; }
  }
  if (!traeger) throw new Error("kein Traeger mit Faktor");
  writeFileSync(aus, JSON.stringify({ accountId: e.account.id, schluessel: schl, traeger }) + "\n", { mode: 0o600 });
  console.log("seed ok: Konto, Zugangscode, Traeger fuer Verlustfall");
} else if (modus === "nach") {
  const s = JSON.parse(readFileSync(aus, "utf8"));
  /* E1: Zugangscode widerrufen (Ablage gesperrt + Widerrufbuch) */
  await K.kontoAendern(store, s.schluessel, (k) => ({ ...k, gesperrt: true }));
  await WB.widerrufen(store, [s.schluessel], "trockenuebung");
  /* E2: Konto gesperrt + Konto-Widerrufbuch */
  await A.accountSperren(store, s.accountId);
  await KB.kontoSperreVermerken(store, s.accountId);
  /* E3: eingeloester Verlustfall (nur die Buchzeile im Zustand; Faktorwechsel nicht nachgebildet) */
  await VB.verlustVermerken({ traeger: s.traeger.id, fall: "F-UEBUNG0000000001", ersetzt: s.traeger.faktorKennung });
  /* E4: fachliche Aenderung nach der Sicherung (RPO) */
  const g = await B.bestandLesen(store, "probe-nord");
  const bestand = structuredClone(g.bestand);
  bestand.mandanten[0].einstellungen = { ...bestand.mandanten[0].einstellungen, ruhezeit: 12 };
  const r = await B.bestandSchreiben(store, "probe-nord", bestand, { erwarteterStand: g.stand, durch: "Trockenuebung" });
  if (!r.ok) throw new Error(`Aenderung: ${JSON.stringify(r)}`);
  console.log("nach ok: Code widerrufen, Konto gesperrt, Verlustfall vermerkt, Ruhezeit 11 -> 12");
} else if (modus === "lesen") {
  const s = JSON.parse(readFileSync(aus, "utf8"));
  const g = await B.bestandLesen(store, "probe-nord");
  const k = await K.kontoLesen(store, s.schluessel);
  const a = await A.accountLesenPerId(store, s.accountId);
  console.log(JSON.stringify({ ruhezeit: g.bestand.mandanten[0].einstellungen.ruhezeit,
    codeGesperrtInAblage: !!(k && k.gesperrt), kontoStatusInAblage: a && a.status }));
}
