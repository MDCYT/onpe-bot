import path from "node:path";

import type { BotConfig } from "./config.js";
import { buildHelpTweetText, buildMentionTweetText } from "./copy.js";
import { OnpeClient } from "./onpe.js";
import { renderHelpImage, renderSnapshotImage } from "./render.js";
import type {
  HelpCatalog,
  PersistedState,
  ResolvedScope,
  UbigeoOption,
} from "./types.js";
import type { TwitterPublisher } from "./twitter.js";
import {
  compactSpaces,
  levenshtein,
  maxTweetId,
  normalizeForMatch,
} from "./utils.js";

const HELP_KEYWORDS = [
  "AYUDA",
  "HELP",
  "OPCION",
  "OPCIONES",
  "COMO",
  "MENU",
];
const MAX_HANDLED_MENTIONS = 200;
const MAX_MENTIONS_PER_CYCLE = 20;

interface ParsedMentionQuery {
  rawQuery: string;
  query: string;
  tokens: string[];
  isHelp: boolean;
}

interface ForeignCountryEntry {
  continent: UbigeoOption;
  country: UbigeoOption;
}

interface OptionMatch<T> {
  item?: T;
  label?: string;
  exact: boolean;
  corrected: boolean;
  ambiguous: boolean;
  score: number;
  suggestions: string[];
}

type MentionResolution =
  | {
      kind: "scope";
      scope: ResolvedScope;
      note?: string;
    }
  | {
      kind: "help";
      rawQuery: string;
      suggestion?: string;
    };

function parseMentionQuery(fullText: string): ParsedMentionQuery {
  const withoutMentions = compactSpaces(
    fullText.replace(/@[A-Za-z0-9_]{1,15}/g, " ").replace(/\s+/g, " "),
  );
  const normalizedSeparators = withoutMentions
    .replace(/\s*,\s*/g, ", ")
    .replace(/^[,.;:!?\-\s]+/, "")
    .trim();
  const tokens = normalizedSeparators
    .split(",")
    .map((token) => compactSpaces(token))
    .filter(Boolean);
  const normalizedQuery = normalizeForMatch(normalizedSeparators);
  const isHelp =
    !normalizedSeparators ||
    HELP_KEYWORDS.some((keyword) => normalizedQuery === keyword) ||
    HELP_KEYWORDS.some((keyword) => normalizedQuery.includes(`${keyword} `)) ||
    HELP_KEYWORDS.some((keyword) => normalizedQuery.includes(` ${keyword}`));

  return {
    rawQuery: normalizedSeparators,
    query: normalizedSeparators,
    tokens,
    isHelp,
  };
}

function buildScope(params: {
  ambitoGeografico?: 1 | 2;
  level1?: UbigeoOption;
  level2?: UbigeoOption;
  level3?: UbigeoOption;
}): ResolvedScope {
  if (!params.ambitoGeografico) {
    return {
      kind: "eleccion",
      scopeKey: "eleccion:todos",
      breadcrumb: ["TODOS"],
      label: "TODOS",
    };
  }

  const breadcrumb = [params.ambitoGeografico === 1 ? "PERU" : "EXTRANJERO"];
  if (!params.level1) {
    return {
      kind: "ambito_geografico",
      scopeKey: `ambito:${params.ambitoGeografico}`,
      breadcrumb,
      label: breadcrumb.join(" / "),
      ambitoGeografico: params.ambitoGeografico,
    };
  }

  breadcrumb.push(params.level1.nombre);
  if (!params.level2) {
    return {
      kind: "ubigeo_nivel_01",
      scopeKey: `ambito:${params.ambitoGeografico}:${params.level1.ubigeo}`,
      breadcrumb,
      label: breadcrumb.join(" / "),
      ambitoGeografico: params.ambitoGeografico,
      level1: params.level1,
    };
  }

  breadcrumb.push(params.level2.nombre);
  if (!params.level3) {
    return {
      kind: "ubigeo_nivel_02",
      scopeKey: `ambito:${params.ambitoGeografico}:${params.level1.ubigeo}:${params.level2.ubigeo}`,
      breadcrumb,
      label: breadcrumb.join(" / "),
      ambitoGeografico: params.ambitoGeografico,
      level1: params.level1,
      level2: params.level2,
    };
  }

  breadcrumb.push(params.level3.nombre);
  return {
    kind: "ubigeo_nivel_03",
    scopeKey: `ambito:${params.ambitoGeografico}:${params.level1.ubigeo}:${params.level2.ubigeo}:${params.level3.ubigeo}`,
    breadcrumb,
    label: breadcrumb.join(" / "),
    ambitoGeografico: params.ambitoGeografico,
    level1: params.level1,
    level2: params.level2,
    level3: params.level3,
  };
}

