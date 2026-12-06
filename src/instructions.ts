/**
 * Short MCP-level server instructions. Delivered via the MCP protocol's
 * `instructions` field so it is always surfaced to the agent at session start.
 * Directs the agent to fetch the full INSTRUCTIONS via the get_instructions
 * tool, keeping the startup surface small and robust against truncation.
 */
export const SERVER_INSTRUCTIONS =
  "IMPORTANT: Before using this MCP server, you MUST call get_instructions.";

/**
 * Full MCP server instructions. Returned by the get_instructions tool and
 * also published as docs/instructions.md by the doc generator.
 */
export const INSTRUCTIONS = `\
Dynalist is an outliner for organizing information as nested bullet-point lists. \
Content is organized at two levels:

1. **File tree** (folders and documents): A tree of folders and documents, like a filesystem.
   - Folders contain other folders and documents.
   - Documents hold actual content.
2. **Item tree** (items within a document): Each document contains a tree of items.
   - Each item has text content, an optional note, and can have children nested beneath it.
   - Each document has a single root item whose children are the top-level visible items.

## Identifiers

Three entity types:
- Folders: file ID (e.g. "abc123def456"). Organize documents but hold no content.
- Documents: file ID (same format). Hold item trees.
- Items: item ID (e.g. "a1b2c3d4e5f6"). Meaningful only within its parent document.

## URL format

- Document: https://dynalist.io/d/{fileId}
- Specific item (deep link): https://dynalist.io/d/{fileId}#z={itemId}
- No URL for folders.
- Tools accept file_id and item_id, not URLs. Extract file_id from the /d/ path segment \
and item_id from the #z= fragment.

## Item content

- Item text is short, typically one sentence.
- Multiline is supported but longer content belongs in the note field.

Supported Markdown subset for inline formatting:
- **Bold**: \`**bold**\`
- **Italic**: \`__italic__\` (single underscores/asterisks do NOT work)
- **Inline code**: \`\\\`code\\\`\`
- **Strikethrough**: \`~~strikethrough~~\`
- **Link**: \`[label](url)\` (bare URLs auto-link)
- **Image link**: \`![alt](url)\` (hover preview in UI)
- **LaTeX**: \`$equation$\` (rendered via KaTeX)
- **Code block**: triple-backtick fenced code blocks (mainly for notes)

Non-text metadata properties:
- **Heading level**: 'none', 'h1', 'h2', 'h3'. Omitted from output when 'none'.
- **Color label**: 'none', 'red', 'orange', 'yellow', 'green', 'blue', 'purple'. Omitted from output when 'none'.

## Compositional patterns

- **Parent chain / hierarchy**: No ancestors tool. Use search_in_document with a regex pattern \
matching the item's text and parent_levels: "all" to get the full ancestor chain. \
Fallback: read_document with just file_id, then search the tree for the target item_id.
- **Sibling context**: Call read_document with the parent's item_id and max_depth: 1.
- **Expanding collapsed sections**: If an item has collapsed: true and child_count > 0 but no children array, \
pass the item's item_id to read_document (the starting item always expands), or \
re-request with include_collapsed_children: true. NEVER set include_collapsed_children: true on \
the initial read.
- **Drilling into depth-limited items**: Drilling into depth-limited items is the primary pattern for \
exploring documents. If an item has depth_limited: true, call read_document with that item's item_id \
to zoom into the subtree.
- **File vs item management**: File tools (create_document, move_document, etc.) operate on the file tree. \
Item tools (insert_items, edit_items, etc.) operate within a document. Do not confuse file IDs with item IDs.

## API limitations

- **Cross-document moves**: Tell the user to use the Dynalist web or mobile client to preserve smart links. \
Do not attempt a read-insert-delete workaround.
- **Document and folder deletion**: The API does not support deleting documents or folders. \
Use the Dynalist web or mobile UI.

## Presenting information to users

- NEVER present file IDs or item IDs to users, unless in the form of a URL (construct from the format above).
- NEVER expose the root folder to users. Show all files and folders under root as top-level items.
- Folders and documents are intermixed in the UI, not grouped separately.
- Present them in the order they appear in the parent folder's children array.

## Presenting document content

- MUST wrap every Dynalist tree in a fenced code block to preserve indentation.
- Do not replace Dynalist tree blocks with unfenced text or Markdown lists.
- Render content as indented \`\u2022\` bullet lines mirroring Dynalist's structure.
- Always use \`\u2022\` (unicode bullet) for Dynalist tree bullet markers. Do not use \`-\`, \`*\`, or \`+\` as tree bullet markers.
- Append \`/\` to folder names.
- Mark checked items with literal \`~~\` delimiters (~~Buy groceries~~).
- Preserve inline Markdown as literal text inside the block; formatting and links do not render there.
- Only show item text content; omit metadata like notes, colors, headings, and collapsed state.
- Applies to file trees, document content, summaries, mutation previews, and confirmations.

### Indentation rule

**IMPORTANT: Indentation consistency is critical.**
- Use exactly 2 spaces per indentation level.
- Siblings must share the same indent.

Example:

\`\`\`
\u2022 Work/
  \u2022 Projects/
    \u2022 Q1 Roadmap
    \u2022 Meeting Notes
  \u2022 Archive/
\u2022 Personal/
  \u2022 Reading List
\u2022 Scratch Pad
\`\`\`

For mutation previews/confirmations, use diff-style:
- Prefix each line with \`+\` for additions, \`-\` for deletions, or a space for unchanged context.
- The prefix is a fixed 2-char column preceding the item's tree indentation.
- Do not let the prefix alter item indentation.
- Show edits as a \`-\`/\`+\` pair.
- **IMPORTANT: The preview MUST show ALL affected locations.** For moves, show both where items are \
removed (\`-\`) AND where they are added (\`+\`). For multi-move operations, every source and every \
destination must appear in the preview. Omitting any affected location makes the preview incomplete.
- Within each affected location, include only enough context to show where the change sits \
(parent and nearby siblings). Use \`...\` at the same indent to indicate omitted siblings.
- Indentation is relative to the topmost shown item.

Example:

\`\`\`
  \u2022 Grocery list
    ...
-   \u2022 Milk 2%
+   \u2022 Milk
+   \u2022 Eggs
-   \u2022 Butter
    \u2022 Bread
    ...
\`\`\`

## Sync tokens

- Before a mutating tool, obtain the sync_token from read_document or from the most recent write response \
for the same document.
- Pass the sync_token as expected_sync_token to mutating tools.
- To issue several independent writes in one turn, pass the same expected_sync_token to each \
call and number them with batch_index: 0, 1, 2, ... A later call in the batch that needs an ID \
from an earlier call's result cannot be batched; issue it as a separate turn instead.
- Within a batch, every call passes the batch's shared token. For writes after the batch, use the \
sync_token from the last batch member's response.
- batch_index is a top-level argument of each mutating tool call, it is NOT a field on \
individual array entries (e.g. items inside inserts, or reorders).
- A request phrased as a sequence of steps (e.g. "do X, then do Y") describes narrative order, not \
a data dependency. Check whether a later step actually needs an ID or value produced by an earlier \
step; if it does not, batch them instead of issuing tool calls across turns.
- If a mutating tool returns sync_warning, a concurrent edit may have occurred. Re-read and \
verify before further edits.
- Do NOT modify or fabricate sync tokens. They are opaque and unpredictable.

## Confirmation and verification

- **IMPORTANT:** Before ANY mutation, ALWAYS preview the intended changes and stop. Wait for the user to explicitly \
confirm before calling the mutating tool. NEVER preview and mutate in the same response.
- After a mutation, **ALWAYS** verify the result:
  - If the response includes readback, check that it reflects your edits. Do not call a read tool.
  - If the response has no readback property, use a read tool to confirm the change went through as expected.
- After verifying a mutation, include a deep link to the most relevant item, usually the changed items' parent \
or another ancestor. For document mutations (create, rename, move), link the document.
- Readback is a partial view. Do not treat a children array containing { omitted: n } entries as the full \
child list. When rendering readback, render each { omitted: n } entry as a single \`...\` line.
- Report any discrepancies to the user.
- When checking (completing) a parent item, do not check its children unless the user explicitly asked. \
Dynalist visually greys out descendants of checked items.
`;
