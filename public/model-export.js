import { OBJExporter } from '/obj-exporter.js';
import { strToU8, zipSync } from '/fflate.js';

const materials = [
  'newmtl MinecamSkin',
  'Kd 1.0 1.0 1.0',
  'd 1.0',
  'illum 1',
  'map_Kd minecam-skin.png',
  'map_d minecam-opacity.png',
  '',
].join('\n');

function encodePng(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not encode the skin texture.')), 'image/png');
  });
}

export async function exportModel(avatar, atlas) {
  // Capture transforms before any asynchronous texture encoding so a moving
  // avatar exports the pose it held when the button was pressed.
  avatar.root.updateWorldMatrix(true, true);
  const model = 'mtllib minecam.mtl\n' + new OBJExporter().parse(avatar.root);

  const texture = document.createElement('canvas');
  texture.width = atlas.width;
  texture.height = atlas.height;
  const context = texture.getContext('2d');
  context.drawImage(atlas, 0, 0);
  const opacity = context.getImageData(0, 0, texture.width, texture.height);
  const skinPng = encodePng(texture);

  // Match the avatar material's 50% alpha cutout with an explicit MTL mask.
  for (let i = 0; i < opacity.data.length; i += 4) {
    const value = opacity.data[i + 3] >= 128 ? 255 : 0;
    opacity.data[i] = value;
    opacity.data[i + 1] = value;
    opacity.data[i + 2] = value;
    opacity.data[i + 3] = 255;
  }
  const mask = document.createElement('canvas');
  mask.width = texture.width;
  mask.height = texture.height;
  mask.getContext('2d').putImageData(opacity, 0, 0);

  const [skin, alpha] = await Promise.all([skinPng, encodePng(mask)]);
  const files = {
    'minecam.obj': strToU8(model),
    'minecam.mtl': strToU8(materials),
    'minecam-skin.png': new Uint8Array(await skin.arrayBuffer()),
    'minecam-opacity.png': new Uint8Array(await alpha.arrayBuffer()),
  };
  return new Blob([zipSync(files)], { type: 'application/zip' });
}
