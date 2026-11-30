import {
    DeleteObjectCommand,
    HeadObjectCommand,
    S3Client,
    PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

function requireEnv(name) {
    const value = process.env[name];
    if (!value) {
      throw new Error(`Environment variable not set: ${name}`);
    }
    return value;
}

const accountId = requireEnv("R2_ACCOUNT_ID");
export const bucketName = requireEnv("R2_BUCKET");

const client = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: requireEnv("R2_ACCESS_KEY_ID"),
      secretAccessKey: requireEnv("R2_SECRET_ACCESS_KEY"),
    },
});

export function getPublicUrl(key) {
    const baseUrl = requireEnv("R2_PUBLIC_BASE_URL").replace(/\/+$/, "");
    return `${baseUrl}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export function getThumbnailObjectKey(shopId, videoId) {
    return `${shopId}/thumbnails/${videoId}.jpg`;
}

export async function createUploadUrl(key, contentType) {
    return getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: bucketName,
        Key: key,
        ContentType: contentType,
      }),
      { expiresIn: 300 },
    );
}

export async function inspectObject(key) {
    return client.send(
      new HeadObjectCommand({
        Bucket: bucketName,
        Key: key,
      }),
    );
}

export async function deleteObject(key) {
    return client.send(
      new DeleteObjectCommand({
        Bucket: bucketName,
        Key: key,
      }),
    );
}

