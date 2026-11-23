// Pointer from an Event back to the exact source record (1.7).

export type SourcePointer =
  // Session file: the caller's label and the 1-based line number.
  | { label: string; unit: 'line'; position: number }
  // ACP stream: the caller's label and the 0-based line index.
  | { label: string; unit: 'stream-index'; position: number };
