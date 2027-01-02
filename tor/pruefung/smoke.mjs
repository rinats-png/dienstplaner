/* ==========================================================================
   deploy-smoke.mjs — anmeldefreie Probe nach dem Start (WP-31)

   Läuft IM neuen Container (deploy.sh: docker exec -i … node - < diese
   Datei), weil der Container keinen Port veröffentlicht. Braucht nur das
   eingebaute fetch, keine Abhängigkeit, keinen Zugang, schreibt nichts.

   Geprüft:
     1. GET  /gesund                    200
     2. GET  /api/bestand  ohne Sitzung 401
     3. PUT  /api/bestand  ohne Sitzung 401   (verändert nichts)
     4. POST /api/stempeln ohne Sitzung 401   (verändert nichts)
     5. GET  /  Sicherheitsköpfe: content-security-policy,
        strict-transport-security, x-content-type-options: nosniff,
        x-frame-options, referrer-policy, permissions-policy
     6. Bundle: / ist HTML mit mindestens einem /assets/*.js, und dieses
        lädt mit 200 und JavaScript-Inhaltstyp

   Ausgabe: je Prüfung eine Zeile „ok …“ oder „FEHLER …“, zuletzt
   „SMOKE OK“ oder „SMOKE FEHLGESCHLAGEN“. Exit 0 nur, wenn alles stimmt.

   Basis: CENTRIC_SMOKE_BASIS (Vorgabe http://127.0.0.1:3000).

   Außenabruf und Beobachtung (RST-7): Derselbe Smoke läuft von außen über
   die Domain (CENTRIC_SMOKE_BASIS=https://<domain>, Produktionsweg §3.6
   Phasen 2 und 3, bis T0+24 h wiederholt). Die Zeile zu /gesund nennt die
   Stufe, die /gesund nach außen zeigt (ok oder warnung; kritisch = 503).
   Mit CENTRIC_SMOKE_PROTOKOLL=<datei> hängt jeder Lauf genau eine
   JSON-Zeile an: {zeit, ergebnis, gesund, fehler} — fehler sind nur die
   Namen der Prüfungen. Keine Basis, kein Host, kein Port, keine
   Fehlermeldung (das Protokoll darf in die Ablage). Ist die Datei nicht
   beschreibbar, schlägt der Lauf fehl. Ohne die Variable (deploy.sh im
   Container) wird nichts geschrieben.

   Zugangsbeschränkung (Live-QA): CENTRIC_APP_ZUGANG=<64 Hexzeichen> setzt
   den Kopf x-centric-zugang und prüft zuerst „ohne Zugang 403“ (siehe unten).
   ========================================================================== */

import { appendFileSync } from "node:fs";

const BASIS = (process.env.CENTRIC_SMOKE_BASIS || "http://127.0.0.1:3000").replace(/\/+$/, "");
const ZEIT = 10_000;
const PROTOKOLL = process.env.CENTRIC_SMOKE_PROTOKOLL || "";
/* Zugangsbeschränkung der geschützten Live-QA (docs/CADDY-UND-XFF.md Abschnitt 8): Mit CENTRIC_APP_ZUGANG (genau 64 Zeichen
   0-9a-f) trägt jede Anfrage den Kopf x-centric-zugang, und vorweg wird geprüft, dass Caddy eine Anfrage OHNE ihn mit 403
   abweist. Nur mit https-Basis (der Wert geht nie im Klartext über das Netz); falsche Form oder http: Exit 2, kein Netzaufruf,
   kein Protokoll. Der Wert erscheint in keiner Ausgabe. Ohne die Variable (deploy.sh im Container) unverändert. */
const ZUGANG = process.env.CENTRIC_APP_ZUGANG || "";
if (ZUGANG && (!/^[0-9a-f]{64}$/.test(ZUGANG) || !BASIS.startsWith("https://"))) {
  console.log("FEHLER  CENTRIC_APP_ZUGANG: erwartet genau 64 Zeichen 0-9a-f und eine https-Basis; nichts gesendet");
  process.exit(2);
}
let fehler = 0;
const namen = [];
let stufe = null;

const ok = (t) => console.log(`ok      ${t}`);
const schlecht = (t, name) => { fehler++; namen.push(name); console.log(`FEHLER  ${t}`); };

