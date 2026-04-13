import axios from "axios";
import path from "node:path";
import sharp from "sharp";

import { getCandidatePhotoUrl, getPartyLogoUrl } from "./onpe.js";
import type {
  HelpCatalog,
  PersistedPublishedSnapshot,
  PresidentialSnapshot,
} from "./types.js";
import {
  compactSpaces,
  ensureDir,
  escapeXml,
  formatDateTime,
  formatNumber,
  formatNumberOrFallback,
  formatPercent,
  pickTopCandidateName,
  truncate,
} from "./utils.js";

const assetCache = new Map<string, Promise<string | undefined>>();
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36";

interface RenderOptions {
  outputPath: string;
  topCandidates: number;
  timeZone: string;
  previousPublishedSnapshot?: PersistedPublishedSnapshot;
}

interface HelpRenderOptions {
  outputPath: string;
  botUserName: string;
}

const palette = ["#0A5FB4", "#176CC6", "#3C90E6", "#67ADEE", "#90C7F5", "#B3D9F8"];
const aggregatePalette = {
  others: "#7E97B1",
  invalid: "#C26C6C",
};

interface ChartBar {
  key: string;
  label: string;
  votes: number;
  percentage: number;
  color: string;
  rankLabel?: string;
  voteDelta?: number;
  rankDelta?: number;
  photoDataUri?: string;
  logoDataUri?: string;
  avatarText?: string;
  badgeText?: string;
}

async function fetchDataUri(url: string): Promise<string | undefined> {
  if (!assetCache.has(url)) {
    assetCache.set(
      url,
      (async () => {
        try {
          const response = await axios.get<ArrayBuffer>(url, {
            responseType: "arraybuffer",
            timeout: 30_000,
            headers: {
              "User-Agent": USER_AGENT,
              Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
              Referer: "https://resultadoelectoral.onpe.gob.pe/main/presidenciales",
            },
          });

          const mimeType =
            response.headers["content-type"]?.split(";")[0] ?? "image/jpeg";
          const content = Buffer.from(response.data).toString("base64");
          return `data:${mimeType};base64,${content}`;
        } catch {
          return undefined;
        }
      })(),
    );
  }

  return assetCache.get(url)!;
}

function buildLabelLines(label: string): string[] {
  if (label.includes("/")) {
    return label.split("/").map((item) => item.trim()).filter(Boolean).slice(0, 2);
  }

  return [label];
}

function buildDeltaLabel(delta: number): { label: string; fill: string } | undefined {
  if (!Number.isFinite(delta) || delta === 0) {
    return undefined;
  }

  if (delta > 0) {
    return {
      label: `▲ ${formatNumber(delta)}`,
      fill: "#1E8F4E",
    };
  }

  return {
    label: `▼ ${formatNumber(Math.abs(delta))}`,
    fill: "#B33A3A",
  };
}

