#!/usr/bin/env node
/* ==========================================================================
   Freischalt-Prüfung der öffentlichen Registrierung (W6f)

   Liest nur (server/lib/registrierung-bereit.mjs): je Punkt JA/NEIN. Werte
   aus der Umgebung erscheinen nie — nur gesetzt/ungesetzt. Den Schalter
   CENTRIC_PUBLIC_REGISTRATION legt der Betreiber um, nicht dieses Werkzeug.

   Aufruf im laufenden Container (Server darf laufen — es wird nur gelesen):
     docker exec centric-dp-web node werkzeug/registrierung-bereit.mjs
     docker exec centric-dp-web node werkzeug/registrierung-bereit.mjs --lage
     docker exec centric-dp-web node werkzeug/registrierung-bereit.mjs --erneuert-ab 2026-12-03
   --lage: zusätzlich die Zahlen von heute und gestern (Registrierungen,
           gebremst/429, Fehler, Bestätigungen, Konto-Testbetriebe gegen die
           Tagesgrenze) und Warnungen (lib/registrierung-lage.mjs).
   --erneuert-ab: aktive Verwalterschlüssel und Betreibercodes, die vor
           diesem Tag angelegt wurden, gelten als nicht erneuert (NEIN).
   Ausgang: 0 bereit · 2 mindestens ein NEIN · 1 nicht prüfbar
   ========================================================================== */

process.env.CENTRIC_ABLAGE = process.env.CENTRIC_ABLAGE || "dateien";
const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? String(process.argv[i + 1] || "") : null; };
try {
  const erneuertAb = arg("--erneuert-ab");
  if (erneuertAb !== null && !/^\d{4}-\d{2}-\d{2}$/.test(erneuertAb)) throw new Error("--erneuert-ab braucht JJJJ-MM-TT");
  const { getStore } = await import("../server/lib/ablage.mjs");
  const { registrierungBereit } = await import("../server/lib/registrierung-bereit.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });
  const e = await registrierungBereit(store, { erneuertAb });
  for (const p of e.punkte) console.log(`${p.ok ? "JA  " : "NEIN"} ${p.text}`);
  if (process.argv.includes("--lage")) {
    const { registrierungLage, lageText } = await import("../server/lib/registrierung-lage.mjs");
    const jetzt = Date.now(); // zeit-ok: Werkzeug im Betrieb, liest den heutigen und gestrigen Tag
    for (const d of [0, 1]) {
      const tag = new Date(jetzt - d * 86400000).toISOString().slice(0, 10);
      console.log(`LAGE ${lageText(await registrierungLage(store, null, { tag }))}`);
    }
  }
  console.log(`Ergebnis: ${e.bereit ? "bereit" : "NICHT bereit"}`);
  process.exitCode = e.bereit ? 0 : 2;
} catch (e) {
  console.error(`Nicht prüfbar: ${e && e.message ? e.message : e}`);
  process.exitCode = 1;
}
