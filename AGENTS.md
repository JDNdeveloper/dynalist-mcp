# Dynalist MCP Server

Other agent prompt files (e.g. `CLAUDE.md`) are symlinks to `AGENTS.md`. All edits should be made in `AGENTS.md`.

MCP (Model Context Protocol) server that integrates Dynalist.io with Claude and other AI assistants. Allows reading, writing, searching, and organizing Dynalist documents programmatically.

## Setup

No build step. Bun runs TypeScript natively.

```bash
bun install          # Install dependencies
bun run start        # Run the MCP server
```

> **Warning:** MCP Inspector and MCP clients (e.g. Claude Code) connect to a live Dynalist account and can modify and delete data. Make sure your `DYNALIST_API_TOKEN` points to a **test account**, not your real one. If you are unsure, list all documents and confirm they look like a test account's documents, not real ones.

## **IMPORTANT: After making ANY code changes, run `bun run check`.**

```bash
bun run check        # Typecheck + lint + tests + generate docs
```

**This is mandatory before committing.** Under the hood, `check` runs five steps in parallel and prints the output of any step that fails:

1. `bun run generate-docs` (regenerate docs/tools.md, docs/configuration.md, docs/api-coverage.md, docs/instructions.md from source).
2. `bun run typecheck` (tsc --noEmit, once with Bun types and once with Workers types via `tsconfig.worker.json`).
3. `bun run lint` (ESLint).
4. `bun test` (full test suite against dummy server).
5. `bun run test:worker` (Worker tests and the HTTP parity suite in the Workers runtime, via Vitest).

If any step fails, do not commit. Fix the issue first.

Individual steps if needed during development:

```bash
bun run typecheck    # Just tsc --noEmit
bun run lint         # Just ESLint
bun test             # Just the test suite
bun test --watch     # Watch mode for development
bun run test:worker  # Just the Worker tests (Vitest, Workers runtime)
bun run generate-docs # Just regenerate docs
```

Tests run against a dummy Dynalist server (in-memory) via the real MCP protocol. Test files are in `src/tests/tools/`. Worker tests live in `src/tests/worker/` and end in `.vitest.ts` so `bun test` skips them. The parity suite reruns every `src/tests/tools/` file over OAuth and HTTP into the Durable Object, so tool tests must stay compatible with both `bun:test` and Vitest.

## Development workflow

1. Make changes.
2. Run `bun run check` to verify everything passes.

## Staging for review

When handing changes to the user for review, stage everything except the text the user reviews. Leave unstaged only files that change:

- **Copy in user- or agent-facing places**, such as MCP instructions and tool descriptions. Review happens in the generated docs (`docs/tools.md`, `docs/configuration.md`, `docs/api-coverage.md`, `docs/instructions.md`), so leave those unstaged and stage their source files (e.g. `src/instructions.ts`, `src/tools/descriptions.ts`).
- **Agent-facing text that no generated doc includes**, such as error messages, warnings, and other strings returned in tool responses, or prompts in scripts. Leave the source file unstaged even if it is mostly code.
- **User-facing documentation**: `README.md`, `AGENTS.md`, and the hand-maintained `docs/*.md`.

Stage everything else, including code comments. If the user edits a generated doc, port the edit to its source file and regenerate. Restage code files after each further change. A file the user stages counts as reviewed, so leave later edits to it unstaged and the user sees only the new diff.

## Updating package.json

`package.json` is the single source of truth for project metadata. Keep it in sync when: adding or removing dependencies, adding new scripts, changing the project description, or bumping the version.

## Project structure

Only files of note are listed. Use the filesystem for a complete listing.

