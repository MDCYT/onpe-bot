import axios, { type AxiosInstance } from "axios";

import type { BotConfig } from "./config.js";
import type {
  ElectionMenuItem,
  MesaTotals,
  OnpeEnvelope,
  OnpeProcess,
  ParticipantResult,
  PresidentialSnapshot,
  ResolvedScope,
  SummaryTotals,
  UbigeoOption,
} from "./types.js";
import { hashStable, normalizeForMatch } from "./utils.js";

const ONPE_FRONTEND_URL =
  "https://resultadoelectoral.onpe.gob.pe/main/presidenciales";
const ONPE_BACKEND_URL =
  "https://resultadoelectoral.onpe.gob.pe/presentacion-backend";
const ONPE_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36";

export const ONPE_ENDPOINT_CATALOG = [
  {
    endpoint: "/proceso/proceso-electoral-activo",
    purpose: "Proceso electoral activo e id de elección principal.",
  },
  {
    endpoint: "/proceso/{idProceso}/elecciones",
    purpose: "Menú de elecciones; presidencial usa idEleccion=10 en la fecha verificada.",
  },
  {
    endpoint: "/resumen-general/totales",
    purpose: "Actas contabilizadas, pendientes, totales de votos y fecha de actualización.",
  },
  {
    endpoint: "/mesa/totales",
    purpose: "Mesas instaladas, no instaladas y pendientes.",
  },
  {
    endpoint: "/eleccion-presidencial/participantes-ubicacion-geografica-nombre",
    purpose: "Resultados por candidato para la vista geográfica.",
  },
  {
    endpoint: "/eleccion-presidencial/participantes-organizacion-politica",
    purpose: "Listado de candidatos para la vista por organización política.",
  },
  {
    endpoint: "/ubigeos/departamentos",
    purpose: "Nivel 1 de filtros: región en Perú o continente en extranjero.",
  },
  {
    endpoint: "/ubigeos/provincias",
    purpose: "Nivel 2 de filtros: provincia en Perú o país en extranjero.",
  },
  {
    endpoint: "/ubigeos/distritos",
    purpose: "Nivel 3 de filtros: distrito en Perú o ciudad en extranjero.",
  },
  {
    endpoint: "/resumen-general/mapa-calor",
    purpose: "Mapa agregado y mapa por organización política con codigoAgrupacionPolitica.",
  },
];

export class OnpeClient {
  private readonly http: AxiosInstance;

  public constructor() {
    this.http = axios.create({
      baseURL: ONPE_BACKEND_URL,
      timeout: 30_000,
      headers: {
        "User-Agent": ONPE_USER_AGENT,
        Accept: "application/json, text/plain, */*",
        Referer: ONPE_FRONTEND_URL,
      },
    });
  }

  public async getActiveProcess(): Promise<OnpeProcess> {
    return this.getJson<OnpeProcess>("/proceso/proceso-electoral-activo");
  }

  public async getElectionMenu(processId: number): Promise<ElectionMenuItem[]> {
    return this.getJson<ElectionMenuItem[]>(`/proceso/${processId}/elecciones`);
  }

  public async getPresidentialElection(): Promise<{
    process: OnpeProcess;
    election: ElectionMenuItem;
  }> {
    const process = await this.getActiveProcess();
    const menu = await this.getElectionMenu(process.id);
    const election = menu.find((item) => item.url === "/main/presidenciales");

    if (!election) {
      throw new Error(
        "No se pudo identificar la elección presidencial en el menú de ONPE.",
      );
    }

    return { process, election };
  }

  public async listLevel1(
    electionId: number,
    ambitoGeografico: 1 | 2,
  ): Promise<UbigeoOption[]> {
    return this.getJson<UbigeoOption[]>("/ubigeos/departamentos", {
      idEleccion: electionId,
      idAmbitoGeografico: ambitoGeografico,
    });
  }

  public async listLevel2(
    electionId: number,
    ambitoGeografico: 1 | 2,
    level1Code: string,
  ): Promise<UbigeoOption[]> {
    return this.getJson<UbigeoOption[]>("/ubigeos/provincias", {
      idEleccion: electionId,
      idAmbitoGeografico: ambitoGeografico,
      idUbigeoDepartamento: level1Code,
    });
  }

