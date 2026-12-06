# Changelog

- Add experimental `uncensoredlabs` provider (`UNCENSOREDLABS_API_KEY`, `https://uncensoredlabs.dev`) with nine documented models, published upper-bound token rate cards, OpenAI Chat Completions, stateless OpenAI Responses, Anthropic Messages, and OpenAI-compatible model discovery routes.

- Translate field projections such as `items[].health.status` without a model call when using the Fusion migration CLI with `--projection-first`.

- Skip the OpenClaw consumer test matrix for content-only edits to the shared Auto Review forwarding guide when it is the sole changed file.

- Use markdown-it 15.2.1 for Fusion’s local changelog briefs, including upstream parsing fixes.

- Run the self-hosted Docker image on Node.js 26 and install the pinned pnpm version during the image build.

- Restore the Vydra consumer CI checkout by pinning a public OpenClaw revision with the Kling motion-reference fix and byte-identical network guard source.

- Schedule weekly dependency updates with the existing two-day npm cooldown and a seven-day cooldown for Docker and GitHub Actions.

- Let the local query migration tool verify a deterministic jq field lookup before running generated compilers.

- Translate JMESPath to jq with reusable compilers, verify the filter on supplied JSON, and optionally test additional inputs or call a pinned local model on a miss.

- Use CodeQL Action 4.39.7 for the upstream fix to token redaction in debug artifacts.

- Let the checked-text CLI repair a failed answer using caller-supplied public feedback and optionally escalate remaining failures to an independent model.

- Run a budgeted peer and optional tiebreaker on existing text with the checked-answer CLI and caller-supplied behavioral probes.

- Let Fusion callers keep a strong draft when its peer fails verification, and require the peer to corroborate a replacement.

- Let Fusion callers see which public checks a draft gained or lost when a cascade accepts or rejects it.

- Let Fusion callers keep verified improvements across one or two independent text drafts and skip remaining writers once every named public check passes.

- Let Fusion direct-review callers retain the last patch that passed their compiler and runtime checks when a later edit regresses.

- Skip the last four-label Fusion reader when its score cannot change the selected answer.

- Pool complete A–D label scores from Qwen, Mixtral and DBRX in a caller-side Fusion helper.

- Read caller-supplied entity cards with a single Qwen request in the local resolver.

- Let local entity batches allocate their dense reads by observed Qwen margins without a fitted policy.

- Allocate a caller-specified number of Llama reads across a local batch using Qwen choice margins and retrieval agreement.

- Let lexical retrieval evidence send an omitted entity directly to a wider Llama reading before requesting a Qwen handoff.

- Group first-stage local entity readings across a batch while returning decisions in input order.

- Let a Qwen-first entity request hand disputed links directly to Llama when callers want the second reader’s answer.

- Let the local entity resolver constrain Qwen to candidate labels, accept exact returned titles, and consult Llama when Qwen disagrees with retrieval.

- Let the local entity resolver widen its candidate list when either lexical ranker supports a lower-ranked entity.

- Let a supplied retrieval choice and two model votes resolve a fixed-choice request, deferring when no two agree.

- Allow a private ranking judge to confirm a challenger in both option orders before replacing the incumbent.

- Let the local entity resolver defer a link when two readings disagree about its intended meaning.

- Resolve ambiguous mentions locally from supplied candidate titles and descriptions, with optional second-model review.

- Let an independent query rewrite confirm or veto a proposed local search-name correction.

- Search local source lists with corpus-backed name repair, preserving the original question and source IDs for the reader.

- Answer source-indexed list questions locally with two independent readers and fall back to a full reread when their replies fail validation.

- Request one fallback for missing grid answers and preserve valid boards from the first model.

- Schedule the next fixed-choice voter from partial answers and skip calls that cannot affect the result.

- Let the choice cascade request a review when two free-text answers agree after considering different options.

- Let an individual fixed-choice voter use a different instruction when a model is called again to settle a disagreement.

- Let the fixed-choice cascade give a third model the deciding vote on ties.

- Let the formula CLI try one OpenAI-compatible model after local recovery misses and report its token usage.

- Recover scaled or offset spreadsheet formulas locally from three numeric examples before requesting an optional model proposal.

- Skip the model request when local formula search already matches all three example rows.

- Check a proposed numeric formula against known example rows and try a peer formula or local search when it fails.

- Compare two returned Excel workbooks locally and list the first cells that need review.

- Interpret a ranking rule once, compute the ordered rows locally, and flag disagreements between two model interpretations.

- Skip paid review when an explicit requirement passes for one proposed response and fails for the other.

- Request a strict one-field decision from Fusion reviewers that support Chat Completions JSON Schema output.

- Let a peer confirm the first review and skip a redundant primary reread on agreement.

- Choose the first proposal shown to a Fusion reviewer while keeping the selected index in the original array.

- Keep a strong reviewer preference after one call and consult a second reviewer on a slight preference or tie.

- Let callers review two alternatives in both presentation orders and consult a peer when the primary decisions conflict.

- Review two pending responses against the same conversation before choosing what to show the user.

- Give Fusion draft reviewers the visible chat and caller-supplied references while keeping earlier tool observations available to the final writer.

- Let Fusion draft reviewers use results from completed tool calls in the supplied conversation.

- Let Fusion advisers review a supplied draft against the original conversation before the final model revises it.

- Let Fusion callers score disagreements using only the reader calls already needed for agreement.

- Let Fusion callers use an evidence score to break a three-reader disagreement while preserving the original selected response.

- Let Fusion callers choose which peer reads first and skip an unnecessary request while keeping the original proposal and source.

- Let scalar Fusion readers skip a third estimate within a caller-specified maximum deviation from the full panel median.

- Skip the third numeric reader when two estimates already determine whether the panel median reaches a caller-supplied threshold.

- Combine numeric chart estimates from three vision readers, skipping the third request when the first two agree.

- Calibrate chart readers on fractional benchmark scores with the optional `allowPartialCredit` setting.

- Choose a chart reader from a caller-supplied field and per-model calibration examples, using one answer call for a direct read.

- Let a second vision model locate the relevant panels for each chart question and pass its notes to the answer model alongside the original figure.

- Reuse an extracted chart table across questions while giving the answer model the original image.

- Let the Fusion translation review example check both incumbent scores before generating a challenger.

- Translate reports and manuals with document-specific instructions in solo and Fusion panel requests.

- Send complete, prioritized examples to Fusion advisers while preserving the full conversation for the final model.

- Fit complete translation examples, the glossary and source into the configured Fusion adviser input limit.

- Choose source-relevant bilingual examples when a translation history exceeds its character budget.

- Match Han terms inside longer strings when retrieving short bilingual examples for Fusion translations.

- Replay translation history and percentage-triggered handoffs on the WMT Chinese-to-English finance release.

- Compare the released Qwen and Latxa-70B translation workflow with GPT and Claude on two Basque domains.

- Use an ordered translation history with a character budget in Fusion terminology requests.

- Supply approved bilingual examples when building a Fusion translation request. The caller retrieves up to two relevant examples by default.

- Accept alternative product terms and compare two translations against the same exact-wording requirements.

- Compare finished frontier translation workflows with single models using the same human grading screens.

- Let Fusion benchmark operators test a generated query on a known example before asking a second model to repair it.

- Build translation requests with matching product glossary entries and check the returned text for approved terms.

- Add a translation benchmark that limits which models can supply an answer and skips witness calls when they cannot affect the choice.

- Add a fresh-page replication of the Fusion table evidence benchmark with corroborated labels and balanced reader order.

- Measure whether translation choices made by one editor hold up when another editor grades later segments.

- Add a held-out GPT-4 and Claude 3.5 comparison for the reviewed-opening translation benchmark.

- Let translation benchmark operators choose a system after reviewing two opening samples and compare that choice with routing by language alone.

- Let Fusion benchmark operators compare which table evidence two models select while keeping the final reader and claim fixed.

- Let Fusion benchmark operators compare a private second answer, a peer-informed review and a ranked ballot on model disagreements.

- Let Fusion benchmark operators compare independent 8B, 70B and 405B adjudicators on matched frontier disagreements.

- Let Fusion benchmark operators check a named table cell locally and confirm it with one model call.

- Let Fusion benchmark operators run two local models on a table, compare their calculated answers and inspect the rows behind an agreement.

- Keep product and entity names attached to shortened parallel tool replies when Fusion can fit them in the existing omission marker budget.

- Let Fusion research benchmarks reserve passage slots for products that a ranked evidence packet would otherwise omit.

- Keep evidence from parallel tool replies visible to Fusion advisers when one reply would otherwise use the entire context budget.

- Let Fusion benchmark agents compare candidate repairs with the workload’s supplied reproducer and record each result.

- Let Fusion comparison benchmarks withhold citations outside a field’s product and the passages shown to its writer.

- Catch missing JSON instructions in DeepSeek Fusion benchmark calls before reserving their cost.

- Catch missing JSON instructions in OpenAI Fusion benchmark calls before reserving their cost.

- Recover an exact unique Fusion edit when its positive line hint falls past the end of the original file.

- Let Fusion benchmarks verify pairs of complete worker patches when an extra candidate masks a working combination.

- Let two-file Fusion benchmark jobs recover a passing combination from failed drafts within their existing verification budget.

- Require one additive changelog description with commit and content hashes when building offline Fusion tasks from local Git history.

## Unreleased

- Check an existing text answer against a local verifier and spend up to a configured amount on one gateway fallback when a check fails.

- Compare ranked evidence, full history and glossary extraction on the same 53 finance translations.

- Replay a two-reviewer translation policy while skipping challengers that cannot reach its score margin.

- Skip remaining fixed-choice Fusion calls when their votes can only tie a higher-priority answer.

- Keep Fusion adviser drafts and caller instructions visible on single-system chat templates such as Ollama Qwen.

- Identify matching parallel tool readings for Fusion advisers using subjects already named in the current request.

- Skip text-only Fusion advisers for a new image-only or blank user turn when only earlier turns contain text.

- Let Fusion benchmark agents compare candidate repairs with a named, caller-supplied preservation check and install the sole passing candidate from the comparison result.

- Let Fusion benchmark refiners inspect both candidate repairs in one turn while preserving their in-progress edits.

- Let Fusion benchmark refiners inspect both complete candidate repairs in their first turn when the source fits.

- Compare mixed frontier workers with an all-Claude control using the same Fusion benchmark workflow.

- Grade original Fusion repair proposals after submission to identify working candidates the refiner discarded.

- Let Fusion benchmark operators prepare two model turns from the same checked repair and estimate their combined reservation before dispatch.

- Let Fusion benchmark callers request a second prose answer when the first omits the requested writing system.

- Let opt-in Fusion source-repair benchmarks return the exact files that passed their public check before paying for another model turn.

- Let offline Fusion localization callers assemble a complete catalog from two translations by checking each original key and its placeholders.

- Let offline Fusion localization callers request one checked alternative when a translation changes a named placeholder.

- Compare published Fusion handoff results with whole-request model and effort choices at the same mean API budget.

- Let offline Fusion domain policies prefer cheaper workers within a caller-selected calibration success margin.

- Fit an offline Fusion model choice from prior task outcomes in each known domain and use the global choice for new domains.

- Hide the unavailable Fireworks GPT-OSS 120B serverless model from executable routes and Fusion. Dedicated deployment IDs keep native passthrough.

- Keep the latest user request in Fusion adviser context when long tool results fill the text budget.

- Let multiple-choice Fusion jobs request a third model only when the first two answers disagree or abstain.

- Let Fusion benchmark callers compare two answers against a checklist and an independently generated reference answer.

- Let Fusion benchmark callers prioritize pairs of patches that passed complementary public tests under a fixed verification budget.

- Locate Fusion repair context from Python traceback frames when a reproduced exception has no useful message.

- Locate the Python method behind a public benchmark error and propose source windows for its callers before a Fusion repair.

- Keep scoped Fusion calls within their requested output limit when an older catalog omits the bundled chat endpoint’s token field.

- Use the selected chat endpoint’s declared output token limit when pricing and sending scoped Fusion repairs.

- Reject unsupported reasoning efforts in catalog-priced Fusion benchmarks before reserving or sending a worker group.

- Replay whether a frontier test author can distinguish two repairs after their initial behavior checks tie.

- Compare the issue Fusion workers actually received with the benchmark release, and replay shared SQLFluff repair checks.

- Replay a larger-model Fusion experiment that varied the repair feedback and access to peer drafts on a nested parser issue.

- Replay paired frontier Fusion repairs on a Pydantic CLI issue and check the parser state separately from its final output.

- Replay a frontier Fusion case where a browser accepted a repair but the package manager rejected its dependency manifest.

- Compare mixed-model Fusion drafts with a strong test author and reuse a public-passing strong draft when the author abstains.