```
src/
├── index.ts                      # Stdio entry point
├── server.ts                     # Shared MCP server factory (identity, instructions, tools)
├── instructions.ts               # MCP instructions prompt (shared with doc generator)
├── config.ts                     # Zod-validated config core with pluggable loaders (no Node imports)
├── config-file.ts                # Config file loader with mtime-based reloading (stdio only)
├── persistent-store.ts           # State that must survive across requests (batch state, file tree cache)
├── access-control.ts             # Path-based ACL (deny/read/allow policies)
├── document-store.ts             # LRU-cached document reader with version checks
├── types.ts                      # Shared types (OutputNode, NodeSummary, etc.)
├── dynalist-client.ts            # Wrapper for the Dynalist API
├── sync-token.ts                 # Opaque sync token generation (sha256-based)
├── version-guard.ts              # Pre/post-write version checks for race detection
├── tools/
│   ├── index.ts                  # Aggregator - registers all tools
│   ├── descriptions.ts           # Shared parameter descriptions and guidance constants
│   ├── node-metadata.ts          # Heading/color string enums and API translation maps
│   ├── meta.ts                   # Meta tools (get_instructions)
│   ├── read.ts                   # Read tools (list, search, read_document, etc.)
│   ├── write.ts                  # Write tools (inbox, edit, insert)
│   ├── structure.ts              # Structure tools (delete, move, reorder)
│   └── files.ts                  # File management tools (create, rename, move)
├── utils/
│   ├── dynalist-helpers.ts       # Shared tool helpers (size check, tree builder, etc.)
│   └── write-response-helpers.ts # Post-write readback and sync token for item write tools
├── worker/
│   ├── index.ts                  # Cloudflare Worker entry point
│   ├── app.ts                    # OAuth provider wiring, allowlist re-check, Durable Object forwarding
│   ├── github-handler.ts         # Consent page and GitHub sign-in (/authorize, /callback)
│   ├── mcp-durable-object.ts     # Durable Object that owns shared state and serves MCP requests
│   ├── audit-log.ts              # Long-term sign-in audit entries in Durable Object SQLite
│   ├── durable-object-store.ts   # PersistentStore backed by Durable Object storage
│   ├── env-validation.ts         # Secret and binding validators (shared with the setup script)
│   └── env-config-loader.ts      # Config loader for DYNALIST_MCP_CONFIG_JSON
└── tests/
    ├── tools/                    # Tool integration tests against dummy server
    └── worker/                   # Worker tests and HTTP parity harness (Vitest, Workers runtime)
scripts/
├── bundle.sh                     # Build the .mcpb distribution artifact
├── check.ts                      # Run all check steps in parallel (bun run check)
├── generate-docs.ts              # Generate docs/tools.md, configuration.md, api-coverage.md, instructions.md
├── generate-manifest.ts          # Generate dist/manifest.json from package.json
├── haiku-validation.ts           # Weak-model instruction validation harness
├── release.sh                    # Tag, release, and upload .mcpb to GitHub
└── worker-setup.ts               # Guided Cloudflare Workers setup (wrangler.jsonc, secrets)

```

## MCP text: instructions vs. tool descriptions

There are three places text reaches the agent, each with a different role:

- **MCP instructions** (`src/instructions.ts`): cross-tool workflow patterns, system-level concepts, and general rules of engagement. Example: "Read a document before writing to obtain the version." Do not repeat per-tool details here.
- **Tool description** (the `description` field on each tool): what the tool does and when to use it. Example: "Edit one or more items in a document."
- **Parameter descriptions** (Zod `.describe()` strings): what a single parameter means, where to get the value, and what happens on invalid input. Example: "Document version from your most recent read_document response."

### Writing style

All MCP text must be concise, precise, and unambiguous. Every sentence should carry information. Use imperative language and state constraints as rules, not suggestions.

Bad (verbose, hedging):
> You might want to consider reading the document first to get the version number, which you can then pass to the write tool.

Good (dense, imperative):
> Read the document before writing. Pass the returned sync_token as expected_sync_token.

Additional principles:

- **Drop context-redundant qualifiers.** Every tool runs inside the Dynalist MCP server, so "a Dynalist document" is just "a document". Do not restate context the agent already has.
- **Do not explain basic JSON schema usage.** Agents understand that an array parameter accepts one element. Hints like "for a single item, pass a one-element array" are noise.
- **Break long `.describe()` strings across lines.** Use string concatenation (`+`) and parentheses for readability. Short descriptions can stay inline.

