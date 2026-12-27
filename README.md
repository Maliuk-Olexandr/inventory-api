# Inventory API

Inventory API for a small store. Employees can sign in; there is no stock management yet.

Stack: TypeScript, Express, Drizzle ORM and SQLite.

## Getting started

Requires Node.js 26 or later. Node.js runs the TypeScript files directly, so there is no build step.

```sh
npm install
npm run db:migrate    # create or update the database tables
npm run admin:create  # create the first administrator, asks for the details
npm start
```

The server does not apply migrations, so run `npm run db:migrate` again after an update that adds some.

`npm run admin:create` needs an interactive terminal. It also works when employees already exist, for example to recover access when the only administrator forgot their password.

Then check that the server works:

```sh
curl http://localhost:3000/health
```

`GET /health` responds with `200` and `{"status":"ok"}` when the database is available, and with `503` and `{"status":"error"}` when it is not.

## Authentication

Only these endpoints are public:

- `GET /health`
- `POST /auth/login`

Every other path responds with `401` without a valid session, even if the path does not exist.

Sign in to get a session token:

```sh
curl http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"olena","password":"your password"}'
```

The response is `{"token":"..."}`. Send the token with each request, for example to see your own details:

```sh
curl http://localhost:3000/auth/me -H "Authorization: Bearer <token>"
```

A session ends 12 hours after sign-in.

**Use HTTPS for anything beyond a local machine.** The server itself uses plain HTTP, so passwords and tokens can be intercepted. Put it behind a reverse proxy that handles HTTPS.

## Configuration

The defaults work without any setup. To change them, copy `.env.example` to `.env`.

| Variable        | Default               | Description                                                                      |
| --------------- | --------------------- | -------------------------------------------------------------------------------- |
| `PORT`          | `3000`                | Port the HTTP server listens on                                                  |
| `DATABASE_PATH` | `./data/inventory.db` | Path to the SQLite database file. The server creates the file and its directory. |

The database runs in WAL mode, so SQLite keeps `-wal` and `-shm` files next to the database file. Do not back up only the `.db` file while the server is running.

## Commands

| Command                | Description                                       |
| ---------------------- | ------------------------------------------------- |
| `npm start`            | Start the server                                  |
| `npm run admin:create` | Create an administrator                           |
| `npm test`             | Run the tests                                     |
| `npm run typecheck`    | Check types                                       |
| `npm run lint`         | Check linting and formatting                      |
| `npm run format`       | Fix formatting and safe lint problems             |
| `npm run db:generate`  | Generate a migration from `src/db/schema.ts`      |
| `npm run db:migrate`   | Apply migrations. The server does not apply them. |

## Structure

Code is grouped by feature. Tests are next to the code they test.

```
drizzle/             Generated migrations
src/
├── server.ts        Opens the database and the port, handles shutdown
├── admin-create.ts  Asks for the details of an administrator and creates them
├── app.ts           Creates the Express app, separates public routes from the rest
├── config.ts        Reads and validates environment variables
├── errors.ts        JSON error responses
├── validation.ts    Input validation
├── auth/            Sign-in, sessions and GET /auth/me
├── db/              Database connection and Drizzle schema
├── employees/       Employees and password hashing
├── health/          GET /health
└── testing/         Test helpers
```
