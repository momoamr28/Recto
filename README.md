# Recto

Flashcards that make you answer. Import cards, learn them step by step, and get asked again right before you forget.
One account, synced between phone and PC in the browser.

React + Vite, Express, MongoDB. One Vercel project serves both the site and the API.

## Put it online

1. **Database.** On [MongoDB Atlas](https://www.mongodb.com/atlas) create a cluster, then:
   - *Database Access*: add a user with a long generated password and the role `readWrite` on the database `recto` only.
   - *Network Access*: allow `0.0.0.0/0`. Vercel has no fixed address, so the password is what protects the database.
   - *Connect > Drivers*: copy the connection string and put the password in it.
2. **Code.** Push this folder to a GitHub repository (`.env` is ignored, never commit it).
3. **Vercel.** Import the repository. Before deploying, add these environment variables:

   | Name | Value |
   | --- | --- |
   | `MONGODB_URI` | the connection string |
   | `SIGNUP_CODE` | a long secret; anyone who signs up must type it |
   | `MONGODB_DB` | optional, `recto` by default |

4. Open the site, choose *Create an account*, and sign in with the same account on your phone.

Without `SIGNUP_CODE` nobody can sign up in production. Once your account exists you can remove it to close sign-ups.

Other hosts (Render, Railway, VPS): `npm install && npm run build && npm start` with the same variables,
plus `NODE_ENV=production` and `TRUST_PROXY=1`. HTTPS is required for signing in.

## Run it on your computer

```
npm install
cp .env.example .env      # fill it in
npm run build && npm start # http://localhost:3000
```

While editing the code, run `npm run dev:api` and `npm run dev` in two terminals and open the address Vite prints.

## Forgot the password

`npm run reset-password -- yourname` (uses `.env`) prints a new one.

## Import formats

- Text or CSV: one card per line, question and answer separated by a tab, comma, semicolon, `|`, `::`, ` - `, `: ` or `=`
- `Q:` / `A:` blocks, Markdown tables, JSON (`front`/`back`, `question`/`answer`, `term`/`definition`)
- Anki `.apkg` (text only, no pictures or sound)
- `The {{c1::heap}} stores {{c2::objects}}` chooses the blanks yourself

## Where things are

| File | What it does |
| --- | --- |
| `src/text.js` | makes the blanks, compares answers (typos, accents, Arabic) |
| `src/schedule.js` | when a card comes back |
| `src/Session.jsx` | order of questions in each mode |
| `src/parse.js`, `src/anki.js` | reading imports |
| `src/store.js`, `server/sync.js` | saving and syncing |
| `src/styles.css` | all colors at the top |

Tests: `npm test`. To include the API tests: `TEST_MONGODB_URI=mongodb://localhost:27017 npm test`.
