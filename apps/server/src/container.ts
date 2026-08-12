import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import type { PoliticaCorpus } from "@origination/contract";
import { db } from "@server/db/connection.js";
import { createEventBus } from "@server/kernel/events.js";
import { initGetSolicitud } from "@server/origination/query/get-solicitud.js";
import { initGetSolicitudDetail } from "@server/origination/query/get-solicitud-detail.js";
import { initListSolicitudes } from "@server/origination/query/list-solicitudes.js";
import { initGetDictamen } from "@server/origination/query/get-dictamen.js";
import { initListDictamenes } from "@server/origination/query/list-dictamenes.js";
import { initGetDictamenesPorSolicitud } from "@server/origination/query/get-dictamenes-por-solicitud.js";
import { initGetMetricas } from "@server/origination/query/get-metricas.js";
import { initGetEventosPorSesion } from "@server/origination/query/get-eventos-por-sesion.js";
import { initSolicitudRepo } from "@server/origination/repo/solicitud-repo.js";
import { initDictamenRepo } from "@server/origination/repo/dictamen-repo.js";
import { initObservabilityRepo } from "@server/origination/repo/observability-repo.js";
import { initPolicySearch } from "@server/origination/adapter/policy-search.js";
import { initAnalyzeSolicitud } from "@server/origination/command/analyze-solicitud.js";
import { initConfirmDictamen } from "@server/origination/command/confirm-dictamen.js";
import { initRegisterDecision } from "@server/origination/command/register-decision.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const corpus: PoliticaCorpus = JSON.parse(
  fs.readFileSync(path.join(__dirname, "origination", "data", "policies.json"), "utf-8")
);

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
const eventBus = createEventBus();

const solicitudRepo = initSolicitudRepo({ db });
const dictamenRepo = initDictamenRepo({ db });
const observabilityRepo = initObservabilityRepo({ db });
const policySearch = initPolicySearch({ ai, corpus });

const getSolicitud = initGetSolicitud({ db });
const getSolicitudDetail = initGetSolicitudDetail({ corpus, getSolicitud });
const listSolicitudes = initListSolicitudes({ db });
const getDictamen = initGetDictamen({ db });
const listDictamenes = initListDictamenes({ db });
const getDictamenesPorSolicitud = initGetDictamenesPorSolicitud({ db });
const getMetricas = initGetMetricas({ db });
const getEventosPorSesion = initGetEventosPorSesion({ db });

const registerDecision = initRegisterDecision({ corpus, dictamenRepo, eventBus });
const analyzeSolicitud = initAnalyzeSolicitud({ ai, corpus, getSolicitud, policySearch, registerDecision });
const confirmDictamen = initConfirmDictamen({ dictamenRepo });

export const container = {
  db,
  corpus,
  eventBus,
  solicitudRepo,
  dictamenRepo,
  observabilityRepo,
  policySearch,
  getSolicitud,
  getSolicitudDetail,
  listSolicitudes,
  getDictamen,
  listDictamenes,
  getDictamenesPorSolicitud,
  getMetricas,
  getEventosPorSesion,
  analyzeSolicitud,
  confirmDictamen,
  registerDecision,
};

export type Container = typeof container;
