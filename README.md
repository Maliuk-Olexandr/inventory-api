# Inventory API

Inventory API for a small store. This is the project skeleton: it has a database connection, automated tests and a health check, but no business logic yet.

Stack: TypeScript, Express, Drizzle ORM and SQLite.

## Getting started

Requires Node.js 26 or later. Node.js runs the TypeScript files directly, so there is no build step.

```sh
npm install
npm start
```

Then check that the server works:

```sh
curl http://localhost:3000/health
```

`GET /health` responds with `200` and `{"status":"ok"}` when the database is available, and with `503` and `{"status":"error"}` when it is not.

## Configuration

The defaults work without any setup. To change them, copy `.env.example` to `.env`.

| Variable        | Default               | Description                                                                      |
| --------------- | --------------------- | -------------------------------------------------------------------------------- |
| `PORT`          | `3000`                | Port the HTTP server listens on                                                  |
| `DATABASE_PATH` | `./data/inventory.db` | Path to the SQLite database file. The server creates the file and its directory. |

The database runs in WAL mode, so SQLite keeps `-wal` and `-shm` files next to the database file. Do not back up only the `.db` file while the server is running.

## Commands

| Command               | Description                                       |
| --------------------- | ------------------------------------------------- |
| `npm start`           | Start the server                                  |
| `npm test`            | Run the tests                                     |
| `npm run typecheck`   | Check types                                       |
| `npm run lint`        | Check linting and formatting                      |
| `npm run format`      | Fix formatting and safe lint problems             |
| `npm run db:generate` | Generate a migration from `src/db/schema.ts`      |
| `npm run db:migrate`  | Apply migrations. The server does not apply them. |

There are no tables yet, so there are no migrations and `npm run db:migrate` fails. Generate the first migration together with the first table.

## Structure

Code is grouped by feature. Tests are next to the code they test.

```
src/
├── server.ts    Opens the database and the port, handles shutdown
├── app.ts       Creates the Express app
├── config.ts    Reads and validates environment variables
├── errors.ts    JSON error responses
├── db/          Database connection and Drizzle schema
└── health/      GET /health
```
