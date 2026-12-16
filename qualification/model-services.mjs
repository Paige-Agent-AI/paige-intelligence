const portfolio = [
  {
    id: "Qwen/Qwen3.5-4B",
    revision: "851bf6e806efd8d0a36b00ddf55e13ccb7b8cd0a",
    workload: "text",
    runtimeDigest: "sha256:5b03c7de2951cda2d5fd087457902625eabbe9188478e439561ef34f325b0fd5",
  },
  {
    id: "Qwen/Qwen3-Embedding-0.6B",
    revision: "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3",
    workload: "embedding",
    runtimeDigest: "sha256:dea45f2894045c6679a26d2327944311ca89bc06e6f4eecfd160937ce63e1896",
  },
  {
    id: "Qwen/Qwen3.5-9B",
    revision: "c202236235762e1c871ad0ccb60c8ee5ba337b9a",
    workload: "comparison",
    runtimeDigest: null,
  },
];

const schema = "paige.model-services.discovery.v1";
const discoveryOperation = "model-services.discovery.read";
const scopeFields = ["organization", "project", "application", "environment"];
const digestPattern = /^sha256:[a-f0-9]{64}$/;

function nonempty(value) {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function sameScope(expected, received) {
  return scopeFields.every(field => nonempty(expected?.[field]) && expected[field] === received?.[field]);
}

function instant(value) {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : NaN;
}

function freshness(evidence, now) {
  const observed = instant(evidence.observedAt);
  const expires = instant(evidence.expiresAt);
  if (!nonempty(evidence.revision) || !(observed <= now && expires > observed)) return "withheld";
  return now < expires ? "current" : "stale";
}

function appliesToModel(observation, model, scope) {
  return sameScope(scope, observation.scope) &&
    observation.modelRevision === model.revision &&
    observation.runtimeDigest === model.runtimeDigest &&
    typeof observation.artifactDigest === "string" && digestPattern.test(observation.artifactDigest) &&
    nonempty(observation.servingRevision) &&
    ["serving", "unavailable", "unknown"].includes(observation.state);
}

function qualification(decision) {
  if (decision === true) return "qualified";
  return decision === false ? "unqualified" : "unverified";
}

function readAvailability(model, observations, scope, now) {
  const state = {
    availability: "unknown",
    modelQualification: "unverified",
    runtimeQualification: "unverified",
    serviceRights: "conditional",
    observedAt: null,
  };
  if (model.workload === "comparison") {
    return { ...state, availability: "unavailable", serviceRights: "comparison_only" };
  }
  const matching = observations.filter(observation => observation?.modelId === model.id);
  if (matching.length === 0) return state;
  const [observation] = matching;
  if (matching.length !== 1 || !appliesToModel(observation, model, scope)) {
    return { ...state, availability: "withheld" };
  }
  const age = freshness(observation, now);
  if (age !== "current") return { ...state, availability: age };

  const { modelQualified, runtimeQualified, serviceRightsQualified } = observation;
  let availability = observation.state;
  if (availability === "serving") {
    availability = modelQualified === true && runtimeQualified === true && serviceRightsQualified === true
      ? "available" : "withheld";
  }
  let serviceRights = "conditional";
  if (serviceRightsQualified === true) serviceRights = "qualified";
  if (serviceRightsQualified === false) serviceRights = "withheld";
  return {
    availability,
    modelQualification: qualification(modelQualified),
    runtimeQualification: qualification(runtimeQualified),
    serviceRights,
    observedAt: observation.observedAt,
  };
}

/**
 * Server-side projection of an already reconciled Accounts/Fabric/Cloud read.
 * The host must derive the caller and establish current authority through
 * disclosure. An Accounts catalog grant alone carries no model permission.
 */
export function readModelDiscovery(input) {
  const { caller, authorization, observations, now } = input ?? {};
  const authorized = Number.isSafeInteger(now) && nonempty(caller?.subject) &&
    authorization?.subject === caller.subject && sameScope(caller.scope, authorization.scope) &&
    authorization.operation === discoveryOperation && authorization.state === "allow" &&
    authorization.visibility === "model-summary" && freshness(authorization, now) === "current";
  if (!authorized || !Array.isArray(observations)) return { schema, state: "withheld", models: [] };

  const models = portfolio.map(model => ({
    id: model.id,
    revision: model.revision,
    workload: model.workload,
    weightsLicense: "Apache-2.0",
    ...readAvailability(model, observations, caller.scope, now),
  }));
  return { schema, state: "allowed", models };
}

function tokenCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/**
 * Project counters from the exact qualified runtime's final usage report.
 * The owning Work/Fabric adapter establishes attribution and total semantics.
 */
export function projectMeasuredTokens(workload, usage) {
  const totals = usage?.basis === "qualified-runtime-total" ? usage : {};
  if (workload === "text") {
    return {
      textInputTokens: tokenCount(totals.prompt_tokens),
      textOutputTokens: tokenCount(totals.completion_tokens),
    };
  }
  if (workload === "embedding") return { embeddingTokens: tokenCount(totals.prompt_tokens) };
  return null;
}

const usageReferences = [
  "workId", "requestId", "terminalReceiptId", "servingReceiptId", "servingRelease",
  "modelId", "modelRevision", "runtimeDigest", "artifactDigest",
];

function canonicalWorkVersion(value) {
  if (Number.isSafeInteger(value) && value > 0) return String(value);
  if (!nonempty(value) || !/^[1-9][0-9]{0,18}$/.test(value)) return null;
  return BigInt(value) <= 9223372036854775807n ? value : null;
}

/**
 * Join an authenticated terminal usage observation to the host's original Work
 * selection and accepted serving receipt. This internal projection has no write
 * effect. The host verifies the issuer and binds each read to current authority.
 */
export function projectAttributedModelUsage(selection, observation) {
  if (observation?.state !== "terminal" || !nonempty(observation.usageReceiptId) ||
      !sameScope(selection?.scope, observation.scope)) return null;

  const approved = portfolio.find(model => model.id === selection.modelId);
  if (!approved?.runtimeDigest || approved.revision !== selection.modelRevision ||
      approved.runtimeDigest !== selection.runtimeDigest ||
      typeof selection.artifactDigest !== "string" || !digestPattern.test(selection.artifactDigest) ||
      !usageReferences.every(field => nonempty(selection[field]) && selection[field] === observation[field])) return null;
  const workVersion = canonicalWorkVersion(selection.workVersion);
  const { workAttempt } = selection;
  if (workVersion === null || workVersion !== canonicalWorkVersion(observation.workVersion) ||
      !Number.isSafeInteger(workAttempt) || workAttempt < 1 || workAttempt !== observation.workAttempt) return null;

  return {
    scope: Object.fromEntries(scopeFields.map(field => [field, selection.scope[field]])),
    ...Object.fromEntries(usageReferences.map(field => [field, selection[field]])),
    workVersion,
    workAttempt,
    usageReceiptId: observation.usageReceiptId,
    tokens: projectMeasuredTokens(approved.workload, observation.usage),
  };
}
