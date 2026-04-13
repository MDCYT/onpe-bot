import type { PresidentialSnapshot } from "./types.js";
import {
  formatDateTime,
  formatNumber,
  formatNumberOrFallback,
  formatPercent,
  pickTopCandidateName,
  truncate,
} from "./utils.js";

function buildRankingLines(snapshot: PresidentialSnapshot, limit: number): string[] {
  return snapshot.candidates.slice(0, limit).map((candidate, index) => {
    const name = pickTopCandidateName(candidate.nombreCandidato);
    const pct = formatPercent(candidate.porcentajeVotosValidos ?? 0, 3);
    return `${index + 1}. ${name} ${pct}%`;
  });
}

function fitTweetLines(lines: string[], maxLength = 280): string {
  const text = lines.join("\n");
  if (text.length <= maxLength) {
    return text;
  }

  return text.slice(0, maxLength);
}

export function buildTweetText(
  snapshot: PresidentialSnapshot,
  timeZone: string,
): string {
  const scopeLabel = truncate(snapshot.scope.label, 70);
  const header = `ONPE Presidencial 2026 | ${scopeLabel}`;
  const actas = `Actas contabilizadas: ${formatPercent(snapshot.summary.actasContabilizadas, 3)}% (${formatNumber(snapshot.summary.contabilizadas)}/${formatNumber(snapshot.summary.totalActas)})`;
  const updated = `Actualizado: ${formatDateTime(snapshot.summary.fechaActualizacion, timeZone, "es-PE", false)}`;
  const hashtags = "#FlashElectoral #VotoPerú";

  for (let limit = 3; limit >= 1; limit -= 1) {
    const text = [header, actas, ...buildRankingLines(snapshot, limit), updated, hashtags].join("\n");
    if (text.length <= 280) {
      return text;
    }
  }

  const compact = [header, actas, buildRankingLines(snapshot, 1)[0], hashtags].join("\n");
  return compact.slice(0, 280);
}

export function buildReplyText(snapshot: PresidentialSnapshot): string {
  const lines = [
    `Actas contabilizadas: ${formatNumber(snapshot.summary.contabilizadas)} / ${formatNumber(snapshot.summary.totalActas)} (${formatPercent(snapshot.summary.actasContabilizadas, 3)}%)`,
    `Pendientes: ${formatNumber(snapshot.summary.pendientesJee)} (${formatPercent(snapshot.summary.actasPendientesJee, 3)}%)`,
    `Para envío al JEE: ${formatNumber(snapshot.summary.enviadasJee)} (${formatPercent(snapshot.summary.actasEnviadasJee, 3)}%)`,
    `Mesas instaladas: ${formatNumberOrFallback(snapshot.mesa.mesasInstaladas)}`,
    `Mesas no instaladas: ${formatNumberOrFallback(snapshot.mesa.mesasNoInstaladas)}`,
    `Mesas pendientes: ${formatNumberOrFallback(snapshot.mesa.mesasPendientes)}`,
  ];

  const text = lines.join("\n");
  return text.length <= 280 ? text : text.slice(0, 280);
}

export function buildMentionTweetText(
  snapshot: PresidentialSnapshot,
  timeZone: string,
  note?: string,
): string {
  const scopeLabel = truncate(snapshot.scope.label, 68);
  const header = `ONPE 2026 | ${scopeLabel}`;
  const actas = `Actas: ${formatPercent(snapshot.summary.actasContabilizadas, 3)}% (${formatNumber(snapshot.summary.contabilizadas)}/${formatNumber(snapshot.summary.totalActas)})`;
  const updated = `Actualizado: ${formatDateTime(snapshot.summary.fechaActualizacion, timeZone, "es-PE", false)}`;

  for (let limit = 3; limit >= 1; limit -= 1) {
    const lines = [
      ...(note ? [truncate(note, 90)] : []),
      header,
      actas,
      ...buildRankingLines(snapshot, limit),
      updated,
    ];
    const text = fitTweetLines(lines);
    if (text.length <= 280) {
      return text;
    }
  }

  return fitTweetLines([
    ...(note ? [truncate(note, 90)] : []),
    header,
    actas,
    buildRankingLines(snapshot, 1)[0] ?? "Sin ranking disponible",
  ]);
}

export function buildHelpTweetText(
  botUserName: string,
  rawQuery?: string,
  suggestion?: string,
): string {
  const handle = botUserName.startsWith("@") ? botUserName : `@${botUserName}`;
  const firstLine = rawQuery?.trim()
    ? `No pude ubicar "${truncate(rawQuery.trim(), 40)}".`
    : "Te dejo una guia rapida para pedir resultados.";
  const suggestionLine = suggestion
    ? `Prueba con: ${truncate(suggestion, 70)}`
    : `Ejemplos: ${handle} Peru | ${handle} Lima | ${handle} Lima, Lima`;
  const helpLine = `Tambien sirve: ${handle} ayuda o ${handle} opciones`;

  return fitTweetLines([firstLine, suggestionLine, helpLine]);
}