- Report whether a Fusion repair benchmark registered, collected and exercised a named pytest test.

- Report worker-raised Python memory errors and the configured address-space limit in local Fusion benchmark results.

- Compare same-model and cross-provider retries on five matched SWE-rebench attempts per issue.

- Replay how shared SQLFluff test results changed a Fusion repair across SQLite identifiers.

- Replay both frontier donors, their hunk subsets and two passing direct repairs on the same SWE-bench Verified SymPy issue.

- Replay a larger-model Fusion benchmark that distinguishes a rendered button default from the submitted action.

- Measure Fusion candidate coverage and the selector accuracy needed to beat a single model on archived repair attempts.

- Report when public repair checks give identical verdicts to frontier candidates with different benchmark outcomes.

- Check whether frontier repairs preserve mypy diagnostics and the values Chromium submits from a rendered form.

- Measure frontier peer escalation from worker test results on matched multilingual and Python issues.

- Fit single-call Fusion language routes from paired attempts and replay decisions on held-out repositories.

- Replay frontier patch choices using repeated executable issue and preservation checks.

- Compare archived Fusion worker instructions against public grading criteria and reproduce two frontier repairs on the same parent.

- Replay selective GPT–Claude escalation using the relative call counts of completed attempts and include the cost of rejected challengers.

- Compare mechanically combined frontier patches with solo writers given the same public examples.

- Compare what each frontier patch repairs or preserves when both fail a SWE-bench Verified issue.

- Replay frontier repairs against the user's dataclass examples, existing repository tests and the published benchmark.

- Let the Fusion benchmark skip a reversed judgment when the first vote already settles the patch choice.

- Replay anonymous frontier patch judgments in both presentation orders against their archived grades.

- Measure whether identical submitted patches let a Fusion benchmark skip a third model attempt.

- Replay cross-model fallback on confirmed empty SWE-bench patches and account for every retry.

- Replay a controlled comparison of passing and failing reviewer examples on the same Fusion coding task.

- Replay executable reviewer proposals and large-model revisions on two multi-file semantic versioning features.

- Plan and apply cross-model retries for explicitly empty SWE-bench prediction patches.

- Allow Fusion benchmarks to call chat models that reject an explicit choice count.

- Skip byte-identical Fusion donor edits so they do not consume verification slots or receive contribution credit.

- Replay seven Fusion repair and solo attempts on semver prerelease ranges, with an exact membership check that separates two passing patches.

- Add an offline Fusion benchmark comparing small-model source windows on two package repairs, including upstream compatibility results.

- Replay large-model Fusion reviews on Deepmerge and count both repaired and newly broken three-operand cases.

- Replay all four paired TOML Fusion repairs offline and export either original draft or the fused source for Go testing.

- Let scoped Fusion jobs cap each parallel worker's output tokens when files need different amounts of work.

- Add a calibrated Fusion resolver error-path probe that rejects a previously passing fallback candidate.

- Reconstruct complementary semver repair drafts, compare their costs and check where the merged patches still disagree.

- Publish a semver Fusion replay comparing single-file and whole-repair requests against strict, loose, and default coercion behavior.

- Replay frontier-written tests against competing patches on two historical JavaScript package changes.

- Add a costed replay of 500 SWE-bench issues showing where two large models solve different tasks.

- Compare within-family and cross-provider patch pools across four frontier SWE-bench submissions.

- Identify incomplete verifier receipts in scoped Fusion failure reports after model charges settle.

- Tell anchored Fusion workers to omit displayed line-number labels from replacement code as well as search text.

- Let benchmark users export a one-hunk rollback from a repaired file and test whether an inherited change caused the failure.

- Record one qualified Fusion compiler-recovery cost gain, including failed cheap repairs and limits on generalization.

- Replay paired deepmerge repairs against both upstream suites and compare routing with edit union on identical model draws.

- Replay four low-cost clone-hook repairs from original and saved source against same-key Buffer and upstream package tests.

- Document a recovered sequential Fusion CLI repair, including failed attempts, corrected recovery tests, and post-outcome limits.

- Publish a fresh CLI Fusion comparison with cache-sensitive costs and clean-input recovery checks.

- Preserve successful compilation in scoped Fusion cascade summaries when a complete candidate fails runtime checks.

- Show the output limit and reported reasoning-token usage when a Fusion worker response truncates.

- Let scoped Fusion CLI jobs omit the final fallback and retain a complete failed initial candidate for inspection or later repair.

- Let scoped Fusion CLI jobs request up to three verified worker-repair rounds, retaining the one-round default and existing call budgets.

- Let a resumed Fusion benchmark job repair an assigned file from its frozen original using the saved draft's verifier feedback.

- Let a resumed Fusion repair read newly added regression tests while preserving the saved run's source and context checks.

- Check Fusion task exposure across historical selections, exclusions and contract maps before making an unseen-task claim.

- Let Fusion reviewers explicitly raise complete review and revision request limits to 256 KiB while retaining the 32 KiB review default.

- Let candidate-based Fusion worker repairs include a bounded read-only comparison with the original source to preserve existing behavior.

- Preserve complete public task bodies, including expected-output examples, with the Fusion task brief's explicit full-input mode.

- Let optional Fusion reviewers retain an already verified repair after an explicit credit rejection, while keeping unknown charges reserved and the ledger blocked.

- Report Fusion reviewer and revision call counts, before/after verification, and returned artifact changes separately in CLI results.

- Let Fusion reviewers opt into recovering an incorrect line hint when their exact quote has one unique, fully visible source match.

- Identify the first rejected Fusion review finding and its validation failure without exposing source text or spending on an automatic retry.

- Let complete-file Fusion repairs use current verification feedback after the first revision changes a reviewed line.

- Document the costs, failed branches and one successful original-context recovery of a saved Fusion worker pool.

- Record a reproducible Fusion drop-cursor repair study, including failed mixed-model routes and regressions found after passing tests.

- Add Fusion regression checks for withdrawn balancer streams and restoration of an identical server list.

- Record a fresh drop-cursor comparison in which the small solo baseline outperforms the fusion policies.

- Let scoped Fusion workers return complete small files while retaining source-bound admission, ownership and verification.

- Let scoped Fusion repairs opt into verifying completed workers' edits after a peer reaches its output limit, while preserving whole-task checks and every call's cost.

- Let scoped Fusion repairs opt into completing an exact missing prefix of partially supplied indentation.

- Document a two-command Fusion comparison, including worker startup collisions, negative model results, and full original-test preservation.

- Publish the cost and test results of small-model resolver repairs with the failing test available as read-only input.

- Let Fusion verification reuse preservation checks qualified against the original and reference implementations before accepting candidate repairs.

- Let file-based Fusion CLI jobs opt into exact source-label recovery for scoped worker edits.

- Fusion CLI: resume complete failed scoped drafts with fresh verification and carried-forward spend, without repeating initial model calls.

- Let scoped Fusion repairs opt into removing copied line-number labels from search text only when it exactly matches the frozen source.

- Recover one separator space after a copied Fusion search label only when the remaining text exactly matches its frozen source position.

- Let Fusion verifiers reject conclusive startup failures without inventing executed tests, preserving bounded repair and fallback.

- Let Fusion native workflows pass an explicitly compiler-rejected draft to a repair model while preserving zero executed tests and both model costs.

- Add a caller-side sequential Fusion workflow with verified artifact handoff, bounded stages and cumulative cost reporting.

- Connect ordered Fusion workers to gateway admission, per-stage verification and the spend ledger.

- Let verified sequential Fusion jobs opt into one fresh whole-task fallback with a shared budget and deadline.

- Expose optional whole-task sequential fallback in Fusion CLI jobs, preserving original input, final checks and combined costs.

- Clarify that Fusion handoff verification must check the new stage behavior as well as existing regressions.

- Document three paired Fusion repair runs comparing joint drafts with scoped workers, including fallback costs and held-out verification.

- Include same-type Go receiver helper methods in bounded Fusion read-only context, while abstaining on ambiguous or shadowed receivers.

- Let Fusion discovery optionally show previously seen file paths on its final call to reduce invalid selections without extra model calls.

- Admit larger multi-package Go inventories while preserving Fusion helper-context scan limits.

- Let discovery-based Fusion CLI jobs optionally retrieve Go helper context for the candidate being reviewed.

- Add optional, bounded Go helper-source retrieval for read-only Fusion review context without additional model calls.

- Price Mistral Fusion calls using their nested standard-tier usage metadata while retaining unpriced or conflicting tier holds.

- Identify provider-reported structured-output failures in Fusion diagnostics while retaining unknown charges and omitting generated text.

- Let Fusion CLI jobs choose the output-token field per chat model, so mixed-provider runs preserve each API's generation limit.

- Let CLI jobs run ordered Fusion workers with per-stage native verification and one shared budget.

- Expose optional case-insensitive discovery and long-selection splitting in Fusion CLI jobs.

- Let the Fusion CLI review only rejected drafts, returning verified drafts without additional mentor calls and preserving failed draft context for repair.

- Add current-source-only Fusion review context that keeps all selected editable files visible and rejects oversized requests without falling back to changed files.

- Allow optional lossless splitting of long Fusion source-selection ranges while preserving source, window and byte limits.

- Allow optional case-insensitive Fusion source searches while preserving original source text and line coordinates.

- Let Fusion review planning add missing source files within an explicit protected-file policy while preserving the existing draft.

- Record the complete native CLI comparison, including operational failures, ordering compatibility and zero-call anchor recovery.

- Report fixed joint-versus-sequential Fusion repetitions, including failed pilots, complete model costs, and post-experiment draft-recovery regressions.

- Preserve configured and discovery-selected read-only context through Fusion mentor review and revision, with content hashes and complete-request size checks.

- Fit Fusion discovery reads to the remaining transcript budget so long reads leave room for final source selection.

- Add metered, read-only repository context discovery for reviewing a bound current candidate without changing its edit scope.

- Enforce the Fusion CLI job budget across discovery, repair and mentor calls, instead of resetting the allowance for each stage.

- Let Fusion callers validate scoped worker requests and quotes before dispatching an ordered workflow.

- Record paired source-discovery feedback results, including fewer selector errors, unchanged call counts and higher client-estimated cost.

- Give Fusion discovery exact file bounds after invalid selectors, without retrying requests or changing failed-turn accounting.

- Let the Fusion repair CLI discover editable files from a larger source inventory, with shared accounting and a verified handoff.

- Record the native CLI file-creation comparison, including passing behavior checks and retained official-test compilation failures.

- Allow opt-in Fusion edit composition when neither complete draft passes, with one bounded verification and no additional model call.

- Let fixed-scope Fusion repairs opt into one joint initial draft with the same whole-task verification and accounted fallback.

- Record a native CLI Fusion comparison with passing behavior checks and retained official error-message failures.

- Allow a separate Fusion critic output-token limit while retaining the worker's complete-file output allowance.

- Allow opt-in complete-file Fusion mentor revisions while preserving grounded file scope and full-candidate verification.

- Record the complete grounded-window Fusion cohort, including rejected revisions, official-check failures and an unresolved provider decoding error.

- Let Fusion critics and revision workers use independent request-size limits, preserving pre-reservation checks.

- Record why a Fusion benchmark worker could not price a completed request when its reservation stays open.

- Record a fresh six-file Fusion creation comparison, including runtime and TypeScript checks, candidate patches and independent model costs.

- Allow opt-in bounded context for Fusion mentor revisions, with full-file verification and edits restricted to displayed windows.

- Record a fresh windowed reasoning-effort comparison, retaining failed low-effort revisions and cheaper passing controls.

- Record a verified windowed small-model repair after a failed full-source control, with separate diagnostic costs and unresolved reservations.

- Complete the fixed-order small-provider Fusion cohort with failed revisions, explicit exclusions and independent fallback costs.

- Record a small-model Fusion duration comparison and a failed grounding diagnostic, including rejected findings and unresolved cost reservations.

- Allow opt-in normalization of leading indentation in Fusion critic quotes while retaining exact source ranges and revision evidence.

- Clarify that line-number display labels must be omitted from Fusion line-range replacement text.

- Support line-range edits in Fusion mentor revisions, using the same validated boundaries as scoped drafts.

- Complete the fresh Day.js critic-context cohort with unchanged candidates, explicit exclusions and shared-cost accounting.

- Allow explicit null reasoning settings in Fusion callers to omit unsupported upstream fields while preserving existing defaults.

- Record a second fresh Day.js critic comparison with no review gain, plus the next row’s pre-inference scope exclusion.

- Record the first fresh Day.js critic-context comparison, including unchanged results and an official task-scope mismatch.

- Record a full-candidate Fusion critic diagnostic that repairs the missed Express cache-key edge cases without changing prior frozen scores.

