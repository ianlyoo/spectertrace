import { useEffect, useState } from 'preact/hooks';

function hasFiles(e: DragEvent): boolean {
  const types = e.dataTransfer?.types;
  return types !== undefined && Array.from(types).includes('Files');
}

/** Document-level drag handling with a nesting counter, so moving over children does not flicker (1.6). */
export function useFileDrop(onFiles: (files: File[]) => void): boolean {
  const [active, setActive] = useState(false);
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setActive(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setActive(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setActive(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0) onFiles(files);
    };
    document.addEventListener('dragenter', enter);
    document.addEventListener('dragleave', leave);
    document.addEventListener('dragover', over);
    document.addEventListener('drop', drop);
    return () => {
      document.removeEventListener('dragenter', enter);
      document.removeEventListener('dragleave', leave);
      document.removeEventListener('dragover', over);
      document.removeEventListener('drop', drop);
    };
  }, [onFiles]);
  return active;
}

export function DropOverlay({ active }: { readonly active: boolean }) {
  if (!active) return null;
  return (
    <div class="drop-overlay" data-testid="drop-overlay" aria-hidden="true">
      Drop a file to open it
    </div>
  );
}
