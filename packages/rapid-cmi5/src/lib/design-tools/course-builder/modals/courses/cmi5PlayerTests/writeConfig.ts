export async function writeConfigViaHttp(
  playerUrl: string,
  auJson: string,
): Promise<void> {
  const endpoint = `${new URL(playerUrl).origin}/test-config`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: auJson,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`Player dev server responded ${res.status}: ${text}`);
  }
  const json = await res.json().catch(() => ({ success: false }));
  if (!json.success) {
    throw new Error(json.error ?? 'Player dev server returned success:false');
  }
}

export async function loadLessonViaIpc(
  ...sent: Parameters<typeof window.ipc.testInPlayer>
): Promise<void> {
  const result = await window.ipc.testInPlayer(...sent);
  if (!result?.success) {
    throw new Error(result?.error ?? 'IPC call returned success:false');
  }
}

export async function loadLessonViaZip(
  playerUrl: string,
  zipBlob: Blob,
  lessonDirPath: string,
  courseDirPath?: string,
): Promise<void> {
  const params = new URLSearchParams({ lessonDirPath });
  if (courseDirPath) params.set('courseDirPath', courseDirPath);
  const endpoint = `${new URL(playerUrl).origin}/upload-lesson-zip?${params.toString()}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: zipBlob,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`Player dev server responded ${res.status}: ${text}`);
  }
  const json = await res.json().catch(() => ({ success: false }));
  if (!json.success) {
    throw new Error(json.error ?? 'Player dev server returned success:false');
  }
}