- Add opt-in full-candidate context for Fusion mentor review with complete-request budget fallback.

- Record the completed Express critic cohort, including empty-review costs and a shared cache-key gap found after frozen scoring.

- Retire owned Fusion test containers when writing their creation receipt fails.

- Record a fresh Express public-test-aware critic comparison, including review overhead, a qualification exclusion and reproducible artifacts.

- Record a fresh Axios verification miss and a blind-critic repair that fixes one edge case but still fails full acceptance.

- Record the third fixed Axios case as excluded before inference because its reference changes the frozen serializer interfaces.

- Record a second fixed-order Axios cheap-first result with header-array regression checks, complete costs and reproducible patches.

- Record a fresh Axios cheap-first comparison with matching targeted checks, complete model costs and reproducible patches.

- Allow programmatic Fusion mentor reviews of conclusively failed candidates with explicit opt-in and bounded verification feedback.

- Derive mentor finding end lines from exact quoted source instead of asking models to count the same range twice.

- Label every source line in bounded Fusion mentor review windows so findings can cite exact file locations.

- Add optional bounded, source-grounded mentor review to scoped Fusion repairs, with explicit review status, strict compiler/test verification and shared cost accounting.

- Record a verified Fusion cheap-first stream-interceptor result, including skipped critic cost, complete test gates and reproducible artifacts.

- Record the Fusion panic-recovery critic comparison, including unchanged output, API incompatibility, exact zero-call recovery and all model costs.

- Remove disposable Fusion Go workspaces after preparation failures or confirmed container retirement; retain them when retirement is unverified.

- Record verified Fusion component repairs and the effect of existing repository regressions on a new timeout comparison.

- Allow opt-in Fusion indentation completion and exact anchor relocation together, including scoped CLI configuration.

- Record compiler-first Fusion repairs, runtime false positives, unsuccessful fresh streaming trials and complete incremental costs.

- Let Fusion workflows require explicit compiler verification instead of treating runtime tests as proof of compilation.

- Add opt-in composition of exact repair edits supported by distinct generation sources, with deterministic abstention and no test-based selection.

- Record cross-provider Fusion repair trials, including rejected edits, public-test filtering, partial gains and settled costs.

- Account for consistent DeepSeek prompt-cache counters in Fusion pricing and preserve them in discovery usage receipts.

- Let Fusion chat transports explicitly send output limits as `max_tokens` while preserving neutral requests and exact wire accounting.

- Record the larger reserve-drain Fusion comparison, including failed localization, native harness recovery, rejected candidates and complete costs.

- Preserve bounded response dispositions on incomplete Fusion discovery failures so callers can distinguish settled truncation from other failures.

- Record automatic candidate localization and a fresh cheap-first comparison, including failed planner costs and remaining coverage gaps.

- Give candidate-localization planners an explicit remaining-call budget without changing selection validation.

- Fit candidate-localization read pages to byte limits while retaining exact line boundaries and continuation metadata.

- Add accounted discovery of source-bound repair windows from verified candidates, with explicit planner costs and read-only context.

- Record localized readiness-repair costs, interrupted configuration tests, native requalification and remaining provenance gaps.

- Let Fusion verifiers narrow candidate-source repair context to validated line windows without changing edit ownership or verification.

- Record the interrupted three-arm readiness-diagnostic trial without treating a provider HTTP failure as a quality or cost result.

- Retain bounded, allowlisted provider error diagnostics for Fusion Chat requests while preserving unknown-charge reservations.

- Record the cheap-pool claim-propagation comparison, rejected fresh outputs, and separately qualified low-cost development repairs.

- Keep Fusion token accounting usable when providers include valid duration metadata, without accepting unknown usage charges.

- Accept validated catalog pricing provenance and explicit Groq-style tier metadata in Fusion estimates while retaining holds for unpriced automatic tiers.

- Exercise pending GET deadlines in Fusion candidate diagnostics and accept bounded gate failures without prescribing error wording.

- Record the deployed-propagation Fusion comparison, including preserved regressions, abort/deadline diagnostics and complete model costs.

- Allow opt-in completion of omitted indentation in anchored Fusion edits while retaining exact source and payload checks.

- Record the native-rehearsal Fusion development recovery, including rejected variants, lifecycle probes and complete model costs.

- Record the fixed-policy asset-propagation Fusion comparison, including preservation failures and cache-neutral costs.

- Allow joint Fusion corrections to edit current candidate files and rebase the complete result onto the original source.

- Support admitted, source-checked checkpoints as optional context for joint Fusion repair without bypassing verification or budgets.

- Offer opt-in read-only snapshots of admitted peer files during Fusion worker repairs.

- Reserve required file-creation slots in Fusion response schemas so joint model outputs fit the shared operation limit.

- Allow up to three opt-in, verifier-guided Fusion worker repair rounds while preserving accepted peer files and accounting for every attempt.

- Record the Fusion queue-observer creation and recovery study, including preserved failures, CLI regression checks and full model-call costs.

- Record the CLI lifecycle Fusion comparison, including the rejected fallback, full workflow cost and unchanged final checks.

- Support line-range edits alongside explicit creations in gateway Fusion, normalizing them against frozen source before verification.

- Resume admitted Fusion file operations for verification and scoped corrections without repeating draft model calls.

- Add an opt-in gateway Fusion workflow for explicit file creations, complete-candidate verification and bounded corrections.

- Materialize complete Fusion edit and creation candidates in isolated native workspaces with explicit cleanup outcomes.

- Add explicit absence-bound file-creation admission for Fusion, sharing existing edit operation and payload limits.

- Compose scoped Fusion edits and explicit file creations before verifying the complete candidate.

- Allow one opt-in, verifier-guided correction of a failed joint Fusion fallback with separate cost accounting.

- Record a native-input selector comparison with the failed draft, automatic correction and complete model costs.

- Record a CI-classifier repair recovery with its retained initial failure, reproduced tests and complete model costs.

- Allow explicitly declared Multi-SWE task hints in Fusion benchmark inputs while preserving issue-only defaults and distinct cohort identities.

- Retain bounded native Fusion HTTP error types and request-field hints without recording raw provider error text.

- Record a snapshot-metadata repair comparison with exact patches, native regression checks and complete model costs.

- Record the failed two-file readiness comparison, including hidden regression failures and a rejected joint control.

- Record the Fusion visibility recovery comparison with complete costs and retained canonical failures.

- Add opt-in Go baseline-failure contracts that check unchanged assertion evidence without granting benchmark acceptance.

- Record all four prospective Fusion CLI outcomes, including verifier interruption and baseline rejections.

- Recognize JSON-wrapped Go compiler failures so Fusion can use bounded repair feedback instead of stopping verification.

- Record the prospective Fusion HEAD comparison, complete workflow costs and shared canonical failure.

- Retain bounded Fusion discovery token-usage receipts on success and failure for complete workflow cost analysis.

- Record the qualified two-file Fusion branch README comparison and its complete cache-neutral cost target miss.

- Include discovery in Fusion cache-neutral workflow costs and mark historical totals with missing discovery usage as unknown.

- Publish a reproducible Fusion narrow-terminal probe and the small-model repair comparison, including native-provider failures.

- Record the first bounded-round Fusion trial, including its public failure and canonical scope limits.

- Let opt-in Fusion repair workflows use bounded additional feedback rounds before the existing fresh fallback.

- Let opt-in Fusion repairs resume a hash-bound initial candidate without another draft call, preserving the existing correction and fresh fallback limits.

- Record the Fusion gist-deletion cost loss and canonical failure alongside the mapping development result.

- Document the opt-in Fusion mapping repair recipe with full-repository evidence and its cheaper-control cost limits.

- Add a separate hosted Go mapping profile for full-repository checks of sealed Fusion option-validation candidates.

- Let Fusion handoffs send only discovered read-only source windows while retaining full editable sources and source hashes.

- Grade sealed Fusion Go candidate pairs against original, public and canonical tests on one qualified hosted runtime.

- Let Fusion source discovery use bounded, explicitly declared public requirements alongside unchanged issue inputs.

- Require hosted Fusion tracing probes to reject the original source and pass the reference after both full Go qualification rounds.

- Add a manual hosted Go qualification profile with pinned public inputs, isolated test phases and no model calls.

- Support separately audited, source-bound identities for Go subtests whose names contain random labels, preserving raw results and all verdicts.

- Let Fusion discovery inspect every matching source line before selecting shared-helper edit scope.

- Recognize conclusive Fusion compiler failures when Go omits dependent packages with no baseline test identities, preserving full coverage for passing acceptance.

- Give Fusion discovery exact file line counts and selector guidance before reading or selecting source windows.

- Require qualified public feature contracts alongside original Go tests before accepting Fusion repairs.

- Bind discovered Fusion sources and read-only policy to scoped repair workers before any repair calls.

- Preserve caller-declared read-only files during Fusion source discovery and bind the policy into selection receipts.

- Give Fusion discovery models bounded validation feedback and retain sanitized tool-failure receipts.

- Let Fusion source discovery recover from oversized reads or selections by narrowing its next request within the existing call budget.

- Run bounded, accounted Fusion source discovery through a gateway model before assigning repair workers.

- Allow evaluator-declared canonical test changes during Fusion task qualification while retaining the original strict result.

- Discover and select existing Fusion source files through bounded read-only tools before assigning workers.

- Recognize legacy Go build-failure markers in Fusion task qualification.

- Recognize failed regression panics when checking Go package test coverage for Fusion qualification.

- Check full Go test events, original-test preservation and targeted regressions before qualifying Fusion benchmark tasks.

- Separate Fusion benchmark issue inputs from reference patches and freeze reproducible independent task selections.

- Allow scoped Fusion repairs to use the rejected candidate's source and coordinates.

- Allow opt-in bounded parallel Fusion repairs for independently identified worker failures.

- Share Fusion’s eight-edit limit across workers and preserve it for localized repairs.

- Keep mixed Go argument and assignment type errors eligible for scoped repair feedback.

- Configure localized Fusion repair effort independently of the draft workers and whole-task fallback.

- Expose bounded Go assignment-type feedback for optional scoped Fusion worker repairs.

- Audit saved Fusion comparisons offline with pinned chat/native pricing, cache-neutral costs and atomic report publication.

- Audit paired Fusion results against exact call IDs, selected artifacts, complete verification and settled costs before reporting a smoke gain.

- Bind Fusion worker receipts and ledger reservations with local attempt IDs, including concurrent repeated requests.

- Fusion can optionally repair one rejected worker edit batch before falling back to the whole-task model.

- Allow scoped Fusion workers to focus their source view on validated line windows.

- Explain rejected Fusion worker edits with bounded admission reason codes.

- Report prospective Fusion repair cost improvements, full-test results, and failed latency gates.

- Translate native Claude output-schema bounds and enforce the original constraints locally.

- Allow opt-in native Claude and ordinary chat workers in one scoped Fusion CLI job.

- Add a text-only, catalog-pinned native Claude Messages transport for Fusion workers.

- Add catalog-pinned native Anthropic Messages cost estimates for scoped Fusion workers.

- Record the scoped Fusion CLI's authenticated live gateway qualification and its limits.

- Add an opt-in scoped Fusion CLI with catalog pricing, persistent accounting and verified output artifacts.

- Report small-worker Fusion cost savings and the failed paired latency gate.

- Report stronger-model Fusion repair results and the failed cost/time gate.

- Report parallel Fusion verification results, the control timing outlier, and paired replication limits.

- Allow a pinned model to repair one failed Fusion worker while retaining verified sibling edits.

- Add bounded parallel Fusion verification that joins active checks before reporting failure or cancellation.

- Report three-repository Fusion cost gains, remaining verification latency, and an incomplete panic run.

- Bind native Go compiler syntax diagnostics to an editable candidate file for localized Fusion repair.

- Let Fusion's Go redeclaration repair handle identical compiler errors repeated by dependent test packages without making duplicate edits.

- Report two successful localized Fusion repairs and lower model cost, while retaining the failed latency gate.

- Allow an opt-in Fusion worker repair after complete failed public tests, sharing the existing one-repair limit.

- Add a deterministic ordered-map move contract covering forward/backward moves, metadata and lookup consistency.

- Report the localized Fusion repair comparison, including its successful repair and full-quality regression.

- Add an opt-in, compiler-localized Fusion worker repair before the existing whole-task fallback.

- Report the two-repository Fusion batch comparison, including its failed cost/time gate and complete verification.

- Add opt-in line-boundary preservation for Fusion replacements that omit a trailing newline before untouched source.

- Report the shared-context Fusion smoke failure and fresh compiler-fallback verification.

- Report the two-pair line-range Fusion smoke win and its exposed-task qualification limits.

- Let Fusion callers select each worker's read-only file context while preserving complete fallback context.


