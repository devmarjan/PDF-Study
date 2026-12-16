/* Helpers for opening and saving files, including in-place saving where the browser supports it. */

export interface OpenedFile {
  file: File;
  handle?: FileSystemFileHandle;
}

type PickerWindow = Window & {
  showOpenFilePicker?: (opts?: unknown) => Promise<FileSystemFileHandle[]>;
};

export const canSaveInPlace = () => typeof window !== 'undefined' && 'showOpenFilePicker' in window;

export async function pickPdf(): Promise<OpenedFile | null> {
  const w = window as PickerWindow;
  if (w.showOpenFilePicker) {
    try {
      const [handle] = await w.showOpenFilePicker({
        multiple: false,
        types: [{ description: 'PDF documents', accept: { 'application/pdf': ['.pdf'] } }],
      });
      return { file: await handle.getFile(), handle };
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return null;
      // fall through to classic input
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf,.pdf';
    input.onchange = () => {
      const file = input.files?.[0];
      resolve(file ? { file } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function fromDrop(dt: DataTransfer): Promise<OpenedFile | null> {
  const item = dt.items?.[0] as (DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }) | undefined;
  if (item?.getAsFileSystemHandle) {
    try {
      const h = await item.getAsFileSystemHandle();
      if (h && h.kind === 'file') {
        const handle = h as FileSystemFileHandle;
        return { file: await handle.getFile(), handle };
      }
    } catch {
      /* ignore, use plain file below */
    }
  }
  const file = dt.files?.[0];
  return file ? { file } : null;
}

/** Overwrites the opened file. Throws when the user denies permission. */
export async function writeInPlace(handle: FileSystemFileHandle, bytes: Uint8Array): Promise<void> {
  const h = handle as FileSystemFileHandle & {
    requestPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
  };
  if (h.requestPermission) {
    const perm = await h.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') throw new Error('Permission to write the file was denied.');
  }
  const writable = await handle.createWritable();
  await writable.write(bytes as unknown as BufferSource);
  await writable.close();
}

export function downloadBytes(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