  public async listLevel3(
    electionId: number,
    ambitoGeografico: 1 | 2,
    level2Code: string,
  ): Promise<UbigeoOption[]> {
    return this.getJson<UbigeoOption[]>("/ubigeos/distritos", {
      idEleccion: electionId,
      idAmbitoGeografico: ambitoGeografico,
      idUbigeoProvincia: level2Code,
    });
  }

  public async resolveScope(
    config: BotConfig,
    electionId: number,
  ): Promise<ResolvedScope> {
    if (config.scopeMode === "TODOS") {
      return {
        kind: "eleccion",
        scopeKey: "eleccion:todos",
        breadcrumb: ["TODOS"],
        label: "TODOS",
      };
    }

    const ambitoGeografico = config.scopeMode === "PERU" ? 1 : 2;
    const breadcrumb =
      ambitoGeografico === 1 ? ["PERÚ"] : ["EXTRANJERO"];

    const level1Name =
      ambitoGeografico === 1 ? config.department : config.continent;
    const level2Name = ambitoGeografico === 1 ? config.province : config.country;
    const level3Name = ambitoGeografico === 1 ? config.district : config.city;

    if (!level1Name) {
      return {
        kind: "ambito_geografico",
        scopeKey: `ambito:${ambitoGeografico}`,
        breadcrumb,
        label: breadcrumb.join(" / "),
        ambitoGeografico,
      };
    }

    const level1Options = await this.listLevel1(electionId, ambitoGeografico);
    const level1 = this.findOption(level1Options, level1Name, breadcrumb[0]);
    breadcrumb.push(level1.nombre);

    if (!level2Name) {
      return {
        kind: "ubigeo_nivel_01",
        scopeKey: `ambito:${ambitoGeografico}:${level1.ubigeo}`,
        breadcrumb,
        label: breadcrumb.join(" / "),
        ambitoGeografico,
        level1,
      };
    }

    const level2Options = await this.listLevel2(
      electionId,
      ambitoGeografico,
      level1.ubigeo,
    );
    const level2 = this.findOption(level2Options, level2Name, level1.nombre);
    breadcrumb.push(level2.nombre);

    if (!level3Name) {
      return {
        kind: "ubigeo_nivel_02",
        scopeKey: `ambito:${ambitoGeografico}:${level1.ubigeo}:${level2.ubigeo}`,
        breadcrumb,
        label: breadcrumb.join(" / "),
        ambitoGeografico,
        level1,
        level2,
      };
    }

    const level3Options = await this.listLevel3(
      electionId,
      ambitoGeografico,
      level2.ubigeo,
    );
    const level3 = this.findOption(level3Options, level3Name, level2.nombre);
    breadcrumb.push(level3.nombre);

    return {
      kind: "ubigeo_nivel_03",
      scopeKey: `ambito:${ambitoGeografico}:${level1.ubigeo}:${level2.ubigeo}:${level3.ubigeo}`,
      breadcrumb,
      label: breadcrumb.join(" / "),
      ambitoGeografico,
      level1,
      level2,
      level3,
    };
  }

  public async getSnapshot(config: BotConfig): Promise<PresidentialSnapshot> {
    const context = await this.getPresidentialElection();
    const scope = await this.resolveScope(config, context.election.idEleccion);
    return this.getSnapshotForScope(scope, context);
  }