- Add opt-in line-range Fusion edits derived from pinned source, avoiding copied-search text in worker responses.

- Allow verified compiler rejections to trigger the existing Fusion fallback without claiming that tests executed.


- Clarify leading-whitespace requirements in Fusion repair prompts.

- Add an opt-in verified gateway repair runner with file-scoped workers, complete-task verification and one fresh fallback.

- Pin Fusion gateway token-price estimates from eligible catalog offers, including service tiers and long-context rates.

- Accept consistent nested cache-write token counts in Fusion gateway receipts while keeping tariff qualification with the caller.

- Reserve complete Fusion gateway worker groups before dispatch and retain unknown-call costs while settling successful siblings.

- Add a caller-side Fusion gateway transport with pre-dispatch preparation, bounded responses and explicit unknown-call outcomes.

- Report the four-pair mixed-model replication, including its smaller usage-priced cost gain and per-pair variation.

- Record the scoped mixed-model repair study, including lower cost on one qualified task and its limited timing evidence.

- Add opt-in composition of file-scoped Fusion worker edits with one complete-task verification.

- Record the targeted formatting-repair comparison and its no-reasoning quality regression.

- Report the complete Go repair-cascade comparison, including failed repairs and the retained quality, cost and latency gate.

- Let caller-side Fusion cascades skip cheap draft repairs based on verified diagnostics.

- Record the complete Node repair-cascade check and its lack of repair-stage activation.

- Report the repair-effort comparison, including faster no-reasoning repairs and the retained cost-gate failure.

- Report the bounded media-parser repair probe, including successful cheap repairs and their higher latency.

- Record the media-parser Fusion comparison, including a verified fallback rescue and its latency tradeoff.

- Report the corrected emitter Fusion comparison, including cheap-model sufficiency and its failed latency gate.

- Document cached-source qualification and an independently held-back preservation test for further Fusion evaluation.

- Add an opt-in diagnostic repair workflow with bounded cheap attempts and an original-draft strong fallback.

- Record a prospective two-block budget-repair comparison using public diagnostics and a faster strong-review control.

- Compare low and medium reasoning effort for cheap and strong repairs of three frozen formatting failures.

- Record the shared-strong-draft cheap-repair comparison, separating repair savings from early stopping and independent-draft variation.

- Record the parallel-draft fusion comparison against conditional strong-only review, with measured API overlap and complete group costs.

- Record the adaptive-cascade result: verified repairs restore correctness, but cost and latency miss the efficiency target.

- Record the live verified-cascade comparison, including measured latency and its quality loss against strong self-review.

- Record the complete challenger-panel review result and separately labelled post-hoc cheap-first routing replay.

- Record the two-contract repr comparison with a local cross-review improvement and a failed primary cheap-repair gate.

- Add a native-qualified repr zero-method precedence contract that preserves passing controls and rejects known repair regressions.

- Record the explicit-feedback repr repair diagnostic, including full-test regressions missed by all public checks.

- Add a native-qualified repr typed-nil contract to reject known public-verifier false acceptances.

- Record the three-source cross-model review smoke, including failed qualification, complete costs and public-verifier false acceptances.

- Add a bounded cross-model versus self-review comparison with explicit shared-draft costs and qualified challenger inputs.

- Record the fresh integrated pgx comparison with verified cheap successes and an unexercised fusion gate.

- Add opt-in recovery for blank-line-only Go import anchors while preserving strict source binding and edit validation.

- Add a bounded pgx waiting-reader contract for background timeout regressions missed by the public Fusion verifier.

- Validate shared-draft Fusion comparisons without counting cheap-only successes or duplicated repair calls as collaboration gains.

- Record the incremental repair-context comparison with explicit edit baselines, quality regression and cache-sensitive cost estimates.

- Record the failed TOML repair-effort replication and the instability of the earlier three successful repair draws.

- Record the qualified-contract TOML cascade with exercised cheap repairs, full outcomes and its cost/latency tradeoff.

- Add a native-qualified TOML commented-value contract that detects a known public-verifier false acceptance.

- Record the complete low-effort draft, verified repair and fresh-fallback comparison against current routing and direct strong controls.

- Record the controlled low-versus-medium initial-draft reasoning-effort study with complete correctness and cost gates.

- Record the paired fresh-draft repair comparison with physical versus attributed costs and explicit shared outcomes.

- Add caller-side shared-draft repair comparison with separate physical and attributed costs.

- Record the complete verified-repair workflow comparison with unchanged routing and direct-strong controls.

- Record the timed cheap-repair comparison against matched-feedback strong repair and fresh fallback controls.

- Document verified cheap-repair fallback configuration and publish its conditional cost study on two saved routing failures.

- Allow caller-side Fusion workflows to recover failed artifacts with bounded local verification before another model call.

- Add opt-in verified edit-subset recovery with bounded search over source-valid proposals and an explicit exhausted-search outcome.

- Record exhaustive same-model controls and published-operator compatibility for the known Fusion edit-union case.

- Publish the five-repeat Fusion routing study with combined visible verification, complete timing and explicit uniform-cascade and cost-matched controls.

- Add an opt-in helper for combining qualified original and public Fusion test suites while keeping hidden grading separate.

- Publish the complete three-arm Fusion routing replication, including hidden outcomes, independent model artifacts and its failed per-task latency gate.

- Summarize independent three-arm Fusion routing comparisons with complete-grid validation, per-task latency gates and cost-matched mixture expectations.

- Add caller-side Fusion operation timing that records ordinary failures and distinguishes measurement errors from unexecuted work.

- Distinguish known Go source-closure and build-tag rejections from unexpected verifier infrastructure failures.

- Record a held-out routing continuation with complete cost and correctness evidence, reused responses, and explicitly incomplete primary latency measurement.

- Expose typed, source-bound Go parser failures so offline verifiers can reject malformed candidates without treating them as infrastructure outages.

- Compare fixed Fusion routing policies with cost-matched random arm mixtures, including router overhead and empirical latency.

- Record a three-task verified cascade study with complete paired costs, timing, failure artifacts and explicit per-task gains and regressions.

- Evaluate paired Fusion cost and latency both overall and per task, preventing pooled results from hiding individual regressions.

- Record a five-pair live verified-cascade comparison with an exercised strong fallback, complete cost accounting and explicit latency limits.

- Record the failed five-pair codec repeatability gate, preserving rejected attempts and correcting the scope of the initial cheap-first result.

- Add complete paired cost-replication summaries that reject missing outcomes and retain failed-sample spend.

- Add reproducible append-decoding fixtures and a separate-task cheap-first comparison covering buffer reuse, invalid-input atomicity and zero allocation.

- Add a reproducible cost/latency comparison for a cheap graph-copy draft plus test-feedback repair that passes all 82 checks and a predeclared cost and latency gate against the direct strong control.

- Record matched-feedback graph-copy controls, including the cheap control's failures and the fully informed strong control's passing result.

- Add a caller-side Fusion comparison gate that requires complete paired samples and repeatable improvement against every selected control.

- Name and label every Fusion benchmark sandbox before creation so a lost create response can clean up its exact container, including with the default runner.

- Allow Fusion refinement to stop at a caller-defined verified quality target before dispatching remaining attempts.

- Allow Fusion refinement adapters to opt into the previous proposal and verification when repairing rejected candidates, while preserving the verified baseline.

- Add bounded expected/observed counterexample feedback for Fusion workers while retaining full baseline checks as the acceptance gate.

- Add an offline Fusion baseline-snapshot comparison helper that rejects incomplete behavior evidence before accepting performance improvements.

- Add an opt-in verified refinement workflow that retains a passing baseline unless a candidate improves quality without regressing another measured metric.

- Retry a transient transport failure once during Fusion model metadata lookup, without retrying inference requests or extending the lookup deadline.

- Add an opt-in Fusion workflow that generates a bounded independent candidate pool and merges edits through a caller-supplied verifier.

- Add an experimental caller-side Fusion edit merge that admits non-overlapping proposals through a bounded verifier while preserving a passing base.

- Add opt-in provider-specific conversation cache reuse for Fusion while preserving legacy placement, original request fields and reservation bounds.

- Summarize paired Fusion cache studies with warmup spend, full correctness, artifact rejection and total cost alongside input savings.

- Record cheap-worker reasoning and Goldmark cascade development evidence, with original-test qualification and explicit limits on cost and correctness claims.

- Allow Fusion benchmark source context to use explicit line windows while preserving absolute edit anchors and complete-source hashes.

- Identify the exact model availability source when a provider manifest contains a malformed URL. Refresh React development tooling and drop the unused icon package.

- Reduce repeated ledger scans for usage snapshots, session reports, and maintenance alarms on busy shards.
- Refresh Cloudflare Worker types while retaining the qualified Wrangler runtime and security pins.
- Refresh Vite, React typings, and aligned Playwright/Axe browser tooling while preserving the admin icon baselines.
- Retry transient Worker version-override fallbacks during deploy smoke reads and require stable version proof before POSTs, without replaying paid requests.
- Match explicitly declared skipped tests by name in Fusion benchmark feedback, regardless of receipt order. Unexpected or all-skipped runs are rejected.

- Keep route catalog samples consistent with their eligible model lists when eligibility changes during projection.
- Add scoped LM Studio native model inventory through `/api/v1/models`, preserving native metadata while filtering canonical keys and revalidating the original caller and destination.

- Accept Llama.cpp and oMLX data-only model catalogs with managed or keyless connections while retaining model filtering and zero discovery charge.
- Accept LiteLLM data-only model catalogs without weakening selected-key checks, model policy filtering or metadata retirement.
- Accept Bifrost data-only model catalogs on native, versioned-native and manifest routes while preserving selected-key authority, policy filtering and bounded metadata retirement.
- Accept Vercel AI Gateway data-only model catalogs on native and manifest discovery routes while preserving policy filtering and strict validation for other providers.
- Allow scoped, keyless model discovery for configured Llama.cpp, LM Studio, oMLX, SGLang and vLLM servers; revalidate caller, pool, connection and destination before releasing metadata without an inference charge.
- Add MiniMax H3 (Hailuo 3.0) V2 video generation (`minimax/MiniMax-H3`, `minimax/MiniMax-H3-Highspeed`, `minimax/MiniMax-H3-Lite`, `minimax/MiniMax-H3-Max`) via the `minimax.h3_video` managed lifecycle protocol (`/v2/video_generation`, `/v2/query/video_generation/${task_id}`, and `DELETE /v2/video_generation/${task_id}`).
- Record the manifest token cost of policy-fixed-tariff calls as a reporting-only upstream estimate so usage reports show upstream spend next to the unchanged fixed-tariff charge.

- Add `minimax/MiniMax-H3-Image` and `minimax/MiniMax-H3-Image-Highspeed` native and manifest image generation and multi-image edit routes with strict pre-dispatch validation, unpriced accounting guards, and streaming base64 pass-through.

- Skip text-only Fusion advisers for media-only or blank conversation messages even when system or developer instructions contain text.

- Add an offline optimistic cost bound to reject Fusion policy experiments that cannot preserve baseline successes and meet both cost targets on existing paired observations.

- Document the file-count Fusion cost-gate miss and two unsuccessful component follow-ups with scrubbed per-task measurements.

- Record small-model reasoning-effort and matched Fusion measurements, including lower cost and the failed workflow latency gate.

- Record a three-task native repair smoke where cheap-only, strong-only and Fusion all pass; distinguish lower routing cost from an unproven collaboration gain.

- Add opt-in matched public repair to offline fusion comparisons, with the same one-repair allowance for strong and fusion arms.

- Rotate offline fusion comparison order within each repeated source case and retain the executed order in receipts.

- Export repeated fusion repair panels to paired evaluation with original source identities, complete costs, and failed attempts preserved.

- Preserve intermediate public receipts and defer full grading in independent fusion repair-policy comparisons.

- Skip text-only Fusion advisers for requests without nonblank text, preserving the original synthesizer request and one-call accounting.

- Compare offline fusion fallback policies against independent tiny-only and strong-only controls, including failed drafts and routing costs.

- Account for semantic review-judge attempts and retries in offline routing replay, rejecting cost savings that lose successful reviewed outcomes.

- Add offline review-routing validation that keeps repeated tasks together and rejects training-only cost savings that lose held-out successes.

- Record a candidate-specific input-screened repair where tiny-only matched fusion quality at lower cost and latency; retain its strict-holdout exclusion.

- Document the ten-task fusion development comparison and two-trial confirmation, including the direct-strong baseline and audited cost savings.

- Record a separately scoped pull-history development comparison where tiny-only matched fusion quality at lower cost and latency.

- Record a two-task review transfer where tiny-only matched fusion quality at lower cost and latency.

- Add an opt-in caller-side direct review/edit helper with one conditional follow-up, a four-call ceiling, and complete cost accounting.

