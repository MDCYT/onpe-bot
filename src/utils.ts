import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export function normalizeForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}+/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

export function compactSpaces(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function formatNumber(value: number, locale = "es-PE"): string {
  return new Intl.NumberFormat(locale).format(value);
}

export function formatNumberOrFallback(
  value: number,
  fallback = "N/D",
  locale = "es-PE",
): string {
  return Number.isFinite(value) ? formatNumber(value, locale) : fallback;
}

export function formatPercent(value: number, maxDecimals = 3): string {
  if (Number.isInteger(value)) {
    return value.toString();
  }

  const fixed = value.toFixed(maxDecimals);
  return fixed.replace(/\.?0+$/, "");
}

export function formatDateTime(
  value: number | string | Date,
  timeZone = "America/Lima",
  locale = "es-PE",
  includeSeconds = true,
): string {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...(includeSeconds ? { second: "2-digit" } : {}),
    hour12: true,
  })
    .format(date)
    .replace(/\u00a0/g, " ");
}

export function hashStable(value: unknown): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex");
}

export async function ensureDir(targetPath: string): Promise<void> {
  await fs.mkdir(targetPath, { recursive: true });
}

export async function writeJsonFile(
  targetPath: string,
  value: unknown,
): Promise<void> {
  await ensureDir(path.dirname(targetPath));
  await fs.writeFile(targetPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function pickTopCandidateName(fullName: string): string {
  const tokens = compactSpaces(fullName).split(" ");
  if (tokens.length === 0) {
    return "";
  }

  if (tokens.length === 1) {
    return tokens[0];
  }

  if (tokens.length >= 3) {
    const firstAndSurname = `${tokens[0]} ${tokens[tokens.length - 2]}`;
    if (firstAndSurname.length <= 20) {
      return firstAndSurname;
    }
  }

  const first = tokens[0];
  const last = tokens[tokens.length - 1];
  const compound = `${first} ${last}`;
  return compound.length <= 20 ? compound : last;
}

export function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function levenshtein(a: string, b: string): number {
  const left = normalizeForMatch(a);
  const right = normalizeForMatch(b);
  const rows = left.length + 1;
  const cols = right.length + 1;
  const matrix = Array.from({ length: rows }, () => Array<number>(cols).fill(0));

  for (let row = 0; row < rows; row += 1) {
    matrix[row][0] = row;
  }

  for (let col = 0; col < cols; col += 1) {
    matrix[0][col] = col;
  }

  for (let row = 1; row < rows; row += 1) {
    for (let col = 1; col < cols; col += 1) {
      const cost = left[row - 1] === right[col - 1] ? 0 : 1;
      matrix[row][col] = Math.min(
        matrix[row - 1][col] + 1,
        matrix[row][col - 1] + 1,
        matrix[row - 1][col - 1] + cost,
      );
    }
  }

  return matrix[rows - 1][cols - 1];
}

export function maxTweetId(...ids: Array<string | undefined>): string | undefined {
  const definedIds = ids.filter((value): value is string => Boolean(value));
  if (definedIds.length === 0) {
    return undefined;
  }

  return definedIds.reduce((maxId, currentId) =>
    BigInt(currentId) > BigInt(maxId) ? currentId : maxId,
  );
}
