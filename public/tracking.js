import { FaceLandmarker, FilesetResolver } from '/vision.mjs';
import { Matrix4, Quaternion } from '/three.js';

const model = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export class WebcamTracking {
  #detector = null;
  files = null;
  #stream = null;
  #videoTime = -1;
  #matrix = new Matrix4();
  #rotation = new Quaternion();
  #neutral = new Quaternion();
  #hasFace = false;

  constructor(video, onEnded) {
    this.video = video;
    this.onEnded = onEnded;
  }

  get running() { return this.#stream !== null; }
  get hasFace() { return this.#hasFace; }

  async start() {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false,
    });
    this.#stream = stream;
    this.#videoTime = -1;
    this.video.srcObject = stream;
    try {
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        if (this.#stream !== stream) return;
        this.stop();
        this.onEnded();
      });
      if (!this.#detector) {
        this.files ??= await FilesetResolver.forVisionTasks('/wasm');
        this.#detector = await FaceLandmarker.createFromOptions(this.files, {
          baseOptions: { modelAssetPath: model, delegate: 'CPU' },
          runningMode: 'VIDEO',
          outputFacialTransformationMatrixes: true,
          numFaces: 1,
        });
      }
      if (this.#stream !== stream) throw new Error('Camera disconnected.');
      await this.video.play();
    } catch (error) {
      this.stop();
      throw error;
    }
  }

  stop() {
    this.#stream?.getTracks().forEach(track => track.stop());
    this.#stream = null;
    this.#hasFace = false;
    this.#neutral.identity();
    this.video.srcObject = null;
  }

  calibrate() {
    if (!this.#hasFace) return false;
    this.#neutral.copy(this.#rotation).invert();
    return true;
  }

  update(now, target) {
    if (!this.#detector || !this.running || this.video.readyState < 2 || this.video.currentTime === this.#videoTime) return;
    this.#videoTime = this.video.currentTime;
    const result = this.#detector.detectForVideo(this.video, now);
    const data = result.facialTransformationMatrixes?.[0]?.data;
    this.#hasFace = !!data;
    if (!data) {
      target.identity();
      return;
    }
    this.#matrix.fromArray(data);
    this.#rotation.setFromRotationMatrix(this.#matrix.extractRotation(this.#matrix)).normalize();
    target.multiplyQuaternions(this.#neutral, this.#rotation);
  }
}
