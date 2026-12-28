export type DirMeta = {
  // not needed for electron
  dirHandle?: FileSystemDirectoryHandle;
  id: string;
  createdAt?: string;
  /** When the browser first listed the folder. It tells folders of the same name apart. */
  addedAt?: string;
  name: string;
  isValid: boolean;
  lastAccessed: string;
  remoteUrl?: string;
};
