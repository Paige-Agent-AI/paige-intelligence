# Model Services qualification contract candidate

`qualification/model-services.mjs` provides a read-only qualification projection for the PAIGE Cloud service catalog. It uses the original Model Fabric portfolio and keeps model discovery separate from model selection and execution. Cloud owns the catalog entry and the receiving surface. Accounts & Trust owns effective discovery authority.

## Server inputs and disclosure

- The host derives the subject and the registered organization, project, application and environment from authenticated server context. The Accounts decision matches that exact subject and scope and includes its operation, field visibility, decision revision, observation time and expiry. Positive disclosure requires the candidate `model-services.discovery.read` operation and `model-summary` visibility. The existing environment-service catalog permission is insufficient. The host must use the current Accounts decision through disclosure, including withdrawal. A decision from an earlier session or cached allow is insufficient.
- The original Fabric and Cloud producers supply scoped serving observations. The exact model revision and runtime digest identify the candidate. The observation binds independently established model qualification, runtime qualification, a use-specific integrated service rights decision, artifact digest and serving revision. Cloud supplies an explicit serving state, observation revision, observation time and the earliest expiry among the underlying model, runtime, service-rights and serving evidence. Apply any restrictive change before disclosure even when the prior observation has time remaining. Observation and decision times use UTC ISO strings as returned by `Date.prototype.toISOString()`.
- The projected response carries the publisher/model ID, pinned revision, workload, weights-license category, current model and runtime qualification, service-rights disposition, availability and the time of the accepted observation. The exact artifact, deployment and evidence revisions are inputs to the source join and are retained as internal provenance. The projection includes neither private locators nor customer identifiers.
- A current discovery entitlement can return a summary with no current serving evidence. Missing evidence is `unknown`, expired evidence is `stale`, and conflicting or mismatched evidence is `withheld`. A negative qualification decision is `unqualified`, and a negative rights decision is `withheld`. An observed unavailability or a comparison-only release is `unavailable`. A serving record can be `available` only when all three qualification decisions are current and positive on the exact approved candidate. Accounts can withhold the entire response. Serving availability plus discovery authority grants no consumption.

The source is unmounted. The candidate operation name and result schema are inputs for the original Accounts and Cloud integration. No service ID or public route is registered by this module. The controlled fixtures include both a successful discovery of an available release and an unavailable result. No positive current production model availability is asserted by the source.

## Token units and cost evidence

| Unit | Measured quantity |
| --- | --- |
| Text input token | One token in the exact qualified serving runtime's native total for the model input, including instructions or context counted by that runtime. |
| Text output token | One token in the exact qualified text runtime's reported completion total for the same invocation. |
| Embedding token | One token in the exact qualified embedding runtime's reported input total. Vector dimensions and result rows are separate facts. |

The pricing denominator is one million units of the applicable class. Only a named, qualified adapter may attest that its counters represent full native totals. Cache subcounts are never added to a total. Missing, estimated, incompatible or malformed quantities stay unknown. A reported zero remains zero. Comparative evaluation carries no commercial token unit.

The pure token projector receives the normalized native counter names `prompt_tokens` and `completion_tokens` and the trusted `qualified-runtime-total` basis after the original evidence join. It does not establish the basis or treat a historical trace as final evidence. The owning adapter ties the report to the current tenant scope, original intent and Work attempt, immutable terminal/usage observation, exact model/runtime/release and metering source. Operations reconciles the estimate or provider/platform charge separately from token counts. A retained result read, replay of the same intent or recovery of the same effect creates no additional execution charge. An uncertain effect is resolved against its original observation before settlement.

This contract has no pricing or billing fields. Inference is measured independently of Automation and Agent Execution subscription allowances. Publishing conditional rates requires qualified serving economics and the recorded release authority. Prepaid balances and advanced reasoning remain inactive under their recorded gates.

Run the controlled examples with `node --test qualification/model-services.test.mjs`.
