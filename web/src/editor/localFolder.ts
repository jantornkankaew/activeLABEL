import type { LabelDocument } from '../types';

export interface LocalDirectoryHandle extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

interface DirectoryPickerOptions {
  id?: string;
  mode?: 'read' | 'readwrite';
  startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
}

type WindowWithDirectoryPicker = Window & {
  showDirectoryPicker?: (options?: DirectoryPickerOptions) => Promise<LocalDirectoryHandle>;
};

const DB_NAME = 'activelabel-fs.v1';
const STORE_NAME = 'handles';
const SAVE_DIR_KEY = 'save-directory';

function openFsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function putStoredHandle(handle: LocalDirectoryHandle): Promise<void> {
  const db = await openFsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, SAVE_DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}

export async function restoreSaveDirectory(): Promise<LocalDirectoryHandle | null> {
  const db = await openFsDb();
  if (!db) return null;
  const handle = await new Promise<LocalDirectoryHandle | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(SAVE_DIR_KEY);
      req.onsuccess = () => resolve((req.result as LocalDirectoryHandle | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  db.close();
  if (!handle || handle.kind !== 'directory') return null;
  return handle;
}

export async function clearSaveDirectory(): Promise<void> {
  const db = await openFsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(SAVE_DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}

export function supportsDirectoryPicker(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as WindowWithDirectoryPicker).showDirectoryPicker === 'function';
}

export async function pickSaveDirectory(): Promise<LocalDirectoryHandle | null> {
  if (typeof window === 'undefined') return null;
  const picker = (window as WindowWithDirectoryPicker).showDirectoryPicker;
  if (!picker) {
    throw new Error('เบราว์เซอร์นี้ไม่รองรับการเลือกโฟลเดอร์สำหรับบันทึกไฟล์ (ใช้ Chrome หรือ Edge)');
  }
  try {
    const handle = await picker({
      id: 'activelabel-save-directory',
      mode: 'readwrite',
      startIn: 'documents',
    });
    await putStoredHandle(handle);
    return handle;
  } catch (err) {
    if (err && (err as DOMException).name === 'AbortError') return null;
    throw err;
  }
}

export async function ensureWritePermission(
  handle: LocalDirectoryHandle,
  opts?: { request?: boolean },
): Promise<boolean> {
  try {
    if (handle.queryPermission) {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state === 'granted') return true;
    }
    if (opts?.request === false) return false;
    if (handle.requestPermission) {
      return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

export function sanitizeLabelFileName(title: string): string {
  const trimmed = (title || 'Untitled Label').trim();
  const base =
    trimmed
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .slice(0, 75) || 'Untitled Label';
  return base.toLowerCase().endsWith('.json') ? base : `${base}.json`;
}

export async function writeLabelFile(
  handle: LocalDirectoryHandle,
  titleOrFileName: string,
  doc: LabelDocument,
  opts?: { requestPermission?: boolean },
): Promise<{ fileName: string; directoryName: string }> {
  const allowed = await ensureWritePermission(handle, { request: opts?.requestPermission !== false });
  if (!allowed) {
    throw new Error('ไม่ได้รับสิทธิ์เขียนไฟล์ในโฟลเดอร์ที่เลือก กรุณากดเลือกโฟลเดอร์ใหม่อีกครั้ง');
  }
  const fileName = sanitizeLabelFileName(titleOrFileName);
  const fileHandle = await handle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(JSON.stringify(doc, null, 2));
  await writable.close();
  return { fileName, directoryName: handle.name };
}
