/* W36: synthetische Vergleichsdaten für den Bildabgleich (nur Wegwerfserver aus e2e/global-setup.mjs, erfundene Personen
   des Demo-Bestands). Ergänzt, was die Referenzansichten 11, 12, 15, 16, 18, 20 zeigen; nichts davon geht in Produktion
   oder Demo-Bestand. Schreibweg: derselbe PUT /api/bestand wie die Oberfläche (Rolle Leitung, Schreibrecht voll). */

export async function seedVorab(page) {
  const r = await page.evaluate(async () => {
    const t = sessionStorage.getItem("centric:token");
    const kopf = { "content-type": "application/json", authorization: `Bearer ${t}` };
    const a = await fetch("/api/bestand", { headers: kopf });
    const d = await a.json();
    const b = d.bestand;
    const m = b.mandanten[0];
    const iso = (x) => x.toISOString().slice(0, 10);
    const jetzt = Date.now();
    const tag = (n) => { const x = new Date(jetzt); x.setDate(x.getDate() + n); return iso(x); };
    const heute = tag(0);
    const wt = (new Date(jetzt).getDay() + 6) % 7;                 // 0 = Montag
    const mo = (n) => tag(n - wt);                                  // Tag n dieser Woche
    const ma = m.personen.filter((p) => p.rolle === "mitarbeiter" && p.status === "aktiv" && p.imSchichtdienst !== false);
    const P = (i) => ma[i % ma.length];
    const name = (p) => `${p.vorname.slice(0, 1)}. ${p.nachname}`;
    const vor = (min) => new Date(jetzt - min * 60000).toISOString();
    const lokal = (ms) => new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin" });

    /* 11 Bereitschaft: vier Tage dieser Woche mit Rufbereitschaft besetzt (Mo, Di, Fr, Sa wie die Referenz). */
    m.abweichungen = { ...m.abweichungen };
    [[0, 0], [1, 1], [4, 2], [5, 3]].forEach(([n, i]) => { m.abweichungen[`${P(30 + i).id}|${mo(n)}`] = "RB"; });

    /* 12 Selbstplanung: offene Runde für den nächsten Monat, 14 Personen mit 1–4 Einträgen an Wochenenden. */
    const nm = new Date(jetzt); nm.setDate(1); nm.setMonth(nm.getMonth() + 1);
    const monat = iso(nm).slice(0, 7);
    const we = [];
    for (let i = 0; i < 31; i++) { const x = new Date(nm); x.setDate(1 + i); if (iso(x).slice(0, 7) !== monat) break; if ([0, 6].includes(x.getDay())) we.push(iso(x)); }
    const eintraege = [];
    const dienste = ["F", "S", "F", "N"];
    for (let k = 0; k < 14; k++) {
      const n = k === 0 ? 4 : k < 3 ? 3 : k < 6 ? 2 : 1;
      for (let j = 0; j < n; j++) eintraege.push({ personId: P(40 + k).id, datum: we[(k + j * 3) % we.length], dienstId: dienste[(k + j) % 4], zeit: vor(600 + k * 30) });
    }
    m.selbstplanung = [{ id: "sp_w36", monat, status: "offen", deckelung: true, geoeffnet: vor(3 * 1440), schliesst: tag(5), eintraege }];

    /* 15 Notrufe: zwei offen, drei bestätigt in den letzten sieben Tagen. */
    const notruf = (id, i, art, min, notiz, bestMin, durch) => ({ id, personId: P(i).id, art, notiz, zeit: vor(min), datum: iso(new Date(jetzt - min * 60000)),
      dienst: art === "technik" ? "Spätdienst" : "Nachtdienst", ort: art === "technik" ? null : "Objekt Nord", empfaenger: [],
      bestaetigt: bestMin ? vor(min - bestMin) : null, ...(durch ? { durch } : {}) });
    m.notrufe = [
      notruf("nr_w36a", 5, "hilfe", 19, "Sturz im Treppenhaus, brauche zweite Person", null),
      notruf("nr_w36b", 6, "technik", 50, "Rufanlage Flur B ausgefallen", null),
      notruf("nr_w36c", 7, "medizin", 2 * 1440, "", 4, name(P(20))),
      notruf("nr_w36d", 8, "bedrohung", 4 * 1440, "", 6, name(P(21))),
      notruf("nr_w36e", 9, "hilfe", 6 * 1440, "", 3, name(P(22))),
    ];

    /* 16 Offene Schichten: drei Ausschreibungen in den nächsten Tagen, 2 / 0 / 1 Meldungen. */
    const as = (id, n, dienstId, bew) => ({ id, datum: tag(n), dienstId, hinweis: "", status: "offen", erstellt: vor(1440), durch: "Ines Sommer",
      bewerbungen: bew.map(([i, text, min]) => ({ personId: P(i).id, zeit: vor(min), text })), vergebenAn: null });
    m.ausschreibungen = [
      as("as_w36a", 2, "S", [[11, "Kann gern einspringen.", 300], [12, "Wenn sonst niemand kann.", 200]]),
      as("as_w36b", 3, "N", []),
      as("as_w36c", 5, "F", [[13, "", 100]]),
    ];

    /* 18 Tauschbörse: drei offene Gesuche (2 / 0 / 1 Meldungen) und zwei entschiedene Tauschvorgänge. */
    const ts = (id, i, n, text, interessenten, extra = {}) => ({ id, personId: P(i).id, typ: "tausch", status: "offen", partnerId: null,
      interessenten: interessenten.map((k) => P(k).id), von: tag(n), bis: tag(n), text, erstellt: lokal(jetzt - 3 * 3600000), antwort: "", ...extra });
    m.anfragen = [
      ts("r_w36a", 14, 2, "Arzttermin am Nachmittag.", [15, 16]),
      ts("r_w36b", 17, 4, "", []),
      ts("r_w36c", 18, 8, "Familienfeier, tausche gern gegen Spät.", [19]),
      ts("r_w36d", 23, -2, "", [], { status: "genehmigt", partnerId: P(24).id }),
      ts("r_w36e", 25, -6, "", [], { status: "genehmigt", partnerId: P(26).id }),
      ...m.anfragen,
    ];

    /* 20 Schwarzes Brett: fünf Aushänge (wichtig, Info, läuft ab). */
    const ah = (id, titel, text, wichtig, bis, tageZurueck) => ({ id, titel, text, wichtig, bis, von: "Ines Sommer", zeit: lokal(jetzt - tageZurueck * 86400000) });
    m.aushang = [
      ah("ah_w36a", "Brandschutzübung am Monatsende", "Treffpunkt 14 Uhr am Haupteingang. Teilnahme für alle im Dienst.", true, tag(17), 1),
      ah("ah_w36b", "Neuer Ablauf Funkübergabe", "Ab sofort im Vier-Augen-Prinzip, Liste liegt in der Leitstelle.", false, null, 3),
      ah("ah_w36c", "Grippeschutzimpfung", "Termine beim Betriebsarzt in der nächsten Woche.", false, null, 5),
      ah("ah_w36d", "Sommerfest: Danke!", "Fotos hängen im Personalraum.", false, null, 9),
      ah("ah_w36e", "Dienstplanwünsche Januar", "Eintragen bis Freitag.", false, tag(2), 4),
    ];

    const p = await fetch("/api/bestand", { method: "PUT", headers: kopf, body: JSON.stringify({ bestand: { ...b, session: null }, etag: d.etag }) });
    let antwort = null; try { antwort = await p.json(); } catch { /* leer */ }
    /* Die drei Gesuchsteller tragen am Gesuchstag einen Dienst (wie die Referenz „· Nachtdienst“); je Gesuch der erste
       Dienst, den die Regeln des Betriebs zulassen (sonst bleibt der Tag ohne Dienst). */
    const dienstSetzen = [];
    for (const [i, n] of [[14, 2], [17, 4], [18, 8]]) {
      for (const dienst of ["N", "S", "F"]) {
        const g = await (await fetch("/api/bestand", { headers: kopf })).json();
        const mm = g.bestand.mandanten[0];
        mm.abweichungen = { ...mm.abweichungen, [`${P(i).id}|${tag(n)}`]: dienst };
        const q = await fetch("/api/bestand", { method: "PUT", headers: kopf, body: JSON.stringify({ bestand: { ...g.bestand, session: null }, etag: g.etag }) });
        if (q.status === 200) { dienstSetzen.push(dienst); break; }
      }
    }
    return { status: p.status, fehler: antwort && (antwort.fehler || antwort.text || antwort.code), dienstSetzen };
  });
  console.log("Seed:", JSON.stringify(r));
  await page.reload();
  await page.waitForSelector(".kopfleiste", { timeout: 30000 });
  await page.waitForTimeout(800);
  /* Resturlaub-Hinweise (Band über jeder Ansicht von Leitung/Planung, die Referenz zeigt keins): wie im Betrieb verschicken. */
  const band = page.getByRole("button", { name: "Jetzt verschicken" }).first();
  if (await band.count()) { await band.click(); await page.waitForTimeout(1500); }
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")']) {
    const t = page.locator(zu).first(); if (await t.count()) await t.click().catch(() => {});
  }
}