- Record a targeted fusion follow-up that matches strong-workflow quality with lower cost on six exposed development trials.

- Record a direct review-and-edit comparison against both initial and full strong baselines, including its repeated quota-refresh failures.

- Record a failed focused-verification experiment and a zero-call audit of earlier workflow prefixes.

- Record a bounded worker-verification study that recovers quality but fails billed-cost and latency gates.

- Record a requirements-first fusion comparison and distinguish missing initial artifacts from incorrectly implemented mentor findings.

- Record a matched-workflow comparison where fusion saves cost but loses one success to a strong-only review workflow.

- Record fresh mentor-recovery confirmation with a quality gain, one recovered rejected edit, and failed cost and latency gates.

- Add an opt-in, single admission repair to the mentor workflow for explicitly rejected artifacts, preserving rejection feedback and complete costs.

- Record a fresh three-task comparison where mentor fusion improves aggregate quality but fails cost, latency, and strong-success preservation gates.

- Record a fresh-generation comparison where mentor fusion matched tiny and strong correctness but cost more and took longer.

- Record a three-task mentor-workflow comparison with full cost accounting and no quality gain over already-correct tiny drafts.

- Record a fourth mentor-workflow task where tiny drafts were already correct and extra review added cost without measured quality gain.

- Add an opt-in caller-side mentor review and small-worker revision workflow with public-check repair, bounded calls, and complete reported costs.

- Record a three-task mentor/tiny-worker experiment with a fresh repeat, compiler retry, and diagnosis-removal control.

- Record a fresh Fusion comparison where generated verifiers vetoed correct repairs, with an offline advisory-escalation replay and complete inference costs.

- Let advisory verification request cascade escalation while preserving mandatory compiler and runtime checks for the strong fallback.

- Accept literal slash-containing Go subtest labels in Fusion failure feedback while preserving exact public test identity checks.

- Record independent requirement-probe experiments, including failed generators, a recovered unused-import failure, and limits on the observed verifier gain.

- Add a bounded compiler-diagnostic helper for removing unused Go imports from explicitly allowed benchmark files. It preserves import examples in comments and strings. Callers must recompile and test each correction.

- Record an archive-repair Fusion comparison with all sixteen call charges and four public-pass false acceptances.

- Document a six-call compact-feedback repair smoke test, including its selected-task limits, token savings and complete cost accounting.

- Add validated compact Go failure feedback so passing logs cannot displace failed-test diagnostics from retry prompts.

- Record a contact-import comparison with complete original-test preservation, twelve audited calls, and an exercised strong fallback.

- Add an offline Fetch/MIME diagnostic separating payload equality, MIME parameters, and broken fragment handling in the Fusion study.

- Record a MIME Fusion comparison with all sixteen call charges and separate exact-test scores from potentially equivalent URI spellings.

- Extract public-test feedback from complete flat Go receipts and reject events from undeclared tests. Record four successful conditional vCard repairs after exposing existing regression tests.

- Record a nine-call vCard Fusion comparison where public acceptance misses existing regressions and prevents strong fallback.

- Add an offline Fusion complementarity audit that preserves paired outcomes and distinguishes false accepts from failed recovery after escalation.

- Record an interrupted Go pagination comparison and offline recovery, preserving the cheap timeout, all charges, original regression checks and incomplete-policy limits.

- Record a fresh Go Fusion smoke test with all seven call charges, original-row qualification, and the cheap control outperforming the cascade.

- Record paired Fusion feedback repairs with both repeats, all call charges, the single-transition recovery, higher cost and time, and a separate diagnostic screen with no gain.

- Add an opt-in native Fusion feedback compactor that preserves public diagnostics when previous source files exceed the feedback budget.

- Record the complete fixed cheap-repair Fusion control, including both failed adaptive cost gates, all paired outcomes and historical-task limits.

- Record a combined-sandbox Fusion verifier replay with all paired timing and control outcomes, preserving rejected artifacts and the incomplete first-run limitation.

- Record complete two-draw artifact-aware Fusion confirmation, including per-repeat gates, all paired outcomes and group variation.

- Record a 30-task artifact-aware Fusion retry comparison, retaining paired outcomes, call accounting, batch latency regression and historical-task limits.
- Add an opt-in total attempt cap to caller-side Fusion cascades, preserving the latest result at the cap and strong recovery slots when a draft is missing.

- Support opt-in revised author release-note paragraphs for offline Fusion task briefs, preserving the default additive-only rule and complete Markdown paragraph checks.
- Record a native Go API-extension Fusion comparison and rotated repeats with complete original-test qualification, call accounting, cheap-only controls, and explicit generalization limits.


- Record a fourth native Go Fusion pilot with complete pagination regression checks, lower observed cost and time than strong-only, and explicit cheap-only and sampling limits.

- Record a fresh native Go review-cursor Fusion pilot and three rotated repeats with complete held-out grading and explicit cost, timing and generalization limits.

- Record a native Go empty-page Fusion pilot and rotated repeats that preserve cost savings but fail the workflow latency gate.

- Use scoped operation offers for normal Catalog and Playground choices. Preserve the exact provider, operation, model, and policy selection across refreshes, block unavailable targets without replacing drafts, and assess explicit request parameters from endpoint metadata. Keep the full provider inventory in administrator configuration.

- Record a native Go literal-row Fusion pilot with isolated public feedback, complete original-test grading, and explicit cost and timing limits.

- Record the native Go numeric-ID fusion comparison with call costs and validation phase timings; production defaults remain unchanged.
- Add an offline Fusion state-consensus audit and retain the eight-state mirror diagnostic, including all rejected drafts and intentional control disagreements.
- Record paired small-model state-probe feedback with all charges, one behavioral recovery, and zero complete-task passes.
- Record a negative native Go mirror Fusion comparison with failed source-aware reviews, original-suite checks, and generated-test controls; no verifier strategy recovered the withheld regression.
- Retain a twelve-call, matched control-flow review of the Fusion mirror failure, with no recovered drafts and complete model-cost accounting.

- Record a two-task native Go Fusion pilot with matched strong-only acceptance, 38.13% lower model cost and 3.52% more warm workflow time, retaining failed cheap attempts and the harder task's cost regression.
- Record a native Go upload compatibility study, including its initial withheld regression, exposed-task requirements reviews, and one repaired versus one rejected saved draft.
- Retain later upload review draws and the successful targeted retry of an invalid edit, with inherited costs and sampling limits explicit.
- Record a recovered native Go quota-refresh comparison and original-test diagnostic, retaining failed correctness outcomes and explicit qualification limits.
- Add an opt-in research helper for bounded, read-only source investigation with observed-line citations and a reserved final report call.

- Add an opt-in Go redeclaration candidate repair for fusion research, with bounded compiler locations and provenance hashes; callers still compile and validate every proposal.

- Reject supplied skipped, cancelled or todo test counts in caller-side Fusion native and agreement cascades before accepting an artifact or dispatching another model call.
- Record a fresh-control Fusion repair comparison where all arms pass but the cascade costs more and takes longer than strong-only.
- Record two failed Fusion cheap-repair follow-ups, including cached-control accounting and a cheaper retrospective skip-repair comparison.

- Add an opt-in caller-side Fusion agreement cascade with independent drafts, exact native comparison counts and bounded fallback accounting.
- Allow one opt-in cheap repair in native Fusion cascades, with isolated rejected artifacts, bounded public feedback and unchanged verification and cost accounting. A skipped repair with a fresh fallback leaves unused feedback unread.
- Report a matched native Fusion policy comparison: an extra cheap repair failed quality and savings gates; retain the current opt-in fallback policy.
- Include tests declared inside plain JavaScript blocks and synchronous immediately invoked functions in Fusion regression holdout inventories, preserving setup and exact native counts.
- Support bounded literal tuple tables and direct registration statements in opt-in Fusion regression holdout groups, preserving exact native qualification requirements.

- Record a 30-task native Fusion confirmation: matched strong-only quality at 52.71% lower model cost, with a failed population latency qualification and explicit historical-task limits.
- Allow caller-side Fusion cascades to skip an extra cheap repair when the initial artifact is missing, preserving default behavior and call limits.
- Record a single-task Fusion syntax-repair study with shared-call accounting, the earlier negative comparison, and explicit quality and latency limits.
- Add opt-in Fusion regression holdouts with separate public and hidden native qualification, rejecting preservation-only evidence before inference.
- Add opt-in Tape assertion regression holdouts with separate native qualification of public and hidden failures.

- Route local proxy-key creation, rotation, and revocation through the running Worker's authenticated authority API, preserving migrated state and rejecting obsolete KV selectors instead of reporting ineffective writes.

- Allow the native-test Fusion cascade to opt into a two-call repair with an isolated failed draft and bounded public feedback.
- Allow native-test Fusion callers to opt into one verified repair of a failed strong fallback, with a three-call ceiling and bounded feedback from the latest failure.
- Add opt-in supplied-contract source handoff from a failed cheap candidate to a fresh strong fallback, preserving independent verification and shared budgets.
- Add compact Fusion repair feedback that preserves public diagnostics when previous edits exceed the prompt budget, with explicit truncation for oversized diagnostics.

- Add an opt-in native-test cascade adapter that rejects incomplete verification before fallback and preserves parser receipt types.
- Support opt-in finite test-registration loops as indivisible Fusion regression holdout groups, with exact generated-test counts and unchanged native qualification requirements.
- Record a two-repair big-integer Fusion controller check: 6/6 cascade passes, no fallback, 89.78% lower API cost and 10.01% lower observed mean workflow time than direct Terra, with explicit sampling limits.

- Record a three-task Fusion HTTP pilot with one successful fallback and 61.01% lower estimated API cost; report the fragile latency margin and native Mocha test accounting.

- Record a five-task Fusion cost study with four successful fallbacks, 58.49% lower estimated API cost and a failed no-slowdown gate.
- Record an object-equality Fusion transfer check with equal quality across all arms, lower small-model cost, and no fallback or added fusion-quality benefit.

- Report native Node Fusion repair costs with independent cheap-model controls and explicit limits on routing and collaboration claims.
- Record Fusion preparation and conditional repair pilots, including failed quality parity and cheap-first results without fallback rescues.

- Record a one-task serializer Fusion pilot with two fallback rescues and lower model cost, while retaining its failed workflow-time target and independent cheap-only comparison; report a separate direct-TAP verifier improvement.

- Record a parser Fusion feedback pilot: both cascades cost more than direct Terra; precise source context recovered one rejected edit in a small conditional study.

- Compare repeated Fusion routing studies against compact controls, with reproducible call/workflow timing and explicit failed latency gates.

- Document ten compact-first passes across five non-H2 Fusion tasks, with no fallback calls or additional mixed-model gain.

- Add opt-in source-hashed author task briefs for external Fusion benchmarks, with explicit rejection of title-only descriptions.

- Preserve the beginning and end of oversized Fusion adviser messages so long source excerpts do not silently discard their leading task instructions.

- Record a zero-call semantic Fusion routing screen: all twenty source-file holdouts choose strong-only, providing no savings.

- Document the complete thirty-task Fusion exact-anchor repeat: matched strong-only quality and 41.65% lower estimated model cost, but 13.97% more workflow time and a failed no-slowdown gate.

- Allow Fusion transfer reports to enforce a stricter declared workflow-time ceiling while preserving the historical 1.2x default.

- Document a fresh four-task Fusion URI comparison: all arms passed, and cheaper, faster independent small-model results prevented a fusion-value claim.

- Document a repeated Fusion comparison on three LRU-cache tasks, including per-round gate failures and a zero-call diagnostic that recovers rejected cheap edits through unique exact-source matches.

- Record a two-repair native Fusion controller study: six cascade passes, one fallback rescue, 71.24% lower API cost and 8.39% higher mean workflow time than direct Terra.
- Add an offline Fusion cascade feasibility calculator to separate cost and latency acceptance targets before larger benchmark runs. Invalid inputs report the field and its accepted range.
- Document a fractional-score Fusion false accept: public-test success hid a quality regression in both cheap outputs, despite lower cost and time.

- Document Fusion repair experiments: faster paired fallback API calls, but a full-workflow replay still trails cheap-only and fails the latency gate.

- Document a Fusion development run with exact-source anchor recovery: lower aggregate cost and time than strong-only, with explicit failures of the per-round qualification gate.

- Document a six-task Fusion transfer check: matched strong-only quality and 55.88% lower estimated model cost, but 24.68% more workflow time and a failed latency gate.

- Preflight only the models used by a Fusion benchmark, including selected strategy advisers and fallbacks; unrelated model availability or credentials no longer block a run.

- Document Fusion cost pilots: a one-task WebSocket saving failed to transfer to three redaction repairs; retain higher workflow time and study limitations.

