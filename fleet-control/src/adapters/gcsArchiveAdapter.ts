import crypto from "crypto";
import type { ArchiveStoragePort, UploadedArchiveInfo } from "../ports/fleetPorts";
import type { GcpTokenProvider } from "./gcpAccessToken";

export interface GcsArchiveAdapterOptions {
  bucketName: string;
  fetchImpl?: typeof fetch;
  tokenProvider: GcpTokenProvider;
}

export function createGcsArchiveAdapter(options: GcsArchiveAdapterOptions): ArchiveStoragePort {
  const bucketName = options.bucketName.trim();
  const fetchFn = options.fetchImpl ?? fetch;

  return {
    async uploadArchive(objectPath: string, gzBuffer: Buffer): Promise<UploadedArchiveInfo> {
      let start = 0;
      while (start < objectPath.length && objectPath.charCodeAt(start) === 47) {
        start += 1;
      }
      const cleanPath = objectPath.slice(start);
      const token = await options.tokenProvider();
      const sha256 = crypto.createHash("sha256").update(gzBuffer).digest("hex");

      const res = await fetchFn(
        `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucketName)}/o?uploadType=media&name=${encodeURIComponent(cleanPath)}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/gzip"
          },
          body: new Uint8Array(gzBuffer)
        }
      );

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`GCS archive upload misslyckades (HTTP ${res.status}): ${errText}`);
      }

      return {
        gcsUri: `gs://${bucketName}/${cleanPath}`,
        sha256,
        byteSize: gzBuffer.byteLength
      };
    },

    async downloadArchive(gcsUri: string): Promise<Buffer> {
      if (!gcsUri.startsWith("gs://")) {
        throw new Error(`Ogiltig GCS URI: '${gcsUri}'.`);
      }
      const rest = gcsUri.slice(5);
      const slashIdx = rest.indexOf("/");
      if (slashIdx <= 0) {
        throw new Error(`Ogiltig GCS URI utan objektnyckel: '${gcsUri}'.`);
      }
      const bucket = rest.slice(0, slashIdx);
      const objectName = rest.slice(slashIdx + 1);
      const token = await options.tokenProvider();

      const res = await fetchFn(
        `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectName)}?alt=media`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` }
        }
      );

      if (!res.ok) {
        throw new Error(`GCS archive download misslyckades (HTTP ${res.status}) för '${gcsUri}'.`);
      }

      const arrBuf = await res.arrayBuffer();
      return Buffer.from(arrBuf);
    }
  };
}