  public async getSnapshotForScope(
    scope: ResolvedScope,
    context?: {
      process: OnpeProcess;
      election: ElectionMenuItem;
    },
  ): Promise<PresidentialSnapshot> {
    const { process, election } = context ?? (await this.getPresidentialElection());

    const [summary, mesa, participants] = await Promise.all([
      this.getSummaryTotals(election.idEleccion, scope),
      this.getMesaTotalsWithFallback(scope),
      this.getParticipantResults(election.idEleccion, scope),
    ]);

    const candidates = participants
      .filter((participant) => participant.nombreCandidato?.trim())
      .sort((left, right) => right.totalVotosValidos - left.totalVotosValidos);

    const digest = hashStable({
      scopeKey: scope.scopeKey,
      summary: {
        actasContabilizadas: summary.actasContabilizadas,
        contabilizadas: summary.contabilizadas,
        totalActas: summary.totalActas,
        enviadasJee: summary.enviadasJee,
        pendientesJee: summary.pendientesJee,
        totalVotosEmitidos: summary.totalVotosEmitidos,
        totalVotosValidos: summary.totalVotosValidos,
        porcentajeVotosEmitidos: summary.porcentajeVotosEmitidos,
        porcentajeVotosValidos: summary.porcentajeVotosValidos,
      },
      mesa,
      candidates: candidates.map((candidate) => ({
        nombreCandidato: candidate.nombreCandidato,
        codigoAgrupacionPolitica: candidate.codigoAgrupacionPolitica,
        totalVotosValidos: candidate.totalVotosValidos,
        porcentajeVotosValidos: candidate.porcentajeVotosValidos ?? 0,
        porcentajeVotosEmitidos: candidate.porcentajeVotosEmitidos ?? 0,
      })),
    });

    return {
      sourceUrl: ONPE_FRONTEND_URL,
      process,
      election,
      scope,
      summary,
      mesa,
      participants,
      candidates,
      digest,
      observedAt: new Date().toISOString(),
    };
  }

  public async getOrganizationResults(
    electionId: number,
  ): Promise<ParticipantResult[]> {
    return this.getJson<ParticipantResult[]>(
      "/eleccion-presidencial/participantes-organizacion-politica",
      {
        idEleccion: electionId,
        tipoFiltro: "eleccion",
      },
    );
  }

  private async getSummaryTotals(
    electionId: number,
    scope: ResolvedScope,
  ): Promise<SummaryTotals> {
    return this.getJson<SummaryTotals>(
      "/resumen-general/totales",
      this.buildSummaryParams(electionId, scope),
    );
  }

  private async getMesaTotals(scope: ResolvedScope): Promise<MesaTotals> {
    return this.getJson<MesaTotals>(
      "/mesa/totales",
      this.buildMesaParams(scope),
    );
  }

  private async getMesaTotalsWithFallback(
    scope: ResolvedScope,
  ): Promise<MesaTotals> {
    try {
      return await this.getMesaTotals(scope);
    } catch (error) {
      if (scope.kind === "ubigeo_nivel_01") {
        return {
          mesasInstaladas: Number.NaN,
          mesasNoInstaladas: Number.NaN,
          mesasPendientes: Number.NaN,
        };
      }

      throw error;
    }
  }

  private async getParticipantResults(
    electionId: number,
    scope: ResolvedScope,
  ): Promise<ParticipantResult[]> {
    return this.getJson<ParticipantResult[]>(
      "/eleccion-presidencial/participantes-ubicacion-geografica-nombre",
      this.buildParticipantsParams(electionId, scope),
    );
  }

  private buildSummaryParams(
    electionId: number,
    scope: ResolvedScope,
  ): Record<string, number | string> {
    if (scope.kind === "eleccion") {
      return { idEleccion: electionId, tipoFiltro: "eleccion" };
    }

    if (scope.kind === "ambito_geografico") {
      return {
        idEleccion: electionId,
        idAmbitoGeografico: scope.ambitoGeografico!,
        tipoFiltro: scope.kind,
      };
    }

    if (scope.kind === "ubigeo_nivel_01") {
      return {
        idEleccion: electionId,
        idAmbitoGeografico: scope.ambitoGeografico!,
        tipoFiltro: scope.kind,
        idUbigeoDepartamento: scope.level1!.ubigeo,
      };
    }

    if (scope.kind === "ubigeo_nivel_02") {
      return {
        idEleccion: electionId,
        idAmbitoGeografico: scope.ambitoGeografico!,
        tipoFiltro: scope.kind,
        idUbigeoDepartamento: scope.level1!.ubigeo,
        idUbigeoProvincia: scope.level2!.ubigeo,
      };
    }

    return {
      idEleccion: electionId,
      idAmbitoGeografico: scope.ambitoGeografico!,
      tipoFiltro: scope.kind,
      idUbigeoDepartamento: scope.level1!.ubigeo,
      idUbigeoProvincia: scope.level2!.ubigeo,
      idUbigeoDistrito: scope.level3!.ubigeo,
    };
  }

