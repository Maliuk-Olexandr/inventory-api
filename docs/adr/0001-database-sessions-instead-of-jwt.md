# Database sessions instead of JWT

Employees authenticate with a random opaque token sent as `Authorization: Bearer <token>`; the database stores only its hash, and every authenticated request looks the session up. We chose this over JWT because deactivating an employee or resetting their password must end their access immediately, while a JWT stays valid until it expires. The lookup is cheap because SQLite runs in the same process as the server.

## Considered Options

- **JWT**: needs no lookup, but immediate revocation would require a database check anyway, and it adds a signing key to manage and a dependency.
- **Session cookie**: suits browser-only clients and requires CSRF protection; the API does not assume its clients are browsers.