/* W108: Situation je Ansicht (nur erfundene Daten, nur Wegwerfserver). Stellt genau den Datenzustand her, den die Referenz
   zeigt, nur für die Aufnahme dieser einen Ansicht; danach setzt situationZurueck den Bestand auf den Stand davor zurück
   (PUT des gemerkten Bestands, Gleichheit wird geprüft), damit keine andere Ansicht davon berührt wird. Kein Produktcode:
   derselbe PUT /api/bestand wie die Oberfläche; was der Server ablehnt, bleibt aus (Status steht im Protokoll).
     43 Telefon Heute: die angemeldete Beschäftigte hat heute einen Dienst (Referenz: dunkle Dienstkarte mit Einstempeln), und der
        laufende Monat ist freigegeben wie im Demo-Bestand. Der Testserver läuft auf der Abnahmeuhr (e2e/zeitbasis.mjs, 14.11.),
        der Browser auf der echten Uhr; ohne Freigabe gilt der Browser-Tag für die Beschäftigte als Entwurf und ihr Dienst fehlt.
   Gemessen und verworfen (W108): 01 Ablauf (Betrieb vor der ersten Freigabe) — der Server lehnt das Entfernen von Freigabe,
   Zeiten und Vorgängen ab (403 „Keine Schreibberechtigung“); 14 Schichtfolge (Wochenmuster der Referenz) — 403 „Eine Regel
   lässt diese Änderung nicht zu“ (die Fachprüfung des Betriebs sperrt das Muster); 33 Belastbarkeit — die Referenz zeigt
   ein kleines Team mit 0–3 tragbaren Ausfällen, der Demo-Betrieb hat 86 Personen: 14 erfundene Urlaube in einer Woche senkten
   die Säulen nur auf 6–11 (Messwert unverändert 19,4 %); mehr hieße, die Zahl des Produkts auf das Bild hinzurechnen. */
