import { HandLandmarker, PoseLandmarker } from '/vision.mjs';
import { Matrix4, Quaternion, Vector3 } from '/three.js';

const models = 'https://storage.googleapis.com/mediapipe-models/';
const poseUrl = models + 'pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const handUrl = models + 'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const limbs = [
  ['rightArm', 'rightHand', 12, 14, 16, 20],
  ['leftArm', 'leftHand', 11, 13, 15, 19],
  ['rightLeg', 'rightFoot', 24, 26, 28, 32],
  ['leftLeg', 'leftFoot', 23, 25, 27, 31],
];
const boneNames = ['torso', ...limbs.flatMap(([limb, end]) => [limb + 'Upper', limb + 'Lower', end])];
const boneDown = new Vector3(0, -1, 0);
const footForward = new Vector3(0, -0.2, 1).normalize();
const identity = new Quaternion();
const matrix = new Matrix4();
const vec = new Vector3();
const desired = new Quaternion();
const parent = new Quaternion();

function visible(point) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z) &&
    (point.visibility ?? 1) >= 0.55;
}

function position(point) {
  return new Vector3(point.x, -point.y, -point.z);
}

function between(a, b) {
  if (!visible(a) || !visible(b)) return null;
  const direction = position(b).sub(position(a));
  return direction.lengthSq() > 0.00001 ? direction.normalize() : null;
}

function closestHand(wrist, hands) {
  if (!visible(wrist)) return null;
  let bestDistance = 0.12;
  let best = null;
  for (const hand of hands) {
    const distance = Math.hypot(wrist.x - hand.wrist.x, wrist.y - hand.wrist.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = hand;
    }
  }
  return best;
}

export function retargetPose(world, image, hands = []) {
  if (!world) return {};
  const targets = {};
  if ([11, 12, 23, 24].every(i => visible(world[i]))) {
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

  for (const [limb, end, start, middle, joint, tip] of limbs) {
    const upper = between(world[start], world[middle]);
    const lower = between(world[middle], world[joint]);
    if (upper) targets[limb + 'Upper'] = upper.toArray();
    if (upper && lower) targets[limb + 'Lower'] = lower.toArray();

    // The hand model supplies a palm direction when the wrist can be matched.
    const hand = end.endsWith('Hand') && closestHand(image?.[joint], hands);
    const palm = hand ? between(hand.world[0], hand.world[9]) : null;
    const direction = palm || between(world[joint], world[tip]);
    if (upper && lower && direction) targets[end] = direction.toArray();
  }
  return targets;
}

export function applyBodyPose(avatar, targets, blend) {
  const { bones } = avatar;
  for (const name of boneNames) {
    const joint = bones[name];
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
    // Feet aim forward in the neutral stance, keeping the ankle stable.
    const rest = name.endsWith('Foot') ? footForward : boneDown;
    joint.quaternion.slerp(desired.setFromUnitVectors(rest, vec), blend);
  }
}

export class BodyTracking {
  pose = null;
  hands = null;
  body = {};
  #lastVideoTime = -1;
  #nextHandFrame = 0;
  #worldHands = [];
  #screenHands = [];

  async load(files) {
    this.pose ??= await PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: poseUrl, delegate: 'CPU' },
      runningMode: 'VIDEO', numPoses: 1,
    });
    if (!this.hands) {
      try {
        this.hands = await HandLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: handUrl, delegate: 'CPU' },
          runningMode: 'VIDEO', numHands: 2,
        });
      } catch (error) {
        console.warn('Detailed hand landmarks are unavailable.', error);
      }
    }
  }

  clear(canvas) {
    this.body = {};
    this.#lastVideoTime = -1;
    this.#nextHandFrame = 0;
    this.#worldHands = [];
    this.#screenHands = [];
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  }

  update(video, canvas, time) {
    if (!this.pose || video.readyState < 2 || video.currentTime === this.#lastVideoTime) return;
    this.#lastVideoTime = video.currentTime;
    const result = this.pose.detectForVideo(video, time);
    const image = result.landmarks?.[0];
    if (this.hands && time >= this.#nextHandFrame) {
      this.#nextHandFrame = time + 85;
      const result = this.hands.detectForVideo(video, time);
      this.#screenHands = result.landmarks ?? [];
      this.#worldHands = (result.worldLandmarks ?? []).flatMap((world, index) => {
        const wrist = this.#screenHands[index]?.[0];
        return wrist ? [{ wrist, world }] : [];
      });
    }

    // Match hands in screen space, then use their metric coordinates for direction.
    this.body = retargetPose(result.worldLandmarks?.[0], image, this.#worldHands);
    this.#draw(video, canvas, image);
  }

  #draw(video, canvas, pose) {
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 2;
    function draw(points, edges, color) {
      if (!points) return;
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.beginPath();
      for (const { start, end } of edges) {
        const a = points[start], b = points[end];
        if (!visible(a) || !visible(b)) continue;
        ctx.moveTo(a.x * canvas.width, a.y * canvas.height);
        ctx.lineTo(b.x * canvas.width, b.y * canvas.height);
      }
      ctx.stroke();
      for (const point of points) {
        if (!visible(point)) continue;
        ctx.beginPath();
        ctx.arc(point.x * canvas.width, point.y * canvas.height, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    draw(pose, PoseLandmarker.POSE_CONNECTIONS, '#89f2db');
    for (const hand of this.#screenHands) draw(hand, HandLandmarker.HAND_CONNECTIONS, '#ffd396');
  }
}
