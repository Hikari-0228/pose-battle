// 影像辨識：打開鏡頭，用 MediaPipe 在每格畫面中找出手的 21 個關節點。
// 這裡只負責「找到點」，「這些點是什麼手勢」由 Python 的 game/gestures.py 判斷。
const VERSION = "1.5.0";
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

let detector, detectorPromise, lastTime = -1, last = [];

async function createDetector() {
  const { FilesetResolver, HandLandmarker } = await import(`${CDN}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: "VIDEO", numHands: 2,
    minHandDetectionConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  try {
    return await HandLandmarker.createFromOptions(files, options("GPU"));
  } catch {
    return HandLandmarker.createFromOptions(files, options("CPU"));
  }
}

export async function openCamera(video, players) {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("no camera api", "NotFoundError");
  if (!video.srcObject?.active) {
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: "user" }, audio: false,
    });
  }
  await video.play();
  detectorPromise ??= createDetector().catch((e) => { detectorPromise = null; throw e; });
  detector = await detectorPromise;
  await detector.setOptions({ numHands: players * 2 });
  lastTime = -1;
}

export function closeCamera(video) {
  video.srcObject?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
  last = [];
}

// 回傳每隻手的 21 個 [x, y]，範圍 0 到 1，並左右鏡像成照鏡子的方向
export function detect(video) {
  if (!detector || video.readyState < 2 || !video.srcObject) return [];
  if (video.currentTime !== lastTime) {
    lastTime = video.currentTime;
    last = detector.detectForVideo(video, performance.now()).landmarks.map((hand) => hand.map((p) => [1 - p.x, p.y]));
  }
  return last;
}