### Deduplication

Do not duplicate guidance across levels. If something is tool-specific, put it in the tool or parameter description. If it is a cross-cutting pattern, put it in the MCP instructions. Factor commonly repeated strings and substrings into `src/tools/descriptions.ts` so wording changes only need to happen once. That file already uses `*_GUIDANCE` constants for shared policy wording that is interpolated into both parameter descriptions and MCP instructions.

Key rules:

- **Input param descriptions do NOT belong in tool descriptions.** The tool description should cover what the tool does, when to use it, cross-parameter relationships, and non-obvious output behavior. It should not restate what individual parameter descriptions already say.
- **Non-obvious output properties MUST be documented in tool descriptions.** Output schemas are not shown to agents, so any output behavior that cannot be inferred from property names alone must be mentioned in the tool description.
- **Do NOT duplicate information across parameter descriptions.** If a behavior applies to multiple parameters (e.g. how date formats are interpreted for `since` and `until`), describe it once in the tool description rather than repeating it in each parameter.
- **Do NOT restate a Zod `.default(value)` in the description.** The JSON Schema `default` field is transmitted to agents; repeating it in prose is redundant and risks going stale.

**Exception:** Inline value meanings (enum values, etc.) are repeated wherever they appear within a single description level. This avoids the agent having to cross-reference a central definition to interpret a parameter. Examples: the color label enum (`'none', 'red', 'orange', ...`) and heading level enum (`'none', 'h1', 'h2', 'h3'`) are spelled out in each parameter that accepts them. Value meanings should NOT be repeated across levels (e.g. tool description restating what a parameter description already covers).

## Key conventions

