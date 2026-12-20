import {
  S3Client,
  ListBucketsCommand,
  ListObjectsV2Command,
  DeleteObjectCommand,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import * as S3SDK from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { DOMParser } from "@xmldom/xmldom";

// Wrangler selects AWS SDK's browser XML parser for Workers, but workerd does
// not currently expose DOMParser. Supply the compatible pure-JS implementation.
globalThis.DOMParser ??= DOMParser;

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

const supportedS3Operations = new Set([
  "ListBuckets", "CreateBucket", "DeleteBucket", "HeadBucket", "GetBucketLocation",
  "ListObjects", "ListObjectsV2", "GetBucketCors", "PutBucketCors", "DeleteBucketCors", "GetBucketAcl", "PutBucketAcl",
  "GetBucketTagging", "PutBucketTagging", "DeleteBucketTagging", "GetBucketOwnershipControls", "PutBucketOwnershipControls",
  "GetBucketPolicy", "GetBucketRequestPayment", "GetBucketVersioning", "PutBucketVersioning", "ListObjectVersions",
  "GetBucketLifecycleConfiguration", "PutBucketLifecycleConfiguration", "DeleteBucketLifecycle",
  "GetObjectLockConfiguration", "PutObjectLockConfiguration",
  "GetObject", "HeadObject", "PutObject", "DeleteObject", "DeleteObjects", "CopyObject",
  "GetObjectTagging", "PutObjectTagging", "DeleteObjectTagging", "GetObjectAcl", "PutObjectAcl",
  "GetObjectRetention", "PutObjectRetention", "GetObjectLegalHold", "PutObjectLegalHold",
  "SelectObjectContent", "CreateMultipartUpload", "UploadPart", "UploadPartCopy",
  "CompleteMultipartUpload", "AbortMultipartUpload", "ListParts", "GetPart", "ListMultipartUploads",
]);

function signedGet(s3, bucket, key, params = {}, expiresIn = 600) {
  const command = new GetObjectCommand({ Bucket: bucket, Key: key });
  if (Object.keys(params).length) command.middlewareStack.add(
    (next) => (args) => { Object.assign(args.request.query, params); return next(args); },
    { step: "build", name: "bitifulCoreIxQuery" },
  );
  return getSignedUrl(s3, command, { expiresIn });
}

function client(request) {
  const headers = request.headers;
  const accessKeyId = headers.get("x-s4-access-key");
  const secretAccessKey = headers.get("x-s4-secret-key");
  if (!accessKeyId || !secretAccessKey) throw new Error("请先在网页连接设置中填写 S4 AccessKey 和 SecretKey");
  return new S3Client({
    endpoint: headers.get("x-s4-endpoint") || "https://s3.bitiful.net",
    region: headers.get("x-s4-region") || "cn-east-1",
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
  });
}

function validKey(key) {
  return typeof key === "string" && key.length > 0 && new TextEncoder().encode(key).length <= 1024 &&
    !/[\x00-\x1f\x7f]/.test(key) && !key.split("/").some((p) => p === "." || p === "..");
}

function validCoreixParams(params) {
  return params && typeof params === "object" && !Array.isArray(params) && Object.keys(params).length <= 40 &&
    Object.entries(params).every(([name, value]) => /^[a-zA-Z0-9_-]{1,80}$/.test(name) && !/^x-amz-/i.test(name) && !/^x-bitiful-/i.test(name) && typeof value === "string" && value.length <= 2048);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204 });
    try {
      const s3 = client(request);
      if (request.method === "GET" && url.pathname === "/api/buckets") {
        const result = await s3.send(new ListBucketsCommand({}));
        return json({ buckets: (result.Buckets || []).map((b) => ({ name: b.Name, created: b.CreationDate })) });
      }
      if (request.method === "GET" && url.pathname === "/api/objects") {
        const bucket = url.searchParams.get("bucket");
        const prefix = url.searchParams.get("prefix") || "";
        const token = url.searchParams.get("token") || undefined;
        if (!bucket) return json({ error: "缺少桶名" }, 400);
        const result = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, Delimiter: "/", ContinuationToken: token, MaxKeys: 1000 }));
        return json({
          prefix,
          folders: (result.CommonPrefixes || []).map((p) => p.Prefix),
          objects: (result.Contents || []).filter((o) => o.Key !== prefix).map((o) => ({ key: o.Key, size: o.Size, modified: o.LastModified, etag: o.ETag })),
          nextToken: result.IsTruncated ? result.NextContinuationToken : null,
        });
      }
      if (request.method === "PUT" && url.pathname === "/api/upload") {
        const bucket = url.searchParams.get("bucket");
        const key = url.searchParams.get("key");
        const size = Number(request.headers.get("x-upload-size"));
        if (!bucket || !validKey(key) || !Number.isSafeInteger(size) || size < 0 || !request.body) {
          return json({ error: "桶名、对象路径或文件大小无效" }, 400);
        }
        await s3.send(new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: request.body,
          ContentLength: size,
          ContentType: request.headers.get("content-type") || "application/octet-stream",
        }));
        return json({ ok: true, key });
      }
      if (request.method === "POST" && url.pathname === "/api/upload-url") {
        const { bucket, key, contentType } = await request.json();
        if (!bucket || !validKey(key)) return json({ error: "桶名或对象路径无效" }, 400);
        const uploadUrl = await getSignedUrl(s3, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType || "application/octet-stream" }), { expiresIn: 600 });
        return json({ uploadUrl, key, contentType: contentType || "application/octet-stream" });
      }
      if (request.method === "POST" && url.pathname === "/api/post-upload") {
        const { bucket, key, contentType, fileName } = await request.json();
        if (!bucket || !validKey(key)) return json({ error: "桶名或对象路径无效" }, 400);
        const type = contentType || "application/octet-stream";
        const post = await createPresignedPost(s3, {
          Bucket: bucket,
          Key: key,
          Expires: 600,
          Fields: { "Content-Type": type },
          Conditions: [["content-length-range", 0, 5 * 1024 * 1024 * 1024], ["eq", "$Content-Type", type]],
        });
        return json({ ...post, key, fileName: fileName || key.split("/").pop() });
      }
      if (request.method === "POST" && url.pathname === "/api/download-url") {
        const { bucket, key } = await request.json();
        if (!bucket || !validKey(key)) return json({ error: "桶名或对象路径无效" }, 400);
        const downloadUrl = await signedGet(s3, bucket, key);
        return json({ downloadUrl });
      }
      if (request.method === "POST" && url.pathname === "/api/download-urls") {
        const { bucket, keys } = await request.json();
        if (!bucket || !Array.isArray(keys) || keys.length > 100 || keys.some((key) => !validKey(key))) return json({ error: "桶名、对象路径或数量无效（每次最多 100 个）" }, 400);
        const urls = await Promise.all(keys.map(async (key) => [key, await signedGet(s3, bucket, key)]));
        return json({ urls: Object.fromEntries(urls) });
      }
      if (request.method === "POST" && url.pathname === "/api/media-url") {
        const { bucket, key, params } = await request.json();
        if (!bucket || !validKey(key) || !validCoreixParams(params)) return json({ error: "桶名、对象路径或 CoreIX 参数无效" }, 400);
        return json({ url: await signedGet(s3, bucket, key, params) });
      }
      if (request.method === "POST" && url.pathname === "/api/media-urls") {
        const { bucket, keys, params } = await request.json();
        if (!bucket || !Array.isArray(keys) || keys.length > 100 || keys.some((key) => !validKey(key)) || !validCoreixParams(params)) return json({ error: "对象路径或 CoreIX 参数无效（每次最多 100 个）" }, 400);
        const urls = await Promise.all(keys.map(async (key) => [key, await signedGet(s3, bucket, key, params)]));
        return json({ urls: Object.fromEntries(urls) });
      }
      if (request.method === "POST" && url.pathname === "/api/media-info") {
        const { bucket, key } = await request.json();
        if (!bucket || !validKey(key)) return json({ error: "桶名或对象路径无效" }, 400);
        const infoUrl = await signedGet(s3, bucket, key, { fmt: "info" });
        const result = await fetch(infoUrl);
        const body = await result.text();
        if (!result.ok) return json({ error: `CoreIX 信息读取失败 (${result.status})`, detail: body.slice(0, 500) }, result.status);
        try { return json({ info: JSON.parse(body) }); }
        catch { return json({ error: "CoreIX 返回了无法识别的信息格式" }, 502); }
      }
      if (request.method === "POST" && url.pathname === "/api/s3-operation") {
        const { operation, input } = await request.json();
        if (!supportedS3Operations.has(operation)) return json({ error: "该操作不在 S4 文档的受支持操作清单中" }, 400);
        const Command = S3SDK[`${operation}Command`];
        if (typeof Command !== "function") return json({ error: "当前 AWS SDK 未提供此操作" }, 400);
        if (!input || typeof input !== "object" || Array.isArray(input)) return json({ error: "input 必须是 JSON 对象" }, 400);
        const params = { ...input };
        if (!params.Bucket && operation !== "ListBuckets") params.Bucket = request.headers.get("x-s4-bucket") || undefined;
        if (params.BodyBase64) {
          const raw = atob(params.BodyBase64);
          params.Body = Uint8Array.from(raw, (c) => c.charCodeAt(0));
          delete params.BodyBase64;
        }
        const result = await s3.send(new Command(params));
        const output = { ...result };
        if ("Body" in output) { delete output.Body; output.BodyAvailable = true; }
        return json({ output });
      }
      if (request.method === "DELETE" && url.pathname === "/api/object") {
        const { bucket, key } = await request.json();
        if (!bucket || !validKey(key)) return json({ error: "桶名或对象路径无效" }, 400);
        await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
        return json({ ok: true });
      }
      if (request.method === "POST" && url.pathname === "/api/folder") {
        const { bucket, key } = await request.json();
        const folderKey = key?.endsWith("/") ? key : `${key || ""}/`;
        if (!bucket || !validKey(folderKey)) return json({ error: "桶名或目录路径无效" }, 400);
        await s3.send(new PutObjectCommand({ Bucket: bucket, Key: folderKey, Body: new Uint8Array(0), ContentType: "application/x-directory" }));
        return json({ ok: true });
      }
      return json({ error: "接口不存在" }, 404);
    } catch (error) {
      return json({ error: error?.name === "AccessDenied" ? "访问被拒绝，请检查子账户权限" : (error?.message || "请求失败") }, 500);
    }
  },
};