function dedupeSuggestions(labels: string[]): string[] {
  return Array.from(
    new Set(labels.map((label) => compactSpaces(label)).filter(Boolean)),
  ).slice(0, 3);
}

function matchOption<T>(
  input: string,
  options: T[],
  getLabel: (option: T) => string,
): OptionMatch<T> {
  const normalizedInput = normalizeForMatch(input);
  if (!normalizedInput) {
    return {
      exact: false,
      corrected: false,
      ambiguous: false,
      score: 0,
      suggestions: [],
    };
  }

  const exactMatches = options.filter(
    (option) => normalizeForMatch(getLabel(option)) === normalizedInput,
  );

  if (exactMatches.length === 1) {
    return {
      item: exactMatches[0],
      label: getLabel(exactMatches[0]),
      exact: true,
      corrected: false,
      ambiguous: false,
      score: 1,
      suggestions: [getLabel(exactMatches[0])],
    };
  }

  if (exactMatches.length > 1) {
    return {
      exact: false,
      corrected: false,
      ambiguous: true,
      score: 1,
      suggestions: dedupeSuggestions(exactMatches.map((option) => getLabel(option))),
    };
  }

  const scored = options
    .map((option) => {
      const label = getLabel(option);
      const normalizedLabel = normalizeForMatch(label);
      const distance = levenshtein(normalizedInput, normalizedLabel);
      const prefix =
        normalizedLabel.startsWith(normalizedInput) ||
        normalizedInput.startsWith(normalizedLabel);
      const contains =
        normalizedInput.length >= 4 &&
        (normalizedLabel.includes(normalizedInput) ||
          normalizedInput.includes(normalizedLabel));
      const score = prefix
        ? 0.95
        : contains
          ? 0.9
          : 1 -
            distance /
              Math.max(normalizedInput.length, normalizedLabel.length, 1);

      return {
        option,
        label,
        prefix,
        contains,
        distance,
        score,
      };
    })
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }

      if (left.distance !== right.distance) {
        return left.distance - right.distance;
      }

      return left.label.localeCompare(right.label, "es");
    });

  const [best, second] = scored;
  if (!best) {
    return {
      exact: false,
      corrected: false,
      ambiguous: false,
      score: 0,
      suggestions: [],
    };
  }

  const acceptable =
    (normalizedInput.length >= 3 && best.prefix) ||
    (normalizedInput.length >= 4 &&
      (best.contains || best.distance <= 2 || best.score >= 0.72));
  const ambiguous =
    acceptable &&
    Boolean(
      second &&
        Math.abs(best.score - second.score) < 0.03 &&
        Math.abs(best.distance - second.distance) <= 1,
    );

  if (!acceptable || ambiguous) {
    return {
      exact: false,
      corrected: false,
      ambiguous,
      score: best.score,
      suggestions: dedupeSuggestions(scored.slice(0, 3).map((item) => item.label)),
    };
  }

  return {
    item: best.option,
    label: best.label,
    exact: false,
    corrected: normalizeForMatch(best.label) !== normalizedInput,
    ambiguous: false,
    score: best.score,
    suggestions: dedupeSuggestions(scored.slice(0, 3).map((item) => item.label)),
  };
}

function buildCorrectionNote(
  rawQuery: string,
  scope: ResolvedScope,
  corrected: boolean,
): string | undefined {
  if (!corrected) {
    return undefined;
  }

  return `Interprete "${rawQuery}" como ${scope.label}.`;
}

