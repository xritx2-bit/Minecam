import { Box3, Group, LoadingManager, Mesh, MeshStandardMaterial, NearestFilter, Points, PointsMaterial, Vector3 } from '/three.js';

function geometryProp(geometry, points = false) {
  const vertexColors = geometry.hasAttribute('color');
  if (points) {
    return new Points(geometry, new PointsMaterial({ size: 0.12, vertexColors }));
  }
  if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals();
  return new Mesh(geometry, new MeshStandardMaterial({ vertexColors }));
}

const legacyMaterialName = 'KHR_materials_pbrSpecularGlossiness';

function legacyGltfMaterials(parser) {
  return {
    name: legacyMaterialName,
    beforeRoot() {
      // Older exporters put the diffuse map and its alpha in this extension.
      // Map them to the core glTF material before Three.js loads the textures.
      for (const material of parser.json.materials ?? []) {
        const legacy = material.extensions?.[legacyMaterialName];
        if (!legacy) continue;
        material.pbrMetallicRoughness = {
          baseColorFactor: legacy.diffuseFactor ?? [1, 1, 1, 1],
          baseColorTexture: legacy.diffuseTexture,
          metallicFactor: 0,
          roughnessFactor: 1 - (legacy.glossinessFactor ?? 1),
        };
      }
    },
  };
}

const importers = {
  async obj(file, files, manager) {
    const { OBJLoader } = await import('/three-addons/loaders/OBJLoader.js');
    const materials = files.filter(part => /\.mtl$/i.test(part.name));
    if (materials.length > 1) throw new Error('Select the MTL that belongs to this OBJ.');
    const loader = new OBJLoader(manager);
    if (materials.length) {
      const { MTLLoader } = await import('/three-addons/loaders/MTLLoader.js');
      loader.setMaterials(new MTLLoader(manager).parse(await materials[0].text(), ''));
    }
    return loader.parse(await file.text());
  },
  async gltf(file, files, manager) {
    const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([
      import('/three-addons/loaders/GLTFLoader.js'),
      import('/three-addons/loaders/DRACOLoader.js'),
      import('/three-addons/libs/meshopt_decoder.module.js'),
    ]);
    const draco = new DRACOLoader().setDecoderPath('/three-addons/libs/draco/gltf/');
    try {
      const loader = new GLTFLoader(manager)
        .register(legacyGltfMaterials)
        .setDRACOLoader(draco)
        .setMeshoptDecoder(MeshoptDecoder);
      return (await loader.parseAsync(await file.arrayBuffer(), '')).scene;
    } finally {
      draco.dispose();
    }
  },
  async fbx(file, files, manager) {
    const { FBXLoader } = await import('/three-addons/loaders/FBXLoader.js');
    return new FBXLoader(manager).parse(await file.arrayBuffer(), '');
  },
  async stl(file) {
    const { STLLoader } = await import('/three-addons/loaders/STLLoader.js');
    return geometryProp(new STLLoader().parse(await file.arrayBuffer()));
  },
  async ply(file) {
    const { PLYLoader } = await import('/three-addons/loaders/PLYLoader.js');
    const buffer = await file.arrayBuffer();
    const geometry = new PLYLoader().parse(buffer);
    const header = new TextDecoder().decode(buffer.slice(0, 65536)).split('end_header')[0];
    const points = !geometry.index && !/^element face [1-9]\d*\s*$/m.test(header);
    return geometryProp(geometry, points);
  },
  async dae(file, files, manager) {
    const { ColladaLoader } = await import('/three-addons/loaders/ColladaLoader.js');
    return new ColladaLoader(manager).parse(await file.text(), '').scene;
  },
  async '3mf'(file, files, manager) {
    const { ThreeMFLoader } = await import('/three-addons/loaders/3MFLoader.js');
    return new ThreeMFLoader(manager).parse(await file.arrayBuffer());
  },
};
importers.glb = importers.gltf;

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
  for (const texture of textures) {
    texture.image?.close?.();
    texture.dispose();
  }
}

function extension(file) {
  return file.name.split('.').at(-1).toLowerCase();
}

export async function loadPhotoProp(files) {
  const models = files.filter(file => Object.hasOwn(importers, extension(file)));
  if (models.length !== 1) {
    throw new Error('Select one OBJ, GLB, glTF, FBX, STL, PLY, DAE, or 3MF and its companion files.');
  }

  const model = models[0];
  const manager = new LoadingManager();
  const urls = new Map();
  const missing = new Set();
  let object;
  let finish;
  let loading = false;
  manager.onStart = () => { loading = true; };
  manager.onLoad = () => { loading = false; finish?.(); };
  manager.onError = url => { if (urls.has(url)) missing.add(urls.get(url).name); };
  manager.setURLModifier(url => {
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    const path = url.replace(/\\/g, '/');
    const name = path.split('/').at(-1);
    const decoded = decodeURIComponent(name).toLowerCase();
    const file = files.find(part => part !== model && part.name.toLowerCase() === decoded);
    if (!file) {
      missing.add(name);
      // Keep unresolved file references from reaching the network.
      return 'data:application/octet-stream;base64,';
    }
    const existing = [...urls].find(([, candidate]) => candidate === file);
    if (existing) return existing[0];
    const local = URL.createObjectURL(file);
    urls.set(local, file);
    return local;
  });

  try {
    object = await importers[extension(model)](model, files, manager);
    if (loading) await new Promise(resolve => { finish = resolve; });
    if (!object?.isObject3D) throw new Error('The model has no scene to display.');

    const extraObjects = [];
    object.traverse(part => {
      if (part.isLight || part.isCamera) extraObjects.push(part);
    });
    for (const part of extraObjects) part.removeFromParent();

    const bounds = new Box3().setFromObject(object);
    const size = bounds.getSize(new Vector3());
    const longest = Math.max(size.x, size.y, size.z);
    if (!Number.isFinite(longest) || longest <= 0) throw new Error('The model contains no usable geometry.');

    const prop = new Group();
    const scale = 10 / longest;
    prop.scale.setScalar(scale);
    prop.position.copy(bounds.getCenter(new Vector3())).multiplyScalar(-scale);
    prop.add(object);
    if (extension(model) === 'obj') {
      prop.traverse(part => {
        if (!part.material) return;
        for (const material of [part.material].flat()) {
          if (material.map) material.map.magFilter = NearestFilter;
        }
      });
    }

    const centeredBounds = new Box3().setFromCenterAndSize(new Vector3(), size.multiplyScalar(scale));
    return { object: prop, bounds: centeredBounds, name: model.name, missing: [...missing] };
  } catch (error) {
    if (object?.isObject3D) disposeProp(object);
    if (missing.size) throw new Error('Select the missing companion files: ' + [...missing].join(', ') + '.');
    throw error;
  } finally {
    for (const url of urls.keys()) URL.revokeObjectURL(url);
  }
}