async function holen(pfad, init = {}, mitZugang = true) {
  const headers = { ...(init.headers || {}), ...(ZUGANG && mitZugang ? { "x-centric-zugang": ZUGANG } : {}) };
  return fetch(BASIS + pfad, { redirect: "manual", signal: AbortSignal.timeout(ZEIT), ...init, headers });
}

if (ZUGANG) {
  try {
    const r = await holen("/gesund", {}, false);
    await r.arrayBuffer().catch(() => {});
    if (r.status === 403) ok("GET /gesund ohne Proxy-Zugang: 403 (Zugangsbeschränkung greift)");
    else schlecht(`GET /gesund ohne Proxy-Zugang: ${r.status}, erwartet 403`, "ohne Proxy-Zugang");
  } catch (e) { schlecht(`GET /gesund ohne Proxy-Zugang: ${e && e.message ? e.message : e}`, "ohne Proxy-Zugang"); }
}

async function status(name, pfad, init, soll) {
  try {
    const r = await holen(pfad, init);
    await r.arrayBuffer().catch(() => {});
    if (r.status === soll) ok(`${name}: ${r.status}`);
    else schlecht(`${name}: ${r.status}, erwartet ${soll}`, name);
  } catch (e) { schlecht(`${name}: ${e && e.message ? e.message : e}`, name); }
}

try {
  const r = await holen("/gesund");
  const text = await r.text().catch(() => "");
  try { const s = JSON.parse(text).status; if (typeof s === "string" && /^[a-z]{1,20}$/.test(s)) stufe = s; } catch { /* keine Stufe */ }
  if (r.status === 200) ok(`GET /gesund: 200 (Stufe ${stufe ?? "unbekannt"})`);
  else schlecht(`GET /gesund: ${r.status}, erwartet 200 (Stufe ${stufe ?? "unbekannt"})`, "GET /gesund");
} catch (e) { schlecht(`GET /gesund: ${e && e.message ? e.message : e}`, "GET /gesund"); }
await status("GET /api/bestand ohne Sitzung", "/api/bestand", {}, 401);
await status("PUT /api/bestand ohne Sitzung", "/api/bestand",
  { method: "PUT", headers: { "content-type": "application/json" }, body: "{}" }, 401);
await status("POST /api/stempeln ohne Sitzung", "/api/stempeln",
  { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }, 401);

try {
  const r = await holen("/");
  const html = await r.text();
  if (r.status !== 200) schlecht(`GET /: ${r.status}`, "GET /");
  const k = (n) => r.headers.get(n) || "";
  const koepfe = [
    ["content-security-policy", (w) => w.length > 0],
    ["strict-transport-security", (w) => /max-age=\d{7,}/.test(w)],
    ["x-content-type-options", (w) => w.toLowerCase() === "nosniff"],
    ["x-frame-options", (w) => w.length > 0],
    ["referrer-policy", (w) => w.length > 0],
    ["permissions-policy", (w) => w.length > 0],
  ];
  for (const [n, pruef] of koepfe) {
    if (pruef(k(n))) ok(`Kopf ${n}`);
    else schlecht(`Kopf ${n} fehlt oder unpassend: "${k(n)}"`, `Kopf ${n}`);
  }
  const m = html.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/);
  if (!m) schlecht("Bundle: kein /assets/*.js in /", "Bundle");
  else {
    const b = await holen(m[1]);
    const typ = b.headers.get("content-type") || "";
    const inhalt = await b.arrayBuffer();
    if (b.status === 200 && /javascript/.test(typ) && inhalt.byteLength > 1000)
      ok(`Bundle ${m[1]} (${inhalt.byteLength} Bytes)`);
    else schlecht(`Bundle ${m[1]}: ${b.status}, ${typ}, ${inhalt.byteLength} Bytes`, "Bundle");
  }
} catch (e) { schlecht(`GET /: ${e && e.message ? e.message : e}`, "GET /"); }

if (PROTOKOLL) {
  const zeile = { zeit: new Date().toISOString(), ergebnis: fehler ? "fehlgeschlagen" : "ok", gesund: stufe, fehler: namen };
  try { appendFileSync(PROTOKOLL, JSON.stringify(zeile) + "\n"); }
  catch (e) { schlecht(`Protokoll nicht geschrieben: ${e && e.code ? e.code : e}`, "Protokoll"); }
}

console.log(fehler ? `SMOKE FEHLGESCHLAGEN (${fehler})` : "SMOKE OK");
process.exitCode = fehler ? 1 : 0;
