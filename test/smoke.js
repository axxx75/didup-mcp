#!/usr/bin/env node
/**
 * Smoke test + piccola CLI del server.
 *
 *   node --env-file=.env test/smoke.js                     tutti i tool, estratto di ogni risposta
 *   node --env-file=.env test/smoke.js registro            un tool, output completo
 *   node --env-file=.env test/smoke.js registro tipo=compiti materia=matematica limit=3
 *   node --env-file=.env test/smoke.js orario giorno=domani
 *
 * Serve solo per provare da terminale: gli argomenti sono chiave=valore e vengono
 * convertiti in numero o booleano quando ha senso.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

function valore(grezzo) {
  if (grezzo === "true") return true;
  if (grezzo === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(grezzo)) return Number(grezzo);
  return grezzo;
}

/** "registro tipo=compiti limit=3" -> { nome: "registro", input: { tipo: "compiti", limit: 3 } } */
function parseArgs(argv) {
  if (!argv.length) return { nome: null, input: {} };
  const [nome, ...rest] = argv;
  if (nome.includes("=")) {
    console.error("Prima il nome del tool, poi gli argomenti: registro tipo=compiti");
    process.exit(2);
  }
  const input = {};
  for (const coppia of rest) {
    const eq = coppia.indexOf("=");
    if (eq < 1) {
      console.error(`Argomento non valido: "${coppia}" (atteso chiave=valore)`);
      process.exit(2);
    }
    input[coppia.slice(0, eq)] = valore(coppia.slice(eq + 1));
  }
  return { nome, input };
}

const { nome, input } = parseArgs(process.argv.slice(2));

const client = new Client({ name: "smoke", version: "1.0.0" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: ["src/index.js"],
    env: { ...process.env },
    stderr: "inherit",
  }),
);

const { tools } = await client.listTools();
if (!nome) {
  console.log(`Tool esposti (${tools.length}): ${tools.map((t) => t.name).join(", ")}\n`);
}

const chiamate = nome
  ? [[nome, input]]
  : [
      ["profilo", {}],
      ["registro", { tipo: "compiti", limit: 3 }],
      ["diario", { giorno: "oggi" }],
      ["registro", { tipo: "attivita", materia: "matematica", limit: 2 }],
      ["promemoria", {}],
      ["voti", { limit: 3 }],
      ["assenze", {}],
      ["note", {}],
      ["bacheca", { limit: 2 }],
      ["orario", { giorno: "domani" }],
      ["docenti", {}],
      ["ricevimento", { limit: 3 }],
      ["pagamenti", {}],
      ["iniziative", {}],
      ["corsi_recupero", {}],
      ["mensa", {}],
      ["scrutinio", {}],
      ["novita", {}],
      ["curriculum", {}],
      ["giudizi", {}],
      ["comunicazioni_mim", {}],
      ["bacheca_alunno", { limit: 2 }],
      ["condivisione", {}],
      ["preautorizzazioni", {}],
    ];

let ko = 0;
for (const [tool, args] of chiamate) {
  const t0 = performance.now();
  const res = await client.callTool({ name: tool, arguments: args });
  const ms = Math.round(performance.now() - t0);
  const testo = (res.content ?? []).find((c) => c.type === "text")?.text ?? "";
  console.log(`--- ${tool} ${JSON.stringify(args)}  (${ms} ms)${res.isError ? "  ERRORE" : ""}`);
  // con un tool solo stampa tutto: si usa come CLI di ispezione
  const righe = testo.split("\n");
  console.log((nome ? righe : righe.slice(0, 14)).join("\n"));
  if (res.isError) ko++;
}

await client.close();
if (chiamate.length > 1) console.log(`\nFatto: ${chiamate.length - ko}/${chiamate.length} ok`);
process.exit(ko ? 1 : 0);
