# Phase 8 — AI analyst

## Built in this stage

- `/terminal/ai` accepts bounded questions and applies an explain-only scope check before retrieval.
- `ai_retrieve_evidence` is a read-only, authenticated retrieval boundary. It returns approved financial statement lines, published announcements, approved leadership roles, and approved public-offer register fields only when the source is displayable and its current licence explicitly permits AI processing.
- Every citation stores the source record, document, page/period where available, verification and retrieval times, and active AI-processing licence reference. Financial evidence retains the original reported value beside the standardized absolute-unit value and is excluded when its page or original value is missing.
- AI request and citation audit rows are append-only, private to the requesting account, and written through the server-side privileged client after session and entitlement checks. Feedback is also append-only.
- The event-impact desk records event/exposure facts as pending, validates their cited sources, and requires a separate human review before the reader view returns them. The map makes no prediction or causation claim.
- Answered briefing requests are stored as pending editorial drafts; editor/publisher review is an explicit action, and approval does not publish the draft.
- The free plan receives the AI assistant and event-map entitlements, consistent with the current no-payment launch direction.

## Deliberately closed gates

- No model provider is selected or connected. The adapter is fail-closed; setting an environment flag alone cannot make an external call. The terminal can show eligible evidence and citations, but generation stays unavailable.
- Prospectus answers are limited to the approved structured offer-register fields and their source page; prospectus text is not indexed because the current extraction path does not produce a reviewed, AI-licensed passage corpus.
- The real 50–100 question evaluation set and launch score require the economist. No plausible company facts or evaluation answers were seeded.
- Counsel still needs to approve the explain-only boundary, provider processing terms, privacy retention policy, and any expanded advice functionality. Questions and outcomes are currently retained in append-only audit tables, so retention terms must be settled before public AI generation is enabled.
- The event map remains honestly empty until staff record and approve sourced events and exposures.

## Operational configuration

Before generation can be enabled, implement and review one `AiModelAdapter`, confirm its credentials/retention/licensing terms, confirm source-specific `allows_ai_processing` flags, and configure the service-role key used only for server-side audit writes. Keep the model kill switch off until those checks and the economist evaluation pass.
