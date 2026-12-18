/* ==========================================================================
   DEMOZUGÄNGE UND IHRE SPERRE

   Ein Demozugang steht ohne Code offen: Die Liste ist öffentlich, ein Klick
   genügt. Genau deshalb muss das Zurückziehen wirken — und zwar sofort.

   Es wirkte nicht. `zugang-sperren` setzte `gesperrt: true` auf dem Konto,
   und `anmelden` prüfte das auch. Die beiden Demopfade taten es nicht:
   `/api/demos` listete gesperrte Zugänge weiter auf, `/api/demo` ließ sie
   weiter herein. Wer einen Demozugang zurückzog, sah ihn danach unverändert
   auf der Startseite stehen.

   Aufgefallen ist es beim Aufräumen doppelt angelegter Demobetriebe: nach
   vier Sperrungen und drei Neuanlagen standen sieben Einträge in der Liste.

   Geprüft wird die ganze Kette, weil der Fehler in der Lücke zwischen ihren
   Gliedern saß:

     anlegen → listen → öffnen → sperren → nicht mehr listen → nicht mehr öffnen

   Aufruf (frischer Server mit Wegwerfablage):
     node pruefungen/serverlauf.mjs demozugang
   ========================================================================== */

const BASIS = process.env.CENTRIC_BASIS || "http://localhost:5173";
const ADMIN = process.env.CENTRIC_ADMIN || "testgeheim";
const HERKUNFT = process.env.CENTRIC_HERKUNFT || "10.7.2.2";

let ok = 0, fehl = 0;
const pruef = (t, b, z) => { if (b) { ok++; console.log("  BESTANDEN ", t, z ? "— " + z : ""); }
  else { fehl++; console.log("  FEHLT     ", t, z ? "— " + z : ""); } };

const kopf = (extra = {}) => ({ "content-type": "application/json",
  "x-forwarded-for": HERKUNFT, ...extra });

/* --- Den Demoraum einrichten ---
   Seit Oktober 2026 gibt es Codes nur für einen eingerichteten Raum, und
   einrichten darf ihn nur der Betreiber (/api/bestand-anlegen). */
const betreiberCode = (await (await fetch(`${BASIS}/einrichten`, { method: "POST",
  headers: kopf({ authorization: `Bearer ${ADMIN}` }),
  body: JSON.stringify({ name: "Betreiber Kontrolllauf", bestand: "demo-pruefung", rolle: "betreiber" }),
})).json()).zugangscode;
const betreiber = await (await fetch(`${BASIS}/api/anmelden`, { method: "POST", headers: kopf(),
  body: JSON.stringify({ zugangscode: betreiberCode }) })).json();
const raumAngelegt = await fetch(`${BASIS}/api/bestand-anlegen`, { method: "POST",
  headers: kopf({ authorization: `Bearer ${betreiber.token}` }),
  /* „demo-“ entsteht nur mit der Vorlage „demo“ (die drei Demo-Kennungen). */
  body: JSON.stringify({ bestand: "demo-pruefung", vorlage: "demo", inhalt: { version: 9, stand: 1, mandanten: [
    { id: "m-nordwacht", name: "Prüfbetrieb", personen: [] }, { id: "m-lindenhof", name: "Prüfbetrieb Zwei", personen: [] },
    { id: "m-steinbach", name: "Prüfbetrieb Drei", personen: [] }] } }),
});
pruef("Demoraum eingerichtet", raumAngelegt.status === 200, `Status ${raumAngelegt.status}`);

/* --- Einen Demozugang anlegen --- */
const anlegen = await (await fetch(`${BASIS}/einrichten`, {
  method: "POST", headers: kopf({ authorization: `Bearer ${ADMIN}` }),
  body: JSON.stringify({ name: "Prüfbetrieb", bestand: "demo-pruefung",
    rolle: "leitung", betrieb: 0, demo: true, gruppe: "Prüfung" }),
})).json();
pruef("Demozugang angelegt", !!anlegen.zugangscode, anlegen.fehler || "");

/* --- Derselbe Zugang ein zweites Mal: abgewiesen ---

   Das Bereitstellungsskript lief einmal zweimal, und jeder Demobetrieb
   stand doppelt auf der Startseite. Der Server hält jetzt dagegen: Ein
   zweiter aktiver Demozugang für denselben Betrieb und dieselbe Rolle
   bekommt 409 und den Verweis auf den vorhandenen.                       */
