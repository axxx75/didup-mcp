# didup-mcp

Server [MCP](https://modelcontextprotocol.io) per il registro elettronico **Argo didUP**
(area *Studenti e Famiglie*). Permette a un assistente AI — Claude Desktop, VS Code, Cursor,
o un agente vocale — di leggere attività svolte, compiti, promemoria, voti, assenze, note,
bacheca, orario, docenti, colloqui e pagamenti.

- **Solo lettura**: nessuna scrittura (niente giustificazioni, adesioni o prenotazioni).
- **Nessun browser**: login OIDC + PKCE fatto in HTTP puro, ~1 s, zero dipendenze native.
- **Una dipendenza di rete sola** quando serve: la dashboard del portale viene letta una volta
  e riusata per 2 minuti, quindi la maggior parte dei tool risponde in pochi millisecondi.
- Funziona con credenziali **studente** o **genitore** (codice scuola, utente, password).
  Accesso con SPID/CIE **non** supportato.

## Requisiti

- Node.js 20 o superiore (usa `fetch` nativo, nessun browser da installare).
- Credenziali del portale didUP: codice scuola (formato `SS12345`), nome utente, password.

## Installazione

```bash
git clone https://github.com/axxx75/didup-mcp.git
cd didup-mcp
npm install
```

Configurazione tramite variabili d'ambiente:

| Variabile | Obbligatoria | Descrizione |
|---|---|---|
| `CODICE_SCUOLA` | sì | Codice ministeriale della scuola, es. `SS12345` |
| `USERNAME` | sì | Nome utente del portale |
| `PASSWORD` | sì | Password del portale |

Verifica veloce da terminale (chiama i tool reali e stampa i risultati):

```bash
CODICE_SCUOLA=... USERNAME=... PASSWORD=... node test/smoke.js
node test/smoke.js registro voti      # solo alcuni tool
```

## Configurazione nei client MCP

**Claude Desktop** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "didup": {
      "command": "node",
      "args": ["/percorso/assoluto/didup-mcp/src/index.js"],
      "env": {
        "CODICE_SCUOLA": "SS12345",
        "USERNAME": "nome.utente",
        "PASSWORD": "password"
      }
    }
  }
}
```

**VS Code / Cursor** (`.vscode/mcp.json` o `mcp.json`):

```json
{
  "servers": {
    "didup": {
      "type": "stdio",
      "command": "node",
      "args": ["/percorso/assoluto/didup-mcp/src/index.js"],
      "env": {
        "CODICE_SCUOLA": "SS12345",
        "USERNAME": "nome.utente",
        "PASSWORD": "password"
      }
    }
  }
}
```

Le credenziali restano in locale: il server parla solo con `portaleargo.it` e
`didattica.portaleargo.it`, non invia nulla a terzi.

## Tool

| Tool | A cosa serve | Esempio di domanda |
|---|---|---|
| `profilo` | studente, scuola, classe, anno; `dettagli=true` per anagrafica di segreteria | «che classe faccio?» |
| `registro` | attività svolte e compiti assegnati, con filtri materia/testo/date | «cosa abbiamo fatto di storia a novembre?», «i compiti di matematica» |
| `promemoria` | verifiche, interrogazioni, consegne inserite dai docenti | «quando ho la verifica di inglese?» |
| `voti` | voti con tipo e commento, media generale e medie per materia | «come vado in matematica?» |
| `scrutinio` | pagella per periodo (scritto, orale, pratico, assenze) | «com'è andato il trimestre?» |
| `assenze` | assenze, ritardi, uscite con stato giustificazione | «quante assenze ho?» |
| `note` | note disciplinari e generiche | «ci sono note?» |
| `bacheca` | circolari con allegati (`storico=true` per l'archivio) | «c'è qualche circolare sullo sciopero?» |
| `allegato` | scarica il PDF di un allegato della bacheca | «leggimi la circolare 188» |
| `orario` | orario di un giorno o di più giorni | «cosa ho domani?» |
| `docenti` | docenti della classe con materie ed email | «chi insegna inglese?» |
| `ricevimento` | disponibilità per i colloqui e prenotazioni fatte | «quando posso parlare con la prof di italiano?» |
| `pagamenti` | tasse e contributi con scadenza e stato | «cosa devo ancora pagare?» |
| `iniziative` | uscite, viaggi e attività collegiali | «ci sono gite in programma?» |
| `corsi_recupero` | corsi di recupero attivati | «ci sono corsi di recupero?» |
| `mensa` | pasti, se il servizio è attivo | «cosa si mangia domani?» |

Le date si passano in `YYYY-MM-DD` o `GG/MM/AAAA`. Per `orario` si può usare anche
`oggi`, `domani` o il nome del giorno (`lunedi`, `venerdi`).

Esempio di risposta di `registro`:

```json
{
  "totale": 103,
  "voci": [
    {
      "data": "2026-12-18",
      "ora": 4,
      "materia": "LINGUA INGLESE",
      "docente": "Prof.ssa Bianchi",
      "attivita": "Lettura p 30.",
      "compiti": ["Es 1 p 30."],
      "firmato": false
    }
  ]
}
```

## Come funziona

```
authorize (PKCE)  ->  form SSO (codice scuola/utente/password)  ->  consent
      ->  code  ->  POST /oauth2/token  ->  access token OIDC
      ->  POST /famiglia/api/login      ->  x-auth-token + codice ministeriale
      ->  POST /famiglia/api/...        ->  JSON
