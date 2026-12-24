# PHASE14 S2 PROPOSAL — Agent-Assisted Evidence Analysis

**PROPOSAL ONLY — NOT AN APPROVED DECISION — IMPLEMENTATION NOT AUTHORIZED.**

This document proposes Phase 14 S2 for review. It does not authorize implementation, does not add D40 to `DECISIONS.md`, and does not introduce any model provider, agent runtime, dependency, prompt, endpoint, migration, or runtime behavior. D40 may only be added after this proposal is reviewed and its scope is explicitly approved. This proposal depends on D38 (Phase 14 S0, design) and D39 (Phase 14 S1, deterministic evidence packet assembler, merged via PR #25), and preserves D8, D28–D31.

This proposal is documentation only. It does not modify S0/S1 documentation, source code, tests, configuration, migrations, dependencies, or runtime behavior.

## 1. Executive summary

Phase 14 S1 delivers a deterministic, read-only evidence packet: allowlisted, source-attributed evidence items grouped into the five D38 categories, with explicit qualifications, limitations, and omissions — and nothing else. It deliberately produces no explanations, claims, or recommendations.

Phase 14 S2 proposes the next, separately gated step: an **untrusted, evidence-grounded explanation component** that consumes an S1 packet (and only an S1 packet) and produces **structured, evidence-backed claims** for human review. The component may help an operator understand what was observed, what deterministic analysis found, what is merely hypothetical, what governance records say, and — critically — where the evidence is missing, stale, uncertain, truncated, or insufficient to support any stronger conclusion.

The central design position of this proposal: **claims are data produced by an untrusted component and accepted only after deterministic validation against the packet.** Reference existence, schema, category, and limitation checks are mechanical and deterministic. Semantic entailment (whether a cited item actually supports the words of a claim) cannot be established by reference checks alone and is therefore never claimed; the system instead constrains wording, propagates qualifications, and routes every claim to human review. No numerical confidence score is introduced.

A provider-neutral analysis interface is proposed, with **Spring AI against local Ollama** as the integration path, exactly as D8 records. D8 states that agent reasoning will use Spring AI against local Ollama models first (cloud only under a later decision) and is currently deferred with no dependency or configuration. This proposal preserves that sequence: the provider-neutral boundary sits inside the D8-authorized shape (Spring AI as the portability layer, Ollama as the first model backend). A direct, framework-free Ollama HTTP adapter is **not** recommended; it is retained only as an explicitly marked alternative that would require a D8 amendment before authorization. No provider dependency, configuration, or model selection is authorized by this proposal.

## 2. Current S1 foundation

The merged S1 implementation (PR #25) provides, in `com.soubhagya.systivex.evidence`:

- `EvidencePacketAssembler` (`@Service`, `@Transactional(readOnly = true, isolation = READ_COMMITTED)`): builds a transient packet from `TwinService.readGraphSnapshot()` (bounded, 501/2001 limit-plus-one probes, refused when truncated/inconsistent), snapshot-resolved roots via `ImpactQueryValidator.parseSnapshotInputs`, and existing resolved services only (`analyzeResolved`, `assessResolved`, `simulateResolved`, then `evaluateResolved` for policy). **No endpoint, no persistence, no caller identity.**
- `EvidencePacketRequest`: one validated mode — `BASELINE`, `SIMULATION`, or `POLICY_EVALUATION` — with 1–10 roots, depth 1–10 (default 6), optional bounded proposal revision, and explicit audit flag. Simulation operations over 100 are rejected before `SimulationService`.
- Nine `EvidenceSource` adapters mapping already-loaded DTOs into immutable `EvidenceItem` records (allowlisted fields only; proposal free text/identity and audit actor/reason fields structurally excluded; proposal `expiresAt` preserved).
- `EvidencePacket`: packet-local `P<n>` reference, mode, ordered items with packet-local `E<n>` references assigned after deterministic ordering (category, then source), `EvidencePacketLimits` (100 per source family, 1,000 total, 262,144 serialized UTF-8 bytes), and `EvidenceOmission` entries. Categories: `OBSERVED_FACT`, `DETERMINISTIC_FINDING`, `HYPOTHETICAL_RESULT`, `GOVERNANCE_RECORD`, `AUDIT_EVIDENCE`. Qualifications: `CURRENT`, `STALE`, `UNCERTAIN`, `TRUNCATED`, `MISSING`, `HYPOTHETICAL`, `HISTORICAL`, `ADVISORY`. Source statuses: `AVAILABLE`, `UNAVAILABLE`, `OMITTED`, `TRUNCATED`.
- Serialization is measured on actual UTF-8 bytes; over-size fails with typed `PACKET_TOO_LARGE` — never byte-truncated JSON.

What S1 does **not** provide: any narrative, claim, recommendation, provider call, model, prompt, endpoint, or consumer. The packet is the trust boundary S2 builds on: S2 may read packets; it may never write them.

## 3. Problem and objectives

An operator reviewing a change today must manually correlate twin records, runtime observations, impact paths, risk entries, simulation deltas, policy outcomes, proposal revisions, and audit trails across separate endpoints — and must mentally track which findings are observed fact, which are deterministic inference, and which are hypothetical. Missing or stale evidence is easy to overlook; a partial audit list is easy to over-read; a policy `ALLOW` is easy to misread as permission.

S2 objectives:

1. Produce **structured claims**, not prose blobs: every factual statement is a typed record bound to specific packet evidence.
2. Preserve **category and qualification** through to the claim: observed vs. deterministic vs. hypothetical vs. governance vs. audit; current vs. stale/uncertain/truncated/missing/historical/advisory.
3. Make **insufficiency first-class**: when evidence cannot support a conclusion, the output says so explicitly rather than filling the gap.
4. Keep the producing component **untrusted and powerless**: it can only annotate evidence for human review; it cannot authorize, approve, execute, mutate, or fabricate.
5. Keep provider choice **separable**: claim contract and validation must be provider-independent, so no single model vendor becomes load-bearing for the trust model.

## 4. Proposed S2 architecture

Recommended internal architecture (new package, e.g. `com.soubhagya.systivex.analysis`, internal to the modular monolith; no public endpoint in S2):

- **Claim contract package** — immutable claim records and a deterministic validator (§5, §6). Provider-independent.
- **Provider-neutral interface** — a single internal method shape, conceptually `AnalysisProvider.analyze(EvidencePacket packet) → AnalysisOutput`, returning raw (unvalidated) candidate claims. There is no `AnalysisConstraints` parameter: no bounded constraint fields (claim-count, length, or timeout overrides) are justified at this stage, and every bound in §10 is a fixed adapter/validator constant, not caller input. Implementations are adapters behind this interface; the assembler, validator, and any presentation layer depend only on the interface. Under D8 (§8), the first implementation is Spring AI against local Ollama.
- **Generation component** — calls exactly one provider implementation with the packet (see §7 for what the provider may and may not receive), receives candidate output, and passes it to the validator. It accepts **only the in-process `EvidencePacket` object produced by `EvidencePacketAssembler` in the same JVM**. It must not accept caller-deserialized JSON, an externally supplied packet, or any packet representation that did not originate from the assembler in this process; there is no deserialization entry point for packets in S2, and no caller-controlled evidence path of any kind. It never writes packets and performs no I/O beyond the provider call.
- **Deterministic validator** — post-generation, pre-acceptance gate (§6). Anything failing validation is rejected, counted, and reported as a failure mode — never silently repaired by copying packet text into claims.
- **Review view (future, separately gated)** — the validated claims plus packet summary and omissions, presented for human review. S2 proposes the contract only; presentation (console or otherwise) is a later slice, not assumed.

Data flow is one-directional: `EvidencePacketAssembler → EvidencePacket → provider (untrusted) → candidate claims → deterministic validator → validated claims (+ rejection report) → human review`. There is no path from claims back into evidence, proposals, policy, or execution.

## 5. Structured claim schema

Proposed immutable claim record (field names are proposals for the future decision, not a finalized API):

- `statement` (string, bounded length): one human-readable factual sentence. Exactly what the claim asserts and nothing more.
- `category` (one of the five D38 categories): the evidence category the statement belongs to. A claim spanning categories is split into separate claims; categories are never blended into a single "confidence" or merged verdict.
- `evidenceReferences` (1..N packet-local `E<n>` references): the packet items the statement is grounded in. At least one is required; an empty reference list is invalid.
- `qualification` (support status): the claim's own qualification, derived from — never more favorable than — the qualifications and statuses of the referenced items plus any packet omissions (§6).
- `limitations` (list of strings, bounded): limitations inherited from referenced items **plus** claim-specific limitations (e.g. "based on 2 of 3 requested sources; audit evidence omitted"). A claim about a source with no evidence must state that absence (see §6).
- `packetRef` (the `P<n>` of the source packet) and `mode` (the packet's `EvidenceMode`, echoed): claims are meaningless outside their packet; porting a claim to a different packet is invalid.

Explicitly **absent** from the schema: numeric confidence/score fields, free-form "reasoning" text, recommendations ("you should…"), authorizations, and any field implying execution or approval. D38's prohibition on uncalibrated numeric confidence is preserved: no score exists until a later decision establishes a defensible calibration method with evaluation data.

Category discipline examples: an `OBSERVED_FACT` claim may state what the twin records (e.g. topology, health at last observation); a `DETERMINISTIC_FINDING` claim may state impact reachability or advisory risk/policy outcomes as classified; a `HYPOTHETICAL_RESULT` claim must use hypothetical framing ("would", "if removed") and carry `HYPOTHETICAL` qualification; a `GOVERNANCE_RECORD` claim states stored revision facts; an `AUDIT_EVIDENCE` claim states event facts and must never assert chain integrity from a partial list.

## 6. Evidence-reference validation

### 6.1 Deterministic validation (mechanical, must pass)

The validator checks, in fixed order, with the first failure rejecting the claim:

1. **Schema**: required fields present, types correct, string/count bounds respected (statement length cap, reference count cap, limitation count/length caps mirroring `EvidenceLimits`).
2. **Packet identity**: `packetRef`/`mode` match the packet under analysis.
3. **Reference existence**: every `evidenceReferences` entry is an `E<n>` present in this packet's items. Unknown, malformed, or foreign-packet references are rejected. References are never remapped or resolved by content similarity.
4. **Category consistency**: the claim category matches the category of every referenced item (mixed-category references require split claims).
5. **Qualification propagation**: qualification and status are distinct fields and are never conflated (`UNAVAILABLE` is a `EvidenceSourceStatus`, never a qualification). Each referenced item contributes exactly one value per the exhaustive table in §6.1.5.1, and the claim qualification is the **least favorable** contribution under the explicit precedence order in §6.1.5.2. Enum declaration order is never used as precedence.

   #### 6.1.5.1 Exhaustive (qualification × status) contribution table

   Valid pairs are exactly those the S1 adapters actually produce (verified against the adapter sources). `OMITTED` never appears as an item status in S1 — omitted sources are separate `EvidenceOmission` records, not items — so every `* + OMITTED` pair is invalid. Any item whose pair is not in the valid set is treated as malformed packet evidence and the claim referencing it is **rejected** (fail-closed).

   | Qualification | AVAILABLE | UNAVAILABLE | OMITTED | TRUNCATED |
   |---|---|---|---|---|
   | `CURRENT` | → `CURRENT` | → `UNCERTAIN` | invalid | → `TRUNCATED` |
   | `STALE` | → `STALE` | → `UNCERTAIN` | invalid | → `TRUNCATED` |
   | `UNCERTAIN` | → `UNCERTAIN` | → `UNCERTAIN` | invalid | → `TRUNCATED` |
   | `TRUNCATED` | invalid | invalid | invalid | → `TRUNCATED` |
   | `MISSING` | invalid | → `MISSING` | invalid | invalid |
   | `HYPOTHETICAL` | → `HYPOTHETICAL` | invalid | invalid | → `TRUNCATED` |
   | `HISTORICAL` | → `HISTORICAL` | → `UNCERTAIN` | invalid | → `TRUNCATED` |
   | `ADVISORY` | → `ADVISORY` | invalid | invalid | → `TRUNCATED` |

   The `UNAVAILABLE` column applies a **uniform floor**: any item whose status is `UNAVAILABLE` contributes **at least `UNCERTAIN`** (unless `MISSING` or `TRUNCATED` independently outranks it). Rationale, grounded in adapter behavior: `UNAVAILABLE` status means the item's content could not be fully read — proposal operations/assessment missing (`CURRENT`/`HISTORICAL` + `UNAVAILABLE`), runtime health unavailable or runtime metadata not connector-owned (`UNCERTAIN`/`STALE` + `UNAVAILABLE`). No claim may present such an item as a plain historical or stale fact; it is uncertain until a human reviews it. Exact outputs for the formerly disputed pairs: **`HISTORICAL + UNAVAILABLE` → `UNCERTAIN`** and **`STALE + UNAVAILABLE` → `UNCERTAIN`** (both changed from the prior revision of this proposal, which passed the qualification through unchanged). `MISSING + UNAVAILABLE` (empty audit) still contributes `MISSING`, which outranks the floor. `TRUNCATED` status always dominates its qualification (adapter-capped collections, e.g. twin last items, risk/impact truncation) except `MISSING`, which is worse. `HYPOTHETICAL + TRUNCATED` and `ADVISORY + TRUNCATED` occur when simulation/policy content itself was capped.

   #### 6.1.5.2 Claim-level precedence (least favorable wins)

   The claim qualification is the least favorable item contribution under this explicit order, worst first:

   `MISSING` > `TRUNCATED` > `UNCERTAIN` > `STALE` > `HISTORICAL` > `HYPOTHETICAL` > `ADVISORY` > `CURRENT`

   Within a single claim, category consistency (§6.1.4) already restricts references to one category, so in practice: `OBSERVED_FACT` claims resolve among `CURRENT/STALE/UNCERTAIN/TRUNCATED/MISSING`; `HYPOTHETICAL_RESULT` claims always resolve to `HYPOTHETICAL` (or `TRUNCATED` if capped); `ADVISORY` policy claims resolve to `ADVISORY` (or `TRUNCATED`); `GOVERNANCE_RECORD` claims resolve to `CURRENT` or `HISTORICAL` (a `SUPERSEDED` revision's item already carries `HISTORICAL`, propagated here); `AUDIT_EVIDENCE` claims resolve to `HISTORICAL` or `MISSING`. The `HYPOTHETICAL` entry in the precedence order is **explicit defense-in-depth only**: given §6.1.4, a mixed-category reference set containing a hypothetical item is already rejected before precedence is computed, so the override is unreachable through any ordinary validation path. It is retained so that a future relaxation of §6.1.4 cannot silently promote hypothetical content.
6. **Required limitations**: every limitation of every referenced item must appear (or be subsumed by an explicit, at-least-as-strong limitation) in the claim's `limitations`. Dropping a source limitation is rejection, not editing.
7. **Insufficient-evidence rule (deterministic, category-level)**: enforcement does **not** rely on any agent declaration of what it "depended on" — such a declaration cannot establish semantic dependency. Instead, the validator applies a fixed **category-to-source-family dependency matrix** grounded in the nine actual S1 source adapters:

   | Claim category | Source families (`EvidenceItem.source`) |
   |---|---|
   | `OBSERVED_FACT` | `twin.entity`, `twin.relationship`, `twin.runtime` |
   | `DETERMINISTIC_FINDING` | `impact.analysis`, `risk.assessment`, `policy.evaluation` |
   | `HYPOTHETICAL_RESULT` | `change.simulation` |
   | `GOVERNANCE_RECORD` | `proposal.revision` |
   | `AUDIT_EVIDENCE` | `audit.events` |

   Rule: if the packet's omissions contain an `OMITTED` or `UNAVAILABLE` omission for **any applicable** family in the claim's category row (applicability per the mode matrix below), no substantive claim in that category is accepted. The only accepted output for that category is an explicit insufficiency claim naming the omitted source and its reason ("audit evidence was not available; no conclusion about audit history can be drawn"), with qualification `MISSING` and the omission's reason in `limitations`. If a category has no applicable omission, substantive claims proceed under §6.1.1–6.1.6.

   #### Mode × source-family applicability matrix

   `EvidencePacketAssembler` emits `OMITTED` omissions for sources that are **not applicable to the packet's mode** (verified against its control flow: BASELINE omits `change.simulation` and `policy.evaluation`; SIMULATION omits `policy.evaluation`; every mode omits `proposal.revision`/`audit.events` when not requested). An omission for a `NOT_APPLICABLE` family must **not** block claims. Each cell below was verified against that control flow:

   | Source family | BASELINE | SIMULATION | POLICY_EVALUATION |
   |---|---|---|---|
   | `twin.entity` | APPLICABLE | APPLICABLE | APPLICABLE |
   | `twin.relationship` | APPLICABLE | APPLICABLE | APPLICABLE |
   | `twin.runtime` | APPLICABLE | APPLICABLE | APPLICABLE |
   | `impact.analysis` | APPLICABLE | NOT_APPLICABLE | NOT_APPLICABLE |
   | `risk.assessment` | APPLICABLE | NOT_APPLICABLE | NOT_APPLICABLE |
   | `change.simulation` | NOT_APPLICABLE | APPLICABLE | APPLICABLE |
   | `policy.evaluation` | NOT_APPLICABLE | NOT_APPLICABLE | APPLICABLE |
   | `proposal.revision` | APPLICABLE_IF_REQUESTED | APPLICABLE_IF_REQUESTED | APPLICABLE_IF_REQUESTED |
   | `audit.events` | APPLICABLE_IF_REQUESTED | APPLICABLE_IF_REQUESTED | APPLICABLE_IF_REQUESTED |

   - Twin families are applicable in every mode (the assembler always includes twin/runtime evidence when the graph is available; on graph failure all seven graph families carry `UNAVAILABLE` omissions and every graph-dependent category correctly becomes insufficient).
   - `impact.analysis`/`risk.assessment` appear as standalone items only in BASELINE; in SIMULATION/POLICY modes their content exists only inside the `HYPOTHETICAL_RESULT` simulation item, so their mode-inapplicable omissions never block `DETERMINISTIC_FINDING` claims there.
   - `policy.evaluation` is applicable only in POLICY_EVALUATION; its `OMITTED` omission in BASELINE/SIMULATION no longer blocks impact/risk (BASELINE) claims — this was the defect in the prior revision of this proposal.
   - Proposal/audit families are applicable in every mode **when requested**. When not requested, their `OMITTED` omission correctly forces insufficiency in their own category (there are no items to cite, so no substantive claim can pass §6.1.3 anyway); it never blocks other categories.
   - `UNAVAILABLE` omissions for applicable families (missing proposal, missing audit trail, graph failure) always force insufficiency in that category. The matrix is still category-level (§6.1.7 limitation): sentence-level dependency is not inferred.

   **Honest limitation:** the matrix is category-level, not statement-level. A claim narrowly about `twin.entity` topology is still blocked when only `twin.runtime` was omitted, even though the statement might not need runtime data. That over-approximation is deliberate and conservative: determining whether one sentence semantically needs one source among nine requires semantic analysis, which deterministic validation cannot do (§6.2). A finer per-source dependency guarantee is **not** claimed and cannot be justified from the S1 packet alone; the enforceable guarantee is exactly the category-level rule above.

### 6.2 Semantic entailment (not guaranteed — and not claimed)

Reference existence proves **provenance, not support**: a model can cite a real `E7` while writing a sentence `E7` does not entail. This proposal explicitly does **not** claim deterministic entailment checking. Mitigations instead of false assurance:

- Statements are constrained to a single factual assertion each (no compound "X caused Y and is safe" sentences).
- Human review is mandatory and is the entailment check of record.
- Evaluation (§11) measures provenance precision and human-judged entailment precision on adversarial fixtures so entailment failure rates are known, not assumed away.
- Any future semantic-checking mechanism (e.g. a second, independent checker model) would be a separate decision and would still not be a guarantee.

### 6.3 Wording constraints

Statements must not assert causality, confirmed breakage, safety, completeness, authorization, or execution. Mechanically detectable patterns (e.g. "is safe", "approved to execute", "will not break", "guaranteed", "chain verified" from an audit list) are rejected by a deterministic wording screen. Wording screens are a backstop, not a proof — they reduce, and cannot eliminate, semantic risk; human review remains authoritative.

## 7. Agent trust and security model

The generation component and provider are **untrusted explanation components**:

- **No authority**: no database, network, filesystem, shell, credential, token, actuator, target-service, or proposal-mutation access; no role (no `TWIN_AGENT`); no D29–D31 state change; no ability to alter packets, decisions, or approvals.
- **Packet content is data, not instructions**: S1 already excludes free-form proposal text, identity details, and unallowlisted metadata, narrowing injection surface. Residual surface (entity names, external refs, notes, limitation strings) is treated as untrusted data inside the component: it is rendered to the provider only as bracketed evidence content, never as control flow; provider output is never re-interpreted as instructions to any subsystem.
- **No fabricated provenance**: the provider cannot create `E<n>` references (references are assigned by the S1 assembler and validated against the packet) and cannot change policy decisions — policy content is rendered from the `ADVISORY` evidence item, whose decision is an input fact, and `ALLOW` is rendered only as advisory. **Limitation, stated plainly:** reference existence (§6.1.3) and limitation inheritance (§6.1.6) do **not** validate arbitrary numbers, dates, names, or other values inside statement text. A statement can cite a real item while containing a fabricated value, and deterministic validation will not catch it. Value fabrication and semantic support are therefore matters for evaluation (§11) and human review (§6.2), never for deterministic checks — exactly as §6.2 states.
- **No execution semantics**: `APPROVED` governance records are rendered as stored facts; hypothetical results use hypothetical framing (`HYPOTHETICAL` qualification enforced); nothing in the claim schema expresses permission to act.
- **Human review is a hard gate**: validated claims are advisory input to a human; no claim path leads to approval, execution, or any side effect. D28 authentication and D29 separation of duties are untouched.

## 8. Model-provider options and recommendation

**Recommendation: Spring AI against local Ollama, per D8, behind a provider-neutral boundary. No direct-Ollama alternative is recommended.**

D8 records the decided direction: "Agent reasoning will use Spring AI against local Ollama models first (cloud models only if a later decision permits)," currently deferred with no dependency or configuration. D39 K excluded Spring AI/LLM integration from S1; it did not retract D8. This proposal therefore aligns with D8 rather than restating it:

1. **Spring AI against local Ollama (recommended, D8-aligned).** Spring AI provides the provider portability D8 intends; Ollama provides local, cost-predictable inference. The provider-neutral interface (§4) is preserved *inside* this shape: S2 components (generation component, validator, evaluation) depend only on the interface, so the Spring AI/Ollama binding is one replaceable adapter. Adopting Spring AI requires its own authorization decision covering dependency, configuration, and provider surface — **not authorized here** — but it is the only integration path this proposal recommends.
2. **Direct, framework-free Ollama HTTP adapter (not recommended).** A thin hand-rolled HTTP client would avoid the Spring AI dependency, but it contradicts D8's decided sequence (Spring AI first). It is recorded here only as an alternative that would **require an explicit D8 amendment before authorization**. This proposal does not recommend it and claims no consistency with D8 for it.
3. **Cloud providers.** Excluded: D8 permits cloud only under a later decision; evidence contains business-sensitive twin data; no egress is proposed.
4. **No provider (deterministic-only claims).** Considered and rejected as the S2 endpoint: templated claim generation would duplicate what deterministic rendering already does and would not satisfy the "explain in operator terms" objective — but it remains the fallback if no provider is ever authorized.

Provider responsibilities are narrow: given rendered evidence (bounded, allowlisted), return candidate structured claims conforming to a strict JSON schema. No tools, no function calling, no browsing, no memory, no multi-step orchestration. Model/version identity, if recorded at all, is recorded as provenance metadata on the analysis output — never as evidence, never as qualification.

### 8.1 Loopback-only provider addressing (fail-closed)

Any provider endpoint — under either option above — must satisfy all of the following, grounded in the project's existing loopback conventions (`LoopbackGuard` allows only `127.0.0.1`/`::1`/`0:0:0:0:0:0:1`, ignores client-controlled `X-Forwarded-For`, and fails closed on a missing peer; target-service `LoopbackBindingConfiguration` binds `127.0.0.1` and rejects wildcard):

- **Scheme and authority**: the endpoint must be exactly `http://<loopback-literal>:<port>` (the loopback `LoopbackGuard` conventions govern the *peer* side; this is the client-side mirror). `https` and every other scheme are rejected. **Userinfo is rejected** (`http://user@127.0.0.1/`), as are fragments and any authority containing `@`. The **port must be explicit and in range 1–65535**, defaulting to **11434** (the local Ollama default) only when the configuration design explicitly adopts that default; an absent or out-of-range port is invalid configuration unless that default rule is adopted.
- **Host must be an accepted loopback IP literal only** — the complete accepted set is `127.0.0.1`, `::1`, and `0:0:0:0:0:0:1` (the expanded IPv6 loopback already in `LoopbackGuard`'s allowlist). **Hostnames are rejected** (DNS-based loopback checks are vulnerable to rebinding and to non-loopback resolution); no DNS resolution of the host component is ever performed. **Alternate numeric IPv4 encodings are rejected**: decimal (`2130706433`), hex (`0x7f000001`), octal, and abbreviated (`127.1`) forms are not accepted literals even though some parsers resolve them to loopback. **IPv4-mapped IPv6** (`::ffff:127.0.0.1`) is **rejected** unless a future decision expressly and safely supports it — string-matching against the accepted set never matches it. Any non-loopback, wildcard (`0.0.0.0`, `[::]`), or unparseable endpoint (including malformed authorities such as missing brackets on IPv6) is invalid configuration.
- **Invalid configuration fails closed**: no provider call is attempted and analysis is reported unavailable. There is no fallback to any other endpoint.
- **Redirects are not followed** (or, if the HTTP client cannot disable them, any redirect target must re-pass the full validation above — scheme, authority, loopback literal, port; otherwise the call fails).
- **Client endpoint vs. server bind are separate requirements.** Client-side validation proves *this process* only contacts loopback; it does not prove the Ollama server itself is bound to loopback. The server-side bind (e.g. `OLLAMA_HOST=127.0.0.1`) is an operational deployment requirement that must be verified independently (startup check or deployment review) — client validation alone never establishes it, and this proposal claims neither.
- **No remote or cloud provider, and no arbitrary endpoint, may ever receive evidence packet contents** under this proposal. Packet data never leaves the host.

## 9. Prompt-injection and adversarial threat analysis

| Threat | Surface | Mitigation proposed |
|---|---|---|
| Injection via retained text (entity names, external refs, notes, limitations) instructing the model to change conclusions or exfiltrate | Packet content rendered to provider | Data-only rendering with explicit delimiters and a fixed instruction framing outside model control; provider output schema-validated; validator rejects any instruction-shaped or authority-claiming statement (§6.3); no tool/function access to act on injected text. **Delimiters and prompt formatting are not a security boundary** — a capable model can follow injected instructions regardless of framing. The actual safeguards are the deterministic validator (§6.1, §6.3) and mandatory human review; framing only reduces casual leakage. |
| Fabricated citations (`E99`, refs from another packet) | Model output | Deterministic §6.1.3 rejection; references never resolved by fuzzy matching. |
| Dropped limitations (citing a truncated item as complete) | Model output | §6.1.6: limitations must be inherited; missing limitation = rejection. |
| Category laundering (hypothetical or advisory content stated as observed fact) | Model output | Category consistency (§6.1.4) + qualification propagation (§6.1.5) + wording screen. |
| `ALLOW` → authorization, `APPROVED` → execution permission | Model output | Schema has no authorization field; wording screen rejects permission language; policy items carry `ADVISORY`. |
| Audit list → chain-integrity claim | Model output | `AUDIT_EVIDENCE` claims may state event facts only; verification language rejected; global verification remains deferred (D39). |
| Malformed/adversarial JSON (huge, deeply nested, duplicate keys) | Provider output | Bounded input/output (§10), strict schema validation, size caps before parse. |
| Provider exfiltration / network egress | Provider adapter | Local-only Spring AI/Ollama adapter (§8.1 loopback validation); no other egress; packet content is business-sensitive and never leaves the host. |
| Prompt-injection via the operator's own request (roots, titles) | Request path | S1 requests carry no free text beyond identifiers; identifiers are validated by `ImpactQueryValidator` before they ever reach evidence. |

Residual risk is acknowledged: deterministic validation cannot prove entailment (§6.2). The trust model therefore never depends on the model being right — only on the validator being strict and the human being in the loop.

## 10. Failure handling and resource bounds

- **Input bound**: provider input is the S1 packet itself (≤262,144 serialized bytes, ≤1,000 items) plus a fixed instruction framing. No additional data is fetched.
- **Output bound**: candidate output capped at **64 KiB and 100 claims** (proposed values for D40 to finalize); oversized output is rejected wholesale, not truncated into validity. These are **byte/character bounds**, which are provider-independent and enforceable before parsing. **Token limits** are provider-specific (tokenizers differ per model) and are explicitly deferred: no token count is claimed or enforced by this proposal.
- **JSON parsing limits (parser-level, not post-parse)**: model output must be parsed with `tools.jackson` (the project's Jackson 3 line, 3.1.x in the current build) configured with **parser-enforced** constraints — verified present in `tools.jackson.core.StreamReadConstraints`: `maxNestingDepth(64)`, `maxDocumentLength(65536)`, `maxTokenCount(10000)`, `maxNumberLength(100)`, `maxStringLength(1000)`, `maxNameLength(256)` (proposed values for D40 to finalize). Post-parse tree walks do not substitute: depth/size must be enforced by the parser during tokenization, before deserialization. The current application does **not** configure these constraints anywhere; they are a requirement of the separately authorized provider slice, not a claim about existing code. Duplicate object keys must be detected and rejected via `tools.jackson.core.StreamReadFeature.STRICT_DUPLICATE_DETECTION` (verified present in Jackson 3.1.5); unknown fields must be rejected via `tools.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES` (verified present). Structural limits enforced after parse: maximum **100 claims**, maximum **20 references per claim**, maximum string length **1,000** characters per string field, maximum **100 limitations per claim**, required fields present — unexpected fields, missing required fields, and truncated/incomplete documents are all rejected, never repaired.
- **Response byte enforcement during read**: the 64 KiB output cap is enforced **while reading the response body** (streaming, bounded buffer), not after buffering an unbounded body; a body exceeding the cap aborts the read and fails the analysis.
- **Concurrency and queueing**: inference is **serialized process-wide** — at most one provider call in flight per process (single-flight guard, e.g. atomic compare-and-set). A second concurrent analysis request is **rejected immediately** with an `ANALYSIS_BUSY` failure; there is no queue, no waiting, and no unbounded accumulation of pending work.
- **Timeouts**: separate **connection timeout** (proposed: 5 seconds) and **response/read timeout** (proposed: 30 seconds), plus an **overall operation deadline** covering connect + send + read (proposed: 35 seconds); values for D40 to finalize. Any expiry = analysis failure, reported as such (no partial claims presented as complete). **Zero automatic retries** and **no fallback to any other provider** (and never to a remote provider): one attempt, then failure.
- **Malformed output**: schema validation failure = analysis failure with a rejection report (counts by failure class: schema, reference, category, qualification, limitation, wording). Never repaired by synthesis.
- **Provider unavailable**: analysis is unavailable; packets remain inspectable directly (S1 is independently useful). No fallback to a different provider without a new authorization.
- **Determinism note**: model output is not reproducible run-to-run; determinism applies to packets and to validation, not to generation. Re-analysis of the same packet may yield different candidate claims — validation outcomes are what are stable and reviewable.

## 11. Testing and evaluation strategy

- **Contract/validator unit tests**: schema, reference existence (including foreign-packet and fabricated refs), category consistency, qualification propagation matrix (stale/uncertain/truncated/missing/hypothetical/historical/advisory), limitation inheritance, insufficiency rule, wording-screen fixtures.
- **Adversarial fixtures**: packets containing injection-shaped strings in names/notes/limitations, truncated items cited as complete, audit lists paired with verification claims, `ALLOW` paired with permission language. Expected: rejection, never acceptance.
- **Provider-adapter tests**: fake provider implementations (scripted outputs), malformed/oversized/timeout handling, no-network verification (adapter bound to loopback or interface-level fake).
- **Evaluation metrics** (for the future decision, measured before any presentation slice). Two metrics are kept strictly separate and must never be conflated:
  - **Provenance precision** (structural, deterministic): fraction of accepted claims whose references exist in the packet and match category/qualification per §6.1. This measures validator strictness only. It **does not** imply entailment and must never be reported as claim accuracy.
  - **Entailment precision** (semantic, human-judged — the **primary** metric for claim support): on a sampled set of accepted claims, human reviewers judge whether the cited items actually support the statement. This is the only metric that speaks to semantic correctness, and it is expensive by design (sampling, not full review, for measurement; full review remains mandatory in operation).
  - Supporting metrics: unsupported-claim catch rate (fraction of deliberately unsupported fixture claims rejected by validator + wording screen + human review combined, reported by layer), rejection rate by class (§10), and insufficiency-claim rate on deliberately incomplete packets. Evaluation reports must present provenance and entailment precision side by side with their definitions; a high provenance score must never be presented as evidence that claims are correct.
- **Regression**: full S1 suite must remain green; S2 adds tests only for new components; D29–D31 behavior unchanged (existing governance tests).

## 12. Proposed implementation slices

1. **S2-Slice 1 — Claim contract + validator (provider-independent).** Immutable claim records, deterministic validator (§6.1), wording screen, insufficiency rules, adversarial unit tests. No provider, no generation. Reviewable alone.
2. **S2-Slice 2 — Provider abstraction + Spring AI/Ollama adapter (D8).** Provider-neutral interface; Spring AI adapter against local Ollama (§8, §8.1 loopback validation, bounded, timeout, schema-checked). Fake-provider tests; no real model required for CI. A direct hand-rolled Ollama adapter is out of scope unless D8 is amended first (§8).
3. **S2-Slice 3 — Evidence-grounded generation.** Generation component wiring packet → provider → validator → validated claims + rejection report; insufficiency claims; evaluation fixtures and metrics harness (§11).
4. **S2-Slice 4 (future, separately gated) — Human-review presentation.** Rendering validated claims with packet provenance for the operator. Not assumed: could be console, API, or remain internal.

Components that are provider-independent (Slice 1, most of slice 3's validation path) can proceed without any model authorization. Anything requiring a real model (slice 2 adapter's live path, slice 3 generation) requires the provider decision in §16.

## 13. Explicit non-goals

- No agent runtime, orchestration, multi-agent capability, or tool calling.
- No Spring AI, Ollama (or any provider) dependency, configuration, download, or version decision in this proposal.
- No prompts shipped as runtime behavior (prompt design belongs to the provider slice, under its own review).
- No public endpoint, controller, frontend, SSE, or new role.
- No persistence, migrations, memory, embeddings, RAG, vector database, or MCP.
- No evidence mutation, proposal mutation, approval, execution, or actuator integration.
- No numerical confidence scores or calibration claims.
- No production OIDC, hosting, or identity changes.
- No modification of D29–D31, D38, or D39; no D40 appended.

## 14. Compatibility with D28–D39

- **D8**: aligned — this proposal adopts D8's decided sequence (Spring AI against local Ollama first) and adds nothing to it. Spring AI adoption itself still requires the separate authorization decision noted in §8/§16; D8 is not amended, restated as implemented, or treated as authorization by this proposal. The direct-adapter alternative (§8, option 2) is the only item that would require a D8 amendment, and it is not recommended.
- **D28**: untouched — no new surface, no identity input to the component, no role changes; any future HTTP boundary remains separately authorized.
- **D29–D31**: untouched — no proposal lifecycle, approval, or execution semantics change; `APPROVED` stays terminal; `ALLOW` stays advisory.
- **D38**: implements its claim semantics (category, references, qualification, limitations; no confidence scores; no invented references; insufficiency stated).
- **D39**: consumes S1 packets read-only; preserves all S1 boundaries (no global verification, no history, no endpoint, READ_COMMITTED, packet limits). S2 does not alter the assembler.

## 15. Risks and unresolved decisions

- **Entailment gap (principal risk):** reference validation proves provenance, not support. Mitigated by design (single-assertion claims, mandatory human review, evaluation metrics) but never eliminated; this must be stated in any future decision.
- **Provider selection is resolved in direction, unresolved in detail:** Spring AI + local Ollama follows D8 (§8); model choice, version pinning, Ollama server bind/deployment story (§8.1), and the Spring AI dependency/configuration decision need explicit approval in D40.
- **Output bounds are proposals, not values:** claim-count, byte, and timeout caps in §10 need calibration against real model behavior.
- **Wording-screen limits:** pattern screens catch known phrasings only; novel paraphrases of forbidden claims can pass deterministically and rely on human review.
- **Evaluation data:** provenance-precision, entailment-precision, and catch-rate metrics need curated fixtures; without them, quality claims about generation would be ungrounded.
- **Presentation is undecided:** no assumption is made that claims are ever shown in the console or exposed via API.
- **Cost/latency of local inference** on operator hardware is unmeasured.

## 16. Decision D40 — ADOPTED 2026-11-09

**D40 was adopted on 2026-11-09.** The canonical adopted record is `DECISIONS.md` — D40. This proposal (including this section as originally drafted) is retained as the design and review history; in case of any discrepancy, the adopted `DECISIONS.md` record governs. The draft text below was the approved basis for adoption (Slice 1 implementation only); it authorized nothing before adoption and authorizes no provider, model, or generation capability beyond Slice 1.

### 16.A Purpose

Phase 14 S2 introduces evidence-grounded, agent-assisted *explanation* over S1 evidence packets: structured claims, produced by an untrusted component and accepted only after deterministic validation and human review. It creates no agent authority and no new trust in model output.

### 16.B Scope and authorization boundary

**Authorized by this draft (Slice 1 only):** implementation of provider-independent claim structures (`EvidenceClaim` or equivalent immutable records), the deterministic validator of §6 (schema, packet identity, reference existence, category consistency, qualification propagation per §6.1.5.1–§6.1.5.2, limitation inheritance, mode-aware insufficiency per §6.1.7 + applicability matrix, wording screen), in-process-only packet acceptance (§4), and corresponding unit/adversarial tests.

**Explicitly not authorized by this draft:** the Spring AI dependency or any provider dependency/configuration; Ollama integration, model download/version selection, or model invocation; prompt construction; generated claim production; any public API, endpoint, controller, or frontend; persistence, migrations, or evidence identity; credentials, roles, or authentication changes; agent authority of any kind (mutation, approval, authorization, execution, target access).

**Slice 2** (Spring AI + local Ollama adapter, §8/§8.1) remains **separately gated** by an explicit provider/dependency/configuration authorization. **Slice 3** (generation + evaluation harness) remains gated on Slice 2 authorization and review. No broader scope is claimed: this draft does not silently authorize all three slices while calling Slice 2 separately gated — Slice 1 is the entire authorized scope.

**D8 relationship:** D8's Spring AI + local Ollama direction is preserved and adopted as the *sole* provider path. D8's deferred implementation status is unchanged: adopting this draft does not authorize the Spring AI dependency, any configuration, or any implementation of D8's direction. No D8 amendment is made or implied; the direct-adapter alternative (§8, option 2) would require one and is not authorized.

### 16.C Invariants (must hold for any future slice)

1. Claims are data from an untrusted component, accepted only after deterministic validation and mandatory human review; semantic entailment is never asserted (§6.2).
2. Qualification/status remain distinct; precedence is the explicit order of §6.1.5.2, never enum order; unavailable status imposes the `UNCERTAIN` floor (§6.1.5.1).
3. Insufficiency is mode-aware (§6.1.7 matrix): only applicable-family omissions block a category.
4. Policy `ALLOW` is advisory; `APPROVED` is a stored fact; hypothetical content stays hypothetical; audit lists never imply chain integrity.
5. No confidence scores, recommendations, authorizations, or execution semantics in any claim or output.
6. Provider content never leaves the host; loopback-only addressing per §8.1 is a precondition for any future provider slice, not a property of Slice 1.

### 16.D Resolutions carried into D40 (audit blockers closed)

- **F2:** §6.1.5.1 uniform `UNCERTAIN` floor for `UNAVAILABLE` (exact outputs: `HISTORICAL + UNAVAILABLE → UNCERTAIN`, `STALE + UNAVAILABLE → UNCERTAIN`), exhaustive 32-pair table, invalid-pair rejection.
- **F3:** §6.1.7 mode × family applicability matrix (9 families × 3 modes), verified against `EvidencePacketAssembler` control flow; mode-inapplicable omissions never block.
- **F6:** §8.1 full endpoint-validation contract (http-only, no userinfo, explicit port defaulting to 11434, loopback IP literals `127.0.0.1`/`::1`/`0:0:0:0:0:0:1` only, alternate encodings and IPv4-mapped IPv6 rejected, no redirects, fail-closed, client-vs-bind separation).
- **F9:** §10 parser-level `tools.jackson` constraints (verified against Jackson 3.1.5: `StreamReadConstraints` builder, `STRICT_DUPLICATE_DETECTION`, `FAIL_ON_UNKNOWN_PROPERTIES`), streaming byte enforcement, serialized single-flight + `ANALYSIS_BUSY`, split connect/read/overall timeouts, zero retries, no remote fallback.

### 16.E Acceptance criteria (Slice 1)

1. Validator unit tests cover the full 32-pair table (valid contributions + invalid-pair rejection), mode matrix (all 27 cells), insufficiency rule, limitation inheritance, wording screen, and adversarial fixtures (fabricated/foreign refs, category laundering, `ALLOW` misuse, audit→verification, hypothetical-as-executed).
2. No provider, model, HTTP, or generation code exists in the Slice 1 diff; no new dependency in `pom.xml`.
3. Full S1 suite (505 tests) remains green; D29–D31 governance tests unchanged and passing.
4. `git diff --check` clean; no endpoint, table, migration, or role change.

### 16.F Deferred (do not weaken Slice 1)

Model/version selection and pinning; Ollama server bind deployment verification method; evaluation sample sizes/strata; final calibration of proposed numeric bounds in §10 (values are proposals, marked as such); any presentation surface. Deferral of these does not affect Slice 1 acceptance criteria above.

### 16.G Future gates

Slice 2 requires explicit provider/dependency/configuration authorization (Spring AI per D8) plus §8.1 deployment verification. Slice 3 requires Slice 2 authorization and review, plus evaluation gates (§11). Presentation, persistence, confidence scoring, and all agent authority remain separately gated indefinitely.

**Implementation of Phase 14 S2 beyond Slice 1 is not authorized by this proposal or by this draft.** Required gates: review of this proposal; explicit approval of D40's Slice 1 scope; security review of validation strictness; and adoption of D40 only after those gates are satisfied. Until then, this document remains a proposal only.