const nochmalAnlegen = await fetch(`${BASIS}/einrichten`, {
  method: "POST", headers: kopf({ authorization: `Bearer ${ADMIN}` }),
  body: JSON.stringify({ name: "Prüfbetrieb", bestand: "demo-pruefung",
    rolle: "leitung", betrieb: 0, demo: true, gruppe: "Prüfung" }),
});
const doppeltD = await nochmalAnlegen.json();
pruef("ein zweiter gleicher Demozugang wird mit 409 abgewiesen",
  nochmalAnlegen.status === 409, `Status ${nochmalAnlegen.status}`);
pruef("und nennt den vorhandenen", !!(doppeltD.vorhanden && doppeltD.vorhanden.id),
  doppeltD.vorhanden?.id);
pruef("ohne einen Code zu erzeugen", !doppeltD.zugangscode);

/* Ein anderer Betrieb im selben Raum ist kein Duplikat. */
const zweiter = await (await fetch(`${BASIS}/einrichten`, {
  method: "POST", headers: kopf({ authorization: `Bearer ${ADMIN}` }),
  body: JSON.stringify({ name: "Prüfbetrieb Zwei", bestand: "demo-pruefung",
    rolle: "leitung", betrieb: 1, demo: true, gruppe: "Prüfung" }),
})).json();
pruef("ein anderer Betrieb im selben Raum geht durch", !!zweiter.zugangscode, zweiter.fehler || "");

/* --- Er steht in der öffentlichen Liste --- */
const liste1 = await (await fetch(`${BASIS}/api/demos`,
  { headers: { "x-forwarded-for": HERKUNFT } })).json();
const meiner = (liste1.demos || []).find((d) => d.bestand === "demo-pruefung" && d.betrieb === 0);
const anderer = (liste1.demos || []).find((d) => d.bestand === "demo-pruefung" && d.betrieb === 1);
pruef("erscheint in der öffentlichen Liste", !!meiner, meiner?.id);
pruef("der zweite Betrieb ebenso", !!anderer, anderer?.id);
pruef("die Liste nennt keinen Code und keine Prüfsumme",
  !/zugangscode|pruefsumme|[0-9a-f]{64}/i.test(JSON.stringify(liste1)));

/* --- Und lässt sich ohne Code öffnen --- */
const auf = await fetch(`${BASIS}/api/demo`, { method: "POST",
  headers: kopf(), body: JSON.stringify({ id: meiner?.id }) });
const aufD = await auf.json();
pruef("lässt sich ohne Code öffnen", auf.status === 200 && !!aufD.token, aufD.fehler || "");
pruef("die Sitzung trägt die Rolle des Zugangs", aufD.rolle === "leitung", aufD.rolle);
pruef("die Antwort trägt das Merkmal demo (steuert den Rollenwähler im Client)", aufD.demo === true, String(aufD.demo));
const bestD = await (await fetch(`${BASIS}/api/bestand`, { headers: kopf({ authorization: `Bearer ${aufD.token}` }) })).json();
pruef("auch /api/bestand meldet demo für die Demo-Sitzung", bestD.demo === true, String(bestD.demo));
for (const [p, m] of [["/api/zugang-sperren", "POST"], ["/api/vollausgabe", "GET"], ["/api/sicherungsschluessel", "POST"], ["/api/wiederherstellen", "POST"]]) {
  const r = await fetch(`${BASIS}${p}`, { method: m, headers: kopf({ authorization: `Bearer ${aufD.token}` }), ...(m === "POST" ? { body: JSON.stringify({ alleDesBetriebs: true }) } : {}) });
  pruef(`Demo-Sitzung (Rollenwähler) bekommt auf ${p} kein Verwaltungsrecht`, r.status === 403, `Status ${r.status}`);
}
/* Zugang mit Code zu einem Demokonto: ebenfalls Demo-Sitzung (keine Verwaltungswege) */
const codeDemo = await fetch(`${BASIS}/api/anmelden`, { method: "POST", headers: kopf(), body: JSON.stringify({ zugangscode: anlegen.zugangscode }) });
const codeDemoD = await codeDemo.json();
pruef("Anmeldung mit dem Code eines Demokontos meldet demo", codeDemoD.demo === true, String(codeDemoD.demo));
const codeSperre = await fetch(`${BASIS}/api/zugang-sperren`, { method: "POST", headers: kopf({ authorization: `Bearer ${codeDemoD.token}` }), body: JSON.stringify({ alleDesBetriebs: true }) });
pruef("und darf damit keine Zugänge sperren", codeSperre.status === 403, `Status ${codeSperre.status}`);

