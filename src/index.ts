import cron from "node-cron";
import fs from "node:fs/promises";
import path from "node:path";

import { buildReplyText, buildTweetText } from "./copy.js";
import { loadConfig } from "./config.js";
import { processMentions } from "./mentions.js";
import { OnpeClient } from "./onpe.js";
import { renderSnapshotImage } from "./render.js";
import { loadState, saveState } from "./state.js";
import type {
  PersistedCandidateSnapshot,
  PersistedPublishedSnapshot,
  PersistedState,
} from "./types.js";
import { ensureDir, hashStable, writeJsonFile } from "./utils.js";
import { TwitterPublisher } from "./twitter.js";

async function writeTextFile(targetPath: string, value: string): Promise<void> {
  await ensureDir(path.dirname(targetPath));
  await fs.writeFile(targetPath, `${value}\n`, "utf8");
}

interface RuntimeContext {
  config: ReturnType<typeof loadConfig>;
  client: OnpeClient;
  publisher?: TwitterPublisher;
  once: boolean;
}

function buildPublishedSnapshot(snapshot: Awaited<ReturnType<OnpeClient["getSnapshot"]>>): PersistedPublishedSnapshot {
  const candidates: PersistedCandidateSnapshot[] = snapshot.candidates.map(
    (candidate, index) => ({
      dniCandidato: candidate.dniCandidato,
      totalVotosValidos: candidate.totalVotosValidos,
      rank: index + 1,
    }),
  );

  return {
    scopeKey: snapshot.scope.scopeKey,
    candidates,
  };
}

async function runCycle(runtime: RuntimeContext): Promise<void> {
  const { config, client, publisher } = runtime;

  const previousState = (await loadState(config.stateFile)) ?? {};
  let nextState: PersistedState = {
    ...previousState,
  };

  const snapshot = await client.getSnapshot(config);
  const imagePath = path.join(config.outputDir, "latest.png");
  const tweetText = buildTweetText(snapshot, config.timezone);
  const replyText = buildReplyText(snapshot);
  const publishFingerprint = hashStable({
    scopeKey: snapshot.scope.scopeKey,
    tweetText,
    replyText,
  });
  const hasChanged = previousState.lastPublishFingerprint !== publishFingerprint;

  await renderSnapshotImage(snapshot, {
    outputPath: imagePath,
    topCandidates: config.topCandidates,
    timeZone: config.timezone,
    previousPublishedSnapshot: previousState.lastPublishedSnapshot,
  });

  await writeJsonFile(path.join(config.outputDir, "latest-snapshot.json"), snapshot);
  await writeTextFile(path.join(config.outputDir, "latest-tweet.txt"), tweetText);
  await writeTextFile(path.join(config.outputDir, "latest-reply.txt"), replyText);

  if (!hasChanged) {
    console.log(
      `[bot] Sin cambios para ${snapshot.scope.label}. No se publica nada.`,
    );
  } else {
    nextState = {
      ...nextState,
      digest: snapshot.digest,
      scopeKey: snapshot.scope.scopeKey,
      lastPublishFingerprint: publishFingerprint,
      lastPublishedSnapshot: buildPublishedSnapshot(snapshot),
      lastPublishedAt: new Date().toISOString(),
    };

    if (config.dryRun) {
      console.log("[bot] Cambio detectado, pero DRY_RUN=true.");
      console.log(`[bot] Imagen generada en: ${imagePath}`);
      console.log("[bot] Tweet:");
      console.log(tweetText);
      console.log("[bot] Reply:");
      console.log(replyText);
    } else {
      const result = await publisher!.publish(tweetText, replyText, imagePath);
      nextState = {
        ...nextState,
        lastTweetId: result.tweetId,
      };

      await writeJsonFile(path.join(config.outputDir, "last-publish.json"), result);
      console.log(
        `[bot] Publicado correctamente. Tweet principal: ${result.tweetId}`,
      );
    }
  }

  if (publisher) {
    try {
      nextState = await processMentions({
        config,
        client,
        publisher,
        state: nextState,
        enableNotificationStream: !runtime.once,
      });
    } catch (error) {
      console.error("[bot] Error procesando menciones:", error);
    }
  } else {
    console.log("[bot] Sin TWITTER_API_KEY, se omiten respuestas a menciones.");
  }

  await saveState(config.stateFile, nextState);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new OnpeClient();
  const publisher = config.twitterApiKey
    ? new TwitterPublisher(config.twitterApiKey)
    : undefined;
  const once = process.argv.includes("--once");

  if (!config.dryRun && !publisher) {
    throw new Error(
      "Falta TWITTER_API_KEY. Usa DRY_RUN=true mientras haces pruebas.",
    );
  }

  const runtime: RuntimeContext = {
    config,
    client,
    publisher,
    once,
  };

  if (once) {
    await runCycle(runtime);
    return;
  }

  console.log(
    `[bot] Iniciando monitoreo ONPE con cron "${config.pollCron}" (${config.timezone}).`,
  );

  let running = false;
  const safeRun = async (): Promise<void> => {
    if (running) {
      console.log("[bot] Se omitio una ejecucion porque la anterior sigue en curso.");
      return;
    }

    running = true;
    try {
      await runCycle(runtime);
    } catch (error) {
      console.error("[bot] Error en la ejecucion:", error);
    } finally {
      running = false;
    }
  };

  await safeRun();
  cron.schedule(
    config.pollCron,
    () => {
      void safeRun();
    },
    { timezone: config.timezone },
  );
}

await main();
