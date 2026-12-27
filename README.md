# Inventory API

Inventory API for a small store. Employees sign in, keep a list of products and record what enters and leaves the warehouse, and administrators manage employees.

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

After 5 failed sign-ins for one username within 15 minutes, sign-in with it responds with `429`, even with the correct password, until 15 minutes have passed since the first of them. A successful sign-in or a server restart resets the count.

A sign-in counts as failed until its password check ends, so that parallel guesses cannot bypass the limit. Because of this, more than 5 simultaneous sign-ins for one username can respond with `429` even with the correct password, and fewer are enough after recent failures. Try again once the others have finished.

A session ends 12 hours after sign-in. To end the current one earlier, sign out:

```sh
curl -X POST http://localhost:3000/auth/logout -H "Authorization: Bearer <token>"
```

Change your own password with the current one and a new one of 8–128 characters. This ends your other sessions and keeps the current one:

```sh
curl -X PUT http://localhost:3000/auth/password \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"currentPassword":"your password","newPassword":"your new password"}'
```

Both respond with `204`. A wrong current password responds with `403`. After 5 wrong ones within 15 minutes, password changes respond with `429`, even with the correct password, until 15 minutes have passed since the first of them.

**Use HTTPS for anything beyond a local machine.** The server itself uses plain HTTP, so passwords and tokens can be intercepted. Put it behind a reverse proxy that handles HTTPS.

## Employees

Only administrators can use these endpoints. A storekeeper gets `403`.

| Endpoint                      | Description                                      |
| ----------------------------- | ------------------------------------------------ |
| `POST /employees`             | Add an employee, who can sign in straight away   |
| `GET /employees`              | List all employees, including deactivated ones   |
| `GET /employees/:id`          | View one employee, or get `404` if there is none |
| `PATCH /employees/:id`        | Change the name, role or active state            |
| `PUT /employees/:id/password` | Set a new password and end all their sessions    |

```sh
curl http://localhost:3000/employees \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"username":"ivan","name":"Ivan Bondar","role":"storekeeper","password":"initial password"}'
```

The role is `admin` or `storekeeper`. A username has 3–32 characters: Latin letters, digits, `.`, `_` and `-`. It is stored in lowercase, and one that is taken in any letter case responds with `409`. A name has 1–100 characters. A password has 8–128 characters.

To change an employee, send only the fields to change: `name`, `role` or `active`. Any other field, including `username`, responds with `400`. A role change applies from the employee's next request.

```sh
curl -X PATCH http://localhost:3000/employees/2 \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"active":false}'
```

Employees cannot be deleted, only deactivated. This ends all their sessions and blocks sign-in until `{"active":true}` activates them again. Deactivating or demoting the last active administrator responds with `409`.

Reset a forgotten or leaked password. This responds with `204`:

```sh
curl -X PUT http://localhost:3000/employees/2/password \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"password":"new password"}'
```

## Products

Both roles can use these endpoints.

| Endpoint              | Description                                                  |
| --------------------- | ------------------------------------------------------------ |
| `POST /products`      | Add a product                                                |
| `GET /products`       | List all products, including deactivated ones, ordered by id |
| `GET /products/:id`   | View one product, or get `404` if there is none              |
| `PATCH /products/:id` | Change the name, SKU, unit or active state                   |

```sh
curl http://localhost:3000/products \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"name":"Green tea","sku":"tea-1","unit":"pcs"}'
```

A name has 1–100 characters, and two products can have the same one. A SKU has 1–50 characters: Latin letters, digits, `.`, `_`, `-` and `/`. It is stored in uppercase, and one that is taken in any letter case responds with `409`. The unit is `pcs`, `kg`, `g`, `l`, `ml` or `m`.

Every product in a response has `stockLevel`, the quantity that is in the warehouse now. It is the sum of the receipts minus the sum of the withdrawals, so it is `0` for a new product.

To change a product, send only the fields to change: `name`, `sku`, `unit` or `active`. The response is the updated product. An empty change or any other field responds with `400`, and an unknown product with `404`.

```sh
curl -X PATCH http://localhost:3000/products/1 \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"active":false}'
```

Products cannot be deleted, only deactivated. A deactivated product stays in the list with `active: false`, keeps its history and accepts no movements until `{"active":true}` activates it again. Its name and SKU can still be changed.

A change that breaks one of these rules responds with `409` and changes nothing:

| Code               | Rule                                                          |
| ------------------ | ------------------------------------------------------------- |
| `SKU_TAKEN`        | No two products share a SKU, in any letter case               |
| `UNIT_IN_USE`      | The unit cannot change after the first receipt or withdrawal  |
| `PRODUCT_IN_STOCK` | A product can be deactivated only when its stock level is `0` |

## Movements

A receipt brings a product into the warehouse and a withdrawal takes it out for any reason, such as a sale, damage or loss. Both roles can use these endpoints.

| Endpoint                         | Description                      |
| -------------------------------- | -------------------------------- |
| `POST /products/:id/receipts`    | Record a receipt                 |
| `POST /products/:id/withdrawals` | Record a withdrawal              |
| `GET /products/:id/movements`    | View the movements, newest first |

```sh
curl http://localhost:3000/products/1/withdrawals \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"quantity":2,"comment":"Damaged packaging"}'
```

The quantity is a whole number from 1 to 1,000,000 in the unit of the product. The comment is optional and has up to 500 characters. Recording responds with `201` and the movement:

```json
{
  "id": 2,
  "type": "withdrawal",
  "quantity": 2,
  "comment": "Damaged packaging",
  "createdAt": "2026-01-15T09:30:00.000Z",
  "employee": { "id": 1, "name": "Olena Koval" }
}
```

The server sets the time, and the employee is always the one who is signed in. An unknown product responds with `404`. A withdrawal larger than the stock level responds with `409` and the code `INSUFFICIENT_STOCK`, and the message states the current stock level. A receipt or withdrawal of a deactivated product responds with `409` and the code `PRODUCT_DEACTIVATED`.

**History.** The history of a product is an array of its movements in the same form, and it is empty if there are none. The employee is shown with their current name, even after they are deactivated.

```sh
curl "http://localhost:3000/products/1/movements?limit=20&before=57" \
  -H "Authorization: Bearer <token>"
```

`limit` is the largest number of movements to return, from 1 to 200, and is 50 by default. `before` is the id of a movement, and only older ones are returned. To get the next page, send the id of the last movement you received as `before`. The history ends when the response is an empty array. An invalid `limit` or `before` responds with `400`, and an unknown product with `404`.

**Initial stock.** To start using the system, add each product and record the quantity that is already in the warehouse as a receipt, for example with the comment `Initial stock`.

**Mistakes.** A movement cannot be changed or deleted. To correct one, record the opposite movement with a comment that explains it. For example, if a receipt of 100 should have been 10, record a withdrawal of 90.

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
├── auth/            Sign-in, sign-out, sessions, GET /auth/me and password change
├── db/              Database connection and Drizzle schema
├── employees/       Employees, their endpoints and password hashing
├── health/          GET /health
├── movements/       Receipts and withdrawals and their endpoints
├── products/        Products and their endpoints
└── testing/         Test helpers
```