- **"Item" vs "node" terminology**: The Dynalist API calls document entries "nodes", but agents and users see them as "items". All agent-facing surfaces (tool names, parameter names, output field names, descriptions, error messages, MCP instructions) use "item"/"items". Internal code (TypeScript types, variable names, `dynalist-client.ts`, comments about API behavior) uses "node"/"nodes" to match the API. The boundary is the tool handler: input params arrive as `item_id` and are mapped to the API's `node_id`; API responses return `node_id` and are mapped to `item_id` in output objects.
- **Tool parameter validation**: all tools use Zod schemas for strict input and output validation.
- **Read-only annotations**: every tool in `src/tools/read.ts` sets `annotations: { readOnlyHint: true }` in its `registerTool` config. New read tools (i.e. tools that only fetch data, never mutate a document or file tree) must set this too.
- **Access control**: every tool handler checks access control (deny/read/allow) before making API calls. Access policy validation MUST come before any other checks (existence, type, etc.) so that denied resources do not leak information.
- **Error handling**: all tool handlers are wrapped in `wrapToolHandler` which catches exceptions and returns structured MCP error responses. Error codes, error messages, and warning strings are agent-facing and must use agent terminology (e.g. "item", not "node"). The `wrapToolHandler` remaps the API's `NodeNotFound` code to `ItemNotFound` as a safety net, but tool handlers should use `ItemNotFound` directly.
- **Response format**: success responses return both `structuredContent` and a text content block for backwards compatibility, via `makeResponse()`. Error responses return only a text content block (no `structuredContent`) to avoid MCP client SDK schema validation failures.
- **IDs only**: tools accept `file_id` and `item_id` parameters, not URLs. URLs are included in responses for human convenience.
- **Config reloading**: config file is checked for mtime changes on every tool invocation (stat only, no read unless changed). Only `access`, `logLevel`, and `logFile` are hot-reloaded; all other settings (`readDefaults`, `sizeWarning`, `cache`) are frozen at startup and baked into tool schemas. Invalid config fails closed.
- **Schema defaults from config**: use `getStartupConfig()` before tool registration to capture startup-only values and set Zod `.default()` calls. Use `getConfig()` inside tool handlers for all runtime config access. Never call `getStartupConfig()` inside a handler.
- **Cache invalidation**: file tree cache is invalidated after create/rename/move operations and on denial retries.
- **Sparse output**: tool responses omit properties at their default value to reduce token usage, unless the value provides helpful context. See `docs/agent-ux.md` "Sparse output" for per-field rules.
- **Property ordering**: any property whose value is a nested structure (array of objects, recursive tree, etc.) must be the last property on its containing object, in both schemas and response construction. This keeps scalar metadata visually adjacent to the primary content in serialized JSON. See `docs/agent-ux.md` "Property ordering" for the full canonical field order, rationale, and examples.
- **Recursive input schemas**: Codex renders some recursive input `$ref` schemas incorrectly. Observed April 2026: `insert_items.insertions[].items[].children` renders as `string[]` even though it accepts recursive child item objects. Before adding another recursive input schema to a non-readonly tool, scan all write-capable tool modules and make the parameter description state the recursive object shape directly, including that values are objects rather than strings or item IDs.
- **Schema-driven property order**: the property order defined in a tool's `inputSchema` or `outputSchema` is the canonical order for that object. All other representations of the same object must match: handler destructuring, type annotations, function signatures, response construction, test call arguments, object literals, documentation parameter tables, and prose listings. When properties from one schema appear in a different context (e.g. `reference_item_id` and `position` appear in both `insert_items.insertions[]` sub-object schema and `move_items.moves[]` sub-object schema), they must use the same relative order everywhere.
- **Enum value ordering**: `z.enum()` values define a canonical order. TypeScript union types, description strings, documentation prose, and any other listing of the same enum values must use the same order. When an enum is shared across tools (e.g. the position enum `after, before, first_child, last_child`), all tools must use the same value order.
- **Union discriminators**: every variant in a `z.union()` must include a `z.literal()` field as a discriminator (e.g. `type: z.literal("document")`). `scripts/generate-docs.ts` uses the first literal field in each variant to label the per-variant sub-tables in `docs/tools.md`. Exception: the readback `children` union (item or `{ omitted: n }` marker) has no literal, so readback items keep `read_document`'s exact item shape. The generator labels its variants by first field name.
- **Denormalized counts**: response arrays include a companion count field (e.g. `child_count` for `children`, `count` for `matches`). When both the count and the array are present, the count always matches the array length. `list_documents` is a deliberate exception: `document_count` counts only documents in the `files` array, not folders.

## When tools change

Changing a tool's input/output schema, description, or parameter descriptions can affect multiple files. After any such change:

1. **Source file** (`src/tools/*.ts`): the primary edit.
2. **Generated docs**: run `bun run generate-docs` (or `bun run check`). This regenerates `docs/tools.md`, `docs/configuration.md`, `docs/api-coverage.md`, and `docs/instructions.md` from source.
3. **MCP instructions** (`src/instructions.ts`): update if the change affects cross-tool workflow patterns, compositional patterns, or system-level concepts referenced in the `INSTRUCTIONS` constant.
4. **Shared descriptions** (`src/tools/descriptions.ts`): update if the change affects a `*_GUIDANCE` or `*_DESCRIPTION` constant shared across tools.
5. **Hand-maintained docs** (see list below): update any doc whose scope covers the changed behavior (e.g. `docs/agent-ux.md` for rendering changes, `docs/concurrency.md` for version guard changes).
6. **Tests** (`src/tests/tools/`): add or update tests covering the new behavior.
7. **Live test plan** (`docs/live-test-plan.md`): update test cases that reference changed tool names, parameter names, response fields, or behavioral semantics. Add new test cases if the change introduces behavior that benefits from agent-driven validation against a live account (e.g., new positioning modes, new filtering options, new compositional patterns). Lean towards not adding new cases unless testing with a real agent would catch issues that dummy server tests cannot.
8. **Haiku validation script** (`scripts/haiku-validation.ts`): update prompts that reference changed tool names, parameter names, or terminology. Add new pipeline tasks if the change affects instruction clarity for weaker models. Use `docs/tools.md` (generated) as the source of truth for current tool names, parameter names, and response fields.

