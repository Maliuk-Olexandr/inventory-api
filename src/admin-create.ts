import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { loadConfig } from "./config.ts";
import { openDatabase } from "./db/database.ts";
import { createAdministrator } from "./employees/employees.ts";

async function promptForDetails() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("This command must run in an interactive terminal");
  }

  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, callback) {
      if (!muted) {
        process.stdout.write(chunk);
      }
      callback();
    },
  });
  // Without history, so that the password cannot be recalled in a later prompt.
  const terminal = createInterface({
    input: process.stdin,
    output,
    terminal: true,
    historySize: 0,
  });
  const cancelled = new Promise<never>((_resolve, reject) => {
    terminal.once("close", () => reject(new Error("Cancelled")));
  });

  function ask(question: string) {
    return Promise.race([terminal.question(question), cancelled]);
  }

  async function askHidden(question: string) {
    process.stdout.write(question);
    muted = true;
    try {
      return await ask("");
    } finally {
      muted = false;
      process.stdout.write("\n");
    }
  }

  try {
    const username = await ask("Username: ");
    const name = await ask("Name: ");
    const password = await askHidden("Password (hidden): ");
    if ((await askHidden("Repeat the password: ")) !== password) {
      throw new Error("The passwords do not match");
    }
    return { username, name, password };
  } finally {
    terminal.close();
  }
}

async function run() {
  const { databasePath } = loadConfig(process.env);
  const details = await promptForDetails();

  const db = openDatabase(databasePath);
  try {
    const { username } = await createAdministrator(db, details);
    console.log(`Administrator "${username}" created`);
  } finally {
    db.$client.close();
  }
}

try {
  await run();
} catch (error) {
  console.error(
    `Failed to create the administrator: ${error instanceof Error ? error.message : error}`,
  );
  process.exitCode = 1;
}
