/* ==========================================================================
   W184 (F25, docs/acc45/F25-LASTABNAHME.md §2) — SZENARIEN L2, L3, L5, L6 ÜBER DAS NETZ

   Bausteine für werkzeug/last/netz-lauf.mjs. Jede Anfrage geht über einen netzClient aus ziel.mjs (genau eine
   Wegwerfinstanz, an geprüfte Adressen gebunden). Ergebnisse enthalten nur Zahlen, Statuscodes, Fehlercodes und die
   Raumnamen der synthetischen Räume — keine Codes, Token oder Inhalte.

   L2 Monatsabschluss: den vorletzten Monat abschließen, während `waehrend` (L1) läuft; danach den Vormonat allein;
      dann die Korrekturrevision nach bestätigtem Lohnexport (WP-16c): Lohnexport → Korrektur beginnen (Leitung 1)
      → ein Nachtdienst entfällt im Plan („-“; Teilweg, sonst PUT; die gestempelte Ist-Zeit bleibt, Stempel sind
      unveränderlich) → Abschluss ohne Freigabe (409) → Freigabe durch Leitung 2 (Vorschau, dann mit
      Differenz) → Abschluss Revision 2.
   L3 Parallele Planung: je Betrieb `planer` Planende; jede liest den Bestand und schreibt alle `taktS` Sekunden eine
      Schichtzelle des Folgemonats — über den Teilweg, wenn der Server ihn anbietet (`teile` im GET), sonst als PUT
      (bei großem Bestand 413, wird so gezählt). Dazu Lesen je Rolle (Leitung, Mitarbeiter) im selben Takt, und der
      Nebenbetrieb B getrennt ausgewiesen.
   L5 Löschlauf der Leitung je Betrieb, als Vorschau; die bestätigte Ausführung nur mit `bestaetigt` (CLI
      --loeschen-bestaetigt), nur auf der Wegwerfinstanz. 404 heißt: Weg aus (CENTRIC_TEILSPEICHERUNG). Der tägliche
      Datenschutzlauf läuft im Server selbst (CENTRIC_DATENSCHUTZLAUF, in der Produktion `vorschau`) und ist über das
      Netz nicht auslösbar — er wird auf der Wegwerf-VM beobachtet.
   L6 Mischlast: Stempelbündel (`buendel` alle `abstandS` Sekunden, erst „start“, dann „ende“, Beschäftigte ab Index
      `ab`, damit sie sich nicht mit L1 überschneiden) und L3 gleichzeitig. Die Sicherung läuft auf der Wegwerf-VM
      daneben (ablage-sicherung.mjs bzw. restic) — dieses Werkzeug kann und soll sie nicht auslösen.
   ========================================================================== */
import { lohnexportStand } from "../../src/lib/fachlogik.js";

export function perzentile(werte) {
  const z = werte.slice().sort((a, b) => a - b);
  const q = (p) => (z.length ? Math.round(z[Math.min(z.length - 1, Math.ceil(p * z.length) - 1)]) : null);
  return { n: z.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: z.length ? Math.round(z[z.length - 1]) : null };
}
export const statusZaehlen = (rs) => rs.reduce((a, r) => {
  const k = r.status === 0 ? `0 ${String(r.fehler || "").split(" ")[0]}` : r.d && r.d.code ? `${r.status} ${r.d.code}` : String(r.status);
  a[k] = (a[k] || 0) + 1; return a;
}, {});
export const heuteBerlin = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
/** Monat n Monate vor dem laufenden (Berliner Datum); negative n: danach. */
export function monatVor(n) {
  const [j, m] = heuteBerlin().slice(0, 7).split("-").map(Number);
  return new Date(Date.UTC(j, m - 1 - n, 1)).toISOString().slice(0, 7);
}
const warte = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const kurz = (r) => ({ status: r.status, ...(r.d && r.d.code ? { code: r.d.code } : {}), ...(r.status === 0 ? { fehler: String(r.fehler || "").split(" ")[0] } : {}), ms: Math.round(r.ms) });