function combineSuggestion(parts: Array<string | undefined>): string | undefined {
  const suggestion = parts.filter(Boolean).join(", ");
  return suggestion ? suggestion : undefined;
}

function flattenCountries(catalog: HelpCatalog): ForeignCountryEntry[] {
  return catalog.foreignContinents.flatMap(({ continent, countries }) =>
    countries.map((country) => ({ continent, country })),
  );
}

async function resolvePeruPath(
  client: OnpeClient,
  electionId: number,
  rawQuery: string,
  tokens: string[],
  departmentMatch: OptionMatch<UbigeoOption>,
): Promise<MentionResolution> {
  const department = departmentMatch.item!;
  const provinces = await client.listLevel2(electionId, 1, department.ubigeo);
  const provinceMatch = matchOption(tokens[1], provinces, (option) => option.nombre);

  if (!provinceMatch.item) {
    return {
      kind: "help",
      rawQuery,
      suggestion: combineSuggestion([
        departmentMatch.label ?? department.nombre,
        provinceMatch.suggestions[0],
      ]),
    };
  }

  if (tokens.length === 2) {
    const scope = buildScope({
      ambitoGeografico: 1,
      level1: department,
      level2: provinceMatch.item,
    });
    return {
      kind: "scope",
      scope,
      note: buildCorrectionNote(
        rawQuery,
        scope,
        departmentMatch.corrected || provinceMatch.corrected,
      ),
    };
  }

  const districts = await client.listLevel3(electionId, 1, provinceMatch.item.ubigeo);
  const districtMatch = matchOption(tokens[2], districts, (option) => option.nombre);

  if (!districtMatch.item) {
    return {
      kind: "help",
      rawQuery,
      suggestion: combineSuggestion([
        departmentMatch.label ?? department.nombre,
        provinceMatch.label ?? provinceMatch.item.nombre,
        districtMatch.suggestions[0],
      ]),
    };
  }

  const scope = buildScope({
    ambitoGeografico: 1,
    level1: department,
    level2: provinceMatch.item,
    level3: districtMatch.item,
  });
  return {
    kind: "scope",
    scope,
    note: buildCorrectionNote(
      rawQuery,
      scope,
      departmentMatch.corrected ||
        provinceMatch.corrected ||
        districtMatch.corrected,
    ),
  };
}

async function resolveForeignPath(
  client: OnpeClient,
  electionId: number,
  rawQuery: string,
  tokens: string[],
  continentMatch: OptionMatch<UbigeoOption>,
): Promise<MentionResolution> {
  const continent = continentMatch.item!;
  const countries = await client.listLevel2(electionId, 2, continent.ubigeo);
  const countryMatch = matchOption(tokens[1], countries, (option) => option.nombre);

  if (!countryMatch.item) {
    return {
      kind: "help",
      rawQuery,
      suggestion: combineSuggestion([
        continentMatch.label ?? continent.nombre,
        countryMatch.suggestions[0],
      ]),
    };
  }

  if (tokens.length === 2) {
    const scope = buildScope({
      ambitoGeografico: 2,
      level1: continent,
      level2: countryMatch.item,
    });
    return {
      kind: "scope",
      scope,
      note: buildCorrectionNote(
        rawQuery,
        scope,
        continentMatch.corrected || countryMatch.corrected,
      ),
    };
  }

  const cities = await client.listLevel3(electionId, 2, countryMatch.item.ubigeo);
  const cityMatch = matchOption(tokens[2], cities, (option) => option.nombre);

  if (!cityMatch.item) {
    return {
      kind: "help",
      rawQuery,
      suggestion: combineSuggestion([
        continentMatch.label ?? continent.nombre,
        countryMatch.label ?? countryMatch.item.nombre,
        cityMatch.suggestions[0],
      ]),
    };
  }

  const scope = buildScope({
    ambitoGeografico: 2,
    level1: continent,
    level2: countryMatch.item,
    level3: cityMatch.item,
  });
  return {
    kind: "scope",
    scope,
    note: buildCorrectionNote(
      rawQuery,
      scope,
      continentMatch.corrected || countryMatch.corrected || cityMatch.corrected,
    ),
  };
}

