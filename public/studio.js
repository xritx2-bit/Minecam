import * as THREE from '/three.js';
import { makeAvatar, readSkin } from '/avatar.js';
import { WebcamTracking } from '/tracking.js';

const byId = id => document.getElementById(id);
const overlay = ['/overlay', '/overlay/'].includes(location.pathname);
if (overlay) document.documentElement.classList.add('overlay');
const canvas = byId('avatar');
const status = text => { byId('status').textContent = text; };
const storageKey = 'voxel-relay-studio-v1';

async function run() {
  const scene = new THREE.Scene();
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 200);
  const key = new THREE.DirectionalLight('#fff1d8', 2);
  key.position.set(-16, 38, 30);
  scene.add(key, new THREE.HemisphereLight('#e3edff', '#73605a', 1.5));
  const targetRotation = new THREE.Quaternion();
  const settings = { skin: '', slim: false, shot: 'portrait', angle: 15, color: '#e6c5a5', transparent: false };
  let avatar;
  let atlas;
  let skinRequest = 0;
  let importRequest = 0;
  let connection;
  let lastPose = 0;
  let lastFrame = 0;
  const photo = byId('photo');

  function resize() {
    const { clientWidth, clientHeight } = canvas;
    if (clientWidth < 1 || clientHeight < 1) return;
    const density = Math.min(devicePixelRatio, 1.5);
    renderer.setSize(Math.round(clientWidth * density), Math.round(clientHeight * density), false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
  }

  function frameCamera() {
    const full = settings.shot === 'full';
    const center = full ? 16 : 23.5;
    const radius = full ? 67 : 40;
    const angle = THREE.MathUtils.degToRad(settings.angle);
    camera.position.set(radius * Math.sin(angle), center + (full ? 7 : 4), radius * Math.cos(angle));
    camera.lookAt(0, center, 0);
    scene.background = overlay || settings.transparent ? null : new THREE.Color(settings.color);
  }

  function replaceAvatar() {
    const next = makeAvatar(atlas, settings.slim && !!settings.skin);
    if (avatar) {
      next.head.quaternion.copy(avatar.head.quaternion);
      scene.remove(avatar.root);
      avatar.dispose();
    }
    avatar = next;
    scene.add(avatar.root);
  }

  function send(message) {
    if (connection?.readyState === WebSocket.OPEN &&
      (message.type === 'appearance' || connection.bufferedAmount < 1_000_000)) {
      connection.send(JSON.stringify(message));
    }
  }

  function sendAppearance() {
    send({ type: 'appearance', skin: settings.skin, slim: settings.slim, shot: settings.shot, angle: settings.angle });
  }

  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch {
      status('Settings changed for this session. Browser storage is full.');
    }
    sendAppearance();
  }

  async function applyAppearance(value) {
    const request = ++skinRequest;
    const skin = typeof value.skin === 'string' ? value.skin : '';
    const changed = !atlas || skin !== settings.skin || !!value.slim !== settings.slim;
    const nextAtlas = changed ? await readSkin(skin) : atlas;
    if (request !== skinRequest) return false;
    Object.assign(settings, {
      skin,
      slim: !!value.slim,
      shot: value.shot === 'full' ? 'full' : 'portrait',
      angle: Number.isFinite(value.angle) ? THREE.MathUtils.clamp(value.angle, -180, 180) : 15,
    });
    if (changed) {
      atlas = nextAtlas;
      replaceAvatar();
    }
    frameCamera();
    return true;
  }

  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    connection = new WebSocket(protocol + '//' + location.host + '/live/' + (overlay ? 'overlay' : 'studio'));
    connection.addEventListener('close', () => setTimeout(connect, 1500));
    if (!overlay) connection.addEventListener('open', sendAppearance);
    else connection.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.type === 'appearance') {
        applyAppearance(message).catch(error => console.warn('Unable to load overlay appearance', error));
      } else if (message.type === 'orientation' && Array.isArray(message.rotation) &&
        message.rotation.length === 4 && message.rotation.every(Number.isFinite)) {
        targetRotation.fromArray(message.rotation).normalize();
      }
    });
  }

  let saved = {};
  if (!overlay) {
    try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch {}
    if (/^#[\da-f]{6}$/i.test(saved.color)) settings.color = saved.color;
    settings.transparent = saved.transparent === true;
  }
  try { await applyAppearance(saved); } catch { await applyAppearance({}); }
  new ResizeObserver(resize).observe(canvas);
  resize();
  connect();

  const video = byId('camera');
  const webcam = byId('webcam');
  const calibrate = byId('calibrate');
  const tracker = new WebcamTracking(video, () => resetCamera('Webcam disconnected.'));
  let trackingReady = false;

  function resetCamera(message) {
    trackingReady = false;
    targetRotation.identity();
    send({ type: 'orientation', rotation: targetRotation.toArray() });
    video.hidden = true;
    webcam.textContent = 'Start webcam';
    calibrate.disabled = true;
    status(message);
  }

  if (!overlay) {
    const skin = byId('skin');
    const arms = byId('arms');
    const color = byId('color');
    const transparency = byId('transparent');
    const angle = byId('angle');
    const shot = byId('shot');
    arms.value = settings.slim ? 'slim' : 'classic';
    arms.disabled = !settings.skin;
    color.value = settings.color;
    transparency.checked = settings.transparent;
    angle.value = settings.angle;
    shot.value = settings.shot;

    skin.addEventListener('change', async () => {
      const file = skin.files[0];
      skin.value = '';
      if (!file) return;
      const request = ++importRequest;
      if (file.size > 1_000_000) {
        status('Choose a PNG under 1 MB.');
        return;
      }
      try {
        const bitmap = await createImageBitmap(file);
        const image = document.createElement('canvas');
        if (bitmap.width > 1024 || !bitmap.width) {
          bitmap.close();
          throw new Error('Use a skin up to 1024 pixels wide.');
        }
        image.width = bitmap.width;
        image.height = bitmap.height;
        image.getContext('2d').drawImage(bitmap, 0, 0);
        bitmap.close();
        const url = image.toDataURL();
        if (url.length > 1_500_000) throw new Error('Skin is too large to sync to OBS.');
        const nextAtlas = await readSkin(url);
        if (request === importRequest) {
          settings.skin = url;
          atlas = nextAtlas;
          replaceAvatar();
          arms.disabled = false;
          status('Skin loaded.');
          save();
        }
      } catch (error) {
        if (request === importRequest) status(error.message);
      }
    });
    byId('reset-skin').addEventListener('click', async () => {
      const request = ++importRequest;
      const nextAtlas = await readSkin('');
      if (request === importRequest) {
        settings.skin = '';
        settings.slim = false;
        atlas = nextAtlas;
        replaceAvatar();
        arms.value = 'classic';
        arms.disabled = true;
        status('Default skin restored.');
        save();
      }
    });
    arms.addEventListener('change', () => {
      settings.slim = arms.value === 'slim';
      replaceAvatar();
      save();
    });
    for (const [input, name, read] of [
      [color, 'color', () => color.value],
      [transparency, 'transparent', () => transparency.checked],
      [angle, 'angle', () => angle.valueAsNumber],
      [shot, 'shot', () => shot.value],
    ]) {
      input.addEventListener('input', () => {
        settings[name] = read();
        frameCamera();
      });
      input.addEventListener('change', save);
    }
    webcam.addEventListener('click', async () => {
      if (trackingReady) {
        tracker.stop();
        resetCamera('Webcam stopped.');
        return;
      }
      webcam.disabled = true;
      status('Starting camera and loading face tracking…');
      try {
        await tracker.start();
        trackingReady = true;
        webcam.textContent = 'Stop webcam';
        calibrate.disabled = false;
        video.hidden = false;
        status('Webcam is on. Look straight ahead and calibrate.');
      } catch (error) {
        resetCamera('Webcam unavailable. ' + error.message);
      } finally {
        webcam.disabled = false;
      }
    });
    calibrate.addEventListener('click', () => {
      status(tracker.calibrate() ? 'Neutral pose saved for this session.' : 'Look into the webcam first.');
    });
    byId('copy-obs').addEventListener('click', async () => {
      const url = location.origin + '/overlay';
      try {
        await navigator.clipboard.writeText(url);
        status('OBS Browser Source URL copied.');
      } catch {
        window.prompt('Copy this OBS Browser Source URL', url);
      }
    });
    photo.addEventListener('click', async () => {
      photo.disabled = true;
      try {
        renderer.setSize(1920, 1080, false);
        camera.aspect = 16 / 9;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
        const encoded = new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        resize();
        renderer.render(scene, camera);
        const blob = await encoded;
        if (!blob) throw new Error('PNG encoding failed.');
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'voxel-relay-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        status('Photo downloaded · 1920 × 1080 PNG');
      } catch (error) {
        status('Photo failed. ' + error.message);
      } finally {
        photo.disabled = false;
      }
    });
    photo.disabled = false;
    status('Ready');
  }

  renderer.setAnimationLoop(now => {
    if (trackingReady && now - lastPose >= 40) {
      lastPose = now;
      try {
        tracker.update(now, targetRotation);
        send({ type: 'orientation', rotation: targetRotation.toArray() });
      } catch (error) {
        tracker.stop();
        resetCamera('Tracking stopped. ' + error.message);
      }
    }
    avatar.head.quaternion.slerp(targetRotation, 1 - Math.exp(-Math.min(now - lastFrame, 100) / 75));
    lastFrame = now;
    renderer.render(scene, camera);
  });
}

run().catch(error => status('Could not start the studio. ' + error.message));
