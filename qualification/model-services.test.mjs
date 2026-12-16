import assert from "node:assert/strict";
import test from "node:test";
import { readModelDiscovery, projectMeasuredTokens, projectAttributedModelUsage } from "./model-services.mjs";

const scope = {
  organization: "fixture-organization",
  project: "fixture-project",
  application: "fixture-application",
  environment: "development",
};
const now = Date.parse("2026-12-16T12:00:00.000Z");
const observedAt = "2026-12-16T11:58:00.000Z";
const expiresAt = "2026-12-16T12:02:00.000Z";
const caller = { subject: "fixture-subject", scope };
const allowed = {
  subject: caller.subject,
  scope,
  operation: "model-services.discovery.read",
  state: "allow",
  visibility: "model-summary",
  revision: "fixture-decision-1",
  observedAt,
  expiresAt,
};
const serving = {
  scope,
  modelId: "Qwen/Qwen3.5-4B",
  modelRevision: "851bf6e806efd8d0a36b00ddf55e13ccb7b8cd0a",
  runtimeDigest: "sha256:5b03c7de2951cda2d5fd087457902625eabbe9188478e439561ef34f325b0fd5",
  artifactDigest: "sha256:" + "a".repeat(64),
  servingRevision: "fixture-deployment-1",
  revision: "fixture-observation-1",
  modelQualified: true,
  runtimeQualified: true,
  serviceRightsQualified: true,
  state: "serving",
  observedAt,
  expiresAt,
};

function read(authorization = allowed, observations = []) {
  return readModelDiscovery({ caller, authorization, observations, now });
}

test("existing model records expose rights but have no positive serving state without observations", () => {
  const result = read();
  assert.equal(result.state, "allowed");
  assert.deepEqual(result.models.map(model => [model.workload, model.availability]), [
    ["text", "unknown"], ["embedding", "unknown"], ["comparison", "unavailable"],
  ]);
  assert.ok(result.models.every(model => model.weightsLicense === "Apache-2.0"));
  assert.ok(result.models.every(model => model.serviceRights !== "qualified"));
});

test("discovery with exact current rights, qualification and serving evidence reports an available release", () => {
  const result = read(allowed, [{ ...serving, privateEndpoint: "fixture-private-value" }]);
  const [text] = result.models;
  assert.equal(text.availability, "available");
  assert.equal(text.serviceRights, "qualified");
  assert.equal(text.runtimeQualification, "qualified");
  assert.equal(text.observedAt, observedAt);
  assert.equal("privateEndpoint" in text, false);
  assert.equal("scope" in result, false);
  assert.equal("subject" in result, false);
  assert.equal("price" in text, false);
  assert.equal("consumptionEntitlement" in text, false);
});

test("current observation distinguishes unavailable from unknown without inferring serving from rights", () => {
  assert.equal(read(allowed, [{ ...serving, state: "unavailable" }]).models[0].availability, "unavailable");
  assert.equal(read(allowed, [{ ...serving, state: "unknown" }]).models[0].availability, "unknown");
  assert.equal(read(allowed, [{ ...serving, runtimeQualified: false }]).models[0].availability, "withheld");
  assert.equal(read(allowed, [{ ...serving, serviceRightsQualified: false }]).models[0].availability, "withheld");
  assert.equal(read(allowed, [{ ...serving, runtimeQualified: false }]).models[0].runtimeQualification, "unqualified");
  assert.equal(read(allowed, [{ ...serving, serviceRightsQualified: false }]).models[0].serviceRights, "withheld");
  assert.equal(read(allowed, [{ ...serving, serviceRightsQualified: null }]).models[0].serviceRights, "conditional");
});

test("no summary is disclosed after expiry, withdrawal, subject drift, or an unrelated entitlement", () => {
  assert.deepEqual(readModelDiscovery(null).models, []);
  for (const decision of [
    null,
    { ...allowed, expiresAt: "2026-12-16T12:00:00.000Z" },
    { ...allowed, state: "withdrawn" },
    { ...allowed, subject: "other-subject" },
    { ...allowed, scope: { ...scope, environment: "production" } },
    { ...allowed, operation: "services.catalog.read" },
    { ...allowed, visibility: "none" },
  ]) {
    assert.deepEqual(read(decision, [serving]).models, []);
    assert.equal(read(decision).state, "withheld");
  }
});

