#!/usr/bin/env node
/**
 * Smoke test end-to-end: parla col server MCP via stdio e chiama i tool reali.
 * Richiede le credenziali nell'ambiente:  CODICE_SCUOLA, USERNAME, PASSWORD
 *   node test/smoke.js [nome-tool ...]
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const args = process.argv.slice(2);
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
console.log(`Tool esposti (${tools.length}): ${tools.map((t) => t.name).join(", ")}\n`);

const chiamate = args.length
  ? args.map((nome) => [nome, {}])
  : [
      ["profilo", {}],
      ["registro", { tipo: "compiti", limit: 3 }],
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
    ];

let ko = 0;
for (const [nome, input] of chiamate) {
  const t0 = performance.now();
  const res = await client.callTool({ name: nome, arguments: input });
  const ms = Math.round(performance.now() - t0);
  const testo = (res.content ?? []).find((c) => c.type === "text")?.text ?? "";
  const righe = testo.split("\n").length;
  console.log(`--- ${nome} ${JSON.stringify(input)}  (${ms} ms, ${righe} righe)${res.isError ? "  ERRORE" : ""}`);
  console.log(testo.split("\n").slice(0, 14).join("\n"));
  if (res.isError) ko++;
}

await client.close();
console.log(`\nFatto: ${chiamate.length - ko}/${chiamate.length} ok`);
process.exit(ko ? 1 : 0);
