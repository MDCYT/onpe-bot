export interface OnpeEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
}

export interface OnpeProcess {
  id: number;
  nombre: string;
  acronimo: string;
  fechaProceso: number;
  idEleccionPrincipal: number;
  tipoProcesoElectoral: string;
  activoFechaProceso: boolean;
}

export interface ElectionMenuItem {
  id: number;
  nombre: string;
  padre: number;
  hijos: boolean;
  icono: string;
  orden: number;
  idEleccion: number;
  url: string;
  esPrincipal: boolean;
  descripcion: string;
}

export interface SummaryTotals {
  actasContabilizadas: number;
  contabilizadas: number;
  totalActas: number;
  participacionCiudadana: number;
  actasEnviadasJee: number;
  enviadasJee: number;
  actasPendientesJee: number;
  pendientesJee: number;
  fechaActualizacion: number;
  totalVotosEmitidos: number;
  totalVotosValidos: number;
  porcentajeVotosEmitidos: number;
  porcentajeVotosValidos: number;
}

export interface MesaTotals {
  mesasInstaladas: number;
  mesasNoInstaladas: number;
  mesasPendientes: number;
}

export interface ParticipantResult {
  nombreAgrupacionPolitica: string;
  codigoAgrupacionPolitica: string;
  nombreCandidato: string;
  dniCandidato: string;
  totalVotosValidos: number;
  porcentajeVotosValidos?: number;
  porcentajeVotosEmitidos?: number;
}

export interface UbigeoOption {
  ubigeo: string;
  nombre: string;
}

export type ScopeKind =
  | "eleccion"
  | "ambito_geografico"
  | "ubigeo_nivel_01"
  | "ubigeo_nivel_02"
  | "ubigeo_nivel_03";

export interface ResolvedScope {
  kind: ScopeKind;
  scopeKey: string;
  breadcrumb: string[];
  label: string;
  ambitoGeografico?: 1 | 2;
  level1?: UbigeoOption;
  level2?: UbigeoOption;
  level3?: UbigeoOption;
}

export interface PresidentialSnapshot {
  sourceUrl: string;
  process: OnpeProcess;
  election: ElectionMenuItem;
  scope: ResolvedScope;
  summary: SummaryTotals;
  mesa: MesaTotals;
  participants: ParticipantResult[];
  candidates: ParticipantResult[];
  digest: string;
  observedAt: string;
}

export interface PersistedCandidateSnapshot {
  dniCandidato: string;
  totalVotosValidos: number;
  rank: number;
}

export interface PersistedPublishedSnapshot {
  scopeKey: string;
  candidates: PersistedCandidateSnapshot[];
}

export interface PersistedState {
  digest?: string;
  scopeKey?: string;
  lastPublishFingerprint?: string;
  lastPublishedSnapshot?: PersistedPublishedSnapshot;
  lastPublishedAt?: string;
  lastTweetId?: string;
  handledMentionIds?: string[];
  mentionSinceId?: string;
  mentionBackfillDone?: boolean;
  botUserName?: string;
  lastMentionCheckAt?: string;
}

export interface HelpCatalog {
  peruDepartments: UbigeoOption[];
  foreignContinents: Array<{
    continent: UbigeoOption;
    countries: UbigeoOption[];
  }>;
}
