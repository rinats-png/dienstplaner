/* ==========================================================================
   Abgleich der wiederhergestellten, befüllten Testumgebung gegen die Erwartung aus befuellte-testdaten.mjs
   (S-6, Nr. 10) — NUR Test/CI.

   Gegen die wiederhergestellte Ablage (CENTRIC_DATEN) mit einem eigenen, leeren Zustand (nie dem der Quelle):
     Räume      jeder Bestand über bestandLesen lesbar, Personen, Abwesenheiten, Planeinträge gleich viele und
                die Prüfsumme der Mandanten gleich
     Konten     account:* lesbar, so viele wie erwartet, gesperrte Konten gesperrt, Mitgliedschaften vollständig
     Zugänge    alleKontenStreng (konto:* und Sammelblob) so viele wie erwartet
     Faktoren   je Faktor `zweifaktor:<id>` aktiv, mit dem Pfeffer entschlüsselbar, Geheimnis-Prüfsumme gleich und
                ein frisch berechneter Code wird angenommen (codePruefen)

   Ausgabe: letzte Zeile JSON (nur Zahlen und Befundnamen, keine Inhalte). Exit 0 nur ohne Abweichung.
   Aufruf: node befuellte-pruefung.mjs ERWARTUNG.json
   ========================================================================== */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const APP = process.env.CENTRIC_APP_WURZEL || "/app";
const datei = process.argv[2];
if (!datei) { console.error("Aufruf: node befuellte-pruefung.mjs ERWARTUNG.json"); process.exit(2); }
const erwartung = JSON.parse(readFileSync(datei, "utf8"));

const { getStore } = await import(`${APP}/server/lib/ablage.mjs`);
const B = await import(`${APP}/server/lib/bestand.mjs`);
const A = await import(`${APP}/server/lib/accounts.mjs`);
const K = await import(`${APP}/server/lib/konten.mjs`);
const ZF = await import(`${APP}/server/lib/zweifaktor.mjs`);

const store = getStore({ name: "centric", consistency: "strong" });
const sha = (x) => createHash("sha256").update(x).digest("hex");
const befunde = [];
const erg = { raeume: 0, personen: 0, abwesenheiten: 0, abweichungen: 0, konten: 0, gesperrt: 0, mitgliedschaften: 0,
  zugaenge: 0, zweifaktor: 0 };

for (const r of erwartung.raeume) {
  let b = null;
  try { b = await B.bestandLesen(store, r.raum); } catch { /* unten */ }
  const m = b?.bestand?.mandanten;
  if (!Array.isArray(m) || m.length !== 1) { befunde.push(`raum-unlesbar:${r.raum}`); continue; }
  erg.raeume++;
  const n = { personen: m[0].personen?.length ?? 0, abwesenheiten: m[0].abwesenheiten?.length ?? 0,
    abweichungen: Object.keys(m[0].abweichungen || {}).length };
  erg.personen += n.personen; erg.abwesenheiten += n.abwesenheiten; erg.abweichungen += n.abweichungen;
  for (const f of ["personen", "abwesenheiten", "abweichungen"]) if (n[f] !== r[f]) befunde.push(`${f}:${r.raum}`);
  if (m[0].name !== r.name) befunde.push(`name:${r.raum}`);
  if (sha(JSON.stringify(m)) !== r.pruefsumme) befunde.push(`pruefsumme:${r.raum}`);
}

for (const { key } of (await store.list({ prefix: "account:" })).blobs) {
  let a = null;
  try { a = await store.get(key, { type: "json" }); } catch { /* unten */ }
  if (!a) { befunde.push("konto-unlesbar"); continue; }
  erg.konten++;
  if (a.status === "gesperrt") erg.gesperrt++;
  erg.mitgliedschaften += (await A.mitgliedschaftenDesAccounts(store, a.id)).length;
}
for (const f of ["konten", "gesperrt", "mitgliedschaften"]) if (erg[f] !== erwartung[f]) befunde.push(f);

try { erg.zugaenge = Object.keys(await K.alleKontenStreng(store)).length; } catch { befunde.push("zugaenge-unlesbar"); }
if (erg.zugaenge !== erwartung.zugaenge) befunde.push("zugaenge");

const jetzt = Date.now();
for (const z of erwartung.zweifaktor) {
  const e = await store.get(`zweifaktor:${z.id}`, { type: "json" }).catch(() => null);
  if (!e || e.stand !== "aktiv") { befunde.push(`faktor-fehlt:${z.art}`); continue; }
  const roh = ZF.entschluesseln(e.geheimnis, z.id);
  if (!roh) { befunde.push(`faktor-pfeffer:${z.art}`); continue; }
  if (sha(roh) !== z.geheimnis_sha256) { befunde.push(`faktor-geheimnis:${z.art}`); continue; }
  if (!ZF.codePruefen(roh, ZF.hotp(roh, ZF.schrittZu(jetzt)), jetzt).ok) { befunde.push(`faktor-code:${z.art}`); continue; }
  erg.zweifaktor++;
}
if (erg.zweifaktor !== erwartung.zweifaktor.length) befunde.push("zweifaktor");
if (erg.raeume !== erwartung.raeume.length) befunde.push("raeume");

console.log(JSON.stringify({ ok: befunde.length === 0, ...erg, befunde }));
process.exit(befunde.length ? 1 : 0);