When adding a **new** tool, also:

9. **Tool count in `README.md`**: update the "**N tools**" count in the Features section.

If the new tool goes in a **new category file** (i.e., a new `src/tools/*.ts` register function rather than adding to an existing one), also:

10. **Tool aggregator** (`src/tools/index.ts`): import and call the new register function.
11. **Test helpers** (`src/tests/tools/test-helpers.ts`): import and call the new register function so tests discover the tool.
12. **Doc generator** (`scripts/generate-docs.ts`): import the new register function and add a `captureGroup()` call.

## When adding a new source file

Update the project structure trees in both `AGENTS.md` and `README.md`. Both trees list only files of note, not every file. Add the new file if it represents a distinct responsibility worth calling out (not every helper or one-off script needs an entry). The `README.md` tree is a subset of the `AGENTS.md` tree and omits `scripts/`.

## Documentation

The following docs must be kept up to date when the corresponding features change:

- `README.md`: Getting started, feature summary, connect instructions, security model.
- `docs/tools.md`: **Generated.** Do not edit by hand. Run `bun run generate-docs` (or `bun run check`).
- `docs/configuration.md`: **Generated.** Do not edit by hand. Run `bun run generate-docs` (or `bun run check`).
- `docs/access-control.md`: ACL rules, glob syntax, specificity, ID anchoring, examples. Update when access control behavior changes.
- `docs/client-setup.md`: Claude Desktop, Claude Code, remote connectors (Claude, ChatGPT), and general MCP client setup. Update when supported clients or connection instructions change.
- `docs/remote-hosting.md`: Cloudflare Workers deployment, setup script, secrets, updating, and plan recommendation. Update when Worker setup, secrets, or deploy tooling change.
- `docs/api-coverage.md`: **Generated.** Do not edit by hand. Run `bun run generate-docs` (or `bun run check`).
- `docs/instructions.md`: **Generated.** Do not edit by hand. Run `bun run generate-docs` (or `bun run check`).
- `docs/agent-ux.md`: How MCP instructions shape agent rendering, confirmations, size management, and composability. Update when instruction text or description constants change.
- `docs/concurrency.md`: Version guards, position resolution, deletion ordering, cache invalidation, race testing. Update when write-path concurrency logic changes.
- `docs/performance.md`: Document cache, file tree cache, config reloading, batching, node maps. Update when caching or performance-related logic changes.
- `docs/dynalist-api-behavior.md`: Observed Dynalist API behavior and edge cases.
- `docs/testing.md`: Dummy server, race simulation, agent-driven live testing, weak-model instruction validation. Update when testing strategies or infrastructure change.

## Bundling and releasing

Anyone can run `bun run bundle` to build the `.mcpb` archive locally. It typechecks, tests, builds `dist/index.js`, generates `dist/manifest.json`, and packs the `.mcpb`. The bundled `dist/index.js` targets Node.js, so end users do not need Bun installed. The `dist/` directory is gitignored and fully regenerated on each build.

Releasing requires maintainer push access. After pushing changes to `main`, regenerate the bundle and publish a release:

1. Confirm the target version with the user before editing `package.json`. Suggest a reasonable SemVer bump based on scope, such as patch (`x.y.z` -> `x.y.(z+1)`), minor (`x.y.z` -> `x.(y+1).0`), or major (`x.y.z` -> `(x+1).0.0`).
2. Bump `version` in `package.json` (single source of truth for both the package and generated `manifest.json`).
3. Run `bun run check` as a final sanity check before release.
4. Commit and push the version bump and release-ready changes before running the release pipeline.
5. Run `bun run release` to bundle, tag, create a GitHub release, and upload the `.mcpb` as a release asset. Requires a clean working tree on the `main` branch and the tag must not already exist.
6. Always run `bun run deploy` after a release, so the Cloudflare Worker serves the released code. This needs `wrangler.jsonc` from `bun run worker-setup` and a logged-in wrangler.