- Stage Fusion public test files in one sandbox command while preserving file and symlink checks.
- Add an opt-in literal-source presentation for Fusion repair experiments, preserving exact edit guards while avoiding an extra JSON escaping layer around source and tests.

- Document a seven-task Fusion comparison with independent cheap-only and strong-only controls: 7/7 cascade success, three fallback rescues and 51.33% lower model cost than strong-only, with 5.99% higher measured time and explicit study limits.

- Document a live three-task Undici fusion pilot: 3/3 for cascade and strong-only, 58.85% lower model cost and 17.68% less measured workflow time; retain the per-task fallback penalty and pilot limits.

- Extend the SemVer Fusion evidence with two further tasks, including a cheap-only match and an explicit failed strong control.
- Record the SemVer Fusion pilot and same-package task-transfer results, including failed qualification and cost-increasing controls; keep production defaults unchanged.
- Preserve unsaved Fusion settings and readiness-policy selection when an earlier save or console refresh completes.
- Preserve exact microdollar amounts when editing provider budgets; reject fractional microdollars and out-of-range caps before saving.
- Preserve binding editor drafts across pending saves and refreshes, and retain acknowledged bindings when refresh fails.

- Allow trusted caller-side Fusion tasks to opt into replacements of package-root `index.js` and `default.js`, retaining source-path, test-file and size restrictions.

- Keep admin bootstrap credential counts consistent with its credential snapshot when a key expires during assembly.

- Report eligible soft-budget Realtime routes in the catalog while retaining hard-mode capacity and exhausted-budget checks.

- Add an offline cost-matched random-control comparison for paired Fusion evaluations, with explicit limits on retrospective results.

- Record the Devalue Fusion cascade and strong-model handoff pilots, including the failed combined gates and remaining critical-path latency.

- Explain static provider product and transport incompatibility with typed diagnostic codes. Preserve boolean compatibility decisions and keep credential, policy, quota, and budget admission with the host.

- Add `minimax/MiniMax-M4` to the existing MiniMax OpenAI-compatible Chat endpoint with the facts first-party pages publish for the model as of 2026-12-04: a 1,000,000-token context window, text/image/video input, a 262,144-token output ceiling, always-on adaptive thinking with `low`/`medium`/`high`/`xhigh`/`max` effort defaulting to `max`, and a $0.80/$0.05/$3.10 per-million input/cached-input/output price card with qualified reservation bounds. Requests keep the existing selected-key Chat transport and an unchanged caller body, and caller and provider hard-dollar budgets are now admitted instead of denied with `pricing_required`; see `docs/minimax-m4-model-facts.md`.

## 0.6.0 - 2026-11-26

**Highlights:** Expand provider and model support, strengthen routing and usage accounting, improve native session continuity, and add bounded caller-side Fusion workflows with explicit qualification evidence.

