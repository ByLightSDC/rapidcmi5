/**
 * Opens a connection that hears when another page upgrades or deletes the
 * database, or when the browser closes it. The storage library closes its own
 * connection then without telling anyone. Call this only once the database
 * exists.
 */
export function watchDatabase(
  name: string,
  onLost: () => void,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    // The database was deleted after it was opened. Creating it again here
    // would leave one without the place where the projects are stored.
    request.onupgradeneeded = () => request.transaction?.abort();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        onLost();
      };
      database.onclose = onLost;
      resolve(database);
    };
  });
}
