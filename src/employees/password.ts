import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// An OWASP-recommended scrypt setting that needs 16 MB of memory per hash.
const cost = { N: 2 ** 14, r: 8, p: 5 };
const keyLength = 32;

function deriveKey(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, keyLength, cost, (error, key) => {
      if (error) {
        reject(error);
      } else {
        resolve(key);
      }
    });
  });
}

/** Returns the salt and the derived key as `<salt>:<key>` in hex. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

/** Without a hash, takes as long as with one and returns `false`. */
export async function verifyPassword(
  password: string,
  passwordHash: string | undefined,
) {
  const [salt = "", key = ""] = passwordHash?.split(":") ?? [];
  const actualKey = await deriveKey(password, Buffer.from(salt, "hex"));
  const expectedKey = Buffer.from(key, "hex");
  return (
    actualKey.length === expectedKey.length &&
    timingSafeEqual(actualKey, expectedKey)
  );
}
