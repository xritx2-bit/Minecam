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
- **Tracking** starts the webcam after permission. Look straight ahead and click **Calibrate** to set a neutral head pose. With **Full-body tracking** checked, the studio estimates torso, shoulder, elbow, wrist, hip, knee, and ankle positions. Use **Shot → Full body** and step back until your hands and feet are in the camera frame. The preview shows body joints and, when the hand model is available, 21 landmarks per visible hand.
- The rig animates the torso and jointed limbs, including block wrists and feet. Individual fingers are visible as landmarks in the camera preview. The Minecraft-format skin has block hands. Tracking uses a single camera and returns obscured joints toward their rest pose.
- The browser downloads the MediaPipe models when tracking starts and processes camera frames locally. The OBS feed receives avatar orientation and appearance.
- **Shot** sets framing, angle, and background. **Take photo** saves a 1920 × 1080 PNG. Select **Transparent photo** for a cutout. The OBS source always has a transparent background.
- The studio saves its settings and skin in local browser storage. The server relays state in memory and listens on the local loopback interface.

## Third-party components

Three.js and ws use the MIT license. MediaPipe Tasks Vision uses the Apache License 2.0. Their notices are in their installed packages. The MediaPipe face, pose, and hand models are loaded from Google's model endpoint at runtime. Use skins you have permission to use.
