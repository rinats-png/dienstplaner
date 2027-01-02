// O4 a+b: ausschließlich den bereits autorisierten CSV-Inhalt setzen.
// Keine zweite Abfrage, keine Mandantendaten, keine Freitext- oder Personenspalten.
import { bauePDFSeiten, WINANSI } from "../lib/fachlogik.js";
import { OBJEKTBERICHT_HINWEIS_KLEINE_ZAHL, OBJEKTBERICHT_MINDESTZAHL } from "../../server/lib/modul-objektbericht.mjs";
import { WACHBUCH_ARTEN } from "../../server/lib/modul-wachbuch.mjs";

function erwarte(ok) {
  if (!ok) throw new Error("Objektbericht unvollständig oder nicht druckbar");
}

// Genau das Semikolonformat von objektberichtCsv, inklusive mehrzeiliger Zellen.
function zeilen(text) {
  erwarte(typeof text === "string" && text.length <= 8 * 1024 * 1024);
  const csv = text.replace(/^\uFEFF/, "");
  const feld = /(?:"((?:[^"]|"")*)"|([^";\r\n]*))(;|\r\n)/y;
  const liste = [];
  let i = 0, zeile = [];
  while (i < csv.length) {
    feld.lastIndex = i;
    const m = feld.exec(csv);
    erwarte(m && zeile.length < 8);
    zeile.push(m[1] === undefined ? m[2] : m[1].replace(/""/g, '"'));
    if (m[3] !== ";") {
      liste.push(zeile);
      zeile = [];
    }
    i = feld.lastIndex;
  }
  erwarte(!zeile.length);
  return liste;
}

function drucktext(wert) {
  const s = wert.normalize("NFC").replace(/[\t\r\n]/g, " ");
  // Der bestehende PDF-Renderer kann nur WinAnsi darstellen. Keine stillen Ersatzzeichen.
  for (const c of s) erwarte(/^[\x20-\x7e\xa0-\xff]$/.test(c) || Object.hasOwn(WINANSI, c));
  return s;
}

export function objektberichtPDF(inhalt, von, bis, quelle) {
  const daten = zeilen(inhalt);
  const gleich = (a,b) => a?.length === b.length && b.every((v,i) => a[i] === v);
  erwarte(quelle === "server" || quelle === "lokal");
  erwarte(daten[0]?.length === 2 && daten[0][0] === "Objekt" && daten[0][1].trim());
  const echterTag = s => {
    if (typeof s !== "string" || !/^\d{4}-\d\d-\d\d$/.test(s)) return false;
    const t = new Date(s + "T12:00:00Z");
    return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
  };
  erwarte(echterTag(von) && echterTag(bis) && von <= bis);
  erwarte(gleich(daten[1], ["Zeitraum",von,bis]));
  const objekt = drucktext(daten[0][1]);
  const warnung = gleich(daten[2], ["Hinweis", OBJEKTBERICHT_HINWEIS_KLEINE_ZAHL]);
  let i = warnung ? 3 : 2;
  const sollKopf = ["Datum","Dienst","Posten","Soll","Ist","Fehlt","Status","Kleine Zahl"];
  const artKopf = ["Datum","Uhrzeit","Art"];
  erwarte(gleich(daten[i++], [""]) && gleich(daten[i++], sollKopf));
  const tag = s => echterTag(s) && s >= von && s <= bis;
  const zahl = s => /^\d+$/.test(s) && Number.isSafeInteger(Number(s));
  const seiten = [];
  let seite, y, kopf, xs;
  function text(x, pos, wort, size = 9, bold = false) {
    seite.zeilen.push({x, y:pos, text:wort, size, bold});
  }
  function linie(pos) {
    seite.linien.push({x1:14, x2:196, y1:pos, y2:pos, grau:0.76});
  }
  function neu() {
    erwarte(seiten.length < 500);
    seite = {zeilen:[], linien:[]};
    seiten.push(seite);
    text(14,18,"CENTRIC   /   Objektbericht",15,true);
    text(14,26,von + " bis " + bis + (quelle === "server" ? "    Serverstand" : "    Lokaler Stand (Offline oder Demo)"));
    text(14,283,"Nur zur internen Verwendung. Keine Freigabe zur Weitergabe.",8);
    y = 34;
    const teile = ("Objekt   " + objekt).match(/.{1,55}/g);
    erwarte(teile.length <= 12);
    for (const teil of teile) { text(14,y,teil,9,true); y += 5; }
    if (warnung) {
      y += 2;
      for (const teil of OBJEKTBERICHT_HINWEIS_KLEINE_ZAHL.match(/.{1,60}(?: |$)|.{1,60}/g)) {
        text(14,y,teil,8); y += 4;
      }
    }
    y += 6;
    text(14,y,kopf === sollKopf ? "Besetzung je Posten" : "Ereignisse",11,true);
    y += 8;
    kopf.forEach((feld,j) => text(xs[j],y,feld,8,true));
    y += 2;
    linie(y);
    y += 5;
  }
  function tabelle(felder, starts, laengen, pruefe) {
    kopf = felder;
    xs = starts;
    neu();
    const anfang = i;
    while (i < daten.length && !gleich(daten[i], [""])) {
      const row = daten[i++];
      erwarte(row.length === kopf.length);
      pruefe(row);
      const spalten = row.map((v,j) => drucktext(v).match(new RegExp(".{1," + laengen[j] + "}", "g")) || [""]);
      const hoehe = 4 * Math.max(...spalten.map(a => a.length));
      if (y + hoehe > 274) neu();
      erwarte(y + hoehe <= 274);
      spalten.forEach((werte,j) => werte.forEach((wert,n) => text(xs[j],y + 4*n,wert,8)));
      y += hoehe;
      linie(y - 2);
      y += 2;
    }
    if (i === anfang) text(14,y,"Keine Einträge im Zeitraum.");
  }
  let klein = false;
  tabelle(sollKopf, [14,35,60,106,119,132,147,171], [10,8,15,4,4,4,9,7], r => {
    erwarte(tag(r[0]) && zahl(r[3]) && Number(r[3]) > 0);
    const wenig = Number(r[3]) < OBJEKTBERICHT_MINDESTZAHL;
    erwarte(r[7] === (wenig ? "ja" : ""));
    klein ||= wenig;
    erwarte(r[6] === "ungeklärt" ? !r[4] && !r[5] :
      r[6] === "ok" && zahl(r[4]) && zahl(r[5]) && Number(r[5]) === Math.max(0,Number(r[3])-Number(r[4])));
  });
  erwarte(klein === warnung && gleich(daten[i++], [""]) && gleich(daten[i++], artKopf));
  tabelle(artKopf, [14,60,104], [10,12,30], r => {
    erwarte(tag(r[0]) && /^\d\d:\d\d(?::\d\d)?$/.test(r[1]) && WACHBUCH_ARTEN.includes(r[2]));
  });
  erwarte(i === daten.length);
  seiten.forEach((s, idx) => {
    s.zeilen.push({ x: 170, y: 283, text: "Seite " + (idx + 1) + " / " + seiten.length, size: 8, bold: false });
  });
  return bauePDFSeiten(seiten);
}