async function resolveCountryCityPath(
  client: OnpeClient,
  electionId: number,
  rawQuery: string,
  tokens: string[],
  countryMatch: OptionMatch<ForeignCountryEntry>,
): Promise<MentionResolution> {
  const countryEntry = countryMatch.item!;
  const cities = await client.listLevel3(electionId, 2, countryEntry.country.ubigeo);
  const cityMatch = matchOption(tokens[1], cities, (option) => option.nombre);

  if (!cityMatch.item) {
    return {
      kind: "help",
      rawQuery,
      suggestion: combineSuggestion([
        countryMatch.label ?? countryEntry.country.nombre,
        cityMatch.suggestions[0],
      ]),
    };
  }

  const scope = buildScope({
    ambitoGeografico: 2,
    level1: countryEntry.continent,
    level2: countryEntry.country,
    level3: cityMatch.item,
  });
  return {
    kind: "scope",
    scope,
    note: buildCorrectionNote(
      rawQuery,
      scope,
      countryMatch.corrected || cityMatch.corrected,
    ),
  };
}

export async function buildHelpCatalog(
  client: OnpeClient,
  electionId: number,
): Promise<HelpCatalog> {
  const [peruDepartments, foreignContinents] = await Promise.all([
    client.listLevel1(electionId, 1),
    client.listLevel1(electionId, 2),
  ]);

  return {
    peruDepartments,
    foreignContinents: await Promise.all(
      foreignContinents.map(async (continent) => ({
        continent,
        countries: await client.listLevel2(electionId, 2, continent.ubigeo),
      })),
    ),
  };
}

