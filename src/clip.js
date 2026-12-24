import { POSTER, drawPoster } from "./poster.js";
import { sound } from "./sound.js";

const FORMATS = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1.4d0028,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"];

export function clipFormat() {
  if (typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream) return null;
  return FORMATS.find((f) => MediaRecorder.isTypeSupported(f)) || null;
}

/** Films the live diorama while `perform` replays the verdict. Resolves to a Blob. */
export async function filmClip({ diorama, stage, check, live, night, perform }) {
  const type = clipFormat();
  if (!type) throw new Error("This browser cannot record video");
  const ctx = stage.getContext("2d");
  const video = stage.captureStream(60);
  const audio = sound.stream();
  if (audio?.track) video.addTrack(audio.track);
  const recorder = new MediaRecorder(video, { mimeType: type, videoBitsPerSecond: 10_000_000, audioBitsPerSecond: 160_000 });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((r) => (recorder.onstop = r));
  diorama.beginCapture(POSTER.w, POSTER.h, POSTER.inset, (city) => drawPoster(ctx, city, { check, live: live(), night }));
  try {
    recorder.start(500);
    await perform();
  } finally {
    if (recorder.state !== "inactive") recorder.stop();
    await stopped;
    audio?.stop();
    video.getTracks().forEach((t) => t.stop());
    diorama.endCapture();
  }
  return new Blob(chunks, { type: type.split(";")[0] });
}
