import { Box3, LoadingManager, NearestFilter, Vector3 } from '/three.js';
import { OBJLoader } from '/obj-loader.js';
import { MTLLoader } from '/mtl-loader.js';

export function disposeProp(object) {
  const materials = new Set();
  const textures = new Set();
  object.traverse(part => {
    part.geometry?.dispose();
    if (!part.material) return;
    for (const material of [part.material].flat()) materials.add(material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value?.isTexture) textures.add(value);
    }
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
}

export async function loadPhotoProp(files) {
  const models = files.filter(file => /\.obj$/i.test(file.name));
  if (models.length !== 1) throw new Error('Select one OBJ and its optional MTL and texture files.');
  const materials = files.filter(file => /\.mtl$/i.test(file.name));
  if (materials.length > 1) throw new Error('Select the MTL that belongs to this OBJ.');

  const manager = new LoadingManager();
  const urls = new Map();
  const missing = new Set();
  let object;
  let finishTextures;
  const texturesReady = new Promise(resolve => { finishTextures = resolve; });
  manager.onLoad = finishTextures;
  manager.onError = url => { missing.add(urls.get(url)?.name ?? 'texture'); };
  let requests = 0;
  manager.setURLModifier(url => {
    const path = url.replace(/\\/g, '/');
    const name = path.split('/').at(-1);
    const file = files.find(file => file.name.toLowerCase() === name.toLowerCase());
    if (!file) {
      missing.add(name);
      // Keep unresolved texture references from reaching the network.
      return 'data:image/png;base64,';
    }
    const existing = [...urls].find(([, candidate]) => candidate === file);
    if (existing) return existing[0];
    const local = URL.createObjectURL(file);
    urls.set(local, file);
    requests++;
    return local;
  });

  try {
    const loader = new OBJLoader(manager);
    if (materials.length) {
      loader.setMaterials(new MTLLoader(manager).parse(await materials[0].text(), ''));
    }
    object = loader.parse(await models[0].text());
    if (requests > 0) await texturesReady;

    const bounds = new Box3().setFromObject(object);
    const size = bounds.getSize(new Vector3());
    const longest = Math.max(size.x, size.y, size.z);
    if (!Number.isFinite(longest) || longest <= 0) throw new Error('The OBJ contains no usable geometry.');

    const center = bounds.getCenter(new Vector3());
    const scale = 10 / longest;
    object.scale.setScalar(scale);
    object.position.copy(center).multiplyScalar(-scale);
    object.traverse(part => {
      if (!part.material) return;
      for (const material of [part.material].flat()) {
        if (material.map) material.map.magFilter = NearestFilter;
      }
    });

    return { object, name: models[0].name, missing: [...missing] };
  } catch (error) {
    if (object) disposeProp(object);
    throw error;
  } finally {
    for (const url of urls.keys()) URL.revokeObjectURL(url);
  }
}