test("stale, foreign, duplicate, or mismatched serving evidence never supplies a positive state", () => {
  for (const [observations, expected] of [
    [[{ ...serving, expiresAt: "2026-12-16T12:00:00.000Z" }], "stale"],
    [[{ ...serving, scope: { ...scope, application: "other-app" } }], "withheld"],
    [[serving, serving], "withheld"],
    [[{ ...serving, runtimeDigest: "sha256:" + "b".repeat(64) }], "withheld"],
    [[{ ...serving, modelRevision: "unrecognized" }], "withheld"],
    [[{ ...serving, observedAt: "2026-02-30T11:58:00.000Z" }], "withheld"],
  ]) {
    assert.equal(read(allowed, observations).models[0].availability, expected);
  }
});

test("the comparative release remains unavailable and embedding release uses its own pin", () => {
  const result = read(allowed, [{
    ...serving,
    modelId: "Qwen/Qwen3-Embedding-0.6B",
    modelRevision: "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3",
    runtimeDigest: "sha256:dea45f2894045c6679a26d2327944311ca89bc06e6f4eecfd160937ce63e1896",
  }, { ...serving, modelId: "Qwen/Qwen3.5-9B" }]);
  assert.deepEqual(result.models.map(model => model.availability), ["unknown", "available", "unavailable"]);
});

test("token units project native measured counters without treating missing or invalid as zero", () => {
  assert.deepEqual(projectMeasuredTokens("text", {
    basis: "qualified-runtime-total", prompt_tokens: 124, completion_tokens: 0, cache_read_input_tokens: 12,
  }), { textInputTokens: 124, textOutputTokens: 0 });
  assert.deepEqual(projectMeasuredTokens("embedding", {
    basis: "qualified-runtime-total", prompt_tokens: 200, completion_tokens: 17,
  }), { embeddingTokens: 200 });
  assert.deepEqual(projectMeasuredTokens("text", {
    basis: "qualified-runtime-total", prompt_tokens: -1, completion_tokens: "12",
  }), { textInputTokens: null, textOutputTokens: null });
  assert.deepEqual(projectMeasuredTokens("text", {
    basis: "historical-trace", prompt_tokens: 124, completion_tokens: 3,
  }), { textInputTokens: null, textOutputTokens: null });
  assert.equal(projectMeasuredTokens("comparison", null), null);
});

test("native text usage projects against the exact original terminal Work and serving receipts", () => {
  const selection = {
    scope, workId: "fixture-work", workVersion: 2, workAttempt: 1, requestId: "fixture-request",
    terminalReceiptId: "fixture-terminal", servingReceiptId: "fixture-serving", servingRelease: serving.servingRevision,
    modelId: serving.modelId, modelRevision: serving.modelRevision, runtimeDigest: serving.runtimeDigest,
    artifactDigest: serving.artifactDigest,
  };
  const observation = {
    ...selection, state: "terminal", usageReceiptId: "fixture-usage",
    usage: { basis: "qualified-runtime-total", prompt_tokens: 327, completion_tokens: 0 },
    rawPayload: "fixture-private",
  };
  const projected = projectAttributedModelUsage(selection, observation);
  assert.deepEqual(projected.tokens, { textInputTokens: 327, textOutputTokens: 0 });
  assert.equal(projected.usageReceiptId, "fixture-usage");
  assert.equal(projected.workVersion, "2");
  assert.equal(projected.servingReceiptId, selection.servingReceiptId);
  assert.equal("rawPayload" in projected, false);
  assert.equal("cost" in projected, false);
  assert.deepEqual(projectAttributedModelUsage(selection, observation), projected);
});