/* --- Genau einen Eintrag über seine öffentliche Kennung zurückziehen ---

   Das ist der Weg der Betreiberkonsole: Sie sieht dieselbe Liste wie die
   Startseite und zieht den einen Eintrag zurück, der zu viel ist — ohne
   den Code, den nach dem Anlegen niemand mehr hat.                       */
const aufB = await (await fetch(`${BASIS}/api/demo`, { method: "POST",
  headers: kopf(), body: JSON.stringify({ id: anderer?.id }) })).json();
/* Seit 1e.4b: Die Leitung von Betrieb 0 greift nicht in Betrieb 1 ein. */
const quer = await (await fetch(`${BASIS}/api/zugang-sperren`, {
  method: "POST", headers: kopf({ authorization: `Bearer ${aufD.token}` }),
  body: JSON.stringify({ id: anderer?.id }),
})).json();
pruef("die Demo-Leitung von Betrieb 0 zieht den Demozugang von Betrieb 1 nicht zurück", !quer.gesperrt,
  JSON.stringify(quer));
const sperrId = await (await fetch(`${BASIS}/api/zugang-sperren`, {
  method: "POST", headers: kopf({ authorization: `Bearer ${betreiber.token}` }),
  body: JSON.stringify({ id: anderer?.id }),
})).json();
pruef("ein Demozugang lässt sich über seine Kennung zurückziehen",
  sperrId.ok === true && sperrId.gesperrt === 1, JSON.stringify(sperrId));
pruef("seine laufende Sitzung endet mit", sperrId.sitzungenBeendet === 1,
  `${sperrId.sitzungenBeendet} beendet`);
const listeId = await (await fetch(`${BASIS}/api/demos`,
  { headers: { "x-forwarded-for": HERKUNFT } })).json();
pruef("er fehlt danach in der Liste", !(listeId.demos || []).some((d) => d.id === anderer?.id));
pruef("der andere steht noch drin", (listeId.demos || []).some((d) => d.id === meiner?.id));
const nachId = await fetch(`${BASIS}/api/bestand`, { headers: kopf({ authorization: `Bearer ${aufB.token}` }) });
pruef("seine Sitzung ist wertlos", nachId.status === 401, `Status ${nachId.status}`);
const nochEinmal = await (await fetch(`${BASIS}/api/zugang-sperren`, {
  method: "POST", headers: kopf({ authorization: `Bearer ${betreiber.token}` }),
  body: JSON.stringify({ id: anderer?.id }),
})).json();
pruef("ein zweites Zurückziehen sperrt nichts mehr", nochEinmal.gesperrt === 0,
  `${nochEinmal.gesperrt} gesperrt`);
const erfunden = await (await fetch(`${BASIS}/api/zugang-sperren`, {
  method: "POST", headers: kopf({ authorization: `Bearer ${betreiber.token}` }),
  body: JSON.stringify({ id: "d00000000" }),
})).json();
pruef("eine unbekannte Kennung trifft nichts", erfunden.fehler === "Kein Zugang angegeben."
  || erfunden.gesperrt === 0, JSON.stringify(erfunden));
/* Nach dem Zurückziehen darf für diesen Betrieb wieder angelegt werden —
   ein gesperrter Eintrag ist kein Duplikat. */
const wieder = await (await fetch(`${BASIS}/einrichten`, {
  method: "POST", headers: kopf({ authorization: `Bearer ${ADMIN}` }),
  body: JSON.stringify({ name: "Prüfbetrieb Zwei", bestand: "demo-pruefung",
    rolle: "leitung", betrieb: 1, demo: true, gruppe: "Prüfung" }),
})).json();
pruef("nach dem Zurückziehen geht Neuanlegen wieder", !!wieder.zugangscode, wieder.fehler || "");

/* --- „Alle des Betriebs" aus der Sitzung des zweiten Betriebs ---

   Der eigene Zugang bleibt dabei bestehen, sonst sperrt man sich selbst
   aus. Bis Oktober 2026 traf dieser Schritt den ersten Betrieb mit — die
   Leitung eines Betriebs sperrte die Zugänge eines anderen im selben Raum.
   Seit 1e.4b nur noch den eigenen Betrieb; den ersten zieht danach der
   Betreiber über seine Kennung zurück (der Weg der Konsole).            */
