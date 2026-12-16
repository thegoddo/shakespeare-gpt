# Shakespeare GPT chat: frontend

The Next.js app: three Dockview panes (history, chat, settings), the model running in the
browser, and the Neon chat-history API.

See the [main README](../README.md) for running it locally, database setup and deploying to Vercel.

```powershell
npm install
npm run db:migrate   # needs DATABASE_URL_UNPOOLED in .env.local
npm run dev          # http://localhost:3000
```