test("Work versions round-trip as canonical decimal text without collapsing adjacent bigint identities", () => {
  const binding = {
    scope, workId: "fixture-work", workAttempt: 1, requestId: "fixture-request",
    terminalReceiptId: "fixture-terminal", servingReceiptId: "fixture-serving", servingRelease: serving.servingRevision,
    modelId: serving.modelId, modelRevision: serving.modelRevision, runtimeDigest: serving.runtimeDigest,
    artifactDigest: serving.artifactDigest,
  };
  const terminal = {
    ...binding, state: "terminal", usageReceiptId: "fixture-usage",
    usage: { basis: "qualified-runtime-total", completion_tokens: 0 },
  };
  for (const workVersion of ["42", "9007199254740992", "9007199254740993", "9223372036854775807"]) {
    const selection = { ...binding, workVersion };
    const observation = { ...terminal, workVersion };
    const projected = projectAttributedModelUsage(selection, observation);
    assert.equal(projected?.workVersion, workVersion);
    assert.deepEqual(projected.tokens, { textInputTokens: null, textOutputTokens: 0 });
    assert.equal(projectAttributedModelUsage(selection, { ...observation, requestId: "other-request" }), null);
  }

  const selection = { ...binding, workVersion: "9007199254740993" };
  assert.equal(projectAttributedModelUsage(selection, { ...terminal, workVersion: "9007199254740992" }), null);
  for (const workVersion of [0, "0", "042", "42.0", "42\n", "1e2", "-1", "9223372036854775808", 2 ** 53]) {
    assert.equal(projectAttributedModelUsage({ ...binding, workVersion }, { ...terminal, workVersion }), null);
  }
  assert.equal(projectAttributedModelUsage({ ...binding, workVersion: 42 }, { ...terminal, workVersion: "42" })?.workVersion, "42");
});

test("a terminal usage record cannot be joined to a substituted scope, request, receipt, or artifact", () => {
  const selection = {
    scope, workId: "fixture-work", workVersion: 2, workAttempt: 1, requestId: "fixture-request",
    terminalReceiptId: "fixture-terminal", servingReceiptId: "fixture-serving", servingRelease: serving.servingRevision,
    modelId: serving.modelId, modelRevision: serving.modelRevision, runtimeDigest: serving.runtimeDigest,
    artifactDigest: serving.artifactDigest,
  };
  const observation = { ...selection, state: "terminal", usageReceiptId: "fixture-usage" };
  for (const delta of [
    { scope: { ...scope, project: "different-project" } }, { workId: "different-work" },
    { workVersion: 3 }, { workAttempt: 2 }, { requestId: "different-request" },
    { terminalReceiptId: "different-terminal" }, { servingReceiptId: "different-serving" },
    { servingRelease: "different-release" }, { modelRevision: "different-revision" },
    { runtimeDigest: "sha256:" + "1".repeat(64) }, { artifactDigest: "sha256:" + "b".repeat(64) },
    { usageReceiptId: "" }, { state: "pending" },
  ]) {
    assert.equal(projectAttributedModelUsage(selection, { ...observation, ...delta }), null);
  }
  assert.equal(projectAttributedModelUsage(null, observation), null);
  assert.equal(projectAttributedModelUsage(selection, null), null);
  const malformed = { ...selection, workAttempt: 0 };
  assert.equal(projectAttributedModelUsage(malformed, { ...observation, workAttempt: 0 }), null);
});

test("embedding joins retain native input totals and leave unverified totals unknown", () => {
  const selection = {
    scope, workId: "fixture-work", workVersion: 2, workAttempt: 1, requestId: "fixture-request",
    terminalReceiptId: "fixture-terminal", servingReceiptId: "fixture-serving", servingRelease: serving.servingRevision,
    modelId: "Qwen/Qwen3-Embedding-0.6B", modelRevision: "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3",
    runtimeDigest: "sha256:dea45f2894045c6679a26d2327944311ca89bc06e6f4eecfd160937ce63e1896",
    artifactDigest: serving.artifactDigest,
  };
  const observation = { ...selection, state: "terminal", usageReceiptId: "fixture-usage" };
  assert.deepEqual(projectAttributedModelUsage(selection, observation).tokens, { embeddingTokens: null });
  assert.deepEqual(projectAttributedModelUsage(selection, {
    ...observation, usage: { basis: "qualified-runtime-total", prompt_tokens: 10, completion_tokens: 40 },
  }).tokens, { embeddingTokens: 10 });
  const comparison = {
    ...selection, modelId: "Qwen/Qwen3.5-9B", modelRevision: "c202236235762e1c871ad0ccb60c8ee5ba337b9a",
  };
  assert.equal(projectAttributedModelUsage(comparison, { ...observation, ...comparison }), null);
});
