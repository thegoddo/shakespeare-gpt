# Shakespeare GPT chat

A chat interface for a small character-level GPT trained on Tiny Shakespeare.
Type the start of a passage (for example `ROMEO:`) and the model continues it
in Shakespeare's style. It continues text; it does not answer questions.

- **Frontend:** Next.js in `frontend/`, with a [Dockview](https://dockview.dev) layout of three
  panes (chat history, chat, settings) and an [assistant-ui](https://www.assistant-ui.com) chat window.
- **Model:** runs **in the visitor's browser**, in a Web Worker. `frontend/lib/gpt.ts` is a
  TypeScript port of `model/gpt.py`; the weights (3.3 MB) are in `frontend/public/model/`.
  No Python or GPU is needed to serve the app.
- **Chat history:** [Neon](https://neon.com) Postgres, behind Next.js API routes
  (`frontend/app/api/threads`). The tables are in their own schema, `shakespeare_chat`, in the
  `neondb` database of your Neon project, so they stay apart from any other
  tables there. There are no accounts: each browser gets a random ID in a cookie and sees only its
  own chats.

Python is used only to train the model and export its weights. The model code (`main.py`,
`model/`, `data/`) is copied from the `neetcode-gpt` project, where the model was trained.

## Requirements

- Node.js 20 or later with npm
- For retraining or re-exporting the model only: [uv](https://docs.astral.sh/uv/) for Python

## Running locally

`frontend/.env.local` holds the Neon connection strings (see `.env.example` for the format).
It is never committed or uploaded to Vercel.

```powershell
cd frontend   # from the project folder
npm install
npm run db:migrate   # creates or updates the chat tables; safe to run again
npm run dev
```

Then open <http://localhost:3000>. Local and deployed sites share the same Neon database,
but each browser only sees its own chats.

To make `.env.local` on another machine with the [Neon CLI](https://neon.com/docs/cli):

```powershell
neon connection-string production --project-id <your-project-id> --database-name neondb --pooled   # DATABASE_URL
neon connection-string production --project-id <your-project-id> --database-name neondb            # DATABASE_URL_UNPOOLED
```

If `npm` is not found, Node.js is installed but not on your PATH. Add its folder for the
current terminal first, for example:

```powershell
$env:Path = "<path-to-nodejs>;$env:Path"
```

## Deploying to Vercel (free Hobby plan)

The app is a normal Next.js project in the `frontend` folder. Generating text happens in
the browser, so it uses no Vercel function time; Vercel only serves the site and the
small chat-history API.

The chat tables already exist in Neon (`npm run db:migrate` created them). If you add a
migration in `frontend/db/migrations/`, run `npm run db:migrate` before deploying.

### Deploy with the Vercel CLI

```powershell
cd frontend   # from the project folder
npx vercel login
npx vercel link            # create or pick a project; accept the detected Next.js settings

npx vercel env add DATABASE_URL production   # paste the pooled string (DATABASE_URL in .env.local)

npx vercel --prod
```

The last command prints the site's address. Use the **pooled** connection string (its host
ends in `-pooler`) on Vercel. To also save history from preview deployments, run the
`env add` command again with `preview` instead of `production`.

If you later put this folder in a Git repository and import it on vercel.com instead, set
the project's **Root Directory** to `frontend` and add the same environment variable.

### Things to know about the public site

- Anyone with the address can use it. Visitors can't see each other's chats, but nothing
  limits how many chats or messages they save in your Neon database.
- Neon's free plan suspends the database after a few idle minutes; the first request after
  that takes a moment longer. Replies don't wait for it: they start generating straight away
  and are saved in the background.
- Vercel's Hobby plan is for personal, non-commercial projects.
- Speed depends on the visitor's device: about 15–25 characters per second on a typical laptop.

## Using it

- **History (left):** saved chats, newest first. "+ New chat" starts a chat; it is saved
  when you send the first message, and named after it. Double-click a chat or use
  "Rename" to rename it. "Delete" asks for a second click to confirm.
- **Chat (centre):** replies stream in as they are generated. "Stop" ends a reply early;
  the text generated so far is kept.
- **Settings (right):** reply length (20–2,000 characters) and temperature (0.1–2.0),
  saved in the browser, plus the model's size and the characters it knows.

Prompts can use only the characters the model saw in training: letters, space,
newline, `! $ & ' , - . 3 : ; ?`. Most digits and other symbols are rejected.

Panes can be dragged and resized; the layout is remembered in the browser. To get the
default layout back, clear the site's local storage.

## After retraining the model

Copy the new `gpt.pt` into `checkpoints/`, then export it for the browser and check the
TypeScript port still matches PyTorch:

```powershell
# from the project folder
uv venv
uv pip install -r requirements.txt
.venv\Scripts\python.exe export_weights.py --reference reference.json

cd frontend
node scripts/check-gpt.mts ..\reference.json
```

`check-gpt.mts` prints `PASS` when the outputs match and reports the generation speed.
If you change the model's architecture in `model/gpt.py`, update `frontend/lib/gpt.ts` to match.

To generate text from the command line instead:

```powershell
.venv\Scripts\python.exe sample.py --prompt "ROMEO:" --chars 500
```

## Logo, icons and share image

The logo is the Chandos portrait of Shakespeare (public domain), kept at
`assets/shakespeare-portrait.jpg`. `make_brand_assets.py` crops and resizes it into the
favicon, app icons, the round logo on the chat screen, and the 1200×630 image shown when the
link is shared (title set in Garamond from `C:\Windows\Fonts`). To regenerate them, for
example after replacing the portrait:

```powershell
.venv\Scripts\python.exe make_brand_assets.py
```

Page metadata (title, description, Open Graph and X/Twitter cards, theme colour) is in
`frontend/app/layout.tsx`, and the web app manifest in `frontend/app/manifest.ts`. On Vercel,
share links use the production domain automatically.

## Chat history API

| Method and path | Does |
|---|---|
| `GET /api/threads` | This browser's chats, newest first |
| `POST /api/threads` | Create a chat |
| `PATCH /api/threads/{id}` | `{title}` → rename |
| `DELETE /api/threads/{id}` | Delete a chat and its messages |
| `GET /api/threads/{id}/messages` | Messages of a chat, oldest first |
| `POST /api/threads/{id}/messages` | `{role, content}` → save a message; the first user message names the chat |

## Project layout

```
export_weights.py    export checkpoints/gpt.pt for the browser
sample.py            generate text from the command line
main.py              training script (also defines generate() and CKPT_PATH)
model/, data/        PyTorch model and tokenizer code
checkpoints/gpt.pt   trained model
server.py            earlier Python model server; no longer used by the frontend
frontend/
  app/page.tsx                  the page
  app/api/threads/              chat history API
  components/workbench.tsx      Dockview layout
  components/chat-store.tsx     connects assistant-ui to the model and the API
  components/panels/            history, chat and settings panes
  lib/gpt.ts                    the model, in TypeScript
  lib/generate.worker.ts        runs the model in a Web Worker
  lib/db.ts                     Neon Postgres storage
  lib/owner.ts, proxy.ts        per-browser ID cookie that scopes chat history
  db/migrations/                database schema (SQL), applied by npm run db:migrate
  public/model/                 exported weights
  scripts/migrate.mts           applies db/migrations to Neon
  scripts/check-gpt.mts         compares lib/gpt.ts with PyTorch
```
