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

export function makeAvatar(atlas, slim) {
  const texture = new THREE.Texture(atlas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  const material = new THREE.MeshLambertMaterial({ map: texture, alphaTest: 0.5 });
  const legacy = atlas.height * 2 === atlas.width;
  const rows = legacy ? 32 : 64;
  const armWidth = slim && !legacy ? 3 : 4;
  const root = new THREE.Group();
  const head = new THREE.Group();
  head.position.y = 24;
  root.add(head);

  for (const [name, spec] of Object.entries(pieces)) {
    const left = name.startsWith('left');
    const arm = name.endsWith('Arm');
    const leg = name.endsWith('Leg');
    const mirror = legacy && left;
    const [baseWidth, h, d, x, y, outerX, outerY] = mirror
      ? pieces[name.replace('left', 'right')] : spec;
    const w = arm ? armWidth : baseWidth;
    const group = new THREE.Group();
    if (name === 'head') {
      group.position.y = 4;
      head.add(group);
    } else {
      const side = left ? 1 : -1;
      group.position.set(arm ? side * (4 + w / 2) : leg ? side * 2 : 0, leg ? 6 : 18, 0);
      root.add(group);
    }
    const base = faces(w, h, d, x, y);
    if (mirror) [base[0], base[1]] = [base[1], base[0]];
    group.add(new THREE.Mesh(geometry(w, h, d, 0, base, rows, mirror), material));
    if (!legacy || name === 'head') {
      group.add(new THREE.Mesh(geometry(w, h, d, name === 'head' ? 1 : 0.5,
        faces(w, h, d, outerX, outerY), rows, false), material));
    }
  }

  return {
    root, head,
    dispose() {
      root.traverse(object => object.geometry?.dispose());
      material.dispose();
      texture.dispose();
    },
  };
}
