#!/usr/bin/env node
/**
 * Snapshot: una sola esecuzione, un solo login, un file JSON con tutto quello che
 * serve a un assistente locale (un assistente locale, una HUD, un cron notturno).
 *
 *   node --env-file=.env src/snapshot.js                        -> ./data/argo.json
 *   node --env-file=.env src/snapshot.js --out ~/hud/argo.json
 *   node --env-file=.env src/snapshot.js --giorni 30 --orario
 *
 * Il file è pensato per essere letto senza chiamare il portale: la dashboard del
 * portale viene interrogata una volta sola, non una volta per tool.
 */
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { createClient } from "./argo.js";
import * as norm from "./normalize.js";

const argv = process.argv.slice(2);
const opt = (nome, predefinito) => {
  const i = argv.indexOf(`--${nome}`);
  return i >= 0 ? argv[i + 1] : predefinito;
};
const flag = (nome) => argv.includes(`--${nome}`);

const out = resolve(opt("out", "data/argo.json"));
const giorni = Number(opt("giorni", 14));
const conOrario = flag("orario");

const credenziali = {
  codiceScuola: process.env.CODICE_SCUOLA?.trim(),
  username: process.env.USERNAME?.trim(),
  password: process.env.PASSWORD,
};
if (!credenziali.codiceScuola || !credenziali.username || !credenziali.password) {
  console.error("Servono CODICE_SCUOLA, USERNAME e PASSWORD dell'alunno (vedi .env.example).");
  process.exit(1);
}

const t0 = performance.now();
const argo = createClient(credenziali);
const profilo = norm.profilo(await argo.profilo());
const dati = await argo.dashboard();

const oggi = norm.oggi();
const dal = norm.sposta(oggi, -giorni);

const registro = norm.registro(dati.registro, { dataDa: dal, limit: 500 });
const compiti = registro.voci.filter((v) => v.compiti);
const attivita = registro.voci.filter((v) => v.attivita);

const snapshot = {
  generato: new Date().toISOString(),
  fonte: "Argo didUP",
  profilo,
  finestra: { dal, al: oggi, giorni },
  compiti,
  attivita,
  promemoria: norm.promemoria(dati.promemoria, { limit: 100 }).voci,
  voti: norm.voti(dati, { limit: 15 }),
  assenze: norm.assenze(dati, { limit: 50 }),
  note: norm.note(dati, { limit: 20 }).note,
  bacheca: norm.bacheca(dati.bacheca, { limit: 10, viste: false }).circolari,
};

if (conOrario) {
  // orario dei prossimi 7 giorni: una chiamata per giorno, il portale non ha un endpoint settimanale
  snapshot.orario = {};
  for (let i = 0; i < 7; i++) {
    const giorno = norm.sposta(oggi, i);
    try {
      const json = await argo.call("/famiglia/orario-giorno", { datGiorno: giorno });
      const giornoOrario = norm.orario(giorno, json.data);
      if (giornoOrario.ore.length) snapshot.orario[giorno] = giornoOrario.ore;
    } catch (e) {
      console.error(`orario ${giorno}: ${e.message}`);
    }
  }
}

await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(snapshot, null, 1), { mode: 0o600 });

const ms = Math.round(performance.now() - t0);
console.log(
  JSON.stringify(
    {
      file: out,
      ms,
      compiti: compiti.length,
      attivita: attivita.length,
      promemoria: snapshot.promemoria.length,
      voti: snapshot.voti.voti.length,
      bacheca: snapshot.bacheca.length,
      orario: snapshot.orario ? Object.keys(snapshot.orario).length : 0,
    },
    null,
    1,
  ),
);
