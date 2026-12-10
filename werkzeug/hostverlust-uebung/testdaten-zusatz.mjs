// Hilfsskript von lauf.sh (Trockenuebung Hostverlust, nur synthetisch; nie gegen echte Daten).
// Legt zu den Testdaten ein Konto mit bekanntem Uebungspasswort und einen Uebungs-Zugangscode an.
// Umgebung: CENTRIC_DATEN, CENTRIC_ZUSTAND, CENTRIC_PFEFFER, CENTRIC_ABLAGE=dateien, APP (Repo-Wurzel)
const APP = process.env.APP;
const { getStore } = await import(`${APP}/server/lib/ablage.mjs`);
const A = await import(`${APP}/server/lib/accounts.mjs`);
const P = await import(`${APP}/server/lib/passwoerter.mjs`);
const K = await import(`${APP}/server/lib/konten.mjs`);
const C = await import(`${APP}/server/lib/codes.mjs`);
const store = getStore({ name: "centric", consistency: "strong" });
const e = await A.accountAnlegen(store, { email: "uebung-konto@example.org" });
if (!e.ok) throw new Error(`Konto: ${e.grund}`);
await A.emailBestaetigen(store, e.account.id);
if (!(await A.passwortSetzen(store, e.account.id, await P.passwortAblegen("Uebung-Wegwerf-Passwort-1"))).ok) throw new Error("Passwort");
await A.accountAendern(store, e.account.id, { status: "aktiv" });
const m = await A.mitgliedschaftAnlegen(store, { accountId: e.account.id, raum: "probe-nord", betrieb: 0, mandantId: "m1",
  person: "n2", rolle: "mitarbeiter", status: "aktiv" });
if (!m.ok) throw new Error(`Mitgliedschaft: ${m.grund}`);
await K.kontoSchreiben(store, C.ablageSchluessel("UEB-ZUGANG-0001"), { name: "Uebung n3", bestand: "probe-nord", rolle: "mitarbeiter",
  person: "n3", betrieb: 0, mandantId: "m1", angelegt: "2026-11-01T00:00:00.000Z" });
console.log("Zusatzdaten ok: Konto und Uebungs-Zugangscode");
