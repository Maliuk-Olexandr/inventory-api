function readPort(value = "3000") {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(
      `PORT must be an integer from 1 to 65535, received "${value}"`,
    );
  }
  return port;
}

function readDatabasePath(value = "./data/inventory.db") {
  if (value.trim() === "") {
    throw new Error("DATABASE_PATH must not be empty");
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv) {
  return {
    port: readPort(env.PORT),
    databasePath: readDatabasePath(env.DATABASE_PATH),
  };
}
