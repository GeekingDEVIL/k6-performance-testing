/** Test data generators. No external libraries: k6 bundles its own runtime and every import costs start-up time. */

const HEX = "0123456789abcdef";

export function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function pick<T>(items: readonly T[]): T {
  const item = items[randomInt(0, items.length - 1)];
  if (item === undefined) throw new Error("pick() from an empty list");
  return item;
}

export function uuid(): string {
  return crypto.randomUUID();
}

export function hex(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += HEX[randomInt(0, 15)];
  return out;
}

/** Money as a decimal string with two places, the way the API wants it. */
export function amount(min = 1, max = 50): string {
  return (randomInt(min * 100, max * 100) / 100).toFixed(2);
}

export function ethAddress(): string {
  return `0x${hex(40)}`;
}

/** A structurally valid IBAN (mod-97 checksum) so validation never rejects generated data. */
export function iban(country = "DE"): string {
  const bban = country === "DE" ? `37040044${digits(10)}` : `NWBK${digits(14)}`;
  const rearranged = `${bban}${country}00`;
  const numeric = rearranged.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let remainder = 0;
  for (const ch of numeric) remainder = (remainder * 10 + Number(ch)) % 97;
  const check = String(98 - remainder).padStart(2, "0");
  return `${country}${check}${bban}`;
}

function digits(n: number): string {
  let out = "";
  for (let i = 0; i < n; i++) out += String(randomInt(0, 9));
  return out;
}

export function bankDestination() {
  return {
    type: "bank",
    account_holder: "Perf Test Payee",
    iban: iban("DE"),
    bic: "COBADEFFXXX",
    bank_country: "DE",
  };
}

export function cryptoDestination() {
  return { type: "crypto", address: ethAddress(), network: "ethereum" };
}
