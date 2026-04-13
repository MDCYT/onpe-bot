import fs from "node:fs/promises";
import path from "node:path";

import type { PersistedState } from "./types.js";
import { ensureDir } from "./utils.js";

export async function loadState(
  stateFile: string,
): Promise<PersistedState | undefined> {
  try {
    const raw = await fs.readFile(stateFile, "utf8");
    return JSON.parse(raw) as PersistedState;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return undefined;
    }

    throw error;
  }
}

export async function saveState(
  stateFile: string,
  state: PersistedState,
): Promise<void> {
  await ensureDir(path.dirname(stateFile));
  await fs.writeFile(stateFile, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

