#!/usr/bin/env node
/* ==========================================================================
   Verlustfälle nach einer Wiederherstellung prüfen (O1, server/lib/verlustbuch.mjs)

   Liest das Verlustbuch im Zustandsverzeichnis (CENTRIC_ZUSTAND, Vorgabe
   <CENTRIC_DATEN>-zustand) und die Ablage (CENTRIC_DATEN) und meldet jeden
   eingelösten Verlustfall, den die Ablage nach einem Rücksprung nicht mehr
   kennt und bei dem der damals ersetzte zweite Faktor wieder gilt.

   Die Ablage wird nur gelesen: Es wird nichts geändert und nichts
   zurückgesetzt. Was zu tun ist, steht in docs/RESTORE-ANLEITUNG.md.

   Aufruf (Host, Server darf laufen — es wird nur gelesen):
     CENTRIC_DATEN=… CENTRIC_ZUSTAND=… CENTRIC_ABLAGE=dateien node werkzeug/verlustfaelle-pruefen.mjs
   Ausgang: 0 kein Befund · 2 Befund(e) · 1 nicht prüfbar

   Nach dem Rückweg des Betriebs (neuer Zugangscode o. ä.) den Befund als
   erledigt vermerken — das ändert nur das Verlustbuch, nie die Ablage:
     … node werkzeug/verlustfaelle-pruefen.mjs --erledigt F-XXXXXXXXXXXXXXXX
   ========================================================================== */

process.env.CENTRIC_ABLAGE = process.env.CENTRIC_ABLAGE || "dateien";
const i = process.argv.indexOf("--erledigt");
try {
  if (i >= 0) {
    const fall = String(process.argv[i + 1] || "");
    const { verlustErledigt } = await import("../server/lib/verlustbuch.mjs");
    const e = await verlustErledigt({ fall });
    if (!e.ok) throw new Error(`Fall ${fall || "(fehlt)"} steht nicht im Verlustbuch.`);
    console.log(`Verlustbuch: ${fall} als erledigt vermerkt${e.grund === "schon" ? " (war es schon)" : ""}.`);
  }
  const { getStore } = await import("../server/lib/ablage.mjs");
  const { verlustbuchPruefen, befundText } = await import("../server/lib/verlustbuch.mjs");
  const p = await verlustbuchPruefen(getStore({ name: "centric", consistency: "strong" }));
  console.log(`Verlustbuch: ${p.geprueft} eingelöste Fälle geprüft, ${p.befunde.length} Befunde`
    + `${p.kaputt ? `, ${p.kaputt} unlesbare Zeilen` : ""}.`);
  for (const b of p.befunde) console.log(`BEFUND ${befundText(b)}`);
  process.exitCode = p.befunde.length ? 2 : p.kaputt ? 1 : 0;
} catch (e) {
  console.error(`Nicht prüfbar: ${e && e.message ? e.message : e}`);
  process.exitCode = 1;
}