  private buildMesaParams(scope: ResolvedScope): Record<string, number | string> {
    if (scope.kind === "eleccion") {
      return { tipoFiltro: "eleccion" };
    }

    if (scope.kind === "ambito_geografico") {
      return {
        tipoFiltro: scope.kind,
        ambitoGeografico: scope.ambitoGeografico!,
      };
    }

    if (scope.kind === "ubigeo_nivel_01") {
      return {
        tipoFiltro: scope.kind,
        ambitoGeografico: scope.ambitoGeografico!,
        ubigeoNivel1: scope.level1!.ubigeo,
      };
    }

    if (scope.kind === "ubigeo_nivel_02") {
      return {
        tipoFiltro: scope.kind,
        ambitoGeografico: scope.ambitoGeografico!,
        ubigeoNivel1: scope.level1!.ubigeo,
        ubigeoNivel2: scope.level2!.ubigeo,
      };
    }

    return {
      tipoFiltro: scope.kind,
      ambitoGeografico: scope.ambitoGeografico!,
      ubigeoNivel1: scope.level1!.ubigeo,
      ubigeoNivel2: scope.level2!.ubigeo,
      ubigeoNivel3: scope.level3!.ubigeo,
    };
  }

  private buildParticipantsParams(
    electionId: number,
    scope: ResolvedScope,
  ): Record<string, number | string> {
    if (scope.kind === "eleccion") {
      return { idEleccion: electionId, tipoFiltro: "eleccion" };
    }

    if (scope.kind === "ambito_geografico") {
      return {
        idEleccion: electionId,
        idAmbitoGeografico: scope.ambitoGeografico!,
        tipoFiltro: scope.kind,
      };
    }

    if (scope.kind === "ubigeo_nivel_01") {
      return {
        idEleccion: electionId,
        idAmbitoGeografico: scope.ambitoGeografico!,
        tipoFiltro: scope.kind,
        ubigeoNivel1: scope.level1!.ubigeo,
      };
    }

    if (scope.kind === "ubigeo_nivel_02") {
      return {
        idEleccion: electionId,
        idAmbitoGeografico: scope.ambitoGeografico!,
        tipoFiltro: scope.kind,
        ubigeoNivel1: scope.level1!.ubigeo,
        ubigeoNivel2: scope.level2!.ubigeo,
      };
    }

    return {
      idEleccion: electionId,
      idAmbitoGeografico: scope.ambitoGeografico!,
      tipoFiltro: scope.kind,
      ubigeoNivel1: scope.level1!.ubigeo,
      ubigeoNivel2: scope.level2!.ubigeo,
      ubigeoNivel3: scope.level3!.ubigeo,
    };
  }

  private findOption(
    options: UbigeoOption[],
    targetName: string,
    parentLabel: string,
  ): UbigeoOption {
    const target = normalizeForMatch(targetName);
    const found = options.find(
      (option) => normalizeForMatch(option.nombre) === target,
    );

    if (!found) {
      const available = options.map((option) => option.nombre).join(", ");
      throw new Error(
        `No se encontró "${targetName}" dentro de ${parentLabel}. Disponibles: ${available}`,
      );
    }

    return found;
  }

  private async getJson<T>(
    url: string,
    params?: Record<string, string | number>,
  ): Promise<T> {
    const { data } = await this.http.get<OnpeEnvelope<T>>(url, { params });

    if (!data.success) {
      throw new Error(
        `ONPE devolvió un error en ${url}: ${data.message || "sin detalle"}`,
      );
    }

    return data.data;
  }
}

export function getCandidatePhotoUrl(dni: string): string {
  return `https://resultadoelectoral.onpe.gob.pe/assets/img-reales/candidatos/${dni}.jpg`;
}

export function getPartyLogoUrl(code: string): string {
  return `https://resultadoelectoral.onpe.gob.pe/assets/img-reales/partidos/${code.padStart(8, "0")}.jpg`;
}