const listeW = await (await fetch(`${BASIS}/api/demos`,
  { headers: { "x-forwarded-for": HERKUNFT } })).json();
const wiederEintrag = (listeW.demos || []).find((d) => d.bestand === "demo-pruefung" && d.betrieb === 1);
const aufW = await (await fetch(`${BASIS}/api/demo`, { method: "POST",
  headers: kopf(), body: JSON.stringify({ id: wiederEintrag?.id }) })).json();
/* Seit D.2 (2026-11-07) darf eine Demo-Sitzung nichts sperren — auch nicht den eigenen Betrieb. */
const sperrR = await fetch(`${BASIS}/api/zugang-sperren`, {
  method: "POST", headers: kopf({ authorization: `Bearer ${aufW.token}` }),
  body: JSON.stringify({ alleDesBetriebs: true }),
});
pruef("„alle des Betriebs“ aus einer Demo-Sitzung wird abgewiesen", sperrR.status === 403, `Status ${sperrR.status}`);
const listeQuer = await (await fetch(`${BASIS}/api/demos`,
  { headers: { "x-forwarded-for": HERKUNFT } })).json();
pruef("… der Demozugang von Betrieb 0 steht weiter in der Liste", (listeQuer.demos || []).some((d) => d.id === meiner?.id));
const sperrBetreiber = await (await fetch(`${BASIS}/api/zugang-sperren`, {
  method: "POST", headers: kopf({ authorization: `Bearer ${betreiber.token}` }),
  body: JSON.stringify({ id: meiner?.id }),
})).json();
pruef("Zugänge lassen sich zurückziehen (Betreiber)", sperrBetreiber.ok === true && sperrBetreiber.gesperrt === 1,
  `${sperrBetreiber.gesperrt} gesperrt`);
const eigeneNoch = await fetch(`${BASIS}/api/bestand`, { headers: kopf({ authorization: `Bearer ${aufW.token}` }) });
pruef("die eigene Sitzung bleibt dabei bestehen", eigeneNoch.status === 200, `Status ${eigeneNoch.status}`);

/* --- Der Kern: danach ist er weg, in beiden Richtungen ---

   Vorher schlugen genau diese zwei fehl. Die Liste nannte ihn weiter, und
   das Öffnen ging weiter durch — die Sperre stand im Datensatz und wurde
   an dieser Stelle schlicht nicht gelesen.                              */
const liste2 = await (await fetch(`${BASIS}/api/demos`,
  { headers: { "x-forwarded-for": HERKUNFT } })).json();
pruef("erscheint danach nicht mehr in der Liste",
  !(liste2.demos || []).some((d) => d.id === meiner?.id),
  `${(liste2.demos || []).length} Einträge übrig`);

const nochmal = await fetch(`${BASIS}/api/demo`, { method: "POST",
  headers: kopf(), body: JSON.stringify({ id: meiner?.id }) });
pruef("lässt sich danach nicht mehr öffnen", nochmal.status === 403,
  `Status ${nochmal.status}`);

/* Die Kennung eines gesperrten Zugangs kennt womöglich noch jemand. Dass
   die Liste ihn verschweigt, ist Kosmetik — die Prüfung beim Öffnen ist
   die Sicherung. Deshalb steht sie hier eigenständig. */
const nochmalD = await nochmal.json();
pruef("und sagt auch, warum", /nicht mehr bereit/.test(nochmalD.fehler || ""),
  nochmalD.fehler);

/* --- Aufräumen: den letzten über seine Kennung, aus der eigenen Sitzung ---
   So bleibt kein aktiver Prüfzugang zurück, und ein zweiter Lauf gegen
   denselben Server läuft nicht in den 409.                               */
const letzter = await (await fetch(`${BASIS}/api/zugang-sperren`, {
  method: "POST", headers: kopf({ authorization: `Bearer ${betreiber.token}` }),
  body: JSON.stringify({ id: wiederEintrag?.id }),
})).json();
pruef("der eigene Zugang lässt sich über die Kennung zurückziehen", letzter.gesperrt === 1,
  JSON.stringify(letzter));
const liste3 = await (await fetch(`${BASIS}/api/demos`,
  { headers: { "x-forwarded-for": HERKUNFT } })).json();
pruef("der Prüfraum ist danach leer",
  !(liste3.demos || []).some((d) => d.bestand === "demo-pruefung"));

console.log(`\n${ok} von ${ok + fehl} Prüfungen bestanden.`);
process.exit(fehl ? 1 : 0);