```

Il flusso OIDC è ricostruito in HTTP puro: la PKCE (`code_challenge` S256) è generata dal
server, il cookie di sessione SSO è gestito a mano. Non serve Chromium né un browser headless.

Mappa degli endpoint usati:

| Sezione | Endpoint |
|---|---|
| Profilo | `GET /profilo`, `POST /dettaglioprofilo` |
| Registro, promemoria, voti, note, assenze, bacheca, docenti | `POST /dashboard/dashboard` (una chiamata, cache 2 min) |
| Pagella | `POST /famiglia/votiscrutinio` |
| Bacheca storica | `POST /famiglia/storicobacheca` |
| Allegati | `POST /famiglia/downloadallegatobacheca` |
| Orario | `POST /famiglia/orario-giorno` (una chiamata per giorno) |
| Colloqui | `POST /ricevimento/load` |
| Pagamenti | `POST /pagamenti/listatassealunni` |
| Iniziative | `POST /attivita/lista` |
| Corsi di recupero | `POST /famiglia/corsirecupero` |
| Mensa | `POST /famiglia/mensa` |

## Sviluppo

```bash
npm test                      # test dei normalizzatori, nessuna credenziale richiesta
node test/smoke.js            # end-to-end sui tool reali (richiede credenziali)
```

```
src/argo.js       login OIDC/PKCE, sessione, chiamate API, cache
src/normalize.js  payload del portale -> strutture compatte (funzioni pure)
src/index.js      tool MCP e trasporto stdio
test/             test unitari e smoke test
```

## Note e limiti

- **Solo lettura.** Il portale espone anche scritture (giustificare un'assenza, aderire a
  un'iniziativa, prenotare un colloquio): non sono implementate di proposito.
- L'automazione dell'accesso a un registro elettronico può essere in contrasto con i termini
  d'uso del gestore: usala sull'account di cui sei titolare e a tuo rischio.
- Il portale non è pensato come API pubblica: se Argo cambia il flusso SSO o gli endpoint,
  questo server va aggiornato. La mappa degli endpoint è nella tabella qui sopra.
- I dati letti sono dati personali (anche di minori se l'account è di uno studente):
  restano sulla macchina dove gira il server, ma finiscono nel contesto del modello AI
  che interroga i tool. Valuta tu a chi affidarli.

## Licenza

MIT — vedi [LICENSE](LICENSE).
