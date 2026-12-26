const packagedLivePhoto = /\.(corelive|livp)$/i;
const supportedLivePhoto = /\.(corelive|livp|jpe?g)$/i;

let livePhotoScriptPromise;

function loadLivePhotoSDK() {
  if (window.LivePhoto) return Promise.resolve(window.LivePhoto);
  if (!livePhotoScriptPromise) {
    livePhotoScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/vendor/live-photo/bundle.js";
      script.onload = () => {
        if (!window.LivePhoto) {
          reject(new Error("实况照片 SDK 加载失败"));
          return;
        }
        resolve(window.LivePhoto);
      };
      script.onerror = () => reject(new Error("实况照片 SDK 静态资源加载失败"));
      document.head.appendChild(script);
    });
  }
  return livePhotoScriptPromise;
}

export function canContainLivePhoto(key) {
  return supportedLivePhoto.test(key);
}

/**
 * Browser-only Live Photo playback backed by @thun888/live-photo.
 * fetchSource must return the original object as a Blob. The object URL lets
 * the SDK perform its own parsing without exposing S4 credentials to it.
 */
export class BrowserLivePhoto {
  constructor({ container, fetchSource, onStatus, onReady, onActive }) {
    this.container = container;
    this.fetchSource = fetchSource;
    this.onStatus = onStatus;
    this.onReady = onReady;
    this.onActive = onActive;
    this.generation = 0;
    this.player = null;
    this.objectUrl = "";
    this.abortController = null;
    this.key = "";
    this.ready = false;
  }

  destroy() {
    this.generation += 1;
    this.abortController?.abort();
    this.abortController = null;
    this.player?.destroy();
    this.player = null;
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = "";
    this.key = "";
    this.ready = false;
    this.container.replaceChildren();
    this.container.classList.add("hidden");
    this.onReady(false);
    this.onActive(false);
  }

  async load(key) {
    this.destroy();
    this.key = key;
    const generation = this.generation;
    const abortController = new AbortController();
    this.abortController = abortController;
    this.onStatus("正在下载原文件并在浏览器本地识别实况…");

    try {
      const LivePhoto = await loadLivePhotoSDK();
      if (generation !== this.generation) return false;
      const source = await this.fetchSource(key, abortController.signal);
      if (generation !== this.generation) return false;
      this.objectUrl = URL.createObjectURL(source);
      this.container.classList.remove("hidden");
      this.onActive(true);

      const player = LivePhoto.create(this.container, {
        imageSrc: this.objectUrl,
        // .corelive and .livp are ZIP packages containing HEIC + MOV. JPEG
        // Motion Photos use the SDK's Android XMP/ftyp detection strategy.
        type: packagedLivePhoto.test(key) ? "apple" : "auto",
        lazy: true,
        muted: true,
        loop: false,
        alt: key,
        iconText: "实况",
      });
      this.player = player;
      player.init();
      // init() only installs the lazy observer; calling load immediately gives
      // us the actual parsing promise before that observer can fire.
      await player.load();
      if (generation !== this.generation) return false;

      const video = this.container.querySelector("video");
      this.ready = Boolean(video?.getAttribute("src"));
      if (!this.ready) {
        this.onStatus("未发现内嵌实况视频，已按普通图片显示");
        this.onReady(false);
        return false;
      }

      video.addEventListener("error", () => {
        if (generation === this.generation) {
          this.onStatus("浏览器无法解码此实况视频；HEVC 可尝试 Safari，或预转为 H.264 MP4");
        }
      });
      this.onStatus("已在浏览器本地识别实况，点“播放实况”或实况角标播放");
      this.onReady(true);
      return true;
    } catch (error) {
      if (generation !== this.generation || error?.name === "AbortError") return false;
      this.destroy();
      this.onStatus(`实况识别失败：${error?.message || "未知错误"}`);
      return false;
    }
  }

  async play(key) {
    if (!this.player || this.key !== key) {
      const ready = await this.load(key);
      if (!ready) return;
    }
    if (!this.ready || !this.player) return;
    await this.player.play();
    if (this.player.state !== "playing") {
      this.onStatus("视频未能播放；若源文件为 HEVC，请使用 Safari 或预转为 H.264 MP4");
    }
  }
}
