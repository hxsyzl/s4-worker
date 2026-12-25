# 缤纷云 S4 存储管理台

一个可运行在 Cloudflare Workers 的轻量网页管理器，也可用 Wrangler 在本机启动。连接设置在网页中录入，并可导出为 AES-GCM 加密 JSON 文件，在其他设备导入。浏览器本地只保存加密文件；S4 请求由 Worker 服务端签名。

## 功能

- 列出当前子账户有权限访问的桶
- 按目录列出、筛选对象，并浏览子目录
- 上传文件、创建目录、生成短期下载链接、删除对象
- 在列表和图片图库间切换，预览并筛选常见图片
- 复制公开直链或 10 分钟有效的签名链接
- 原地移动/重命名对象（S4 原生 `CopyObject ?move=true`）
- 签名链接支持请求次数限制、单连接限速和同步传输参数
- 配置可选自定义 CDN 域名，使公开直链优先走 CDN
- 上传和下载签名有效期为 10 分钟
- “高级 S3 API 操作台”调用 SDK 支持的 S4 桶、对象、标签、ACL、生命周期、版本、对象锁、Select 和分段上传操作；部分操作在缤纷云标记为预览或部分支持
- 普通预签名 PUT 和 S3 HTML 表单 PostObject 上传
- CoreIX 参数化图片/媒体链接、媒体信息查询、图片缩略图和 Live Photo/Motion Photo 预览
- GIF、动态 WebP、APNG、AVIF 在图库中通过浏览器原生方式显示

S4 子账户不能通过 S3 API 创建或删除桶，需在[缤纷云控制台](https://console.bitiful.com/buckets)操作。高级操作台按缤纷云支持清单暴露 S3 命令，但 AccessKey 权限、预览功能状态和部分支持限制仍由 S4 服务端决定。`GetObject` 的流式响应不会塞进 JSON 结果；操作台会显示其余元数据，并将响应体标为可用。

## CoreIX 与动态照片

预览窗可输入 CoreIX URL 参数（例如 `w=1200&fmt=webp` 或 `q=80`），Worker 会在生成私有对象签名时一并签入这些参数。`fmt=info` 用于识别媒体元数据。CoreIX 实况照片可用 `fmt=mp4` 提取 H.264/AAC 视频，在网页 `<video>` 播放；普通图片参数会处理其实况静图。

Live Photo 没有统一的手机格式。苹果原生照片由 HEIC 和 MOV 两个文件组成，缤纷云 `.corelive` 是把两者打包为一个对象的格式；Android 厂商通常把视频嵌入静图。CoreIX 文档列出的可读取来源包括 Apple、OPPO、vivo 和 iQOO，其他品牌可能只作为格式转换目标。请在图库上传 CoreIX 可读取的单对象源文件（例如 `.corelive`）；本网页不负责把 Apple 两个独立文件打包。格式支持以[缤纷云 Live Photo 文档](https://docs.bitiful.com/coreix/live-photo)为准。

## 本地运行

需要 Node.js 20 或更新版本。

```sh
npm install
npm run dev
```

打开 Wrangler 显示的本地地址。首次访问时在网页填写 AccessKey、SecretKey、Endpoint 和 Region，并设置配置文件密码。Endpoint 默认 `https://s3.bitiful.net`，Region 默认 `cn-east-1`。用“导出加密配置文件”下载 JSON；在其他设备打开页面后导入文件并输入同一密码。使用本机 `localhost` 或 HTTPS 访问，避免明文凭证经过不安全的 HTTP 连接。

## 部署到 Cloudflare Workers

1. 用 `npx wrangler login` 登录 Cloudflare。
2. 部署：

   ```sh
   npm run deploy
   ```

部署完成后通过 HTTPS 打开 Worker 页面，在连接设置中填写 S4 参数。导出加密配置文件后可在其他设备导入。

## 配置 S4 桶的 CORS

普通上传由浏览器把文件流发给 Worker，再由 Worker 写入 S4，因此不依赖桶的浏览器 CORS 设置；PostObject 表单上传仍由浏览器直接以 multipart/form-data POST 到 S4。使用 PostObject 时，在缤纷云控制台的桶 CORS 设置中添加规则：允许来源填写你的 Worker 地址（本地开发时填写 Wrangler 本地地址），允许方法 `POST`。不需要为下载单独添加 CORS，因为下载通过浏览器导航到签名 URL。

## 权限建议

给 S4 子账户只授权需要管理的桶及读、写（含删除）、列表权限。配置文件使用浏览器 Web Crypto 的 AES-GCM 加密和 PBKDF2 派生密钥；请妥善保管加密文件密码。公开直链只对已设置公开读取的对象可用，签名链接有效 10 分钟。

## 接口参数

| 网页设置 | 用途 |
| --- | --- |
| AccessKey | 网页连接设置中的 S4 子账户 AccessKey |
| SecretKey | 网页连接设置中的 S4 子账户 SecretKey |
| Endpoint | 网页连接设置，默认 `https://s3.bitiful.net` |
| Region | 网页连接设置，默认 `cn-east-1` |

S3 兼容参数采用缤纷云文档推荐值：endpoint `https://s3.bitiful.net`，region `cn-east-1`。管理操作依赖 `ListBuckets`、`ListObjectsV2`、`PutObject`、`GetObject`、`DeleteObject`。
