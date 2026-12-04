# Agent UX

MCP servers communicate with AI agents through three layers of text: server-level instructions, tool descriptions, and parameter descriptions. This server uses all three layers to shape how agents present Dynalist content and interact with users, producing a UX that feels native to the outliner even though the agent has no built-in knowledge of Dynalist.

## Instruction delivery

MCP defines a native `instructions` field on the server initialization response. In principle, harnesses inject this into the agent's system prompt at session start. In practice, delivery is unreliable:

- **Claude Code** has been observed to truncate server instructions, silently dropping later sections.
- **OpenCode** does not forward server instructions at all (see [issue #7373](https://github.com/anomalyco/opencode/issues/7373)).

Because rendering, confirmation, sync-token, and compositional guidance all live in these instructions, truncation or omission degrades the agent UX in ways the user will not see until something goes wrong.

To sidestep this, the server delivers its full instructions through a `get_instructions` tool. The native `instructions` field carries a short directive telling the agent to call `get_instructions` before any other tool, and that tool returns the full INSTRUCTIONS body. The directive is short enough to survive truncation. Every non-meta tool description starts with a similar one-sentence requirement, so an agent that sees any operational tool also sees the `get_instructions` requirement before the tool-specific schema. The generated tools reference strips this agent-only prefix so the docs stay focused on tool behavior. As of April 2026, Codex does not reliably surface the MCP server instructions field and can omit `get_instructions` from tool-search results, so each operational tool carries the `get_instructions` requirement itself.

A second benefit is context efficiency. The native `instructions` field is preloaded into the system prompt for every session, whether the agent uses the server or not. Moving the body behind a tool call means the multi-kilobyte INSTRUCTIONS payload is only materialized in context when the agent actually invokes the server, keeping idle sessions cheap.

The tradeoff is one extra round trip at session start. That cost is paid once per session in exchange for guaranteed delivery of the guidance that shapes every subsequent interaction.

## Content rendering

Dynalist content is a tree of nested bullet points. Left to their own defaults, agents tend to render tree data as flat lists, numbered items, or markdown headings. The MCP instructions define a specific rendering format that mirrors what users see in the Dynalist UI:

- **Indented bullets.** Content is rendered as `• ` prefixed lines with exactly 2 spaces per indentation level. Siblings share the same indent. This is enforced in the instructions with an explicit "IMPORTANT" callout because misaligned indentation was the single most common agent mistake during development.
- **Checked items.** Completed items use strikethrough syntax (`~~text~~`) to represent Dynalist's visual treatment.
- **Fenced blocks.** Every tree must be enclosed in a fenced code block. Codex CLI strips indentation from unfenced `•` lines but preserves it inside fenced blocks. The tradeoff is that inline Markdown, including strikethrough and links, appears as literal text inside the block.
- **Mutation previews.** Before any write, the agent shows a diff-style preview in a fenced code block. Lines are prefixed with `+` (addition), `-` (deletion), or a space (context). The prefix occupies a fixed 2-character column that does not shift the tree indentation. Edits appear as a `-`/`+` pair. Context is limited to the parent and siblings, with `...` indicating omitted siblings.

These rendering rules apply uniformly: read results, summaries, and mutation confirmations all use the same format, so the user sees a consistent visual language throughout the conversation.

### Bullet character choice

The instructions specify `•` (U+2022, unicode bullet) as the bullet character and explicitly forbid `-`, `*`, and `+` as Dynalist tree bullet markers. This restriction does not apply to item text, diff prefixes, or output outside Dynalist tree blocks. This is a deliberate choice driven by weak-model compatibility testing with Haiku.

When the instructions used `-` (markdown dash) as the bullet character, Haiku consistently broke the specified formatting and fell back to its pre-trained markdown habits. The `-` character triggers strong associations with standard markdown list syntax, causing the model to ignore the custom indentation rules defined in the instructions. Typical failures included:

```
- Work/
    - Projects/
        - Q1 Roadmap
      - Meeting Notes
      - Design Docs
  - Archive/
      - 2024/
          - January
        - February
        - March
      - 2023/
          - December
        - November
```

Haiku would double-indent the first child of a parent (4 spaces instead of 2), while rendering subsequent siblings at the correct depth. This produced a jagged, inconsistent tree where every first child appeared one level too deep. The pattern was consistent and reproducible across runs.

Switching to `•` broke this pre-training association. Because `•` has no built-in connection to markdown list formatting, Haiku treated the rendering instructions as novel rules to follow rather than a cue to activate existing markdown behavior. The same content rendered correctly:

```
• Work/
  • Projects/
    • Q1 Roadmap
    • Meeting Notes
    • Design Docs
  • Archive/
    • 2024/
      • January
      • February
      • March
    • 2023/
      • December
      • November
```

The lesson generalizes: when instructing models to produce structured text output, avoid tokens that overlap with common markup syntax. Using a character outside the model's pre-trained formatting vocabulary gives the instructions authority over ingrained habits.

## Confirmation and verification

Every mutation tool shares a confirmation directive telling the agent to present a diff preview and wait for user approval before executing a write. The instructions further require the agent to verify the result and report any discrepancies. Together, these create a confirm-then-verify loop for all writes.

### Write readback

Item write tools (`edit_items`, `insert_items`, `delete_items`, `move_items`, `reorder_items`) return a `readback` tree showing the changed area after the write, so the agent verifies from the response instead of spending a turn on a re-read. `send_to_inbox` and the file tools return no readback, so they keep the re-read rule.

The readback uses `read_document`'s item shape, starting at the lowest common ancestor of every changed parent and pruned to the change:

- Each changed position shows one sibling on each side. A changed parent with at most 5 children, or one that was reordered, shows every child.
- Each ancestor between a changed parent and the readback root shows only the child leading to the change. Ancestors above the readback root are left out, since they would show only the path and an `omitted` marker at every level, costing context without helping verification.
- Inserted items include their full subtree, since that is exactly what the agent asked to create. Other items are depth-limited.
- Each run of hidden siblings becomes one `{ "omitted": n }` entry, and the instructions tell the agent to render it as a single `...` line. `child_count` counts every child, so at each level the shown items plus the `omitted` counts add up to `child_count`.

This mirrors the context the diff-preview rules already require, so the agent can compare its preview against the readback line by line.

**Example: insert.** Inserting `Pasta` (with child `Penne`) after `Rice` in an 8-item `Groceries` list returns:

```json
"readback": {
  "item_id": "groceries",
  "content": "Groceries",
  "child_count": 9,
  "children": [
    { "omitted": 5 },
    { "item_id": "g5", "content": "Rice" },
    {
      "item_id": "node_1",
      "content": "Pasta",
      "child_count": 1,
      "children": [{ "item_id": "node_2", "content": "Penne" }]
    },
    { "item_id": "g6", "content": "Coffee" },
    { "omitted": 1 }
  ]
}
```

The agent renders it as:

```
• Groceries
  ...
  • Rice
  • Pasta
    • Penne
  • Coffee
  ...
```

`Groceries` is the only changed parent, so the readback starts there and leaves out the document root.

**Example: move.** Moving `Pharmacy` from `Errands` to after `Eggs` in `Groceries` shows both the destination and the source in one tree, rooted at their common ancestor:

```json
"readback": {
  "item_id": "root",
  "content": "Todo",
  "child_count": 2,
  "children": [
    {
      "item_id": "groceries",
      "content": "Groceries",
      "child_count": 10,
      "children": [
        { "omitted": 1 },
        { "item_id": "g1", "content": "Eggs" },
        { "item_id": "e2", "content": "Pharmacy" },
        { "item_id": "g2", "content": "Bread", "depth_limited": true, "child_count": 1 },
        { "omitted": 6 }
      ]
    },
    {
      "item_id": "errands",
      "content": "Errands",
      "child_count": 1,
      "children": [{ "item_id": "e1", "content": "Post office" }]
    }
  ]
}
```

```
• Todo
  • Groceries
    ...
    • Eggs
    • Pharmacy
    • Bread
    ...
  • Errands
    • Post office
```

The readback is omitted with a `warning` when it exceeds the size warning threshold, and omitted along with `sync_token` whenever `sync_warning` is present. In both cases the instructions fall back to a re-read.

## Size management

Large documents can overwhelm an agent's context window or produce responses too long for the user to read. The server manages this at multiple levels:

- **Size warnings.** Read and search tools estimate token count from the serialized output. If the result exceeds a configurable threshold, the tool returns a warning instead of the content, along with suggestions for narrowing the query. The agent can opt in to the full result on a subsequent call, but the parameter description prevents agents from preemptively bypassing the safety net.
- **Depth and visibility controls.** Document reads support limiting tree traversal depth and excluding collapsed children. These controls are orthogonal, and the tool descriptions explain how hidden children are signaled differently (depth-limited vs. collapsed) so the agent knows how to drill deeper when needed. The default depth is intentionally low (3) to keep initial reads token-efficient. Agents are expected to drill into depth-limited items as the primary exploration pattern, rather than requesting unlimited depth up front.
- **Configurable defaults.** Operators can tune default depth, note inclusion, and other payload-size knobs in the config file without requiring the agent to specify parameters on every call.
- **Sparse output.** Optional fields are omitted from output when at their default value, reducing payload size for typical documents. See the "Sparse output" section below for details.

## Sparse output

Tool responses omit properties at their default value to reduce token usage, unless the value provides helpful context. This reduces payload size without losing semantic content.

### Item metadata

- **`checked` and `show_checkbox`** use paired semantics: both present or both omitted. If either is true, both are included so agents see the full checkbox state. Omitted when both are `false`.
- **`collapsed`** is omitted when `false`.
- **`heading`** is omitted at its default value (`'none'`).
- **`color`** is omitted at its default value (`'none'`).
- **`note`** is omitted when empty.
- **`created` and `modified`** are omitted unless the agent passes `include_timestamps: true` to `read_document` or `search_in_document`. In those tools they are emitted as a pair, directly after `content`. `get_recent_changes` always includes them (after `change_type`) because they define its results.

### Document tree shapes (`read_document`)

`read_document` items include `child_count` and `children` based on two rules:

- `children` is included only when populated (not depth-limited, not collapsed, not fully filtered).
- `child_count` is included when children are present (inline or hidden), or when the item is collapsed. Collapsed items get `child_count` even when 0, so agents can tell whether a collapsed node has hidden children or genuinely has none. Items whose children are all filtered out (e.g. all checked with `include_checked: false`) appear as leaves with no `child_count`.

This produces three field combinations:

1. **No `child_count`, no `children`**: leaf item, or all children filtered out.
2. **`child_count` and `children`**: children are inline. `child_count` always matches `children` array length.
3. **`child_count`, no `children`**: children hidden by depth limit or collapsed state, or a collapsed leaf. `child_count` reflects the filtered count (how many children the agent would see if it expanded).

### File tree shapes (`list_documents`)

`list_documents` folders use a simpler scheme than document items. `child_count` is always present on folders (including empty folders with `child_count: 0`), because folders have no collapsed state or filtering that would make the count ambiguous.

- `children` is included only when non-empty and not depth-limited.

This produces three field combinations:

1. **`child_count: 0`, no `children`**: empty folder.
2. **`child_count` and `children`**: children are inline. `child_count` always matches `children` array length.
3. **`child_count`, no `children`**: children hidden by depth limit.

### Denormalized counts

Response arrays include a denormalized count field (e.g. `child_count` for `children`, `count` for `matches`) because LLMs cannot reliably count array elements. When both the count and the array are present, they always match. `list_documents` is a deliberate exception: `document_count` counts only documents in the `files` array, not folders, so it does not match `files.length`.

### Response minimalism

Responses never echo back input values the agent already knows from its own request. For mutations, this means item IDs are omitted outside the readback. For searches, the query is omitted. Mutation success responses are minimal: `file_id`, a count of affected items (e.g. `edited_count`, `moved_count`, `deleted_count`), and an optional `sync_warning`. Item write tools add `sync_token` and `readback` (see [Write readback](#write-readback)). The readback repeats item IDs and content because it shows the document's actual post-write state, not the agent's input.

## Property ordering

Response objects place nested structures (`children`, `parents`) as the final property so that scalar metadata stays visually close to the item's primary content. This matters because agents consume serialized JSON, and property order determines what the agent "sees" near each item's identity.

When a recursive structure like `children` appears before metadata, deeply nested trees push metadata arbitrarily far from the item it describes:

```json
{
  "item_id": "abc",
  "content": "Project plan",
  "child_count": 1,
  "children": [
    {
      "item_id": "def",
      "content": "Phase 1",
      "child_count": 1,
      "children": [
        {
          "item_id": "ghi",
          "content": "Research"
        }
      ],
      "note": "Due next Friday",
      "color": "red"
    }
  ],
  "note": "Q2 initiative",
  "heading": "h1"
}
```

The root item's `note` and `heading` are 17 lines away from its `content`. An agent scanning the JSON may not associate them. With metadata before the nested structure:

```json
{
  "item_id": "abc",
  "content": "Project plan",
  "note": "Q2 initiative",
  "heading": "h1",
  "child_count": 1,
  "children": [
    {
      "item_id": "def",
      "content": "Phase 1",
      "note": "Due next Friday",
      "color": "red",
      "child_count": 1,
      "children": [
        {
          "item_id": "ghi",
          "content": "Research"
        }
      ]
    }
  ]
}
```

Every item's metadata is immediately adjacent to its content, regardless of tree depth. This applies to all recursive output schemas (`outputNodeSchema`, `fileTreeFolderSchema`) and flat schemas with nested arrays (`searchMatchSchema`, `changeMatchSchema`). Input schemas follow the same convention so agents see a consistent shape when constructing requests.

## Recursive input schema compatibility

Recursive input schemas need explicit parameter text because MCP clients do not all render JSON Schema `$ref` trees the same way. As of April 2026, Codex renders `insert_items.inserts[].items[].children` as `string[]` even though the schema represents recursive child item objects.

Every recursive input property in a write-capable tool must state the recursive object shape directly. The `insert_items.inserts[].items[].children` description says each child uses the same fields as an `items` element, can contain its own `children`, and must be passed as objects rather than strings or item IDs, even when the client renders the field as `string[]`. This wording is the compatibility layer for Codex's schema rendering.

## Compositional patterns

The Dynalist API does not have an "ancestors" endpoint, and several common tasks require combining multiple tool calls. Rather than building monolithic tools, the instructions teach agents how to compose the existing primitives:

- **Parent chain.** Search within a document with full parent levels to get the ancestor chain without a separate read call.
- **Sibling context.** Read a document starting from the parent item with depth 1.
- **Expanding collapsed sections.** Read starting from the collapsed item (the starting item always expands), or re-request with collapsed children included. Agents must NEVER set collapsed children on the initial read: a collapsed item may be intentionally hidden by the user. Only set it on a follow-up read, after the first read has revealed which items are collapsed, and only when the user explicitly asks to see that content or several collapsed subtrees are needed at once.
- **Drilling into depth-limited items.** Read starting from the depth-limited item to zoom into the subtree.
- **File vs. item management.** The instructions distinguish file-tree tools from item-tree tools to prevent agents from confusing file IDs with item IDs.

## Relative positioning

All tools that position entities (file tools and item tools) use a unified pattern: a reference ID (`reference_file_id` for file tools, `reference_item_id` for item tools) plus a `position` enum (`after`, `before`, `first_child`, `last_child`). The server resolves these to numeric API indexes internally.

This design exists because numeric indexes are unreliable in the agent's view:

- **Filtered views diverge from the API.** Access control filters denied files from `list_documents` output. Similarly, `read_document` filters checked items when `include_checked: false`. The agent sees a filtered view where positions do not match the API's unfiltered children array. Computing the correct index would require the agent to account for invisible items, which it cannot do.
- **LLMs are bad at counting.** Relative positioning ("after X", "before Y") is more natural for language models than computing a numeric array index.

The `position` enum values and semantics are consistent across all tools: `after`/`before` treat the reference as a sibling, and `first_child`/`last_child` treat it as a parent.

## Sorting via reorder_items

Sorting a list of items using relative-position moves (`move_items`) requires the agent to compute a correct sequence of moves that transforms the current order into the target order. This is a non-trivial planning problem: each move changes the sibling indices that subsequent moves must target, so the agent must either simulate the intermediate states or use a known algorithm (e.g. insertion sort). In practice, LLMs reliably fail at this: they generate plausible-looking move sequences that leave items in the wrong final order, particularly when the list is long or the target order differs significantly from the current order.

`reorder_items` sidesteps this entirely. The agent states the desired final order as a complete ordered list of item IDs, and the server computes and applies the minimal sequence of moves internally. The agent only needs to read the document, sort the IDs to the desired order, and pass the result. LLMs handle this correctly even for large lists.

The tool accepts a `reorders` array so multiple parents can be sorted in a single call. Each element is independent: a `parent_item_id` (or omitted for the document root) and the complete ordered `item_ids` for that parent. The server validates completeness (all children must be present) before making any API calls.

## Sync token workflow

The instructions establish a mandatory workflow: read a document before any write to obtain the sync token, pass it to the write tool, and re-read if the tool returns a sync warning. Item write responses also return a fresh `sync_token`, so consecutive writes across turns need no read in between. This is reinforced at the parameter level, where the sync token field description tells the agent to re-read on staleness. The sync token design is covered in depth in [concurrency.md](concurrency.md).

### Why opaque tokens

Early versions exposed the numeric document version directly. Claude Opus 4.6 exploited this after a write: it called `insert_items`, incremented the version by 1, received a sync warning saying the version had actually advanced by 2 (the insert made two API calls under the hood), then used that leaked version number directly in the next mutation without re-reading the document. The arithmetic happened to be correct, but the behavior is unsafe because it bypasses the re-read that the version guard is designed to enforce. By hashing the version into a short opaque hex token, agents cannot predict the next value and are forced to take it from the server. Item write responses hand back that token directly, but only after the server has confirmed no concurrent edit occurred (see [concurrency.md](concurrency.md#post-write-readback)), so the guarded re-read still happens, just server-side.

### Batched writes without re-reading

Opaque tokens close the version-leak hole, but a naive "one read per write" workflow still forces agents to re-read between every independent mutation in a turn, even when nothing else can have changed the document in the meantime. `batch_index` reopens that door safely: an agent issuing several independent writes in one turn passes the *same* `expected_sync_token` from a single read to each call, numbered `0, 1, 2, ...`. The server takes the live version, subtracts `batch_index` to get what the version would have been when the token was issued, hashes that, and compares the result against `expected_sync_token`. This gets the token-per-write economy of a stateless, hash-based CAS scheme without the agent ever decoding or predicting a token value; a stale or wrong `batch_index` still fails closed with the ordinary `SyncTokenMismatchError`. See [concurrency.md](concurrency.md#batched-writes) for the arithmetic.

## Checkbox and checked state guidance

Dynalist's checkbox semantics are subtle: items can be checked with or without a visible checkbox, and checking a parent visually greys out descendants in the UI. Shared guidance constants teach agents to:

- Only add a visible checkbox when siblings use checkboxes or the user explicitly requests it.
- Not check children when checking a parent unless asked.
- Understand that checked state works independently of checkbox visibility.

## Partial write recovery

Any mutation that requires multiple API calls (multi-level inserts, large batched edits/deletes, child promotion) can partially succeed. If a later API call fails after earlier ones succeeded, the tool returns a `PartialWrite` error with a message telling the agent to re-read the document and verify the result. The error carries the `file_id` so the agent knows which document to re-read.

## Tool annotations

Every tool sets `annotations` in its `registerTool` config, standard MCP fields delivered at the protocol level that let clients tailor confirmation and retry behavior without parsing description prose.

- **`readOnlyHint`**: `true` for tools that never mutate a document or file tree. Some harnesses use it to run read-only calls concurrently instead of serializing every tool call.
- **`destructiveHint`**: `true` if a tool can irreversibly overwrite or remove data. Meaningless (and omitted) on read-only tools.
- **`idempotentHint`**: `true` if repeating a call with the same arguments produces the same end state. Meaningless (and omitted) on read-only tools.
- **`title`**: a human-readable name distinct from the tool's snake_case `name`, for clients that render tool titles in UI.
- **`openWorldHint`**: `true` if a tool interacts with an open-ended external system rather than a closed, self-contained one. `true` on every tool that talks to the Dynalist API; `false` only on `get_instructions`, which returns a static string with no external call.

`readOnlyHint`, `title`, and `openWorldHint` are set explicitly on every tool, per the MCP spec's guidance to not rely on defaults. `destructiveHint` and `idempotentHint` are specified on every mutating tool, but are omitted on read-only tools, where they carry no meaning. See `docs/tools.md` for each tool's actual values.

## Description architecture

The text that reaches agents is factored into three levels to avoid duplication and keep each piece of guidance where it belongs:

| Level | Location | Role | Example |
|---|---|---|---|
| MCP instructions | `instructions.ts` | Cross-tool workflow patterns, system concepts | "Read a document before writing to obtain the version." |
| Tool description | Each tool's `description` field | What the tool does and when to use it | "Edit one or more items in a document." |
| Parameter description | Zod `.describe()` strings | What a parameter means, valid values, edge cases | "Only set true after receiving a size warning." |

Commonly repeated strings are factored into `descriptions.ts` as shared constants so wording changes propagate to all tools at once. Inline value meanings (enum values, position options) are intentionally repeated at every usage site so agents do not need to cross-reference a central definition.
