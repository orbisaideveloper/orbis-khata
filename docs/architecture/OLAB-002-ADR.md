# ADR OLAB-002-A | Isolated architecture-as-code pilot

**Decision record status:** locally implemented pilot under the exact OLAB-002 preparation instruction; integration, publication and mandatory enforcement are not approved by this record. **Supersedes:** none. The historical decision log remains [docs/DECISIONS.md](../DECISIONS.md). Owner policy and release sequencing remain in [OLAB-001](https://docs.google.com/document/d/1-qbdfIiWw-UvPN47dV4-sLzKuz4C7mRvgtiSyLxx5vg/edit).

## Context and disposition

The same release needs both immutable source recovery and accurate, growing architecture maps. OMAIR and Test-with-Change already own stable feature, control and test declarations; static extraction can assist review but cannot establish accounting behavior, effective authorization, or runtime coverage by itself.

Use a small local structural generator over exact Git inputs; preserve versioned owner-reviewed statements separately in [reviewed-blueprint.json](reviewed-blueprint.json), link them to source, and generate ten separable views and navigable source-level detail. Keep cache and verification provenance independent from source-derived output. A local report can flag missing change mapping; a hosted pilot is report-only and independent of the existing recovery export. Do not make release publication, mandatory gate promotion or production changes part of this isolated task.

## Alternatives and trade-offs

- **Hand edit all views:** preserves nuance but repeats path and dependency evidence, with no deterministic regeneration or drift comparison.
- **Adopt a new compiler, architecture service or exhaustive graph engine:** more runtime coverage is possible only with separate instrumentation and permissions. A new stack and credentials would add operational cost before source facts or baseline boundaries are stable.
- **Chosen pilot:** reuse locked TypeScript and existing registries. Keep narrower extraction honest for other source languages. Reports stay reproducible and reviewable; dynamic dependencies and protected/device-only paths remain unknown or deferred. Human confirmation is still necessary before any policy or architecture rule changes.

## Effects and evidence

- Applies to source analysis, mapping, and source-recovery reporting only. No product paths, schema, payment behavior, API compatibility, secret values, active Sync V2 boundaries or device rollout are changed.
- Review deterministic cross-run bytes, path/symbol navigation, detection of missing reviewed references and separate status classes with `node --test scripts/olab/blueprint.test.mjs`. Review the full verification manifest before integration.
- Do not classify an inferred edge or a successful structural test as approved architecture. No RPO/RTO or behavioral coverage guarantees are created here.
