/**
 * Shared parameter descriptions and guidance for tool schemas. Descriptions
 * that appear in multiple tools live here so wording changes only need to
 * happen once.
 *
 * *_GUIDANCE constants hold the core policy wording. They are interpolated
 * into both per-parameter *_DESCRIPTION strings and the MCP system
 * instructions in index.ts.
 */

// Guidance strings (shared policy wording, reused across descriptions and MCP instructions).
export const REREAD_GUIDANCE =
  "Re-read the document and verify before making further changes.";
export const CONFIRM_GUIDANCE =
  "ALWAYS preview intended changes and confirm with the user before calling. " +
  "NEVER preview and tool call in the same response.";
export const INSTRUCTIONS_FIRST_GUIDANCE =
  "MUST call get_instructions once before any other Dynalist tool.";
export const SHOW_CHECKBOX_GUIDANCE =
  "Controls whether a checkbox is rendered in the UI. Does not affect " +
  "checked state. Only set if siblings use checkboxes or the user asked.";
export const CHECKED_GUIDANCE =
  "Marks item as completed (greyed out). Works independently of " +
  "show_checkbox.";
export const MULTILINE_GUIDANCE =
  "Supports multiline.";
export const CONTENT_MULTILINE_GUIDANCE =
  "Supports multiline, but prefer notes for longer multiline text.";

// Shared parameter descriptions. Used for fields that appear across multiple
// tools so that the same entity always has the same description.

// IDs.
export const FILE_ID_DESCRIPTION = "Document file ID";
export const FOLDER_ID_DESCRIPTION = "Folder file ID";
export const ITEM_ID_DESCRIPTION = "Item ID";
export const PARENT_FOLDER_ID_OUTPUT_DESCRIPTION = "Destination folder file ID";

// Common output fields.
export const DOCUMENT_TITLE_DESCRIPTION = "Document title";
export const FOLDER_TITLE_DESCRIPTION = "Folder title";
export const SYNC_TOKEN_DESCRIPTION =
  "Opaque sync token. Pass as expected_sync_token to mutating tools.";
export const SYNC_WARNING_DESCRIPTION =
  "Warning if a concurrent edit was detected during the mutation.";
export const WRITE_SYNC_TOKEN_DESCRIPTION =
  "Opaque sync token for the document after this write. Pass as expected_sync_token " +
  "to the next write. Omitted when sync_warning is present.";
export const WRITE_READBACK_WARNING_DESCRIPTION =
  "Present when readback was omitted because it exceeded the size threshold.";
export const WRITE_READBACK_DESCRIPTION =
  "Tree after the write, rooted at the deepest item containing every change, pruned to the changed area. " +
  "Omitted when sync_warning or warning is present.";

// Tool description sentence for item write tools whose responses include a
// readback of the changed area. Output schemas are not shown to agents, so the tool
// description must state this behavior.
export const WRITE_READBACK_GUIDANCE =
  "Returns a fresh sync_token and readback: the tree after the write, rooted at the " +
  "deepest item containing every change and pruned to the changed items, their adjacent " +
  "siblings, and the path down to them. In " +
  "readback, each { omitted: n } entry in children stands for n consecutive siblings " +
  "not shown, and child_count includes them.";
export const SIZE_WARNING_DESCRIPTION =
  "Size warning message when result exceeds token threshold";
export const MATCH_COUNT_DESCRIPTION = "Number of matches found";

// Common input fields.
export const EXPECTED_SYNC_TOKEN_DESCRIPTION =
  "Sync token from your most recent read_document or item write response. " +
  "If stale, the tool aborts and requests a re-read.";
export const BATCH_INDEX_DESCRIPTION =
  "Zero-based position of this call within a batch of writes issued in " +
  "the same turn against the same document. Omit for a single write. " +
  "All calls in a batch pass the same expected_sync_token.";
export const BYPASS_WARNING_DESCRIPTION =
  "ONLY set true AFTER receiving a size warning. NEVER set true on first request.";
export const PARENT_LEVELS_DESCRIPTION =
  "Parent context depth: 'none' = no parents, 'immediate' = direct parent only, 'all' = full ancestor chain to root.";
export const INCLUDE_TIMESTAMPS_DESCRIPTION =
  "Include each item's created and modified timestamps (ISO 8601). " +
  "Set true only when the task needs item creation or edit times.";

// Item metadata fields (input).
export const CHECKED_DESCRIPTION =
  `Checked (completed) state. ${CHECKED_GUIDANCE}`;
export const SHOW_CHECKBOX_DESCRIPTION = SHOW_CHECKBOX_GUIDANCE;
export const HEADING_DESCRIPTION =
  "Heading level. 'none' = no heading (removes heading), 'h1' = H1, 'h2' = H2, 'h3' = H3.";
export const COLOR_DESCRIPTION =
  "Color label. 'none' = no color (removes color), 'red', 'orange', 'yellow', " +
  "'green', 'blue', 'purple'.";