export const SITUATIONEN = ["43"];

export async function situation(page, nr) {
  if (!SITUATIONEN.includes(nr)) return null;
  const r = await page.evaluate(async (nr) => {
    const t = sessionStorage.getItem("centric:token");
    const kopf = { "content-type": "application/json", authorization: `Bearer ${t}` };
    const d = await (await fetch("/api/bestand", { headers: kopf })).json();
    const vorher = JSON.stringify(d.bestand);
    const iso = (x) => x.toISOString().slice(0, 10);
    const jetzt = Date.now();
    const heute = iso(new Date(jetzt));
    /* Dieselbe Auswahl wie e2e/global-setup.mjs für den Zugang „mitarbeiter“ (erste aktive Beschäftigte im Schichtdienst). */
    const ma = d.bestand.mandanten[0].personen.filter((p) => p.rolle === "mitarbeiter" && p.status !== "inaktiv" && p.imSchichtdienst !== false);
    const versuche = [];
    if (nr === "43") {
      for (const dienst of ["S", "F", "N"]) {
        const x = JSON.parse(vorher);
        const xm = x.mandanten[0];
        xm.abweichungen = { ...xm.abweichungen, [`${ma[0].id}|${heute}`]: dienst };
        const ym = heute.slice(0, 7);
        if (!(xm.freigaben || {})[ym]) xm.freigaben = { ...xm.freigaben, [ym]: { stand: 1, zeit: new Date(jetzt - 6048e5).toLocaleString("de-DE"), durch: "Ines Sommer" } };
        versuche.push([dienst, x]);
      }
    }
    let status = null, fehler = null, gesetzt = null, etag = d.etag;
    for (const [was, x] of versuche) {
      const p = await fetch("/api/bestand", { method: "PUT", headers: kopf, body: JSON.stringify({ bestand: { ...x, session: null }, etag }) });
      status = p.status;
      if (p.status === 200) { gesetzt = was; break; }
      try { const j = await p.json(); fehler = j.fehler || j.text || j.code || null; } catch { /* leer */ }
      etag = (await (await fetch("/api/bestand", { headers: kopf })).json()).etag;
    }
    return { nr, status, gesetzt, fehler: fehler && String(fehler).slice(0, 160), vorher };
  }, nr);
  page.__w108Vorher = r.vorher; delete r.vorher;
  console.log("Situation:", JSON.stringify(r));
  await page.reload();
  await page.waitForSelector(".kopfleiste, .m-tabs", { timeout: 30000 });
  await page.waitForTimeout(800);
  return r;
}

export async function situationZurueck(page) {
  const vorher = page.__w108Vorher; page.__w108Vorher = null;
  if (!vorher) return null;
  const r = await page.evaluate(async (vorher) => {
    const t = sessionStorage.getItem("centric:token");
    const kopf = { "content-type": "application/json", authorization: `Bearer ${t}` };
    const d = await (await fetch("/api/bestand", { headers: kopf })).json();
    const p = await fetch("/api/bestand", { method: "PUT", headers: kopf,
      body: JSON.stringify({ bestand: { ...JSON.parse(vorher), session: null }, etag: d.etag }) });
    const n = await (await fetch("/api/bestand", { headers: kopf })).json();
    const gleich = JSON.stringify(n.bestand.mandanten[0]) === JSON.stringify(JSON.parse(vorher).mandanten[0]);
    return { status: p.status, gleich };
  }, vorher);
  console.log("Situation zurück:", JSON.stringify(r));
  /* W112: ohne gleichen Bestand abbrechen — die folgenden Ansichten würden sonst auf dem veränderten Bestand gemessen. */
  if (!r || !r.gleich || r.status < 200 || r.status >= 300)
    throw new Error(`Situation nicht zurückgesetzt (Status ${r && r.status}, gleich ${r && r.gleich}): Messung abgebrochen`);
  await page.reload();
  await page.waitForSelector(".kopfleiste, .m-tabs", { timeout: 30000 });
  await page.waitForTimeout(800);
  return r;
}