export async function resolveMentionQuery(
  client: OnpeClient,
  electionId: number,
  catalog: HelpCatalog,
  rawQuery: string,
): Promise<MentionResolution> {
  const parsed = parseMentionQuery(rawQuery);
  if (parsed.isHelp || parsed.tokens.length === 0 || parsed.tokens.length > 3) {
    return {
      kind: "help",
      rawQuery: parsed.rawQuery,
    };
  }

  const { tokens } = parsed;
  const firstToken = normalizeForMatch(tokens[0]);
  if (firstToken === "TODOS" || firstToken === "GENERAL") {
    return {
      kind: "scope",
      scope: buildScope({}),
    };
  }

  if (firstToken === "PERU") {
    return {
      kind: "scope",
      scope: buildScope({ ambitoGeografico: 1 }),
    };
  }

  if (
    firstToken === "EXTRANJERO" ||
    firstToken === "EXTERIOR" ||
    firstToken === "MUNDO"
  ) {
    return {
      kind: "scope",
      scope: buildScope({ ambitoGeografico: 2 }),
    };
  }

  const continents = catalog.foreignContinents.map((entry) => entry.continent);
  const countries = flattenCountries(catalog);

  if (tokens.length === 1) {
    const departmentMatch = matchOption(
      tokens[0],
      catalog.peruDepartments,
      (option) => option.nombre,
    );
    const continentMatch = matchOption(tokens[0], continents, (option) => option.nombre);
    const countryMatch = matchOption(
      tokens[0],
      countries,
      (entry) => entry.country.nombre,
    );

    const candidates = [
      departmentMatch.item
        ? {
            priority: 3,
            match: departmentMatch,
            scope: buildScope({
              ambitoGeografico: 1,
              level1: departmentMatch.item,
            }),
          }
        : undefined,
      continentMatch.item
        ? {
            priority: 2,
            match: continentMatch,
            scope: buildScope({
              ambitoGeografico: 2,
              level1: continentMatch.item,
            }),
          }
        : undefined,
      countryMatch.item
        ? {
            priority: 1,
            match: countryMatch,
            scope: buildScope({
              ambitoGeografico: 2,
              level1: countryMatch.item.continent,
              level2: countryMatch.item.country,
            }),
          }
        : undefined,
    ]
      .filter(Boolean)
      .sort((left, right) => {
        if (Number(right!.match.exact) !== Number(left!.match.exact)) {
          return Number(right!.match.exact) - Number(left!.match.exact);
        }

        if (right!.match.score !== left!.match.score) {
          return right!.match.score - left!.match.score;
        }

        return right!.priority - left!.priority;
      });

    if (candidates.length > 0) {
      const winner = candidates[0]!;
      return {
        kind: "scope",
        scope: winner.scope,
        note: buildCorrectionNote(rawQuery, winner.scope, winner.match.corrected),
      };
    }

    return {
      kind: "help",
      rawQuery,
      suggestion:
        departmentMatch.suggestions[0] ??
        continentMatch.suggestions[0] ??
        countryMatch.suggestions[0],
    };
  }

  const peruDepartmentMatch = matchOption(
    tokens[0],
    catalog.peruDepartments,
    (option) => option.nombre,
  );
  const foreignContinentMatch = matchOption(
    tokens[0],
    continents,
    (option) => option.nombre,
  );
  const globalCountryMatch = matchOption(
    tokens[0],
    countries,
    (entry) => entry.country.nombre,
  );

  if (peruDepartmentMatch.item && peruDepartmentMatch.exact) {
    return resolvePeruPath(client, electionId, rawQuery, tokens, peruDepartmentMatch);
  }

  if (foreignContinentMatch.item && foreignContinentMatch.exact) {
    return resolveForeignPath(
      client,
      electionId,
      rawQuery,
      tokens,
      foreignContinentMatch,
    );
  }

  if (tokens.length === 2 && globalCountryMatch.item && globalCountryMatch.exact) {
    return resolveCountryCityPath(
      client,
      electionId,
      rawQuery,
      tokens,
      globalCountryMatch,
    );
  }

  if (peruDepartmentMatch.item) {
    return resolvePeruPath(client, electionId, rawQuery, tokens, peruDepartmentMatch);
  }

  if (foreignContinentMatch.item) {
    return resolveForeignPath(
      client,
      electionId,
      rawQuery,
      tokens,
      foreignContinentMatch,
    );
  }

  if (tokens.length === 2 && globalCountryMatch.item) {
    return resolveCountryCityPath(
      client,
      electionId,
      rawQuery,
      tokens,
      globalCountryMatch,
    );
  }

  return {
    kind: "help",
    rawQuery,
    suggestion:
      peruDepartmentMatch.suggestions[0] ??
      foreignContinentMatch.suggestions[0] ??
      globalCountryMatch.suggestions[0],
  };
}

function sortMentionsAscending<T extends { id: string }>(items: T[]): T[] {
  return [...items].sort((left, right) => {
    if (left.id === right.id) {
      return 0;
    }

    return BigInt(left.id) > BigInt(right.id) ? 1 : -1;
  });
}

function sortTweetIdsAscending(ids: string[]): string[] {
  return [...ids].sort((left, right) => {
    if (left === right) {
      return 0;
    }

    return BigInt(left) > BigInt(right) ? 1 : -1;
  });
}

function isMentionTooOld(
  createdAt: string,
  maxAgeMinutes: number,
  nowMs: number,
): boolean {
  const createdAtMs = Date.parse(createdAt);
  if (Number.isNaN(createdAtMs)) {
    return false;
  }

  return nowMs - createdAtMs > maxAgeMinutes * 60_000;
}