[Full release notes](https://github.com/openclaw/clawrouter/blob/v0.6.0/docs/releases/0.6.0.md) preserve all changes, contributor credit, and qualification results for this release. Fusion research notes include failed experiments and explicit limits; they do not establish general production gains.

Numbered releases publish source archives. Cloudflare deployment remains a separate operation.

- Share pinned historical test setup between CI and release verification so shallow release checkouts can run upgrade and rollback tests.
- Verify the configured Worker artifact and its exact bytes in release dry-runs.
- Add opt-in exact unique-search relocation for caller-side Fusion edits with misplaced line anchors, preserving strict matching by default.

## 0.5.0 - 2026-10-22

- Reject redirected Responses retrieve/cancel controls with a nonbillable 502 and prevent grant-owner transport replay; preserve pending-generation accounting and report only the numeric HTTP status for OAuth redirects.
- Add grant-scoped OpenAI/Anthropic native and manifest model list/retrieve with policy-filtered metadata, bounded same-grant pagination and zero router settlement. Keep the aggregate inference catalog separate, require stored API-key grants, and never let metadata permission/rate-limit responses cool shared inference grants.

- Add Claude Sonnet 5.5 and Haiku 5.5 model cards with native endpoint facts, cache pricing, and Haiku's full-request long-context rates above 100,000 input tokens.

- Accept Claude Messages/count_tokens bodies up to 32 MB (32,000,000 bytes), preserving the existing JSON parser through 8 MiB and applying bounded structural parsing only above it. Authenticate before expanded parsing; admit at most two expanded requests per isolate through response completion, with nonbillable `503 overloaded_error` and `Retry-After` for excess requests. Stream large upstream/R2 bodies with known lengths, preserve image/PDF budget bounds, and disclose full-document retention when enabled.

- Settle Claude server web search from authoritative JSON/SSE usage at $0.01 per search plus tokens on soft-budget and unmetered keys; web fetch costs tokens only. Hard-budget keys still need an explicit fixed policy request price because `max_uses` does not bound cumulative server-loop token costs. Preserve OpenAI hosted-search accounting and report missing or invalid search usage as incomplete.
- Preserve native OpenAI/Claude error envelopes and HTTP-200 SSE bytes, while first-event pre-output errors remain nonbillable. Preserve upstream request IDs and move router correlation to `x-clawrouter-request-id`; expose native IDs/rate limits via CORS and keep router error codes in a separate header. Strip pooled upstream organization/project/workspace response identifiers. Native expired-key errors omit management-only expiry fields, which remain on `/v1/key/inspect`.

- Add free OpenAI omni moderation through unified, native and manifest routes with API-key-only grants and normal auth/policy/quota enforcement. Policies allowing OpenAI without a model allowlist also allow moderation; these zero-cost requests consume the selected account's rate limits but are not count-limited by a positive monetary budget. Use explicit model allowlists to exclude them. Reserve the free moderation request format for OpenAI in the manifest compiler.

- Preserve repeated caller query parameters and unified/Fusion create queries without binding Responses ownership to incidental query data. Query-bearing creates support later continuation/retrieve/cancel without repeating their query; credential and configured-route changes still reject. Reject collisions with credential/operator upstream query keys. Previously created native owners containing caller query require one full-input restart after deployment.
- Forward OpenAI `X-Client-Request-Id` across supported native operations, including controls, multipart and WebSockets, without changing ownership. Reject caller-selected Anthropic workspace and user-profile headers with native 403 and zero-charge audit receipts until explicit operator bindings exist; profiles can carry trust grants and abuse attribution. Keep caller `Idempotency-Key` blocked without owner-bound replay authority.

- Refuse upstream HTTP redirects on initial and alternate-grant proxy requests: cancel the response body and return a nonbillable `502 provider_unavailable` without `Location`, rather than replaying credentials or request content at a redirect-selected destination.
- Bound alternate-grant preparation by the existing HTTP deadline and observed caller cancellation. Interrupted selection returns a nonbillable `502 provider_unavailable`; late admission cannot dispatch, while ordinary selection failure preserves the original provider rejection and `Retry-After`.

- Account for Anthropic fast mode (2×) and US inference (1.1×), including cache categories and JSON/SSE response usage. Omitted geography on supported models reserves 10% above global rates; null/unavailable usage settles at the admitted rate rather than failing or recording zero. Preserve native omitted/auto service-tier admission; unknown response tariffs fail with `pricing_required` under hard budgets (including late SSE errors) and retain the reservation without inventing Priority prices.

- Return HTTP 429 with `Retry-After` (exposed to browser clients) from the earliest grant recovery when a configured pool is only rate-limit cooling or awaiting published quota resets; failed-credential cooldowns and other unavailable pools keep HTTP 503 and the same error body.

- Reserve Claude base64 PNG/JPEG/GIF/WebP images in user content or user tool results at their documented visual-token bound from strictly parsed header dimensions instead of the full input window; image-shaped objects elsewhere, undocumented block keys, ambiguous PNG/JPEG headers and other media keep the full bound, and settlement still uses reported usage.

- Add OpenAI Decisions for GPT-6 Luna through unified, native, and manifest routes. Bill all input tokens, including cached and cache-written input, at the Decisions input rate with no output charge; preserve normal policy/budget enforcement and unchanged typed answers. Keep Chat/Responses prices and subscription transport limits unchanged.

- Add opt-in soft HTTP budgets with parallel fail-open checks, asynchronous idempotent charges and retry delivery, request timing headers, administrator-managed member caps, and GitHub team provisioning; keep reserve behavior as the default and preserve durable recovery ownership.

- Enforce independent ISO-week policy/principal budgets, show configured allowance windows, and provision members with $5,000/week by default; add a dry-run, field-preserving Ultrafast patch for existing team and Stable policies on GPT-6.1 Sol only.
- Repair authentication browser tests for expiry row labels and credential renewal, preserving auth-loss/no-replay assertions; refresh dashboard baselines for the intended member controls using platform-native rendering.

- Add OpenAI GPT-6.1 Sol with versioned Standard, Fast/Priority, Flex, and Ultrafast prices, cache and long-context rates, reasoning controls, and Chat token-limit normalization.
- Expire new proxy keys by default, support renewal of expired enabled keys, and let administrators stamp legacy expiries.
- Enforce independent UTC daily policy/principal budgets across keys with multi-leg reservation rollback and daily status.
- Allow Default/Flex/Fast by default and deny Ultrafast/unknown OpenAI tiers even without budgets; add policy/model/key tier controls and explicitly request Default for omitted/auto OpenAI API tiers so reservations use Default rates.
- Include policy steering hints in budget, tier and model refusals and session entitlements.
- Add console validity/performance choices, expiry warnings, renewal, daily allowances and administrator limit controls.
- Add dry-run-first `cf:members` provisioning for member policies and GitHub organization assignments.

- Verify the enabled prefix and 30-day expiration of the request-content lifecycle rule before reporting content provisioning success; reject conflicting existing rules without replacing them.

- Add verified, signed-tag GitHub source releases with a no-publish rehearsal; keep service deployment separately dispatched.

- Select scoped inference grants in the admission transaction using fenced, secretless authority projections; keep credential-owner materialization authoritative for revocation and retain legacy projection fallback.

- Collapse proxy-key admission into one canonical authority read and preserve atomic grant selection, migration fences and revocation checks; reuse compiled discovery metadata and instrument local authority RPC counts.

- Add a dependency-free load generator and synthetic local subscription-pool stress harness with latency, disconnect and accounting diagnostics; avoid deep-copying prompts and tools during top-level request-field renames.

- Add optional policy model allowlists across discovery and inference, Claude Opus 5.5 pricing, and opt-in policy-scoped pool status with shared subscription eligibility and seven-day usage.

- Make Claude subscription pools model-aware, retain scoped weekly quota and account facts, add an included-quota reserve and explicit paid environment fallback, and use the Claude Code 2.1.288 identity.

- Attribute usage to the final upstream grant and lane with additive ledger storage, a bounded admin daily-model aggregation API, and a Subscriptions page for account headroom, extra usage and traffic.

- Refresh the streaming parser, Cloudflare toolchain, admin icons and Vite, and pnpm within their current major versions; preserve Node.js 24 and the two-day dependency cooldown.

- Use one shared autoreview installation from `openclaw/agent-skills`; repository entrypoints now receive upstream fixes without copied helpers or test suites. Install once with `python3 scripts/install-skills autoreview` from agent-skills, then run `python3 "$HOME/.agents/skills/autoreview/scripts/autoreview"` from this repository. Refresh copy installations with `--mode copy --force`. Canonical autoreview disables Kimi until it supports private prompt transport; use Codex or another supported engine instead.

- Upload an optional Lanseq API key through the production deployment workflow using `CLAWROUTER_PROVIDER_LANSEQ_API_KEY`; leave unconfigured Lanseq unavailable without blocking other providers.

- Add background Responses creation, retrieval, streamed resumption and cancellation for declared OpenAI API routes. Keep controls on the original authorized credential route without new reservations; recheck queued caller authority before dispatch. Add bounded usage collection, durable financial recovery and authenticated operator inspection/replay. Preserve creation-only transport admission and request-bound accounting; select durable recovery only for the actual full-capable transport. Keep pending-response polling separate from financial retry backoff. Recovery locators remain distinct from authentication and settlement receipts; unresolved durable obligations require a recovery-aware runtime, not a pre-recovery rollback.

- Return the same full-input restart guidance for HTTP and WebSocket continuations when their recorded upstream account becomes unavailable during request preparation. Preserve unrelated authorization errors and zero-charge rejection accounting.

- Correct the architecture and API reference to describe retained-tool pricing enforcement for HTTP/SSE and WebSocket response-ID continuations, including fixed tariffs, unmetered requests, and rollout limits.

- Add an operator-run account-inventory read using credentials injected from the operator secret manager. Print versioned API-visible counts and digests without account identities, credentials or raw server errors; keep raw credentials out of GitHub Actions and the operation independent of account-readiness APIs.

- Require a reviewed `expected_sha` input for production and FakeCo deployment workflows. Reject a different dispatch source before checkout and verify actual `HEAD` before setup, installation, or preflight writes. Existing dispatch callers must supply the new field.

- Require durable parent tool-pricing evidence before measured Responses continuations. Retained hosted fees/work and unknown response-ID ancestry now return `pricing_required` before HTTP or WebSocket dispatch, including when a provider budget is enabled mid-chain. Preserve explicit fixed tariffs, unmetered requests, clean continuations, and routing errors; deploy the proof producer first without assuming old writers have drained.

- Validate usage ingestion receipts before acknowledging queue delivery or direct fallback. Reject unrelated or malformed success responses while preserving independent budget settlement and retention-expiry outcomes. Deploy the receipt producer before this consumer; prolonged version skew or rollback can send messages to the existing dead-letter queue.

- Add OpenAI GPT-6 Sol and Luna with published Standard, Fast/Priority, and Flex prices, cache and long-context rates, reasoning controls, and Chat token-limit normalization.

- Add OpenAI `tts-1` speech through unified, native, and manifest routes. Reserve UTF-8 input bytes at the published character rate, settle completed binary audio from Unicode code points as a request estimate, and retain conservative reservations for incomplete or unqualified delivery. Request retention can include speech text; generated audio is never archived.

- Read session usage from the policy's accounting tenant, including the default for policies without a tenant, so changing a user's tenant does not hide their charged requests.

- Update DeepSeek's dated peak-price cards, add canonical Flash and the documented vision alias, and retain exact upstream spellings and Pro. Label measured costs as published-rate upper bounds rather than invoice amounts; higher reservations can require a lower native `max_tokens` under unchanged budgets. Preserve fixed tariffs, missing-usage reservations, and prior ledger debt.

- Reserve DeepSeek's full declared output bound unless a valid native `max_tokens` lowers it, including Fusion readiness. Existing measured requests can newly return HTTP 402 under unchanged budgets; lower the native cap within the remaining balance. Preserve prior spend and outstanding reservations, and normalize inclusive Chat cache hits without double-counting input or discounting conflicting counters.

- Price Gemini native Standard, Flex, and Priority tiers using their published cards, preserve Flex's lower reservation, and settle Priority downgrades from consistent returned tier evidence.

- Keep retained-request inspection on the latest selection, cancel replaced or closed reads, and prevent late replies from reopening or overwriting the panel.
- Record known no-charge outcomes with an explicit usage basis across HTTP and WebSockets, while preserving fixed tariffs, retained estimates, unavailable prices, and all budget amounts.
- Qualify Codex catalog models with the issued key's exact native HTTP Responses offers, and enable provider-wide WebSockets only when every exported model has a matching eligible offer. Preserve the selected model and previous configuration when eligibility changes.

- Add explicit Codex Desktop root setup with coherent restoration of prior routing settings, preserved authentication and user preferences, and clear API-key Fast and environment-loading limits.

- Keep policy selection separate from existing binding edits, while new bindings still default to the selected policy.
- Preserve unsaved policy drafts across refreshes and completed saves, provide explicit discard, and keep missing selections visible. Keep explicit disablement and later edits intact, attach edits made during creation to the created policy for the next save, and wait for the initial policy list before enabling saves. Keep newer action outcomes visible when an older console refresh completes.
- Reconcile pending policy saves by field after reselection or discard, preserving explicit field, template, and provider edits without rolling back untouched disabled state or budget on the next save.
- Preserve policy field intent through reporting refreshes and lost save responses, including equal-value reads. Apply untouched server fields and retire only edits covered by the matching Save or Disable acknowledgment.
- Separate proxy-key creation from rotation in the console, serialize key actions across admin and personal screens, and keep one-time secrets, drafts, and action status owned by the operation's identity. Show uncertain outcomes and clipboard failures without replaying dismissed secrets, and preserve table action contrast in both themes.
- Assess Fusion sampling, reasoning, and tool intent from source-linked model/endpoint facts. Reject documented synthesizer conflicts before adviser spend, preserve caller fields, and omit unqualified adviser temperature and local reasoning defaults.
- Qualify Groq GPT-OSS 120B and Fireworks GPT-OSS 120B/GLM 5.2 Chat reasoning values, including Groq logprob field restrictions, before Fusion adviser spend. Preserve accepted effort aliases and native passthrough without inferring sampling, tool support, or prices.

- Preserve the initiating cause when Responses WebSockets close. Client disconnects record `client_error` without an invented HTTP status; unsent requests release reservations, while sent requests without final usage retain their estimate.

- Keep failed console refreshes visible after successful edits, label stale usage with its snapshot time, and show unavailable spend and balances as unknown.
- Show readable server error messages in console actions while preserving HTTP failure status and authentication codes; success-looking error text no longer appears connected. Keep Playground response bodies intact.
- Expose Catalog service-kind filters as a labeled button group with an explicit pressed choice, preserving keyboard operation, search, and result counts.
- Make Access resource tabs keyboard navigable with manual activation, associated panels, and visible focus at narrow widths. Preserve one-time secrets during focus-only movement and editor drafts across resource changes.
- Keep Fusion flow connectors between their model stages on narrow screens by rotating only the arrow glyphs.
- Open loaded policies from Catalog and Users only after accepting any unsaved-draft discard; keep informational access rows and unavailable policy references noninteractive.
- Open the Policies tab when adding a Catalog service to the current or New policy draft, preserving unsaved edits and avoiding duplicate service selections.

- Keep a grant's previous provider attachment until replacement credentials commit. Reserve active capacity as unselectable pending membership, allow paused imports into full active pools, retain inactive attachments, and recover partial publication through committed admission receipts and generation-checked owner reconciliation. Repeated revocation clears failed reconnect reservations. This storage upgrade requires forward recovery; environment-fallback activation and legacy attachment backfill remain separate work.
- Recover corrupt or oversized legacy upstream grants through explicit authenticated replacement or revocation. Preserve owner identity and pool generation fences, discard old secret bytes, and keep ordinary edits, OAuth and contribution imports strict. A missing KV value cannot erase retained legacy attachments during account creation.

- Reject incomplete prices for Sonar Pro mandatory request fees, hosted tools, remote MCP, multi-agent work, Claude compaction, and opaque prompt/cache configurations under measured budgets; cover Responses Lite and tool-search declarations, align catalog and Fusion preflight admission, preserve fixed tariffs and client tools, and mark unmetered costs unavailable.

- Correct Together GLM-5.2 input reservations to its published 1,048,575-token ceiling, preserving token rates and measured settlement while rejecting underfunded large requests before dispatch.
- Verify durable usage visibility after each successful deployment smoke request with the same caller key and a bounded read-only poll. Preserve provider health and report ingestion visibility failures without repeating paid requests.
- Allow the Cloudflare deploy workflow to select an OpenAI smoke model, including Astra, while an empty selection preserves the existing catalog default and single-request smoke.

- Restrict personal usage audit events to the authenticated principal, or unattributed events for the authenticated service key, while preserving shared policy totals and administrator audit access.
- Distinguish accounted cost estimates, fixed tariffs, unavailable prices, and budget reservations throughout the console; show zero amounts, budget scopes, and UTC monthly limits explicitly.
- Keep public HTTP Responses continuations on the original credential owner across token refresh. Register response and Codex turn identities before publication, preserve ordinary pool failover, and require a visible restart when ownership changes or expires.
- Preserve Codex turn state and response ownership across WebSocket reconnects and WebSocket-to-HTTP fallback. Register metadata before forwarding, retain per-create authorization, and bound pending publication without changing cancellation accounting.
- Record bounded retained-tool evidence on Responses identities across HTTP and WebSockets, reject conflicting producers, and preserve unknown history without changing pricing or budget admission. Strict inherited-tool enforcement remains a separate rollout after producer deployment.

- Preserve provider kill switches and budgets during concurrent connection edits, and show per-provider pending state in the console.

- Deny proxy requests and subsequent WebSocket turns for explicitly disabled key owners, and show their credentials as owner-disabled without changing unowned service keys or retained policy bindings.
- Clear protected console data and drafts when browser authentication expires or identity changes. Keep sign-in gated until the session is verified, preserve in-flight key ownership, and distinguish authentication loss from permission, CSRF, and reporting failures.
- Add collision-safe proxy-key creation and active-key-only rotation. Serialize credential authorization, current-policy checks, and revocation in the authority so concurrent writes cannot restore an old secret or owner; preserve existing PUT and CLI upserts.

- Preserve local administrator roles during user, policy-assignment, and automatic-assignment edits, including profile saves that race with an explicit role change.

- Scope client model/operation offers to actual credentials and ordered session policies, preserving the authenticated caller when no active policies remain, with principal/provider budget observations, explicit unavailable reasons, and separate HTTP playground versus key-only native/WebSocket access. Match Access policy selection to the existing default dispatch tenant and reuse canonical runtime pricing and grant checks. Preserve saved provider probe diagnostics independently of operation eligibility. Keep v1 native base URLs as route-location metadata; scoped offers, not those strings, describe caller eligibility.
- Emit a concrete HTTP Fusion catalog offer with the synthesizer's selected policy and generation, shared catalog types, and synthesis-first compound affordability while preserving fail-open advisers.
- Reassess Fusion's final request against the retained budget limits and settle its current estimate without changing the original reservation receipts or held amount.

- Publish a revision-bound provider snapshot from CI so code-only contributors can regenerate the catalog without a local dependency install.

- Match catalog models to their declared endpoints and reject incompatible native selections. Route opaque model IDs through explicit endpoint passthrough contracts without borrowing the first model's capabilities or pricing, while preserving the local provider's zero API charge.

- Validate every provider manifest against its canonical JSON Schema before compilation, including ordinary pricing cards, safe integer rates, calendar dates, and unknown fields; retain semantic route and pricing checks.
- Account for Gemini native thinking and cached tokens, honor native output and candidate limits, and reserve the full input bound for cached content and media references.

- Add a Codex CLI profile workflow to connect an issued key, verify catalog access, refresh official native metadata, and remove unchanged owned settings while preserving user configuration and credentials.

- Prevent duplicate playground requests, cancel pending requests when starting a new chat, and preserve new drafts when earlier replies arrive.
- Allow OpenRouter API-key-only setup without a site URL; omit unset optional attribution headers consistently in readiness, requests, and grant maintenance while keeping required templates strict.
- Keep upstream grant lifecycle changes authoritative in their credential owner. Stale requests cannot undo disablement or revocation; secretless revocation tombstones require fresh credentials to reconnect, and grant metadata and pool updates are serialized with owner mutations. Publish each materialization's final state once to respect KV write limits.
- Distinguish paused upstream grants from revoked credentials, allow paused grants to be revoked, and require fresh credentials to reconnect revoked grants in the demo.
- Show confirmed upstream account saves, revocations, credential refreshes, and quota results immediately. Keep later edits and selections intact, release write controls before metadata refresh, and prevent older reads from undoing the acknowledged result.
- Route grant CLI imports and revocations through the authenticated admin API, including explicit loopback `--local` targets. Preserve whole-grant replacement, clear omitted old credentials, and migrate legacy KV disablement or revocation before credential-owner maintenance can use secrets.
- Deny expired or invalid retained-content reads with a content-free, non-cacheable not-found response, independently of physical archive deletion.
- Sweep expired self-host archive objects after startup and on bounded periodic ticks, persist cleanup progress across restarts, and cap legacy archive retention by upload age without changing managed R2 lifecycle ownership.
- Keep standalone smoke readiness alive through stalled health requests and response bodies, cancel each expired attempt, and preserve existing self-host and deployed readiness limits.

- Match Cloudflare Access applications by exact destination instead of display name, reject ambiguous or name-only collisions before writes, and inspect all application and policy pages during provisioning.
- Fix production Cloudflare KV provisioning by using the same exact-title API creation as FakeCo, and require account credentials before changing resources.

- Preserve dispatched budget charges through reservation expiry and delayed recovery, release abandoned pre-dispatch work to zero, and require confirmed idempotent settlement receipts before acknowledging retries.
- Retain qualified estimates or fixed tariffs when dispatched HTTP requests fail before response headers, while keeping pre-dispatch failures at zero and preserving error and cancellation outcomes.
- Cancel discarded grant-rejection bodies before HTTP failover, and retain one conservative budget charge when an alternate request fails without response headers. Preserve the original rejection when no alternate can be selected.
- Isolate policy, principal, and provider budget charges when their identifiers share a ledger address, preserving existing balances and ambiguous legacy debt without resetting budgets or orphaning settlement receipts.
- Use the shared Access-aware admin transport for pool-ticket issuance, preserving protected ticket output while bounding admin responses and keeping raw response bodies out of error messages.
- Acknowledge completed key and grant mutations without reading unused success payloads, preserving successful CLI outcomes for large accepted grant metadata while keeping ticket and error reads bounded.

- Apply concrete Chat model eligibility to Fusion discovery, including selected-policy pricing, provider limits, and grant availability, while preserving fail-open advisers.
- Reject hosted web search before dispatch under measured budgets without a fixed policy tariff; keep unmetered forwarding and report its price as unavailable instead of token-only spend.
- Record failed streaming response and delivery outcomes independently from HTTP status and billed usage, with bounded SSE inspection that retains late terminal facts on long streams.
- Meter declared Responses JSON and SSE bodies with bounded scalar inspection, including usage after large output or inside a large terminal event, while preserving stream delivery, cancellation, and conservative charges when metadata cannot be verified.
- Settle HTTP accounting when the Worker runtime reports ingress cancellation, without losing already reported terminal usage. Document the unresolved idle-disconnect notification limit and its explicit strict diagnostic.
- Preserve the first HTTP cancellation or failure cause through response delivery without extending endpoint deadlines beyond response normalization. Keep accepted rejection statuses when error details cannot be read. Internal Fusion deadlines no longer appear as caller cancellations.

- Recover rejected usage-queue publication through the existing policy usage ledger, retaining event IDs to deduplicate redelivery without masking budget-settlement failures.
- Return explicit stored, duplicate, and retention-expired usage-ingest receipts, preserving the first retained event and its timestamp without hiding storage failures. Existing usage consumers remain status-based for producer-first rollout.

- Export authorized native Codex model catalogs while preserving official agent metadata, add sourced Sol/Terra/Luna routes and tier prices, and document API-key and desktop hybrid setup.

- Bridge qualified native Responses WebSockets with per-create authorization, pinned grants, bounded queues, retention, and shared budget settlement.

- Add Azure OpenAI and OpenRouter native HTTP/SSE Responses routes. Share discovery and runtime grant endpoint eligibility, honor provider budgets, and preserve native upstream model namespaces.

- Account for OpenAI Standard, Fast/priority, and supported Flex tiers using dated per-model prices, conservative admission, and actual served-tier settlement. Preserve unmetered forwarding for undeclared tiers, show unavailable prices in usage totals, retain estimates when metered usage is incomplete, and refresh the GPT-5.6 Sol alias prices.
- Add GPT-6 Astra to the OpenAI catalog with its reasoning efforts, standard token and cache-write pricing, long-context rates, and Chat Completions token-limit mapping.

- Select smoke-test models from the chosen endpoint's declared capabilities, preserving native model names and configured Azure deployments instead of stale or synthetic defaults.
- Build smoke requests from declared formats and capabilities, preserving renamed provider and endpoint support. Keep unresolved request templates visible without dispatching or claiming provider verification, and scope inline AWS/Cloudflare smoke overrides to their bundled providers.
- Accept declared Cloudflare AI Gateway universal array bodies through manifest and native routes, preserve upstream fallback order and request content, and omit per-entry transport credentials from retained content while enforcing existing budgets.

## 0.4.0 - 2026-09-22

**Highlights:** Lanseq joins the provider catalog, with more reliable Fusion accounting, safer route parsing, and corrected Bedrock request signing.

### Changes

- Add Lanseq's Qwen3.8-27B INT4 model with OpenAI-compatible chat, SSE streaming, and dated token pricing; thanks @CHYYX for #153.
- Cancel discarded Fusion adviser responses, including late arrivals after a deadline, so failed calls release budget reservations and deliver their usage events without delaying the synthesizer.
- Contain rejected Fusion adviser invocations and body reads when their deadline has already elapsed, avoiding unhandled promise rejections while the synthesizer continues.
- Reject malformed percent-encoded proxy, native, admin, and pool-submission route identifiers with HTTP 400 instead of HTTP 500, without performing the requested mutation or upstream call.
- Correct Bedrock SigV4 query signing for mixed-case and percent-encoded parameters by sorting encoded names and values in byte order.
- Remove unsupported OpenAI subscription browser Connect and explain Platform API-key setup, direct Codex login, and the private facade's limits; thanks @imrane for the report in #141.
- Exclude repository documentation, review tooling, and tests from the self-host Docker image and build context.
- Refresh Worker/admin dependencies and pnpm, pin CI actions to reviewed releases, and remove stale install exceptions while preserving Node.js 24 and the 48-hour dependency release-age policy.

## 0.3.0 - 2026-09-11

### Highlights

Claude subscription pools add protected credential intake and quota-aware routing. The private Responses facade gains an isolated Worker entrypoint, explicit API transport, and bounded fallback that preserves conversation continuity.

### Changes

- Add Claude subscription pools with protected contributor tickets, durable credential ownership, quota-aware routing, configurable keep-warm requests, and access-only setup-token support; shared subscription pooling still requires separate Anthropic authorization; thanks @fuller-stack-dev for #122.
- Add Claude Fable 5.1 with current input, output, and cache pricing, and update the Claude subscription transport identity to the minimum compatible client version; thanks @fuller-stack-dev for #123 and #124.
- Add an isolated private Worker entrypoint and explicitly configured OpenAI API transport alongside the existing private subscription transport; deployment isolation, upstream entitlement, and native-client compatibility remain provisioning requirements.
- Add opt-in, single-attempt private fallback for explicit availability failures while pinning continuation state to its original target, including mixed-case and singleton-array turn-state headers in JSON and SSE responses.
- Increase the private request-body limit from 1 MiB to the shared 8 MiB JSON limit while keeping request validation bounded.
- Recheck private workload revocation after uploads and binding reads, and prevent case-variant upstream identities from leaking through private responses.
- Preserve administrative user changes during automatic assignment reconciliation, and keep canonical authority records authoritative during legacy migration races.
- Preserve binary proxy response backpressure and consolidate response inspection, delivery, usage aggregation, and reservation-owned settlement without changing public contracts.
- Add content-free server-side predicates and exact consumed-byte counts for authenticated private requests rejected locally with HTTP 400.
- Report the application version in health and service discovery responses so deployments can verify the serving release.
- Refresh Worker and admin dependencies and pnpm, including patched local Worker image codecs, while preserving Node.js 24 support and the 48-hour dependency release-age policy.

## 0.2.2 - 2026-08-31

- Bound stalled session avatar, Cloudflare Access, and local-console sign-in requests with the existing fetch timeouts; thanks @SebTardif for #121.

## 0.2.1 - 2026-08-28

### Highlights

Anthropic budget settlement now accounts for cached tokens correctly and releases token-priced reservations for refusals that produce no output.

### Changes

- Correct Anthropic cache-token costs and budget settlement, preserve cumulative streaming usage, and retain reservations for incomplete Anthropic and OpenAI streams.
- Release token-priced reservations for Anthropic refusals before any output while preserving reported usage.
- Add Claude Fable 5, Opus 5, and Sonnet 5 with input, output, and cache pricing; document Fable 5's mandatory upstream retention without changing the Anthropic default model.
- Add an opt-in private Responses alias facade with verified owner or isolated opaque-workload authentication, broker-only OAuth, explicit reasoning capabilities, and bounded native Lite protocol and model containment; it has no shared catalog, grant, retention, or billing integration, subscription output limits remain unenforced, and full client and isolation proof remain deployment prerequisites.
- Prevent control-plane runtime details from reaching client errors while preserving explicit validation failures.
- Validate deployed Access redirects from parsed URL origins and paths.
- Refresh Worker and admin dependencies, pnpm, and GitHub Actions while preserving the dependency release-age policy.
- Refresh the bundled autoreview skill from its canonical source and clarify synthetic detector fixtures.

## 0.2.0 - 2026-08-16

- Add opt-in self-hosted console sessions with trusted TLS reverse-proxy origin checks and race-free sign-in throttling; thanks @b3nw for the contribution in #106.
- Add tenant-global monthly provider budgets with preflight enforcement, dual-ledger settlement, retry-safe accounting, and console spend controls.
- Fix console pages loading scrolled past the header; view changes now reset scroll and the Access tab strip scrolls only itself.

## 0.1.0 - 2026-07-16

First tagged release: a provider-neutral API gateway and router for OpenClaw services — TypeScript Worker data plane, Durable Object budget and usage ledgers, policy-driven access control with Cloudflare Access/GitHub identity, a management console, and a Docker self-hosting profile.

### Routing and data plane

- Replace the Rust/Wasm data plane and provider compiler with a modular TypeScript Worker while preserving Durable Object storage and public API contracts.
- Add policy-configurable priority, round-robin, least-used, quota-aware, and weighted grant routing with optional identity/session stickiness, per-provider eligibility, stale-state gates, and failover controls; thanks @Avg8888 for the proposal in #59.
- Add policy- and tenant-scoped same-provider grant pools with deterministic priority selection, provider-reported quota and auth-state tracking, console cooldowns, and one safe same-provider retry after 401, 403, or 429 responses.
- Normalize pre-stream upstream failures on OpenAI-compatible streaming routes to real HTTP 4xx/5xx JSON errors while keeping SSE error events after stream commitment.
- Resolve native path models for pricing and omit unpriced catalog models for budgeted proxy keys without fixed request pricing.
- Add canonical request, W3C trace, and session correlation across OpenAI-compatible responses, CORS, metadata-only usage/status events, bounded error logs, and session-stable grant selection.
- Make accounting finalization independently retryable, shard usage ledgers by tenant and policy, and collapse provider-readiness checks into one authority lookup.
- Merge overlapping model and manifest routes into one catalog entry per provider.

### Access, quotas, and credentials

- Gate the console behind Cloudflare Access with verified GitHub organization membership, and bind organization/team assignment rules automatically from the verified sign-in identity.
- Add opt-in per-maintainer budget quotas with principal-scoped ledgers, usage status, and admin breakdowns while preserving policy-wide defaults.
- Add self-service proxy-key creation, rotation, listing, and revocation for signed-in maintainers, constrained to caller-owned credentials and effective policies.
- Add default-on, policy-controlled 30-day request-content retention with visible user disclosure, per-user exemptions, and admin inspection.
- Add role-aware user and admin dashboards with service readiness, shared quota pools, and privacy-safe Access-session usage totals.

### Providers and models

- Add SigV4-signed Amazon Bedrock `InvokeModel` and `InvokeModelWithResponseStream` proxying with scoped credentials, model-native request bodies, and guarded header forwarding.
- Add current flagship model catalogs with dated list pricing — GPT-5.6 and GPT-5.5, Claude Opus 4.8, Gemini 3.5 Flash, GLM-5.2 — and refresh Google, Groq, xAI, Hugging Face, Together, DeepSeek, MiniMax, and Mistral defaults, including the Mistral embedding model.
- Add an on-demand `clawrouter/fusion` chat model with parallel local or hosted advisers, a policy-native final synthesizer, OpenAI-compatible Ollama/LM Studio routing, per-policy readiness preflight, and grouped usage lineage with aggregate cost and latency.

### Console

- Redesign the console with the Patchboard visual system: copper-on-graphite dark and blueprint-paper light themes, bundled variable fonts, a full-bleed racked frame, a persistent theme toggle, and higher-contrast status, focus, and selection states.
- Rebuild the Playground as a multi-turn chat with a provider-first model picker, per-turn request/response inspection, model-alias resolution, and route-specific service requests.
- Add accessible 30-day request and provider analytics to Dashboard and Usage, 30-second auto-refresh that never overwrites unsaved admin edits, and proxied Gravatar thumbnails that expose no email hashes or user network metadata.
- Add desktop and mobile visual regression, automated WCAG AA checks, visible-keyboard-focus proof, and restrictive browser security headers.

### Deployment and self-hosting

- Add a supported Docker self-hosting profile with local workerd persistence, admin API bootstrap, end-to-end smoke coverage, and no Cloudflare account requirement.
- Add a locked Cloudflare FakeCo staging profile and deploy workflow with fail-closed first deploys, environment-scoped credentials, service-token automation identity, and a confirmation-gated teardown that retains KV, R2, and zone state.
- Document first-party OpenClaw setup, credential-scoped dynamic model discovery, supported transports, multi-provider smoke testing, and quota reporting on a standalone integration page.

### Hardening and fixes

- Validate and canonicalize every admin control-plane payload before persistence: proxy credentials, provider connections, access users, policy grants and bindings, policy shapes, and assignment rules.
- Reject non-object proxy request bodies, malformed admin mutation roots, ungranted or empty upstream credential bundles, and malformed provider request paths before routing or budget reservation.
- Honor manifest-declared optional provider bindings in readiness, preserve stored multi-field credential bundles when editing grant metadata, and accept bearer authentication schemes case-insensitively.
- Fix the Anthropic token-count live smoke, Mistral embedding model selection, stale Playground bodies and path values on provider switches, stale provider IDs blocking policy edits, obsolete OpenAI reasoning-model token limits, and repeated content-retention provisioning.
