import { loadConfig } from "./config.js";
import { ONPE_ENDPOINT_CATALOG, OnpeClient } from "./onpe.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new OnpeClient();
  const { process, election } = await client.getPresidentialElection();
  const peru = await client.listLevel1(election.idEleccion, 1);
  const extranjero = await client.listLevel1(election.idEleccion, 2);
  const resolvedScope = await client.resolveScope(config, election.idEleccion);
  const organizations = await client.getOrganizationResults(election.idEleccion);

  const payload = {
    verifiedAt: new Date().toISOString(),
    frontendUrl: "https://resultadoelectoral.onpe.gob.pe/main/presidenciales",
    process,
    election: {
      idEleccion: election.idEleccion,
      nombre: election.nombre,
      url: election.url,
      descripcion: election.descripcion,
    },
    resolvedScopeFromEnv: resolvedScope,
    endpoints: ONPE_ENDPOINT_CATALOG,
    peruLevel1: peru,
    extranjeroLevel1: extranjero,
    organizationTabTop10: organizations.slice(0, 10).map((item) => ({
      candidato: item.nombreCandidato,
      agrupacion: item.nombreAgrupacionPolitica,
      codigo: item.codigoAgrupacionPolitica,
      votos: item.totalVotosValidos,
      porcentajeVotosValidos: item.porcentajeVotosValidos ?? 0,
    })),
  };

  console.log(JSON.stringify(payload, null, 2));
}

await main();

