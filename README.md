# Paper Voyage

An open-world Three.js + Vite exploration game where a **Paper Boat** morphs smoothly into a **Rally Buggy** on shore and launches into a **Paper Plane** (`F`) across dynamic oceans, coastal trails, the **Elbaf World Tree**, and rigged CC0 wildlife.

## Features
- **3 Seamless Modes**:
  - **Paper Boat**: Gerstner wave buoyancy, shallow-water caustics, and curling barrel tsunami surfing.
  - **Rally Buggy**: Smooth cross-morph shoreline transition, suspension/airtime jumps, and coastal dirt roads.
  - **Paper Plane (`F`)**: 6-DOF aerodynamics, thermal updrafts, ocean ground-effect wave skimming, and twin wingtip contrails.
- **Living World & Disasters**:
  - **Biomes & Seasons**: Beach, desert, grassland, forest, jungle, tundra, snow, highlands, and marsh with seasonal foliage & snow sparkle.
  - **Natural Events**: Curling barrel tsunamis (terrain-reactive), randomized suction tornadoes, thunderstorms with 3D forked lightning, and night Aurora Borealis + bioluminescence.
  - **Rigged Wildlife**: Quaternius CC0 rigged Stag, Deer, Wolf, Fox, Horse, and reef fish with `AnimationMixer` skeletal animation, plus eagles, dolphins, whales, crabs, and butterflies.
- **WebGL Optimization**: Lightweight **Medium** preset by default (no discrete GPU required), tab-visibility pause (`0%` GPU when hidden), and `G` key to cycle `Low / Medium / High / Ultra`.

## Wildlife Previews

| Stag | Eagle | Dolphin | Whale |
| :---: | :---: | :---: | :---: |
| ![Stag](docs/screenshots/preview_stag.png) | ![Eagle](docs/screenshots/preview_eagle.png) | ![Dolphin](docs/screenshots/preview_dolphin.png) | ![Whale](docs/screenshots/preview_whale.png) |

## Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. Everything runs client-side with zero backend or API key required.

Production build:

```bash
npm run build && npm run preview
```

## Controls

| Key | Action |
| --- | --- |
| `W / S` | Throttle / Brake (or Pitch in Paper Plane) |
| `A / D` | Steer (or Bank in Paper Plane) |
| `F` | Launch / Land **Paper Plane** |
| `Shift` | Boost |
| `Space` | Handbrake / Drift / Airbrake |
| `G` | Cycle Graphics Quality (`Low / Medium / High / Ultra`) |
| `E` | Interact (dock, cargo, vault) |
| `K` | Cycle weather |
| `T` | Advance time by 2 hours |
| `J` | Spawn curling Tsunami |
| `L` | Spawn Tornado |
| `R` | Return to nearest dock |
| `H` / `V` | Help / Mute |

## Deploy to Vercel & Push to GitHub

1. Initialize Git and push to your repository:
   ```bash
   git init
   git add .
   git commit -m "Paper Voyage rework: Paper Plane, Quaternius wildlife, Poly Haven flora, curling tsunami"
   git branch -M main
   git remote add origin <YOUR_GITHUB_REPO_URL>
   git push -u origin main
   ```
2. Deploy to Vercel:
   ```bash
   npx vercel --prod
   ```
   *(Framework preset: **Vite**, Build command: `npm run build`, Output directory: `dist`)*

## Assets & Pipeline
- **Blender 5.3** (`tools/build_blender_assets.py`, `tools/convert_polyhaven.py`)
- **Quaternius CC0** (Stylized Nature, Medieval Village, Animated Animals, Cute Fish)
- **Poly Haven CC0** (`fern_02`, `moss_01`, `flower_gazania`, `flower_ursinia`, `dead_tree_trunk`, `crystalline_iceplant`, `grass_medium_01/02`)
