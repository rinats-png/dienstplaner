// Nur Projektion für den lokalen Tagesbericht. Keine externen Zugriffe.
// Keine Freitexte, Adressen, Schlüssel, IDs oder Zustellversprechen übernehmen.
const dienste = new Map([["website", "Website"], ["app", "App"], ["zustand", "Serverzustand"]]);
const hostnamen = new Map([
  ["centric-dienstplanung.de", "Website"], ["app.centric-dienstplanung.de", "App"],
  ["www.centric-dienstplanung.de", "www"], ["staging.centric-dienstplanung.de", "Staging"],
]);
const wahr = x => x === true ? "an" : x === false ? "aus" : x === null ? "offen" : ungueltig();
function ungueltig() {
  throw new Error("Passiver Monitoringbericht unvollständig oder ungültig");
}
function muss(ok) {
  if (!ok) ungueltig();
}
function zeit(s) {
  muss(typeof s === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(s));
  const n = Date.parse(s);
  muss(Number.isFinite(n) && new Date(n).toISOString().replace(".000Z", "Z") === s);
  return n;
}
function konto(k) {
  return wahr(k?.aktiv) + " (Down " + wahr(k?.down) + ", Up " + wahr(k?.up) + ")";
}

export function monitoringZeilen(bericht, jetzt) {
  const b = bericht;
  muss(Number.isSafeInteger(jetzt) && jetzt >= 0 && jetzt <= 8640000000000000 && b?.versand === false && b.automatischFreigeben === false);
  const stand = zeit(b.stichtag);
  muss(stand <= jetzt && b.tls?.versand === false && b.tls.aktivierung === false && b.post?.aenderung === false);
  muss([b.kanaele, b.tls.anstehend, b.tls.unbelegt, b.post.rest, b.post.ruecklaeufer,
    b.technik, b.vorlagen, b.zuKlaeren, b.offeneStoerungen].every(Array.isArray));
  muss(typeof b.chronikVorhanden === "boolean" && b.kanaele.length === 6);
  const alt = new Date(jetzt).toISOString().slice(0, 10) !== b.stichtag.slice(0, 10);
  const z = ["Passiver Betriebsbericht vom " + b.stichtag + (alt ? " (anderer UTC-Tag)" : "") + ". Keine Zustellung oder Freigabe."];
  const k = b.kontokanaele;
  if (k == null) z.push("  Kontokanäle unbelegt.");
  else {
    muss(zeit(k.stand) <= stand);
    z.push("  Konto am " + k.stand + " · Mail " + konto(k.mail) + ", Push " + konto(k.push) + ".");
  }

  for (const [dienst, name] of dienste) {
    const werte = ["mail", "android"].map(kanal => {
      const treffer = b.kanaele.filter(e => e?.dienst === dienst && e.kanal === kanal);
      muss(treffer.length === 1);
      const e = treffer[0];
      muss(e.zustellungBelegt === false && e.automatischSenden === false && Array.isArray(e.offen));
      muss(e.stand === null || zeit(e.stand) <= stand);
      const up = wahr(e.rueckkehr);
      if (e.offen.length) return "offen";
      muss(e.stand !== null && e.rueckkehr !== null);
      return "zugeordnet, Up " + up + " am " + e.stand.slice(0, 10);
    });
    z.push("  " + name + " · Mail " + werte[0] + ", Android " + werte[1] + ".");
  }

  const gesehen = new Set();
  for (const t of [...b.tls.anstehend, ...b.tls.unbelegt]) {
    muss(hostnamen.has(t?.host) && !gesehen.has(t.host));
    gesehen.add(t.host);
  }
  for (const t of b.tls.anstehend) {
    muss(zeit(t.belegtAm) <= stand);
    const rest = zeit(t.ende) - stand;
    const stufe = rest <= 0 ? "belegte Frist abgelaufen" : rest <= 604800000 ? "dringend" :
      rest <= 1209600000 ? "Wiedervorlage" : null;
    muss(stufe !== null && t.stufe === stufe);
    z.push("  TLS " + hostnamen.get(t.host) + " · " + stufe + ", Ende " + t.ende + ", Beleg " + t.belegtAm + ".");
  }
  for (const t of b.tls.unbelegt) {
    muss(["kein Beleg", "widersprüchliche Endzeiten"].includes(t.grund));
    z.push("  TLS " + hostnamen.get(t.host) + " · " + t.grund + ".");
  }
  if (!b.tls.anstehend.length) z.push("  Keine neue TLS-Vorlage im Import. Kein Nachweis der Erneuerung.");

  const p = b.post;
  muss(typeof p.beleg === "string" && p.beleg.length === 10 && zeit(p.beleg + "T00:00:00Z") <= stand);
  const nr = new Set();
  for (const e of p.rest) {
    muss([59, 62, 63, 64, 65, 66, 68].includes(e?.nr));
    nr.add(e.nr);
  }
  z.push("  DNS und Mail vom " + p.beleg + " · offene Positionen " + ([...nr].sort().join(", ") || "keine im Import") +
    ", neue Rückläufereinträge " + p.ruecklaeufer.length + ".");
  muss(b.chronikVorhanden || !(b.technik.length || b.offeneStoerungen.length || b.vorlagen.length));
  z.push(b.chronikVorhanden ? "  Technische Übergänge " + b.technik.length +
    ", offene Ausfälle " + b.offeneStoerungen.length + ". Keine fachliche Entwarnung aus Up." :
    "  Keine Ereignischronik übergeben. Keine Aussage zu Ausfallfreiheit.");
  const arten = ["Erstinformation", "wesentliche Änderung", "geprüfte Behebung"];
  muss(b.vorlagen.every(v => v?.versand === false && arten.includes(v.art)));
  z.push("  Fachliche Vorlagen · " + arten.map(a => a + " " + b.vorlagen.filter(v => v.art === a).length).join(", ") +
    ". Klärpunkte " + b.zuKlaeren.length + ".");
  return z;
}