export async function processMentions(params: {
  config: BotConfig;
  client: OnpeClient;
  publisher: TwitterPublisher;
  state: PersistedState;
  enableNotificationStream?: boolean;
}): Promise<PersistedState> {
  const { config, client, publisher } = params;
  const authenticatedUser = await publisher.getAuthenticatedUser();
  const nextState: PersistedState = {
    ...params.state,
    botUserName: authenticatedUser.userName,
    lastMentionCheckAt: new Date().toISOString(),
  };

  if (params.enableNotificationStream === false) {
    return nextState;
  }

  publisher.startMentionStream(authenticatedUser.userName);
  const queuedMentions = publisher.drainMentionQueue(MAX_MENTIONS_PER_CYCLE);
  const backfillMentions = nextState.mentionBackfillDone
    ? []
    : await publisher.searchMentions(
        authenticatedUser.userName,
        nextState.mentionSinceId,
        MAX_MENTIONS_PER_CYCLE,
      );

  nextState.mentionBackfillDone = true;
  const mentions = sortMentionsAscending(
    Array.from(
      new Map(
        [...backfillMentions, ...queuedMentions].map((mention) => [
          mention.id,
          mention,
        ]),
      ).values(),
    ),
  );

  nextState.mentionSinceId = maxTweetId(
    nextState.mentionSinceId,
    ...mentions.map((mention) => mention.id),
  );

  if (mentions.length === 0) {
    return nextState;
  }

  const handledMentionIds = new Set(nextState.handledMentionIds ?? []);
  const nowMs = Date.now();
  const staleMentions = mentions.filter((mention) =>
    isMentionTooOld(mention.createdAt, config.mentionMaxAgeMinutes, nowMs),
  );
  for (const mention of staleMentions) {
    handledMentionIds.add(mention.id);
  }

  if (staleMentions.length > 0) {
    console.log(
      `[bot] Ignoradas ${staleMentions.length} menciones viejas (>${config.mentionMaxAgeMinutes} min).`,
    );
  }

  const pendingMentions = sortMentionsAscending(
    mentions.filter(
      (mention) =>
        normalizeForMatch(mention.author.userName) !==
          normalizeForMatch(authenticatedUser.userName) &&
        !isMentionTooOld(mention.createdAt, config.mentionMaxAgeMinutes, nowMs) &&
        !handledMentionIds.has(mention.id),
    ),
  );

  if (pendingMentions.length === 0) {
    nextState.handledMentionIds = sortTweetIdsAscending(
      Array.from(handledMentionIds),
    ).slice(-MAX_HANDLED_MENTIONS);
    return nextState;
  }

  const context = await client.getPresidentialElection();
  const catalog = await buildHelpCatalog(client, context.election.idEleccion);
  const helpImagePath = path.join(config.outputDir, "mentions", "help.png");
  let helpImageReady = false;

  for (const mention of pendingMentions) {
    const parsed = parseMentionQuery(mention.fullText);
    const resolution = parsed.isHelp
      ? ({
          kind: "help",
          rawQuery: parsed.rawQuery,
        } satisfies MentionResolution)
      : await resolveMentionQuery(
          client,
          context.election.idEleccion,
          catalog,
          parsed.query,
        );

    let imagePath: string;
    let tweetText: string;

    if (resolution.kind === "scope") {
      const snapshot = await client.getSnapshotForScope(resolution.scope, context);
      imagePath = path.join(config.outputDir, "mentions", `${mention.id}.png`);
      await renderSnapshotImage(snapshot, {
        outputPath: imagePath,
        topCandidates: config.topCandidates,
        timeZone: config.timezone,
      });
      tweetText = buildMentionTweetText(
        snapshot,
        config.timezone,
        resolution.note,
      );
    } else {
      if (!helpImageReady) {
        await renderHelpImage(catalog, {
          outputPath: helpImagePath,
          botUserName: authenticatedUser.userName,
        });
        helpImageReady = true;
      }

      imagePath = helpImagePath;
      tweetText = buildHelpTweetText(
        authenticatedUser.userName,
        resolution.rawQuery,
        resolution.suggestion,
      );
    }

    if (config.dryRun) {
      console.log(`[bot] DRY_RUN mention ${mention.id} -> ${imagePath}`);
      console.log(tweetText);
    } else {
      await publisher.replyWithImage(mention.id, tweetText, imagePath);
      console.log(`[bot] Mention respondido: ${mention.id}`);
    }

    handledMentionIds.add(mention.id);
  }

  nextState.handledMentionIds = sortTweetIdsAscending(
    Array.from(handledMentionIds),
  ).slice(-MAX_HANDLED_MENTIONS);
  return nextState;
}
