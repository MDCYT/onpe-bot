import dotenv from "dotenv";
import path from "node:path";

dotenv.config();

export type ScopeMode = "TODOS" | "PERU" | "EXTRANJERO";

export interface BotConfig {
  twitterApiKey?: string;
  dryRun: boolean;
  pollCron: string;
  topCandidates: number;
  mentionMaxAgeMinutes: number;
  timezone: string;
  stateFile: string;
  outputDir: string;
  scopeMode: ScopeMode;
  department?: string;
  province?: string;
  district?: string;
  continent?: string;
  country?: string;
  city?: string;
}

function readBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value == null || value === "") {
    return fallback;
  }

  return ["1", "true", "yes", "si", "sí"].includes(value.trim().toLowerCase());
}

function readOptional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function readPositiveInt(value: string | undefined, fallback: number): number {
  if (value == null || value.trim() === "") {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
}

function readScopeMode(value: string | undefined): ScopeMode {
  const normalized = value?.trim().toUpperCase();

  if (normalized === "PERU" || normalized === "EXTRANJERO") {
    return normalized;
  }

  return "TODOS";
}

export function loadConfig(): BotConfig {
  const outputDir = readOptional(process.env.OUTPUT_DIR) ?? "./out";

  return {
    twitterApiKey: readOptional(process.env.TWITTER_API_KEY),
    dryRun: readBoolean(process.env.DRY_RUN, true),
    pollCron: readOptional(process.env.POLL_CRON) ?? "* * * * *",
    topCandidates: Math.max(
      3,
      Number.parseInt(process.env.TOP_CANDIDATES ?? "5", 10) || 5,
    ),
    mentionMaxAgeMinutes: readPositiveInt(
      process.env.MENTION_MAX_AGE_MINUTES,
      180,
    ),
    timezone: readOptional(process.env.TIMEZONE) ?? "America/Lima",
    stateFile: path.resolve(
      readOptional(process.env.STATE_FILE) ?? "./data/state.json",
    ),
    outputDir: path.resolve(outputDir),
    scopeMode: readScopeMode(process.env.ONPE_SCOPE),
    department: readOptional(process.env.ONPE_DEPARTMENT),
    province: readOptional(process.env.ONPE_PROVINCE),
    district: readOptional(process.env.ONPE_DISTRICT),
    continent: readOptional(process.env.ONPE_CONTINENT),
    country: readOptional(process.env.ONPE_COUNTRY),
    city: readOptional(process.env.ONPE_CITY),
  };
}

