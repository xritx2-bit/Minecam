import { PoseLandmarker } from '/vision.mjs';
import { Matrix4, Quaternion, Vector3 } from '/three.js';

const poseModel = quality => 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/' +
  `pose_landmarker_${quality}/float16/1/pose_landmarker_${quality}.task`;
const limbs = [
  ['rightArm', 12, 14, 16],
  ['leftArm', 11, 13, 15],
  ['rightLeg', 24, 26, 28],
  ['leftLeg', 23, 25, 27],
];
const boneNames = ['torso', ...limbs.flatMap(([name]) => [name + 'Upper', name + 'Lower'])];
const boneDown = new Vector3(0, -1, 0);
const identity = new Quaternion();
const matrix = new Matrix4();
const vec = new Vector3();
const desired = new Quaternion();
const parent = new Quaternion();
const dropoutGraceMs = 240;

function visible(point) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z) &&
    (point.visibility ?? 1) >= 0.4;
}

function onScreen(point) {
  return visible(point) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
}

function position(point) {
  return new Vector3(point.x, -point.y, -point.z);
}

function between(a, b) {
  const direction = position(b).sub(position(a));
  return direction.lengthSq() > 0.00001 ? direction.normalize() : null;
}

function midpoint(a, b) {
  if (!a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function retargetPose(world, image) {
  if (!world || !image) return {};
  const targets = {};
  const tracked = i => visible(world[i]) && onScreen(image[i]);
  if ([11, 12, 23, 24].every(tracked)) {
    const shoulders = position(world[11]).add(position(world[12])).multiplyScalar(0.5);
    const hips = position(world[23]).add(position(world[24])).multiplyScalar(0.5);
    const right = between(world[12], world[11]);
    const up = shoulders.sub(hips).normalize();
    const forward = right && new Vector3().crossVectors(right, up).normalize();
    if (forward?.lengthSq() > 0.5) {
      const correctedUp = new Vector3().crossVectors(forward, right).normalize();
      targets.torso = new Quaternion().setFromRotationMatrix(matrix.makeBasis(right, correctedUp, forward)).toArray();
    }
  }

  for (const [name, start, middle, end] of limbs) {
    if (!tracked(start) || !tracked(middle)) continue;
    const upper = between(world[start], world[middle]);
    if (!upper) continue;
    targets[name + 'Upper'] = upper.toArray();
    const lower = tracked(end) && between(world[middle], world[end]);
    if (lower) targets[name + 'Lower'] = lower.toArray();
  }
  return targets;
}

export function applyBodyPose(avatar, targets, blend) {
  for (const name of boneNames) {
    const joint = avatar.bones[name];
    const values = targets?.[name];
    const expected = name === 'torso' ? 4 : 3;
    if (!Array.isArray(values) || values.length !== expected || !values.every(Number.isFinite)) {
      joint.quaternion.slerp(identity, blend);
      continue;
    }
    if (name === 'torso') {
      joint.quaternion.slerp(desired.fromArray(values).normalize(), blend);
      continue;
    }
    vec.fromArray(values);
    if (vec.lengthSq() < 0.00001) continue;
    joint.parent.getWorldQuaternion(parent).invert();
    vec.normalize().applyQuaternion(parent);
    joint.quaternion.slerp(desired.setFromUnitVectors(boneDown, vec), blend);
  }
}

export class BodyTracking {
  pose = null;
  quality = null;
  body = {};
  #lastVideoTime = -1;
  #seen = new Map();

  async load(files) {
    if (this.pose) return;
    for (const quality of ['full', 'lite']) {
      try {
        this.pose = await PoseLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: poseModel(quality), delegate: 'CPU' },
          runningMode: 'VIDEO', numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
        });
        this.quality = quality;
        return;
      } catch (error) {
        if (quality === 'lite') throw error;
      }
    }
  }

  clear(canvas) {
    this.body = {};
    this.#seen.clear();
    this.#lastVideoTime = -1;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  }

  update(video, canvas, time) {
    if (!this.pose || video.readyState < 2 || video.currentTime === this.#lastVideoTime) return;
    this.#lastVideoTime = video.currentTime;
    const result = this.pose.detectForVideo(video, time);
    const image = result.landmarks?.[0];
    const fresh = retargetPose(result.worldLandmarks?.[0], image);
    for (const [name, target] of Object.entries(fresh)) {
      this.#seen.set(name, { target, time });
    }
    for (const [name, sample] of this.#seen) {
      if (time - sample.time > dropoutGraceMs) this.#seen.delete(name);
    }
    this.body = Object.fromEntries([...this.#seen].map(([name, sample]) => [name, sample.target]));
    this.#draw(video, canvas, image);
  }

  #draw(video, canvas, pose) {
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!pose) return;

    const point = i => onScreen(pose[i]) ? pose[i] : null;
    const shoulders = midpoint(point(11), point(12));
    const hips = midpoint(point(23), point(24));
    const head = midpoint(point(7), point(8)) ?? point(0);
    const segments = [[shoulders, head], [hips, shoulders]];
    for (const [, start, middle, end] of limbs) {
      segments.push([point(start), point(middle)], [point(middle), point(end)]);
    }

    ctx.strokeStyle = '#89f2db';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [a, b] of segments) {
      if (!a || !b) continue;
      ctx.moveTo(a.x * canvas.width, a.y * canvas.height);
      ctx.lineTo(b.x * canvas.width, b.y * canvas.height);
    }
    ctx.stroke();
  }
}
