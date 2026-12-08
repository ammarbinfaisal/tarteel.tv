// Uploads a file straight to the media bucket in small multipart parts, using
// presigned URLs from the ingest server. Each part is its own short request, so
// slow connections stay under the proxy's per-request time limit and large files
// stay under Cloudflare's request size cap.

export interface DirectUpload {
  key: string;
  uploadId: string;
  size: number;
  partCount: number;
}

interface StartResponse {
  key: string;
  uploadId: string;
  partSize: number;
  partCount: number;
}

const CONCURRENCY = 2;
const SIGN_BATCH = 50;
const PART_ATTEMPTS = 5;

// Reads a JSON response, turning HTML error pages (Cloudflare/Traefik 502, 413…)
// into readable errors instead of "Unexpected token '<'".
export async function readJsonResponse<T = any>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return response.json();
  }
  const hint =
    response.status === 413
      ? "the request was too large"
      : response.status >= 500
        ? "the server or proxy failed to respond"
        : "the server returned an unexpected response";
  throw new Error(`Request failed (${response.status}): ${hint}.`);
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  if (response.status === 401) throw new Error("Your admin session expired. Sign in again.");
  const data = await readJsonResponse<any>(response);
  if (!response.ok) throw new Error(data?.error || `Request failed (${response.status})`);
  return data as T;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function uploadFileDirect(
  ingestEndpoint: string,
  file: File,
  onProgress: (uploadedBytes: number, totalBytes: number) => void,
): Promise<DirectUpload> {
  const start = await postJson<StartResponse>(`${ingestEndpoint}/uploads`, {
    fileName: file.name,
    size: file.size,
    contentType: file.type || "application/octet-stream",
  });
  const { key, uploadId, partSize, partCount } = start;

  const urls = new Map<number, string>();
  async function urlFor(partNumber: number) {
    if (!urls.has(partNumber)) {
      const batch: number[] = [];
      for (let n = partNumber; n <= partCount && batch.length < SIGN_BATCH; n++) {
        if (!urls.has(n)) batch.push(n);
      }
      const { urls: signed } = await postJson<{ urls: Record<string, string> }>(
        `${ingestEndpoint}/uploads/parts`,
        { key, uploadId, partNumbers: batch },
      );
      for (const [n, url] of Object.entries(signed)) urls.set(Number(n), url);
    }
    return urls.get(partNumber)!;
  }

  let uploaded = 0;
  let nextPart = 1;
  let failed: Error | null = null;
  onProgress(0, file.size);

  async function uploadPart(partNumber: number) {
    const blob = file.slice((partNumber - 1) * partSize, Math.min(partNumber * partSize, file.size));
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(await urlFor(partNumber), { method: "PUT", body: blob });
        if (!response.ok) throw new Error(`Part ${partNumber} failed (${response.status})`);
        uploaded += blob.size;
        onProgress(uploaded, file.size);
        return;
      } catch (err) {
        if (attempt >= PART_ATTEMPTS) {
          throw new Error(
            `Upload of part ${partNumber}/${partCount} kept failing. Check your connection and try again.`,
            { cause: err },
          );
        }
        await sleep(1000 * 2 ** (attempt - 1));
      }
    }
  }

  async function worker() {
    while (!failed && nextPart <= partCount) {
      const partNumber = nextPart++;
      try {
        await uploadPart(partNumber);
      } catch (err) {
        failed = err as Error;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, partCount) }, worker));

  if (failed) {
    await postJson(`${ingestEndpoint}/uploads/abort`, { key, uploadId }).catch(() => {});
    throw failed;
  }

  return { key, uploadId, size: file.size, partCount };
}
