# Minecam

An independent local VTuber studio for Minecraft-format skin PNGs. It uses Three.js for rendering, MediaPipe for webcam head tracking, and WebSockets for the local OBS overlay. The bundled robot avatar was created for this project.

## Run on your computer

**Windows:** Install [Node.js](https://nodejs.org/) 20 or newer, extract the project folder, and double-click **Start-Studio.cmd**. It installs dependencies on first run and opens the studio in your default browser. Keep its terminal window open while using the app.

**Any operating system:**

Install [Node.js](https://nodejs.org/) 20 or newer and [Git](https://git-scm.com/downloads). With access to this GitHub repository, open PowerShell, Command Prompt, or a terminal and run:

```sh
git clone https://github.com/xritx2-bit/Minecam.git
cd Minecam
npm ci
npm start
```

Open http://localhost:8420/ in Chrome or Edge. Keep the terminal open while you use the app. If your clone command asks you to sign in, use the GitHub account that owns or has access to this repository. For OBS, add a **Browser Source**, paste http://localhost:8420/overlay, and set its size to 1920 × 1080. Keep the studio tab open to send pose and appearance updates to OBS.

- **Avatar** accepts 64 × 64, legacy 64 × 32, and integer-scale HD skin PNGs up to 1024 pixels wide and 1 MB. Choose **Slim** for skins designed for three-pixel arms.
- **Tracking** starts the webcam after permission. Look straight ahead and click **Calibrate** to set a neutral head pose. The preview draws the head, torso, and two bones per arm and leg. The wrist guides the forearm, and the ankle guides the shin.
- With **Full-body tracking** checked, Minecam tries the full pose model first and falls back to the lightweight model if it cannot load. Brief landmark dropouts hold the last reliable pose. Out-of-frame joints ease back toward rest. For bulky clothing, use even front lighting and keep the elbows and wrists visible. Use **Shot → Full body** and step back until your feet are also in frame.
- The browser downloads the MediaPipe models when tracking starts and processes camera frames locally. The OBS feed receives avatar orientation and appearance.
- **Shot** sets framing, angle, and background. **Take photo** saves a 1920 × 1080 PNG. Select **Transparent photo** for a cutout. The OBS source always has a transparent background.
- **Download 3D model** saves a ZIP of the entire avatar, including its current pose and skin, even when the stage is framed as a portrait. Extract all files into the same folder and import `minecam.obj` in Blender or Prisma3D. The MTL references the skin and opacity PNGs by relative filename. If an importer requires manual texture setup, select `minecam-skin.png` as the color texture and `minecam-opacity.png` as the opacity mask. OBJ stores the posed mesh. For animation, rig the imported mesh in your 3D editor.
- **Photo prop** accepts OBJ, GLB, glTF 2.0, FBX, STL, PLY, Collada (DAE), and 3MF. Select one model and any external files it references together, such as OBJ materials and textures or a glTF binary buffer. GLB is convenient for textures and geometry in one file. Export native project files such as Blender’s .blend to GLB first. Choose a hand, adjust the size and rotation, and use **Sideways**, **Along arm**, and **Depth** to fine-tune the grip. New props start clear of the forearm. Click **Take photo** to capture the result. The prop follows that wrist and appears in the PNG. The imported model is displayed as a static shot prop and does not ship with the avatar OBJ or relay to OBS.
- The studio saves its settings and skin in local browser storage. The server relays state in memory and listens on the local loopback interface.

## Third-party components

Three.js and ws use the MIT license. MediaPipe Tasks Vision uses the Apache License 2.0. Their notices are in their installed packages. The MediaPipe face and pose models are loaded from Google's model endpoint at runtime. Use skins you have permission to use.