function buildBarVisual(
  bar: ChartBar,
  index: number,
  chartX: number,
  chartBottomY: number,
  barWidth: number,
  gap: number,
  maxVotes: number,
): { svg: string; defs: string } {
  const x = chartX + index * (barWidth + gap);
  const barMaxHeight = 250;
  const computedHeight =
    maxVotes <= 0
      ? 24
      : Math.max(24, (bar.votes / maxVotes) * barMaxHeight);
  const barY = chartBottomY - computedHeight;
  const avatarRadius = 42;
  const avatarCenterX = x + barWidth / 2;
  const avatarCenterY = barY - 18;
  const logoSize = 82;
  const logoX = x + (barWidth - logoSize) / 2;
  const logoY = chartBottomY + 28;
  const percentLabel = `${formatPercent(bar.percentage, 3)}%`;
  const voteLabel = formatNumber(bar.votes);
  const shortName = truncate(bar.label, 20);
  const clipId = `avatar-clip-${bar.key}-${index}`;
  const badgeText = truncate(bar.badgeText ?? shortName, 8);
  const labelLines = buildLabelLines(shortName);
  const labelLineY = logoY + logoSize + 26;
  const rankLabelY = barY - 96;
  const voteDelta = buildDeltaLabel(bar.voteDelta ?? 0);
  const rankDelta = buildDeltaLabel(bar.rankDelta ?? 0);
  const voteLabelX = voteDelta ? avatarCenterX - 16 : avatarCenterX;
  const voteDeltaX = avatarCenterX + 28;
  const rankLabelX = rankDelta ? avatarCenterX - 14 : avatarCenterX;
  const rankDeltaX = avatarCenterX + 22;

  const defs = bar.photoDataUri
    ? `
      <clipPath id="${clipId}">
        <circle cx="${avatarCenterX}" cy="${avatarCenterY}" r="${avatarRadius}" />
      </clipPath>
    `
    : "";

  const avatarSvg = bar.photoDataUri
    ? `
      <circle cx="${avatarCenterX}" cy="${avatarCenterY}" r="${avatarRadius + 5}" fill="#ffffff" opacity="0.96" />
      <image
        x="${avatarCenterX - avatarRadius}"
        y="${avatarCenterY - avatarRadius}"
        width="${avatarRadius * 2}"
        height="${avatarRadius * 2}"
        href="${bar.photoDataUri}"
        preserveAspectRatio="xMidYMid slice"
        clip-path="url(#${clipId})"
      />
    `
    : `
      <circle cx="${avatarCenterX}" cy="${avatarCenterY}" r="${avatarRadius}" fill="#ffffff" />
      <text x="${avatarCenterX}" y="${avatarCenterY + 10}" text-anchor="middle" font-size="28" font-weight="700" fill="#0A5FB4">
        ${escapeXml(bar.avatarText ?? shortName.slice(0, 1) ?? "?")}
      </text>
    `;

  const logoSvg = bar.logoDataUri
    ? `
      <rect x="${logoX}" y="${logoY}" width="${logoSize}" height="${logoSize}" rx="18" fill="#ffffff" />
      <image
        x="${logoX + 8}"
        y="${logoY + 8}"
        width="${logoSize - 16}"
        height="${logoSize - 16}"
        href="${bar.logoDataUri}"
        preserveAspectRatio="xMidYMid meet"
      />
    `
    : `
      <rect x="${logoX}" y="${logoY}" width="${logoSize}" height="${logoSize}" rx="18" fill="#ffffff" />
      <text x="${logoX + logoSize / 2}" y="${logoY + 49}" text-anchor="middle" font-size="${badgeText.length > 3 ? 18 : 24}" font-weight="700" fill="#0A5FB4">
        ${escapeXml(badgeText)}
      </text>
    `;

  return {
    defs,
    svg: `
      <g>
        <rect x="${x}" y="${barY}" width="${barWidth}" height="${computedHeight}" rx="28" fill="${bar.color}" />
        ${
          bar.rankLabel
            ? `
        <text x="${rankLabelX}" y="${rankLabelY}" text-anchor="middle" font-size="24" font-weight="800" fill="#0D4377">
          ${escapeXml(bar.rankLabel)}
        </text>
        `
            : ""
        }
        ${
          rankDelta
            ? `
        <text x="${rankDeltaX}" y="${rankLabelY}" text-anchor="start" font-size="16" font-weight="800" fill="${rankDelta.fill}">
          ${escapeXml(rankDelta.label)}
        </text>
        `
            : ""
        }
        <text x="${avatarCenterX}" y="${barY + computedHeight - 22}" text-anchor="middle" font-size="26" font-weight="700" fill="#ffffff">
          ${escapeXml(percentLabel)}
        </text>
        ${avatarSvg}
        <text x="${voteLabelX}" y="${barY - 62}" text-anchor="middle" font-size="22" font-weight="700" fill="#123A63">
          ${escapeXml(voteLabel)}
        </text>
        ${
          voteDelta
            ? `
        <text x="${voteDeltaX}" y="${barY - 62}" text-anchor="start" font-size="16" font-weight="800" fill="${voteDelta.fill}">
          ${escapeXml(voteDelta.label)}
        </text>
        `
            : ""
        }
        ${logoSvg}
        ${labelLines
          .map(
            (line, lineIndex) => `
        <text x="${avatarCenterX}" y="${labelLineY + lineIndex * 22}" text-anchor="middle" font-size="20" font-weight="700" fill="#173D66">
          ${escapeXml(line)}
        </text>`,
          )
          .join("\n")}
      </g>
    `,
  };
}

