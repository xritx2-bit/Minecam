import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { WebSocket, WebSocketServer } from 'ws';

const port = Number(process.env.PORT ?? 8420);
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', wasm: 'application/wasm' };
const assets = new Map([
  ['/', 'public/index.html'], ['/overlay', 'public/index.html'], ['/overlay/', 'public/index.html'],
  ...['studio.css', 'studio.js', 'avatar.js', 'tracking.js', 'body.js', 'model-export.js', 'photo-prop.js'].map(name => ['/' + name, 'public/' + name]),
  ['/three.js', 'node_modules/three/build/three.module.js'],
  ['/three.core.js', 'node_modules/three/build/three.core.js'],
  ['/obj-exporter.js', 'node_modules/three/examples/jsm/exporters/OBJExporter.js'],
  ...[
    'loaders/OBJLoader.js', 'loaders/MTLLoader.js', 'loaders/GLTFLoader.js', 'loaders/DRACOLoader.js',
    'loaders/FBXLoader.js', 'loaders/STLLoader.js', 'loaders/PLYLoader.js', 'loaders/3MFLoader.js',
    'loaders/ColladaLoader.js', 'loaders/TGALoader.js',
    'loaders/collada/ColladaParser.js', 'loaders/collada/ColladaComposer.js',
    'utils/BufferGeometryUtils.js', 'utils/SkeletonUtils.js', 'curves/NURBSCurve.js', 'curves/NURBSUtils.js',
    'libs/fflate.module.js', 'libs/meshopt_decoder.module.js',
    'libs/draco/gltf/draco_decoder.js', 'libs/draco/gltf/draco_wasm_wrapper.js', 'libs/draco/gltf/draco_decoder.wasm',
  ].map(path => ['/three-addons/' + path, 'node_modules/three/examples/jsm/' + path]),
  ['/fflate.js', 'node_modules/three/examples/jsm/libs/fflate.module.js'],
  ['/vision.mjs', 'node_modules/@mediapipe/tasks-vision/vision_bundle.mjs'],
]);

const server = createServer(async (req, res) => {
  const pathname = req.url.split('?')[0];
  const asset = assets.get(pathname) ??
    (/^\/wasm\/vision_wasm_(?:internal|nosimd_internal|module_internal)\.(?:js|wasm)$/.test(pathname)
      ? 'node_modules/@mediapipe/tasks-vision' + pathname : null);
  if (!asset || !['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(404).end();
    return;
  }
  const file = new URL(asset, import.meta.url);
  try {
    const info = await stat(file);
    res.writeHead(200, {
      'Content-Type': types[asset.split('.').at(-1)],
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch {
    res.writeHead(404).end();
  }
});

const relay = new WebSocketServer({ noServer: true, maxPayload: 2_000_000 });
const localHosts = new Set(['localhost:' + port, '127.0.0.1:' + port]);
const overlays = new Set();
let appearance;
let orientation;

server.on('upgrade', (req, socket, head) => {
  const { host, origin } = req.headers;
  const source = req.url === '/live/studio';
  const viewer = req.url === '/live/overlay';
  const trustedOrigin = localHosts.has(host) && origin === 'http://' + host;
  if ((!source && !viewer) || (source && !trustedOrigin) || (viewer && origin && !trustedOrigin)) {
    socket.destroy();
    return;
  }
  relay.handleUpgrade(req, socket, head, client => {
    client.on('error', () => client.terminate());
    if (viewer) {
      overlays.add(client);
      client.on('close', () => overlays.delete(client));
      for (const state of [appearance, orientation]) {
        if (state) client.send(state);
      }
      return;
    }
    client.on('message', data => {
      let message;
      try { message = JSON.parse(data.toString()); } catch { return; }
      if (message?.type === 'appearance') appearance = data.toString();
      else if (message?.type === 'orientation') orientation = data.toString();
      else return;

      for (const overlay of overlays) {
        if (overlay.readyState === WebSocket.OPEN && overlay.bufferedAmount < 2_000_000) {
          overlay.send(data.toString());
        }
      }
    });
  });
});

server.listen(port, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + server.address().port;
  console.log(`Minecam: ${url}/\nOBS Browser Source: ${url}/overlay`);
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', url], error => {
      if (error) console.error('Open ' + url + ' in your browser.');
    });
  }
});
