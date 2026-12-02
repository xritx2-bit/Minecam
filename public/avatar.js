import * as THREE from '/three.js';

// Each entry is [width, height, depth, atlas X, atlas Y, outer X, outer Y].
const pieces = {
  head: [8, 8, 8, 0, 0, 32, 0],
  chest: [8, 12, 4, 16, 16, 16, 32],
  rightArm: [4, 12, 4, 40, 16, 40, 32],
  leftArm: [4, 12, 4, 32, 48, 48, 48],
  rightLeg: [4, 12, 4, 0, 16, 0, 32],
  leftLeg: [4, 12, 4, 16, 48, 0, 48],
};

function faces(w, h, d, x, y) {
  return [
    [x + d + w, y + d, d, h], [x, y + d, d, h],
    [x + d, y, w, d], [x + d + w, y, w, d],
    [x + d, y + d, w, h], [x + d * 2 + w, y + d, w, h],
  ];
}

function defaultAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  for (const [name, [w, h, d, x, y]] of Object.entries(pieces)) {
    for (const [index, [u, v, width, height]] of faces(w, h, d, x, y).entries()) {
      ctx.fillStyle = index === 2 ? '#f1e8d6' : '#cebda6';
      ctx.fillRect(u, v, width, height);
      ctx.fillStyle = '#27314a';
      ctx.fillRect(u, v + height - 2, width, 2);

      if (name === 'head') {
        ctx.fillStyle = '#bb4f39';
        ctx.fillRect(u, v, width, 2);
        if (index === 4) {
          ctx.fillStyle = '#27314a';
          ctx.fillRect(u + 1, v + 2, 6, 4);
          ctx.fillStyle = '#86f0dc';
          ctx.fillRect(u + 2, v + 3, 1, 2);
          ctx.fillRect(u + 5, v + 3, 1, 2);
        }
      } else if (name === 'chest') {
        ctx.fillStyle = '#bb4f39';
        ctx.fillRect(u, v + 3, width, 1);
        if (index === 4) {
          ctx.fillStyle = '#27314a';
          ctx.fillRect(u + 2, v + 5, 4, 4);
          ctx.fillStyle = '#f9c173';
          ctx.fillRect(u + 3, v + 6, 2, 2);
        }
      }
    }
  }
  return canvas;
}

function geometry(w, h, d, padding, atlasFaces, rows, mirror) {
  const mesh = new THREE.BoxGeometry(w + padding, h + padding, d + padding);
  const uv = mesh.getAttribute('uv');
  atlasFaces.forEach(([x, y, width, height], index) => {
    const left = x / 64;
    const right = (x + width) / 64;
    const top = 1 - y / rows;
    const bottom = 1 - (y + height) / rows;
    const a = mirror ? right : left;
    const b = mirror ? left : right;
    const offset = index * 4;
    const flipVertical = index === 3;
    uv.setXY(offset, a, flipVertical ? bottom : top);
    uv.setXY(offset + 1, b, flipVertical ? bottom : top);
    uv.setXY(offset + 2, a, flipVertical ? top : bottom);
    uv.setXY(offset + 3, b, flipVertical ? top : bottom);
  });
  return mesh;
}

export async function readSkin(url) {
  if (!url) return defaultAtlas();
  const img = new Image();
  img.src = url;
  await img.decode();
  if (img.width < 64 || img.width % 64 || ![img.width, img.width / 2].includes(img.height)) {
    throw new Error('Use a 64×64 or 64×32 Minecraft skin, or an integer-scale HD skin.');
  }
  return img;
}

function sliceFaces(atlasFaces, start, length) {
  return atlasFaces.map(([x, y, width, height], index) =>
    index === 2 || index === 3 ? [x, y, width, height] : [x, y + start, width, length]);
}

export function makeAvatar(atlas, slim) {
  const texture = new THREE.Texture(atlas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  const material = new THREE.MeshLambertMaterial({ name: 'MinecamSkin', map: texture, alphaTest: 0.5 });
  const legacy = atlas.height * 2 === atlas.width;
  const rows = legacy ? 32 : 64;
  const armWidth = slim && !legacy ? 3 : 4;
  const root = new THREE.Group();
  const torso = new THREE.Bone();
  torso.position.y = 12;
  root.add(torso);
  const head = new THREE.Bone();
  head.position.y = 12;
  torso.add(head);
  const bones = { torso, head };

  for (const [name, spec] of Object.entries(pieces)) {
    const left = name.startsWith('left');
    const arm = name.endsWith('Arm');
    const mirror = legacy && left;
    const [baseWidth, h, d, x, y, outerX, outerY] = mirror
      ? pieces[name.replace('left', 'right')] : spec;
    const w = arm ? armWidth : baseWidth;
    const base = faces(w, h, d, x, y);
    if (mirror) [base[0], base[1]] = [base[1], base[0]];
    const outer = !legacy || name === 'head' ? faces(w, h, d, outerX, outerY) : null;

    function addSegment(parent, start, length, centerY, jointed = false) {
      const inner = new THREE.Mesh(geometry(w, length, d, 0, sliceFaces(base, start, length), rows, mirror), material);
      const partName = jointed ? name + (start === 0 ? '_upper' : '_lower') : name;
      inner.name = partName;
      inner.position.y = centerY;
      parent.add(inner);
      if (outer) {
        const padding = name === 'head' ? 1 : 0.5;
        const layerGeometry = geometry(w, length, d, padding, sliceFaces(outer, start, length), rows, false);
        if (jointed) layerGeometry.scale(1, length / (length + padding), 1);
        const layer = new THREE.Mesh(layerGeometry, material);
        layer.name = partName + '_outer';
        layer.position.y = centerY;
        parent.add(layer);
      }
    }

    if (name === 'head' || name === 'chest') {
      addSegment(name === 'head' ? head : torso, 0, h, h / 2);
      continue;
    }

    const side = left ? 1 : -1;
    const upper = new THREE.Bone();
    upper.position.set(side * (arm ? 4 + w / 2 - 0.25 : 2), arm ? 11.75 : 12, 0);
    (arm ? torso : root).add(upper);
    const lower = new THREE.Bone();
    lower.position.y = -6;
    upper.add(lower);
    addSegment(upper, 0, 6, -3, true);
    addSegment(lower, 6, 6, -3, true);

    // The two skin sections meet at the same pivot. A recessed skin-colored
    // core stays inside both sections in the rest pose and fills bent seams.
    const core = geometry(w, w, d, 0, sliceFaces(base, 5, 2), rows, mirror);
    core.scale(0.96, 0.96, 0.96);
    const joint = new THREE.Mesh(core, material);
    joint.name = name + '_joint';
    lower.add(joint);
    bones[name + 'Upper'] = upper;
    bones[name + 'Lower'] = lower;
  }

  return {
    root, head, bones,
    dispose() {
      root.traverse(object => object.geometry?.dispose());
      material.dispose();
      texture.dispose();
    },
  };
}
