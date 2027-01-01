// Runs the whole site as one Node process: `npm run build && npm start`.
// Used for local testing, or to host on Render, Railway or a VPS instead of Vercel.
import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
const { default: api } = await import('./app.js');

const { headers } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url))).headers[0];
const site = express();
site.disable('x-powered-by');
site.use((req, res, next) => { for (const h of headers) res.set(h.key, h.value); next(); });
site.use(express.static(new URL('../dist', import.meta.url).pathname));
site.use(api);
const port = Number(process.env.PORT) || 3000;
site.listen(port, () => console.log(`Recto is running on http://localhost:${port}`));