export async function renderSnapshotImage(
  snapshot: PresidentialSnapshot,
  options: RenderOptions,
): Promise<string> {
  const previousCandidates = new Map(
    options.previousPublishedSnapshot?.candidates.map((candidate) => [
      candidate.dniCandidato,
      candidate,
    ]) ?? [],
  );
  const candidates = snapshot.candidates.slice(0, options.topCandidates);
  const topCandidateIds = new Set(candidates.map((candidate) => candidate.dniCandidato));
  const nonCandidateRows = snapshot.participants.filter(
    (row) => !row.nombreCandidato?.trim(),
  );
  const invalidRows = nonCandidateRows;
  const otherCandidateRows = snapshot.candidates.filter(
    (candidate) => !topCandidateIds.has(candidate.dniCandidato),
  );

  const othersVotes = otherCandidateRows.reduce(
    (sum, candidate) => sum + candidate.totalVotosValidos,
    0,
  );
  const othersPercentage = otherCandidateRows.reduce(
    (sum, candidate) => sum + (candidate.porcentajeVotosValidos ?? 0),
    0,
  );
  const invalidVotes = invalidRows.reduce((sum, row) => sum + row.totalVotosValidos, 0);
  const invalidPercentage = invalidRows.reduce(
    (sum, row) => sum + (row.porcentajeVotosEmitidos ?? 0),
    0,
  );

  const photoUris = await Promise.all(
    candidates.map((candidate) =>
      fetchDataUri(getCandidatePhotoUrl(candidate.dniCandidato)),
    ),
  );
  const logoUris = await Promise.all(
    candidates.map((candidate) =>
      fetchDataUri(getPartyLogoUrl(candidate.codigoAgrupacionPolitica)),
    ),
  );

  const chartBars: ChartBar[] = [
    ...candidates.map((candidate, index) => ({
      key: `candidate-${candidate.dniCandidato}`,
      label: truncate(pickTopCandidateName(candidate.nombreCandidato), 20),
      votes: candidate.totalVotosValidos,
      percentage: candidate.porcentajeVotosValidos ?? 0,
      color: palette[index % palette.length],
      rankLabel: `#${index + 1}`,
      voteDelta:
        candidate.totalVotosValidos -
        (previousCandidates.get(candidate.dniCandidato)?.totalVotosValidos ?? candidate.totalVotosValidos),
      rankDelta:
        (previousCandidates.get(candidate.dniCandidato)?.rank ?? index + 1) -
        (index + 1),
      photoDataUri: photoUris[index],
      logoDataUri: logoUris[index],
    })),
    {
      key: "others",
      label: "OTROS",
      votes: othersVotes,
      percentage: othersPercentage,
      color: aggregatePalette.others,
      avatarText: "O",
      badgeText: "OTR",
    },
    {
      key: "invalid",
      label: "NULOS/VICIADOS",
      votes: invalidVotes,
      percentage: invalidPercentage,
      color: aggregatePalette.invalid,
      avatarText: "N",
      badgeText: "N/V",
    },
  ];

  const width = 1600;
  const height = 1000;
  const chartX = 80;
  const chartBottomY = 790;
  const chartWidth = width - chartX * 2;
  const gap = 22;
  const count = Math.max(1, chartBars.length);
  const barWidth = Math.floor((chartWidth - gap * (count - 1)) / count);
  const maxVotes = Math.max(...chartBars.map((bar) => bar.votes), 1);
  const updatedLabel = formatDateTime(
    snapshot.summary.fechaActualizacion,
    options.timeZone,
    "es-PE",
    false,
  );
  const totalVotesSummary = `${formatNumber(snapshot.summary.totalVotosValidos)} / ${formatNumber(snapshot.summary.totalVotosEmitidos)}`;
  const totalVotesSummaryFontSize =
    totalVotesSummary.length >= 23
      ? 24
      : totalVotesSummary.length >= 20
        ? 28
        : 32;
  const scopeLabel = truncate(snapshot.scope.label, 70);

  const candidateVisuals = chartBars.map((bar, index) =>
    buildBarVisual(
      bar,
      index,
      chartX,
      chartBottomY,
      barWidth,
      gap,
      maxVotes,
    ),
  );

  const defs = candidateVisuals.map((visual) => visual.defs).join("\n");
  const barsSvg = candidateVisuals.map((visual) => visual.svg).join("\n");
  const emptyState =
    snapshot.candidates.length === 0
      ? `
        <text x="${width / 2}" y="620" text-anchor="middle" font-size="34" font-weight="700" fill="#173D66">
          No hay datos de candidaturas disponibles para este filtro.
        </text>
      `
      : "";

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#E9F3FF" />
          <stop offset="100%" stop-color="#F9FCFF" />
        </linearGradient>
        ${defs}
      </defs>

      <rect width="${width}" height="${height}" fill="url(#bg)" />
      <rect x="40" y="34" width="${width - 80}" height="${height - 68}" rx="36" fill="#ffffff" />

      <text x="80" y="110" font-size="48" font-weight="800" fill="#0D4377">
        ONPE Presidencial 2026
      </text>
      <text x="80" y="150" font-size="24" font-weight="600" fill="#517697">
        Monitoreo automático · ${escapeXml(scopeLabel)}
      </text>
      <text x="${width - 80}" y="110" text-anchor="end" font-size="22" font-weight="600" fill="#517697">
        Fuente: resultadoelectoral.onpe.gob.pe
      </text>
      <text x="${width - 80}" y="146" text-anchor="end" font-size="22" font-weight="600" fill="#0D4377">
        Actualizado: ${escapeXml(updatedLabel)}
      </text>

      <rect x="80" y="188" width="450" height="118" rx="28" fill="#0A5FB4" />
      <text x="112" y="230" font-size="24" font-weight="600" fill="#D7EBFF">Actas contabilizadas</text>
      <text x="112" y="278" font-size="48" font-weight="800" fill="#FFFFFF">
        ${escapeXml(formatPercent(snapshot.summary.actasContabilizadas, 3))}%
      </text>
      <text x="320" y="278" font-size="26" font-weight="600" fill="#D7EBFF">
        ${escapeXml(`${formatNumber(snapshot.summary.contabilizadas)} / ${formatNumber(snapshot.summary.totalActas)}`)}
      </text>

      <rect x="555" y="188" width="290" height="118" rx="28" fill="#F1F7FF" />
      <text x="585" y="230" font-size="24" font-weight="600" fill="#517697">Pendientes</text>
      <text x="585" y="278" font-size="40" font-weight="800" fill="#0D4377">
        ${escapeXml(formatNumber(snapshot.summary.pendientesJee))}
      </text>

      <rect x="870" y="188" width="290" height="118" rx="28" fill="#F1F7FF" />
      <text x="900" y="230" font-size="24" font-weight="600" fill="#517697">Mesas pendientes</text>
      <text x="900" y="278" font-size="40" font-weight="800" fill="#0D4377">
        ${escapeXml(formatNumberOrFallback(snapshot.mesa.mesasPendientes))}
      </text>

      <rect x="1185" y="188" width="335" height="118" rx="28" fill="#F1F7FF" />
      <text x="1215" y="230" font-size="24" font-weight="600" fill="#517697">Votos válidos / emitidos</text>
      <text x="1490" y="278" text-anchor="end" font-size="${totalVotesSummaryFontSize}" font-weight="800" fill="#0D4377">
        ${escapeXml(totalVotesSummary)}
      </text>

      <text x="80" y="370" font-size="34" font-weight="800" fill="#0D4377">
        Resultado por ubicación geográfica
      </text>
      <text x="80" y="408" font-size="24" font-weight="600" fill="#517697">
        Top ${Math.max(1, candidates.length)} candidaturas + Otros + Nulos/Viciados
      </text>

      <line x1="${chartX}" y1="${chartBottomY}" x2="${width - chartX}" y2="${chartBottomY}" stroke="#D5E5F4" stroke-width="3" />
      ${barsSvg}
      ${emptyState}

      <text x="80" y="${height - 56}" font-size="20" font-weight="600" fill="#517697">
        Filtro activo: ${escapeXml(compactSpaces(snapshot.scope.label))}
      </text>
    </svg>
  `;

  await ensureDir(path.dirname(options.outputPath));
  await sharp(Buffer.from(svg))
    .png({ compressionLevel: 9, quality: 90 })
    .toFile(options.outputPath);

  return options.outputPath;
}

function chunkItems<T>(items: T[], chunkSize: number): T[][] {
  if (items.length === 0) {
    return [];
  }

  const size = Math.max(1, chunkSize);
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

function wrapItems(items: string[], maxChars: number): string[] {
  const lines: string[] = [];
  let current = "";

  for (const item of items) {
    const nextLine = current ? `${current}, ${item}` : item;
    if (nextLine.length <= maxChars) {
      current = nextLine;
      continue;
    }

    if (current) {
      lines.push(current);
    }

    current = item;
  }

  if (current) {
    lines.push(current);
  }

  return lines;
}

export async function renderHelpImage(
  catalog: HelpCatalog,
  options: HelpRenderOptions,
): Promise<string> {
  const handle = options.botUserName.startsWith("@")
    ? options.botUserName
    : `@${options.botUserName}`;
  const width = 1600;
  const examples = [
    `${handle} Peru`,
    `${handle} Lima`,
    `${handle} Lima, Lima`,
    `${handle} Lima, Lima, Miraflores`,
    `${handle} Europa`,
    `${handle} Europa, Espana`,
    `${handle} Europa, Espana, Madrid`,
    `${handle} Polonia`,
  ];
  const rules = [
    "1 palabra: Peru, Lima, Europa o un pais como Polonia.",
    "2 niveles: departamento, provincia o continente, pais.",
    "3 niveles: departamento, provincia, distrito o continente, pais, ciudad.",
    "Si no entiendo el pedido, responde con esta guia.",
  ];
  const peruDepartments = catalog.peruDepartments.map((item) => item.nombre);
  const peruColumns = chunkItems(
    peruDepartments,
    Math.ceil(Math.max(1, peruDepartments.length) / 4),
  );
  const peruColumnHeight = Math.max(
    1,
    ...peruColumns.map((column) => column.length),
  );
  const foreignBlocks = catalog.foreignContinents.map(({ continent, countries }) => ({
    title: continent.nombre,
    lines: wrapItems(
      countries.map((country) => country.nombre),
      84,
    ),
  }));
  const foreignHeight = foreignBlocks.reduce(
    (sum, block) => sum + 46 + block.lines.length * 24 + 18,
    0,
  );
  const height = Math.max(
    1560,
    770 + peruColumnHeight * 28 + foreignHeight + 120,
  );
  const peruTop = 590;
  const foreignTop = peruTop + 110 + peruColumnHeight * 28;
  let foreignCursorY = foreignTop + 58;

  const peruColumnsSvg = peruColumns
    .map((column, columnIndex) => {
      const columnX = 90 + columnIndex * 370;
      return column
        .map(
          (name, rowIndex) => `
        <text x="${columnX}" y="${peruTop + 60 + rowIndex * 28}" font-size="22" font-weight="600" fill="#173D66">
          ${escapeXml(name)}
        </text>`,
        )
        .join("\n");
    })
    .join("\n");

  const foreignBlocksSvg = foreignBlocks
    .map((block) => {
      const titleY = foreignCursorY;
      const linesSvg = block.lines
        .map(
          (line, lineIndex) => `
        <text x="90" y="${titleY + 30 + lineIndex * 24}" font-size="20" font-weight="500" fill="#2F5374">
          ${escapeXml(line)}
        </text>`,
        )
        .join("\n");

      foreignCursorY += 46 + block.lines.length * 24 + 18;
      return `
        <text x="90" y="${titleY}" font-size="26" font-weight="800" fill="#0D4377">
          ${escapeXml(block.title)}
        </text>
        ${linesSvg}
      `;
    })
    .join("\n");

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <defs>
        <linearGradient id="help-bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#E9F3FF" />
          <stop offset="100%" stop-color="#F9FCFF" />
        </linearGradient>
      </defs>

      <rect width="${width}" height="${height}" fill="url(#help-bg)" />
      <rect x="40" y="34" width="${width - 80}" height="${height - 68}" rx="36" fill="#ffffff" />

      <text x="80" y="110" font-size="46" font-weight="800" fill="#0D4377">
        Como pedirme resultados por ubicacion
      </text>
      <text x="80" y="150" font-size="24" font-weight="600" fill="#517697">
        El bot responde con una imagen del filtro que le pidas en X.
      </text>
      <text x="${width - 80}" y="110" text-anchor="end" font-size="22" font-weight="600" fill="#517697">
        Cuenta: ${escapeXml(handle)}
      </text>

      <rect x="80" y="188" width="690" height="320" rx="30" fill="#0A5FB4" />
      <text x="112" y="236" font-size="28" font-weight="800" fill="#FFFFFF">
        Ejemplos rapidos
      </text>
      ${examples
        .map(
          (example, index) => `
      <text x="112" y="${280 + index * 28}" font-size="22" font-weight="600" fill="#D7EBFF">
        ${escapeXml(example)}
      </text>`,
        )
        .join("\n")}

      <rect x="810" y="188" width="710" height="320" rx="30" fill="#F1F7FF" />
      <text x="842" y="236" font-size="28" font-weight="800" fill="#0D4377">
        Como lo interpreto
      </text>
      ${rules
        .map(
          (rule, index) => `
      <text x="842" y="${280 + index * 52}" font-size="22" font-weight="600" fill="#173D66">
        ${escapeXml(rule)}
      </text>`,
        )
        .join("\n")}
      <text x="842" y="470" font-size="20" font-weight="500" fill="#517697">
        Tambien puedes escribir ayuda u opciones para volver a ver esta tarjeta.
      </text>

      <text x="80" y="${peruTop}" font-size="34" font-weight="800" fill="#0D4377">
        Peru: departamentos validos
      </text>
      <text x="80" y="${peruTop + 34}" font-size="22" font-weight="600" fill="#517697">
        Si escribes solo un departamento, te respondo con ese corte regional.
      </text>
      ${peruColumnsSvg}

      <text x="80" y="${foreignTop}" font-size="34" font-weight="800" fill="#0D4377">
        Extranjero: continentes y paises validos
      </text>
      <text x="80" y="${foreignTop + 34}" font-size="22" font-weight="600" fill="#517697">
        Tambien entiendo un pais suelto, por ejemplo ${escapeXml(`${handle} Polonia`)}.
      </text>
      ${foreignBlocksSvg}

      <text x="80" y="${height - 56}" font-size="20" font-weight="600" fill="#517697">
        Consejo: para provincias, distritos o ciudades usa comas. Ejemplo: Lima, Lima, Miraflores.
      </text>
    </svg>
  `;

  await ensureDir(path.dirname(options.outputPath));
  await sharp(Buffer.from(svg))
    .png({ compressionLevel: 9, quality: 90 })
    .toFile(options.outputPath);

  return options.outputPath;
}
