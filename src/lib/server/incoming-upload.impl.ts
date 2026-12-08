// Browser-to-storage uploads for the ingest server.
//
// The admin browser uploads source videos straight to the S3 bucket in small
// multipart parts through presigned URLs. Each part is a short request, so the
// upload survives slow connections and proxy limits (Traefik's 60 s read
// timeout, Cloudflare's 100 MB request cap) that break one large POST.
import {
  S3Client,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  ListPartsCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  type Part,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import crypto from "node:crypto";
import fsSync from "node:fs";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import { getS3Client } from "./r2.impl";

export const INCOMING_PREFIX = "incoming/";
const MAX_PARTS = 10_000;
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024 * 1024;
const PRESIGN_EXPIRES_SECONDS = 6 * 60 * 60;
const MAX_PARTS_PER_SIGN_REQUEST = 200;

function bucket() {
  const name = process.env.R2_BUCKET;
  if (!name) throw new Error("R2_BUCKET is missing");
  return name;
}

function defaultPartSize() {
  const mb = Number(process.env.INGEST_UPLOAD_PART_MB || "1");
  const bytes = Math.floor((Number.isFinite(mb) && mb > 0 ? mb : 1) * 1024 * 1024);
  return Math.max(bytes, 256 * 1024);
}

let presignClient: S3Client | null = null;

// Presigned URLs must point at an endpoint the browser can reach. In production
// R2_ENDPOINT is the internal Docker hostname, so R2_PRESIGN_ENDPOINT holds the
// public one.
function getPresignClient() {
  if (presignClient) return presignClient;
  const endpoint = process.env.R2_PRESIGN_ENDPOINT || process.env.R2_ENDPOINT;
  if (!endpoint || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) {
    throw new Error("R2 configuration is missing");
  }
  presignClient = new S3Client({
    region: "auto",
    endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
    // Keep checksum parameters out of presigned URLs; the browser sends plain bytes.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return presignClient;
}

function safeFileName(name: string) {
  const base = String(name || "video").split(/[\\/]/).pop() || "video";
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(-120);
  return cleaned || "video";
}

export function isIncomingKey(key: unknown): key is string {
  return (
    typeof key === "string" &&
    key.startsWith(INCOMING_PREFIX) &&
    !key.includes("..") &&
    /^incoming\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/.test(key)
  );
}

export function incomingFileName(key: string) {
  return key.split("/").pop() || "video";
}

export async function createIncomingUpload(input: { fileName: string; size: number; contentType?: string }) {
  const size = Number(input.size);
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error("File size is required");
  if (size > MAX_UPLOAD_BYTES) throw new Error("File is too large");

  let partSize = defaultPartSize();
  if (Math.ceil(size / partSize) > MAX_PARTS) partSize = Math.ceil(size / MAX_PARTS);
  const partCount = Math.ceil(size / partSize);

  const key = `${INCOMING_PREFIX}${crypto.randomUUID()}/${safeFileName(input.fileName)}`;
  const { UploadId } = await getS3Client().send(
    new CreateMultipartUploadCommand({
      Bucket: bucket(),
      Key: key,
      ContentType: input.contentType || "application/octet-stream",
    }),
  );
  if (!UploadId) throw new Error("Storage did not return an upload ID");

  return { key, uploadId: UploadId, partSize, partCount };
}

export async function signIncomingParts(key: string, uploadId: string, partNumbers: number[]) {
  if (!isIncomingKey(key)) throw new Error("Invalid upload key");
  if (!uploadId) throw new Error("Upload ID is required");
  if (!Array.isArray(partNumbers) || partNumbers.length === 0) throw new Error("Part numbers are required");
  if (partNumbers.length > MAX_PARTS_PER_SIGN_REQUEST) throw new Error("Too many parts in one request");

  const client = getPresignClient();
  const urls: Record<number, string> = {};
  for (const n of partNumbers) {
    if (!Number.isInteger(n) || n < 1 || n > MAX_PARTS) throw new Error(`Invalid part number ${n}`);
    urls[n] = await getSignedUrl(
      client,
      new UploadPartCommand({ Bucket: bucket(), Key: key, UploadId: uploadId, PartNumber: n }),
      { expiresIn: PRESIGN_EXPIRES_SECONDS },
    );
  }
  return urls;
}

async function listAllParts(key: string, uploadId: string) {
  const parts: Part[] = [];
  let marker: string | undefined;
  do {
    const res = await getS3Client().send(
      new ListPartsCommand({ Bucket: bucket(), Key: key, UploadId: uploadId, PartNumberMarker: marker }),
    );
    parts.push(...(res.Parts ?? []));
    marker = res.IsTruncated ? String(res.NextPartNumberMarker ?? "") || undefined : undefined;
  } while (marker);
  return parts.sort((a, b) => (a.PartNumber ?? 0) - (b.PartNumber ?? 0));
}

// Completes the multipart upload from the parts storage actually holds, so the
// browser does not need to read ETag headers. Checks that every expected part
// arrived and the total size matches.
export async function completeIncomingUpload(key: string, uploadId: string, expected: { partCount: number; size: number }) {
  if (!isIncomingKey(key)) throw new Error("Invalid upload key");
  const parts = await listAllParts(key, uploadId);
  const total = parts.reduce((sum, p) => sum + (p.Size ?? 0), 0);
  const contiguous = parts.every((p, i) => p.PartNumber === i + 1);
  if (parts.length !== expected.partCount || !contiguous || total !== expected.size) {
    throw new Error(
      `Upload incomplete: storage has ${parts.length}/${expected.partCount} parts, ${total}/${expected.size} bytes`,
    );
  }
  await getS3Client().send(
    new CompleteMultipartUploadCommand({
      Bucket: bucket(),
      Key: key,
      UploadId: uploadId,
      MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.PartNumber, ETag: p.ETag })) },
    }),
  );
}

export async function abortIncomingUpload(key: string, uploadId: string) {
  if (!isIncomingKey(key) || !uploadId) return;
  await getS3Client()
    .send(new AbortMultipartUploadCommand({ Bucket: bucket(), Key: key, UploadId: uploadId }))
    .catch(() => {});
}

export async function downloadIncomingObject(key: string, filePath: string) {
  if (!isIncomingKey(key)) throw new Error("Invalid upload key");
  const res = await getS3Client().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
  if (!res.Body) throw new Error("Uploaded file is empty");
  await pipeline(res.Body as Readable, fsSync.createWriteStream(filePath));
}

export async function deleteIncomingObject(key: string) {
  if (!isIncomingKey(key)) return;
  await getS3Client().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key })).catch(() => {});
}
