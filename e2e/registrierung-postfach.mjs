/* P1-D1: lokales Postfach (Mail-Attrappe) für die Onboarding-Strecke im Browser.

   Ein SMTP-Empfänger mit implizitem TLS auf 127.0.0.1 (selbst signiertes Zertifikat für „localhost“, dem Wegwerfserver über
   NODE_EXTRA_CA_CERTS vertraut — die Zertifikatsprüfung der Anwendung bleibt an). Jede empfangene Nachricht landet als Datei
   im Postfach-Ordner; nichts verlässt den Rechner. Gleiche Technik wie e2e/schalter-lauf.mjs, hier als Baustein, den der
   Lauf (registrierung-lauf.mjs) und die Spec (registrierung-strecke.spec.mjs) teilen.

   Die Empfänger sind in den Specs Adressen reservierter Beispieldomains (example.org); der Empfänger dieser Datei nimmt
   alles an, weil er nirgends hin weiterleitet. */
import { mkdtemp, mkdir, writeFile, rename, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import tls from "node:tls";
import { readFileSync } from "node:fs";
import path from "node:path";

/** Startet den Empfänger. Gibt Port, Postfach-Ordner, Zertifikat und eine schließende Funktion zurück. */
export async function postfachStarten() {
  const dir = await mkdtemp(path.join(tmpdir(), "centric-registrierung-"));
  const postfach = path.join(dir, "post");
  await mkdir(postfach);
  const zert = { key: path.join(dir, "k.pem"), cert: path.join(dir, "c.pem") };
  const o = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", zert.key, "-out", zert.cert,
    "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"], { encoding: "utf8" });
  if (o.status !== 0) throw new Error(`openssl fehlt oder scheitert: ${o.stderr || o.error}`);
  let nr = 0;
  const srv = tls.createServer({ key: readFileSync(zert.key), cert: readFileSync(zert.cert) }, (c) => {
    let puffer = "", daten = false, roh = "", an = [];
    const w = (t) => c.write(t + "\r\n");
    w("220 localhost ESMTP");
    c.on("data", (b) => {
      puffer += b.toString("utf8");
      let i;
      while ((i = puffer.indexOf("\r\n")) >= 0) {
        const z = puffer.slice(0, i); puffer = puffer.slice(i + 2);
        if (daten) {
          if (z === ".") {
            daten = false;
            const datei = path.join(postfach, `${String(++nr).padStart(4, "0")}.json`);
            writeFile(datei + ".tmp", JSON.stringify({ an, roh })).then(() => rename(datei + ".tmp", datei)).catch(() => {});
            roh = ""; an = []; w("250 ok");
          } else roh += z + "\r\n";
          continue;
        }
        const k = z.slice(0, 4).toUpperCase();
        if (k === "EHLO") c.write("250-localhost\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n");
        else if (k === "AUTH") w("235 ok");
        else if (k === "RCPT") { an.push((/<([^>]*)>/.exec(z) || [])[1]); w("250 ok"); }
        else if (k === "DATA") { daten = true; w("354 los"); }
        else if (k === "QUIT") { w("221 bye"); c.end(); }
        else w("250 ok");
      }
    });
    c.on("error", () => {});
  });
  const port = await new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv.address().port)));
  return { dir, postfach, port, cert: zert.cert, schliessen: () => srv.close() };
}

/** Quoted-printable → Text. */
export function qp(text) {
  const t = text.replace(/=\r\n/g, ""), b = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "=" && /^[0-9A-F]{2}$/i.test(t.slice(i + 1, i + 3))) { b.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; }
    else b.push(...Buffer.from(t[i], "utf8"));
  }
  return Buffer.from(b).toString("utf8");
}

/** Alle bisher eingegangenen Mails an `an` (Text, dekodiert), in Eingangsreihenfolge. */
export async function mailsAn(postfach, an) {
  const aus = [];
  for (const f of (await readdir(postfach)).filter((x) => x.endsWith(".json")).sort()) {
    const m = JSON.parse(await readFile(path.join(postfach, f), "utf8"));
    if (m.an.includes(an)) aus.push(qp(m.roh.replace(/(^|\r\n)\.\./g, "$1.")));
  }
  return aus;
}

/** Wartet auf die n-te Mail an `an`; wirft nach ~30 s. */
export async function mailAn(postfach, an, n = 1) {
  for (let i = 0; i < 300; i++) {
    const m = await mailsAn(postfach, an);
    if (m.length >= n) return m[n - 1];
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`keine ${n}. Mail an ${an}`);
}

/** Token aus dem Link `pfad#token=…` der n-ten Mail an `an`; null, wenn die Mail ihn nicht trägt. */
export async function tokenAusMail(postfach, an, pfad, n = 1) {
  const t = new RegExp(`${pfad}#token=([A-Za-z0-9_%.-]+)`).exec(await mailAn(postfach, an, n));
  return t ? decodeURIComponent(t[1]) : null;
}
