import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { openDatabase } from "./db/database.ts";

function start() {
  const config = loadConfig(process.env);
  const db = openDatabase(config.databasePath);

  const server = createApp(db).listen(config.port, (error) => {
    if (error) {
      console.error(`Failed to start: ${error.message}`);
      db.$client.close();
      process.exitCode = 1;
      return;
    }
    console.log(`Server is listening on port ${config.port}`);
  });

  function shutdown() {
    console.log("Shutting down");
    server.close(() => {
      db.$client.close();
      process.exit();
    });
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

try {
  start();
} catch (error) {
  console.error(
    `Failed to start: ${error instanceof Error ? error.message : error}`,
  );
  process.exitCode = 1;
}