export async function anmelden(c, code) {
  const r = await c.ruf("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  return r.status === 200 && r.d && r.d.token ? { token: r.d.token, person: r.d.person } : { fehler: r.status };
}

/** Räume aus der Codes-Datei, großer Raum zuerst. */
export function raeumeAus(codes) {
  const namen = Object.keys(codes.raeume || {});
  const gross = codes.gross && namen.includes(codes.gross) ? codes.gross : namen[0];
  return [gross, ...namen.filter((n) => n !== gross)].map((raum) => ({ raum, codes: codes.raeume[raum] }));
}

const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate im synthetischen Lastbestand offen" };

/* ------------------------------------------------------------------ L2 */
export async function l2(c, raum, codes, { waehrend } = {}) {
  const la = await anmelden(c, codes.leitung[0]);
  if (!la.token) return { raum, fehler: `Leitung nicht angemeldet (${la.fehler})` };
  const lb = codes.leitung[1] ? await anmelden(c, codes.leitung[1]) : {};
  const m2 = monatVor(2), m1 = monatVor(1);
  const post = (rumpf, tok = la.token) => c.ruf("/api/monatsabschluss", { methode: "POST", token: tok, rumpf });
  const abschliessen = (monat) => post({ aktion: "abschliessen", monat, trotzPrueffaellen: true, ...TROTZ });
  const schritte = {};
  const [a, nebenher] = await Promise.all([abschliessen(m2), waehrend ? waehrend() : Promise.resolve(null)]);
  schritte.abschlussWaehrendL1 = kurz(a);
  schritte.abschlussAllein = kurz(await abschliessen(m1));
  const g = await c.ruf("/api/bestand", { token: la.token });
  const m = g.d && g.d.bestand && Array.isArray(g.d.bestand.mandanten) ? g.d.bestand.mandanten[0] : null;
  const stand = m && lohnexportStand(m, m1);
  if (!stand) return { raum, monate: [m2, m1], schritte, nebenher, fehler: `Vormonat nicht abgeschlossen gelesen (GET ${g.status})` };
  schritte.lohnexport = kurz(await post({ aktion: "lohnexport", ...stand, ...TROTZ }));
  schritte.korrekturBeginnen = kurz(await post({ aktion: "korrektur-beginnen", monat: m1, anlass: "fehler", grund: "Lastabnahme: synthetische Korrektur" }));
  /* Ein Nachtdienst einer Beschäftigten im Vormonat entfällt: der Nachtzuschlag sinkt — lohnrelevant. */
  const kandidaten = Object.keys(m.erfassung || {}).sort().filter((k) => k.split("|")[1].startsWith(m1)
    && (m.personen || []).some((p) => p.id === k.split("|")[0] && p.rolle === "mitarbeiter"));
  const ziel = kandidaten.find((k) => { const e = m.erfassung[k]; return e && e.start && e.ende && e.start > e.ende; }) || kandidaten[0];
  if (ziel) {
    const g2 = await c.ruf("/api/bestand", { token: la.token });
    const b2 = g2.d && g2.d.bestand, mm = b2 && b2.mandanten && b2.mandanten[0];
    if (!mm) schritte.aenderung = { ...kurz(g2), fehler: "Bestand nicht gelesen" };
    else if (g2.d.teile) {
      const w = await c.ruf("/api/bestand/teile", { methode: "POST", token: la.token, rumpf: { format: 1, epoche: g2.d.teile.epoche, durch: "Lastabnahme",
        zellen: [{ feld: "abweichungen", k: ziel, alt: (mm.abweichungen || {})[ziel] ?? null, neu: "-" }] } });
      schritte.aenderung = { ...kurz(w), weg: "teile" };
    } else {
      const neu = { ...mm, abweichungen: { ...(mm.abweichungen || {}), [ziel]: "-" } };
      const w = await c.ruf("/api/bestand", { methode: "PUT", token: la.token, rumpf: { bestand: { ...b2, mandanten: [neu, ...b2.mandanten.slice(1)] }, etag: g2.d.etag } });
      schritte.aenderung = { ...kurz(w), weg: "PUT" };
    }
  } else schritte.aenderung = { status: 0, fehler: "keine Ist-Zeit im Vormonat", ms: 0 };
  const ohne = await abschliessen(m1);
  schritte.abschlussOhneFreigabe = kurz(ohne);
  if (ohne.status === 200) return { raum, monate: [m2, m1], schritte, nebenher,
    hinweis: "Abschluss ohne Freigabe angenommen: keine lohnrelevante Differenz (Vier-Augen-Freigabe nicht gemessen)" };
  if (!lb.token) return { raum, monate: [m2, m1], schritte, nebenher, fehler: "keine zweite Leitung (Vier-Augen-Freigabe nicht gemessen)" };
  const vor = await post({ aktion: "korrektur-freigeben", monat: m1 }, lb.token);
  schritte.freigabeVorschau = kurz(vor);
  schritte.freigeben = kurz(await post({ aktion: "korrektur-freigeben", monat: m1, differenz: vor.d && vor.d.differenz && vor.d.differenz.abdruck }, lb.token));
  const zu = await abschliessen(m1);
  schritte.abschlussR2 = { ...kurz(zu), revision: zu.d && zu.d.eintrag ? zu.d.eintrag.revision : null };
  return { raum, monate: [m2, m1], schritte, nebenher };
}

/* ------------------------------------------------------------------ L3 */
export async function l3(c, raeume, { minuten = 30, taktS = 30, planer = 10 } = {}) {
  const ende = Date.now() + minuten * 60000;
  const e = { get: [], schreiben: [], lesen: { leitung: [], mitarbeiter: [] }, neben: [] };
  const neben = raeume[1] ? raeume[1].raum : null;
  const laeufe = [];
  let planende = 0;
  const schleife = async (arbeit) => {
    await warte(Math.random() * Math.min(taktS * 1000, ende - Date.now()));
    for (let k = 0; Date.now() < ende; k++) {
      const t0 = Date.now();
      await arbeit(k);
      await warte(Math.min(taktS * 1000 - (Date.now() - t0), ende - Date.now()));
    }
  };
  const folgemonat = monatVor(-1);
  for (const { raum, codes } of raeume) {
    const toks = [];
    for (const code of (codes.planer || []).slice(0, planer)) { const a = await anmelden(c, code); if (a.token) toks.push(a.token); }
    planende += toks.length;
    toks.forEach((tok, i) => laeufe.push(schleife(async (k) => {
      const g = await c.ruf("/api/bestand", { token: tok });
      e.get.push(g);
      if (raum === neben) e.neben.push(g);
      const m = g.status === 200 && g.d && g.d.bestand && Array.isArray(g.d.bestand.mandanten) ? g.d.bestand.mandanten[0] : null;
      if (!m) return;
      const pers = (m.personen || []).filter((p) => p.rolle === "mitarbeiter");
      if (!pers.length) return;
      const zelle = `${pers[(i * 7 + k) % pers.length].id}|${folgemonat}-${String(((i + k) % 27) + 1).padStart(2, "0")}`;
      const alt = Object.prototype.hasOwnProperty.call(m.abweichungen || {}, zelle) ? m.abweichungen[zelle] : null;
      const neu = alt === "-" ? null : "-";
      let w;
      if (g.d.teile) {
        w = await c.ruf("/api/bestand/teile", { methode: "POST", token: tok, rumpf: { format: 1, epoche: g.d.teile.epoche, durch: "Lastabnahme",
          zellen: [{ feld: "abweichungen", k: zelle, alt, neu }] } });
        w.weg = "teile";
      } else {
        const abw = { ...(m.abweichungen || {}) };
        if (neu === null) delete abw[zelle];
        else abw[zelle] = neu;
        m.abweichungen = abw;
        w = await c.ruf("/api/bestand", { methode: "PUT", token: tok, rumpf: { bestand: g.d.bestand, etag: g.d.etag } });
        w.weg = "PUT";
      }
      e.schreiben.push(w);
    })));
    for (const rolle of ["leitung", "mitarbeiter"]) {
      const code = rolle === "leitung" ? codes.leitung[0] : (codes.mitarbeiter || []).at(-1);
      if (!code) continue;
      const a = await anmelden(c, code);
      if (a.token) laeufe.push(schleife(async () => {
        const g = await c.ruf("/api/bestand", { token: a.token });
        e.lesen[rolle].push(g);
        if (raum === neben) e.neben.push(g);
      }));
    }
  }
  await Promise.all(laeufe);
  const wege = e.schreiben.reduce((a, w) => { a[w.weg] = (a[w.weg] || 0) + 1; return a; }, {});
  const lesenAlle = [...e.lesen.leitung, ...e.lesen.mitarbeiter];
  return { betriebe: raeume.length, planende, minuten, taktS, wege,
    get: { ...perzentile(e.get.map((x) => x.ms)), mbMax: Math.round(Math.max(0, ...e.get.map((x) => x.bytes)) / 10485.76) / 100 },
    schreiben: perzentile(e.schreiben.map((x) => x.ms)),
    lesenJeRolle: Object.fromEntries(Object.entries(e.lesen).map(([k, v]) => [k, perzentile(v.map((x) => x.ms))])),
    nebenbetrieb: { raum: neben, ms: perzentile(e.neben.map((x) => x.ms)) },
    status: { get: statusZaehlen(e.get), schreiben: statusZaehlen(e.schreiben), lesenJeRolle: statusZaehlen(lesenAlle) } };
}

/* ------------------------------------------------------------------ L5 */
export async function l5(c, raeume, { bestaetigt = false } = {}) {
  const betriebe = [];
  for (const { raum, codes } of raeume) {
    const l = await anmelden(c, codes.leitung[0]);
    if (!l.token) { betriebe.push({ raum, fehler: `Leitung nicht angemeldet (${l.fehler})` }); continue; }
    const v = await c.ruf("/api/loeschlauf", { methode: "POST", token: l.token, rumpf: { vorschau: true } });
    const kennung = v.status === 200 && v.d && typeof v.d.kennung === "string" ? v.d.kennung : null;
    const z = (v.d && v.d.zahlen) || {};
    const gesperrt = Number(z.gesperrt) || 0;
    const eintrag = { raum, vorschau: { ...kurz(v), kennung: !!kennung, faellig: v.d ? v.d.faellig === true : false,
      gesamt: Number(z.gesamt) || 0, gesperrt } };
    if (v.status === 404) eintrag.bestaetigt = "Weg aus (CENTRIC_TEILSPEICHERUNG nicht true) — kein Löschlauf der Leitung messbar";
    else if (!bestaetigt) eintrag.bestaetigt = "nicht ausgeführt (ohne --loeschen-bestaetigt)";
    else if (!kennung) eintrag.bestaetigt = "nichts fällig (Vorschau ohne Kennung)";
    /* Der Server kündigt in der Vorschau an, dass er die Bestätigung abweist (Stempel-Unveränderlichkeit, z. B.
       Standort-Ergebnisse an Stempeln jenseits der Frist) — dann wird sie nicht gesendet, sondern berichtet. */
    else if (gesperrt > 0) eintrag.bestaetigt = `gesperrt (Stempel-Unveränderlichkeit, ${gesperrt}) — vom Server angekündigt, Bestätigung nicht gesendet`;
    else eintrag.bestaetigt = kurz(await c.ruf("/api/loeschlauf", { methode: "POST", token: l.token, rumpf: { bestaetigt: kennung } }));
    betriebe.push(eintrag);
  }
  return { betriebe,
    datenschutzlauf: "läuft im Server nach CENTRIC_DATENSCHUTZLAUF (Produktion: vorschau); über das Netz nicht auslösbar — auf der Wegwerf-VM im Protokoll beobachten" };
}

/* ------------------------------------------------------------------ L6 */
async function stempelBuendel(c, codes, { minuten, buendel, abstandS, ab }) {
  const sitz = [];
  for (const code of (codes.mitarbeiter || []).slice(ab)) { const a = await anmelden(c, code); if (a.token) sitz.push(a); }
  const leitung = await anmelden(c, codes.leitung[0]);
  const auftraege = [...sitz.map((s) => ({ s, art: "start" })), ...sitz.map((s) => ({ s, art: "ende" }))];
  const ende = Date.now() + minuten * 60000;
  const erg = [];
  const laufend = [];
  while (auftraege.length && Date.now() < ende) {
    const teil = auftraege.splice(0, buendel);
    laufend.push(Promise.all(teil.map(({ s, art }) => c.ruf("/api/stempeln", { methode: "POST", token: s.token, rumpf: { datum: heuteBerlin(), art } })
      .then((r) => erg.push({ ...r, person: s.person, art })))));
    await warte(abstandS * 1000);
  }
  await Promise.all(laufend);
  let verluste = null;
  if (leitung.token) {
    const g = await c.ruf("/api/bestand", { token: leitung.token });
    const m = g.d && g.d.bestand && Array.isArray(g.d.bestand.mandanten) ? g.d.bestand.mandanten[0] : null;
    if (m) {
      const st = m.einstempeln || {};
      verluste = erg.filter((x) => x.status === 200).filter((x) => {
        const s = st[`${x.person}|${heuteBerlin()}`];
        return !s || (x.art === "start" ? !s.start : !s.ende);
      }).length;
    }
  }
  return { ...perzentile(erg.map((x) => x.ms)), beschaeftigte: sitz.length, status: statusZaehlen(erg), verluste };
}

export async function l6(c, raeume, { minuten = 30, taktS = 30, planer = 10, buendel = 10, abstandS = 3, ab = 50 } = {}) {
  const [stempel, planung] = await Promise.all([
    stempelBuendel(c, raeume[0].codes, { minuten, buendel, abstandS, ab }),
    l3(c, raeume, { minuten, taktS, planer }),
  ]);
  return { raum: raeume[0].raum, minuten, stempel, planung,
    sicherung: "läuft auf der Wegwerf-VM daneben (werkzeug/ablage-sicherung.mjs mit --schreibhalt bzw. restic); Zeitpunkt und Dauer dort festhalten" };
}
