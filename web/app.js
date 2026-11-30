/**
 * TikTok LIVE Virtual Pencil Printer
 * Three.js (WebGL) Photorealistic Engine with GSAP Kinematics
 */

(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const q = new URLSearchParams(location.search);

  // URL flags
  if (q.get("controls") === "0" || (!q.has("controls") && (localStorage.getItem("overlay_nocontrols") === "1" || q.get("clean") === "1"))) {
    document.body.classList.add("nocontrols");
  }
  if (q.get("transparent") === "1") document.body.classList.add("transparent");

  // DOM Elements
  const canvasEl = $("canvas3d");
  const sceneEl = $("scene");
  const livePill = $("livePill");
  const pillText = $("pillText");
  const chkSplit = $("chkSplit");
  const giftLegend = $("giftLegend");
  if (giftLegend && q.get("legend") === "0") {
    giftLegend.classList.add("hidden");
  }
  const robloxVideo = $("robloxVideo");
  const robloxPlaceholder = $("robloxPlaceholder");
  const videoInput = $("videoInput");
  const btnPickVideo = $("btnPickVideo");
  const btnBrowseVideo = $("btnBrowseVideo");
  const btnMuteVideo = $("btnMuteVideo");
  const speedSlider = $("speed");

  let speed = speedSlider ? parseFloat(speedSlider.value) || 1 : 1;
  if (speedSlider) {
    speedSlider.oninput = () => {
      speed = Math.max(0.2, parseFloat(speedSlider.value) || 1);
    };
  }

  // =========================================================================
  // 1. THREE.JS SCENE, CAMERA, LIGHTING & RENDERER (STEP 1)
  // =========================================================================
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0705);

  const renderer = new THREE.WebGLRenderer({
    canvas: canvasEl,
    antialias: true,
    alpha: false,
    powerPreference: "default"
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  let sceneDirty = true;
  let lastShadowTime = 0;
  function markSceneDirty(updateShadow = false) {
    sceneDirty = true;
    if (updateShadow) {
      const now = performance.now();
      if (now - lastShadowTime >= 85) {
        renderer.shadowMap.needsUpdate = true;
        lastShadowTime = now;
      }
    }
  }

  // High-Fidelity Photorealistic Studio Lighting Environment
  function createStudioEnvironment(r) {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x1a1d24);

    // 1. Overhead High-Intensity Key Softbox (creates the razor-sharp chrome cylinder highlights)
    const topLight = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    topLight.position.set(2, 14, 2);
    topLight.rotation.x = Math.PI / 2;
    envScene.add(topLight);

    // 2. Front Soft Fill Light
    const frontLight = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 16),
      new THREE.MeshBasicMaterial({ color: 0xe2e8f0 })
    );
    frontLight.position.set(0, 5, 14);
    frontLight.lookAt(0, 0, 0);
    envScene.add(frontLight);

    // 3. Cool Subtle Rim Accent Light from left
    const rimMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 24),
      new THREE.MeshBasicMaterial({ color: 0x93c5fd })
    );
    rimMesh.position.set(-16, 8, -2);
    rimMesh.rotation.y = Math.PI / 3;
    envScene.add(rimMesh);

    // 4. Warm Teak Bounce from below (photorealistic reflection of the wood desk)
    const floorBounce = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.MeshBasicMaterial({ color: 0x9a5824 })
    );
    floorBounce.position.set(0, -8, 0);
    floorBounce.rotation.x = -Math.PI / 2;
    envScene.add(floorBounce);

    const pmrem = new THREE.PMREMGenerator(r);
    pmrem.compileEquirectangularShader();
    const envRt = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();
    return envRt.texture;
  }
  scene.environment = createStudioEnvironment(renderer);

  // Camera tuned closer & tighter to match real TikTok LIVE stream references (close-up framing)
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0, 7.3, 8.8);
  camera.lookAt(0, -0.8, -0.2);

  // Responsive Horizontal Framing: close-up framing (~83% paper width) + mouse-wheel zoom support
  // Steeper, flatter "goal" framing: camera sits further back at a higher angle with a narrower FOV,
  // so the paper looks almost rectangular and the side rails (x = +-3.85) stay inside the frame.
  // Override live with ?elev=58&dist=17&width=9.2  (or Shift+Arrow keys / Shift+PageUp/PageDown while running).
  const CAMP = {
    elev: parseFloat(q.get("elev")) || 51,   // degrees above the desk (matches video camera angle)
    dist: parseFloat(q.get("dist")) || 19.2, // camera distance from look target
    width: parseFloat(q.get("width")) || 8.5 // world units visible across frame (rails flush near edges)
  };
  const LOOK_FULL = new THREE.Vector3(0, -0.45, -0.45);
  const LOOK_SPLIT = new THREE.Vector3(0, -0.32, -0.82);
  let zoomScale = 1.0;

  let isSplit = q.has("split") ? (q.get("split") === "1") : false;

  function resizeRenderer() {
    if (!sceneEl) return;
    const w = sceneEl.clientWidth || 1080;
    const h = sceneEl.clientHeight || 1920;
    camera.aspect = w / h;

    // In Split Mode (top 53% printer, bottom 47% video), tilt camera slightly up so the flat print bed fills the top half
    const look = isSplit ? LOOK_SPLIT : LOOK_FULL;
    const el = CAMP.elev * Math.PI / 180;
    camera.position.set(look.x, look.y + CAMP.dist * Math.sin(el), look.z + CAMP.dist * Math.cos(el));
    camera.lookAt(look);

    // Adapt vertical FOV so horizontal visible span is constant (CAMP.width * zoomScale)
    const tanHalfV = ((CAMP.width * zoomScale) / 2) / (CAMP.dist * camera.aspect);
    camera.fov = 2 * Math.atan(tanHalfV) * (180 / Math.PI);
    camera.updateProjectionMatrix();

    renderer.setSize(w, h, false);
    // Crisp high-DPI clarity for profile portraits & text while keeping shadow/scroll updates throttled
    const dpr = window.devicePixelRatio || 1;
    const maxPr = q.get("hq") === "2" ? 2 : 1.65;
    renderer.setPixelRatio(Math.min(maxPr, Math.max(dpr, 1360 / Math.max(1, h))));
    renderer.shadowMap.needsUpdate = true;
    markSceneDirty(true);
  }
  window.addEventListener("resize", resizeRenderer);
  // Camera tuner: Shift+Up/Down = tilt, Shift+Left/Right = distance, Shift+PageUp/PageDown = width.
  // The matching URL is printed to the console so you can lock the look in.
  window.addEventListener("keydown", (e) => {
    if (!e.shiftKey || /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || "")) return;
    let used = true;
    if (e.key === "ArrowUp") CAMP.elev = Math.min(85, CAMP.elev + 1);
    else if (e.key === "ArrowDown") CAMP.elev = Math.max(25, CAMP.elev - 1);
    else if (e.key === "ArrowRight") CAMP.dist = Math.min(40, CAMP.dist + 0.5);
    else if (e.key === "ArrowLeft") CAMP.dist = Math.max(8, CAMP.dist - 0.5);
    else if (e.key === "PageUp") CAMP.width = Math.min(14, CAMP.width + 0.2);
    else if (e.key === "PageDown") CAMP.width = Math.max(5, CAMP.width - 0.2);
    else used = false;
    if (used) {
      e.preventDefault();
      resizeRenderer();
      console.log(`CAMERA -> ?elev=${CAMP.elev}&dist=${CAMP.dist}&width=${CAMP.width.toFixed(1)}`);
    }
  });
  if (sceneEl) {
    sceneEl.addEventListener("wheel", (e) => {
      e.preventDefault();
      zoomScale = Math.max(0.6, Math.min(1.4, zoomScale + (e.deltaY > 0 ? 0.04 : -0.04)));
      resizeRenderer();
    }, { passive: false });
  }

  // Studio lighting: crisp top-front key light + soft cyan under-beam glow + studio front apron sheen
  const ambientLight = new THREE.AmbientLight(0xfff8ee, 0.40);
  scene.add(ambientLight);

  const dirLight = new THREE.DirectionalLight(0xfff6ea, 0.50);
  dirLight.position.set(2.5, 18, 5.2);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = 1024;
  dirLight.shadow.mapSize.height = 1024;
  dirLight.shadow.camera.near = 1;
  dirLight.shadow.camera.far = 35;
  dirLight.shadow.camera.left = -9.0;
  dirLight.shadow.camera.right = 9.0;
  dirLight.shadow.camera.top = 12;
  dirLight.shadow.camera.bottom = -12;
  dirLight.shadow.bias = -0.0002;
  dirLight.shadow.radius = 1.8;
  scene.add(dirLight);

  const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.22);
  rimLight.position.set(-5.5, 11, -4.5);
  scene.add(rimLight);

  // Signature cyan studio under-beam glow matching reference video
  const beamGlowLight = new THREE.PointLight(0x22d3ee, 1.05, 6.2, 1.65);
  beamGlowLight.position.set(0, 0.28, -5.25);
  scene.add(beamGlowLight);

  // Subtle front studio gleam under the hanging paper roll
  const frontApronSpot = new THREE.PointLight(0xfef3c7, 0.2, 7.5, 2.0);
  frontApronSpot.position.set(0, -1.5, 3.35);
  scene.add(frontApronSpot);

  // Rich Honey-Walnut Wood Table with procedural PBR Color + Normal + Roughness maps
  const woodCanvas = document.createElement("canvas");
  woodCanvas.width = 1024; woodCanvas.height = 1024;
  const wCtx = woodCanvas.getContext("2d");

  const woodNormCanvas = document.createElement("canvas");
  woodNormCanvas.width = 1024; woodNormCanvas.height = 1024;
  const wnCtx = woodNormCanvas.getContext("2d");
  wnCtx.fillStyle = "rgb(128, 128, 255)";
  wnCtx.fillRect(0, 0, 1024, 1024);

  const woodRoughCanvas = document.createElement("canvas");
  woodRoughCanvas.width = 1024; woodRoughCanvas.height = 1024;
  const wrCtx = woodRoughCanvas.getContext("2d");
  wrCtx.fillStyle = "rgb(108, 108, 108)"; // satin walnut (~0.42 base roughness)
  wrCtx.fillRect(0, 0, 1024, 1024);

  const wGrad = wCtx.createLinearGradient(0, 0, 0, 1024);
  wGrad.addColorStop(0, "#b8743c");
  wGrad.addColorStop(0.35, "#c5874d");
  wGrad.addColorStop(0.7, "#9e612e");
  wGrad.addColorStop(1, "#703f19");
  wCtx.fillStyle = wGrad;
  wCtx.fillRect(0, 0, 1024, 1024);

  // Crisp horizontal plank seams with 3D normal bevels & matte groove roughness
  for (let y = 80; y < 1024; y += 135) {
    wCtx.fillStyle = "rgba(15, 6, 2, 0.65)";
    wCtx.fillRect(0, y, 1024, 4);
    wCtx.fillStyle = "rgba(255, 235, 195, 0.28)";
    wCtx.fillRect(0, y - 2, 1024, 2);

    // Normal map groove bevel (tilts light down on top edge, up on bottom edge)
    wnCtx.fillStyle = "rgb(128, 62, 240)";
    wnCtx.fillRect(0, y - 2, 1024, 2);
    wnCtx.fillStyle = "rgb(128, 194, 240)";
    wnCtx.fillRect(0, y + 2, 1024, 2);

    // Matte groove in roughness map
    wrCtx.fillStyle = "rgb(228, 228, 228)";
    wrCtx.fillRect(0, y - 1, 1024, 5);
  }
  for (let i = 0; i < 950; i++) {
    const gx = Math.random() * 1024;
    const gy = Math.random() * 1024;
    const gw = 40 + Math.random() * 180;
    const gh = Math.random() > 0.8 ? 2.5 : 1.2;
    const light = Math.random() > 0.45;
    wCtx.fillStyle = light ? "rgba(255, 235, 195, 0.055)" : "rgba(35, 12, 3, 0.085)";
    wCtx.fillRect(gx, gy, gw, gh);
    wnCtx.fillStyle = light ? "rgb(128, 138, 255)" : "rgb(128, 118, 255)";
    wnCtx.fillRect(gx, gy, gw, gh);
    wrCtx.fillStyle = light ? "rgb(96, 96, 96)" : "rgb(126, 126, 126)";
    wrCtx.fillRect(gx, gy, gw, gh);
  }
  // Studio side vignette falloff (bright center spotlight, moody dark desk sides like the video)
  const vigGrad = wCtx.createRadialGradient(512, 420, 180, 512, 480, 620);
  vigGrad.addColorStop(0, "rgba(0,0,0,0)");
  vigGrad.addColorStop(1, "rgba(8, 5, 3, 0.46)");
  wCtx.fillStyle = vigGrad;
  wCtx.fillRect(0, 0, 1024, 1024);

  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const woodTexture = new THREE.CanvasTexture(woodCanvas);
  woodTexture.needsUpdate = true;
  woodTexture.generateMipmaps = true;
  woodTexture.minFilter = THREE.LinearMipmapLinearFilter;
  woodTexture.anisotropy = maxAniso;
  woodTexture.encoding = THREE.sRGBEncoding;

  const woodNormTexture = new THREE.CanvasTexture(woodNormCanvas);
  woodNormTexture.needsUpdate = true;
  woodNormTexture.anisotropy = maxAniso;

  const woodRoughTexture = new THREE.CanvasTexture(woodRoughCanvas);
  woodRoughTexture.needsUpdate = true;
  woodRoughTexture.anisotropy = maxAniso;

  const tableMat = new THREE.MeshStandardMaterial({
    map: woodTexture,
    normalMap: woodNormTexture,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: woodRoughTexture,
    roughness: 0.92,
    metalness: 0.04
  });

  // Table top ends neatly at z = 2.68 right before the paper roll begins (zero intersection)
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(14.5, 1.2, 8.48), tableMat);
  tableTop.position.set(0, -0.6, -1.56);
  tableTop.receiveShadow = true;
  scene.add(tableTop);

  // Dark brushed-slate underside behind the hanging paper roll (catches subtle front light gleam)
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0x060709,
    roughness: 0.7,
    metalness: 0.2
  });
  const tableApron = new THREE.Mesh(new THREE.BoxGeometry(14.5, 11.5, 0.5), apronMat);
  tableApron.position.set(0, -6.85, 2.43);
  tableApron.receiveShadow = true;
  scene.add(tableApron);

  // Curved Paper Geometry (Custom Plane with Roll over Front Edge - Proportioned matching "v")
  const paperW = 5.9;
  const paperFlatL = 8.5;
  const rollR = 0.65;
  const rollArc = (Math.PI / 2) * rollR;
  const paperHangL = 4.2;
  const totalL = paperFlatL + rollArc + paperHangL;

  // Smooth curvature along roll arc (segL = 48 cuts vertex count in half)
  const segW = 2, segL = 48;
  const paperGeom = new THREE.PlaneGeometry(paperW, totalL, segW, segL);
  const pos = paperGeom.attributes.position;
  const v = new THREE.Vector3();
  const startZ = -5.8;
  const edgeZ = startZ + paperFlatL;

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const s = (totalL / 2) - v.y;
    const x = v.x;
    let y = 0.02, z = 0;
    if (s <= paperFlatL) {
      y = 0.02; z = startZ + s;
    } else if (s <= paperFlatL + rollArc) {
      const arcS = s - paperFlatL;
      const angle = arcS / rollR;
      y = 0.02 - rollR * (1 - Math.cos(angle));
      z = edgeZ + rollR * Math.sin(angle);
    } else {
      const hangS = s - (paperFlatL + rollArc);
      y = 0.02 - rollR - hangS * 0.98;
      z = edgeZ + rollR - hangS * 0.05;
    }
    pos.setXYZ(i, x, y, z);
  }
  paperGeom.computeVertexNormals();

  // =========================================================================
  // 2. THE DYNAMIC PRINT BUFFER & THROTTLED CANVASTEXTURE (STEP 2)
  // =========================================================================
  const BUFFER_W = 1024, BUFFER_H = 2048;
  // Small safety gap below the top beam: cards start this many px lower so the pen carriage never
  // slides into / under the back frame while drawing the top edge or the VIP crown.
  const TOP_GAP = 120;
  // ?hq=1 doubles the paper texture resolution (2048x4096) for much sharper avatars & names.
  // All drawing code keeps using the 1024x2048 logical coordinates; the context is simply scaled.
  const HQ_Q = q.get("hq");
  const BUF_SCALE = (HQ_Q === "0" || renderer.capabilities.maxTextureSize < 4096) ? 1 : (HQ_Q === "2" ? 2 : 1.5);
  const printCanvas = document.createElement("canvas");
  printCanvas.width = Math.round(BUFFER_W * BUF_SCALE); printCanvas.height = Math.round(BUFFER_H * BUF_SCALE);
  const pCtx = printCanvas.getContext("2d");
  pCtx.setTransform(BUF_SCALE, 0, 0, BUF_SCALE, 0, 0);

  const swapCanvas = document.createElement("canvas");
  swapCanvas.width = Math.round(BUFFER_W * BUF_SCALE); swapCanvas.height = Math.round(BUFFER_H * BUF_SCALE);
  const sCtx = swapCanvas.getContext("2d");

  // Dirty flag & throttled upload scheduler to eliminate GPU bus saturation
  let paperDirty = false;
  let lastTexUpload = 0;
  function markPaperDirty(immediate = false) {
    paperDirty = true;
    sceneDirty = true;
    if (immediate) {
      paperTexture.needsUpdate = true;
      paperDirty = false;
      lastTexUpload = performance.now();
    }
  }

  // Pre-baked Parchment Grain Pattern (generates once on load, 0ms CPU time during printing)
  const grainCanvas = document.createElement("canvas");
  grainCanvas.width = 128; grainCanvas.height = 128;
  const gCtx = grainCanvas.getContext("2d");
  gCtx.fillStyle = "#ebdcb8";
  gCtx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 280; i++) {
    gCtx.fillStyle = Math.random() > 0.5 ? "rgba(255,255,255,0.22)" : "rgba(110,75,35,0.04)";
    gCtx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  const paperGrainPattern = pCtx.createPattern(grainCanvas, "repeat");

  // Warm vintage Manila/ivory parchment (#ebdcb8) matching reference "v" pixel-for-pixel
  function fillPaperBase(ctx, y = 0, h = BUFFER_H) {
    ctx.fillStyle = paperGrainPattern;
    ctx.fillRect(0, y, BUFFER_W, h);
    markPaperDirty();
  }
  fillPaperBase(pCtx, 0, BUFFER_H);

  const paperTexture = new THREE.CanvasTexture(printCanvas);
  paperTexture.needsUpdate = true;
  // Mipmaps + max anisotropic filtering keep names & photos crisp on the tilted paper
  paperTexture.generateMipmaps = true;
  paperTexture.anisotropy = maxAniso;
  paperTexture.minFilter = THREE.LinearMipmapLinearFilter;
  paperTexture.magFilter = THREE.LinearFilter;
  pCtx.imageSmoothingEnabled = true;
  pCtx.imageSmoothingQuality = "high";
  pCtx.lineCap = "round";
  pCtx.lineJoin = "round";
  // Canvas pixels are sRGB: flag them so ink/photos are not double-gamma-brightened
  paperTexture.encoding = THREE.sRGBEncoding;

  const paperBumpTex = new THREE.CanvasTexture(grainCanvas);
  paperBumpTex.wrapS = THREE.RepeatWrapping;
  paperBumpTex.wrapT = THREE.RepeatWrapping;
  paperBumpTex.repeat.set(8, 16);
  paperBumpTex.needsUpdate = true;

  const paperMat = new THREE.MeshStandardMaterial({
    map: paperTexture,
    bumpMap: paperBumpTex,
    bumpScale: 0.008,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.34, // keep the white studio softboxes from bleaching the paper
    side: THREE.DoubleSide
  });
  const paperMesh = new THREE.Mesh(paperGeom, paperMat);
  paperMesh.receiveShadow = true;
  paperMesh.castShadow = false;
  scene.add(paperMesh);

  // Rectangles of everything printed so far (buffer coords) - used by the free-form card placer
  const placedRects = [];

  // Scroll Buffer Downwards
  function scrollBuffer(pixels, silent = false) {
    if (!pixels) return;
    const S = BUF_SCALE;
    sCtx.clearRect(0, 0, printCanvas.width, printCanvas.height);
    sCtx.drawImage(printCanvas, 0, 0);

    pCtx.save();
    pCtx.setTransform(1, 0, 0, 1, 0, 0);
    pCtx.clearRect(0, 0, printCanvas.width, printCanvas.height);
    pCtx.drawImage(swapCanvas, 0, Math.round(pixels * S));
    pCtx.restore();

    fillPaperBase(pCtx, 0, pixels + 5);
    markPaperDirty(true);
    if (!silent) playPaperFeedSound();

    for (const r of placedRects) r.y += pixels;
    for (let i = placedRects.length - 1; i >= 0; i--) if (placedRects[i].y > BUFFER_H) placedRects.splice(i, 1);
  }

  // Smoothly roll the completed sheet over the front lip (single upfront snapshot = zero frame stalls)
  function animateScrollBuffer(totalPixels) {
    const target = Math.max(0, Math.round(totalPixels));
    if (target <= 0) return Promise.resolve();
    const S = BUF_SCALE;
    sCtx.clearRect(0, 0, swapCanvas.width, swapCanvas.height);
    sCtx.drawImage(printCanvas, 0, 0);
    playPaperFeedSound();

    const applySlide = (px, immediate) => {
      pCtx.save();
      pCtx.setTransform(1, 0, 0, 1, 0, 0);
      pCtx.clearRect(0, 0, printCanvas.width, printCanvas.height);
      pCtx.drawImage(swapCanvas, 0, Math.round(px * S));
      pCtx.restore();
      fillPaperBase(pCtx, 0, Math.ceil(px) + 5);
      markPaperDirty(immediate);
    };

    return new Promise((resolve) => {
      const state = { moved: 0 };
      let lastPx = 0;
      const dur = Math.max(0.22, Math.min(0.48, (target / 1050) / Math.max(0.85, Math.min(2.2, speed))));
      gsap.to(state, {
        moved: target,
        duration: dur,
        ease: "power2.out",
        onUpdate: () => {
          const cur = Math.round(state.moved);
          if (cur !== lastPx) {
            lastPx = cur;
            applySlide(cur, false);
          }
        },
        onComplete: () => {
          applySlide(target, true);
          for (const r of placedRects) r.y += target;
          for (let i = placedRects.length - 1; i >= 0; i--) if (placedRects[i].y > BUFFER_H) placedRects.splice(i, 1);
          resolve();
        }
      });
    });
  }

  // =========================================================================
  // 3. THE 3D PRINTER ARM & KINEMATICS (STEP 3)
  // =========================================================================
  // Photorealistic Precision CNC Chrome Steel & Anodized Aluminum with Studio Specular Response
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0x8a949e,
    metalness: 0.94,
    roughness: 0.12,
    envMapIntensity: 1.35
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x22262d,
    metalness: 0.75,
    roughness: 0.38,
    envMapIntensity: 0.85
  });
  const silverAlumMat = new THREE.MeshStandardMaterial({
    color: 0x8f98a2,
    metalness: 0.85,
    roughness: 0.34,
    envMapIntensity: 0.95
  });

  // Top Physical CNC Extrusion Beam (matching reference "v")
  const beamCanvas = document.createElement("canvas");
  beamCanvas.width = 2048; beamCanvas.height = 128;
  const bCtx = beamCanvas.getContext("2d");
  bCtx.fillStyle = "#16191f";
  bCtx.fillRect(0, 0, 2048, 128);
  for (let i = 0; i < 600; i++) {
    bCtx.fillStyle = Math.random() > 0.5 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.18)";
    bCtx.fillRect(Math.random() * 2048, 0, Math.random() * 80 + 20, 128);
  }

  // Crisp metallic silver stencil heading (positioned clearly on left, nothing in center behind carriage!)
  bCtx.textAlign = "left";
  bCtx.font = "900 42px 'Arial Black', Impact, sans-serif";
  bCtx.fillStyle = "#e2e8f0";
  bCtx.shadowColor = "rgba(0,0,0,0.85)";
  bCtx.shadowBlur = 4;
  bCtx.shadowOffsetY = 2;
  bCtx.fillText("VIP PROFILE", 420, 80);

  // Red LIVE pill badge embossed on right
  bCtx.shadowColor = "transparent";
  bCtx.fillStyle = "#e11d48";
  bCtx.beginPath();
  bCtx.roundRect(1420, 44, 150, 48, 24);
  bCtx.fill();
  bCtx.fillStyle = "#ffffff";
  bCtx.font = "900 26px sans-serif";
  bCtx.fillText("● LIVE", 1450, 78);

  // Subtle camera guide on the right
  // (removed the "camera - scroll zoom" debug label so it never shows on stream)

  const beamTex = new THREE.CanvasTexture(beamCanvas);
  beamTex.generateMipmaps = true;
  beamTex.minFilter = THREE.LinearMipmapLinearFilter;
  beamTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  beamTex.encoding = THREE.sRGBEncoding;
  const beamFaceMat = new THREE.MeshStandardMaterial({ map: beamTex, roughness: 0.45, metalness: 0.75 });
  // Box material array: [+X, -X, +Y, -Y, +Z (front face with text), -Z]
  // Deep black matte housing (no bright sky reflection on the top face)
  const housingMat = new THREE.MeshStandardMaterial({
    color: 0x090a0c,
    roughness: 0.55,
    metalness: 0.5,
    envMapIntensity: 0.22
  });
  const topBeamMaterials = [
    housingMat,
    housingMat,
    housingMat,
    housingMat,
    beamFaceMat,
    housingMat
  ];
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.75, 1.2), topBeamMaterials);
  topBeam.position.set(0, 0.45, -5.8);
  topBeam.castShadow = true;
  topBeam.receiveShadow = true;
  scene.add(topBeam);

  // Machined aluminum trim rail + subtle recessed cyan studio diffuser strip along bottom lip of top beam
  const beamTrimBar = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.09, 0.08), silverAlumMat);
  beamTrimBar.position.set(0, 0.14, -5.18);
  beamTrimBar.castShadow = false;
  scene.add(beamTrimBar);

  const beamLedStrip = new THREE.Mesh(
    new THREE.BoxGeometry(7.9, 0.035, 0.04),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  beamLedStrip.position.set(0, 0.075, -5.21);
  scene.add(beamLedStrip);

  // Side Rails - gleaming precision steel rods + rear leadscrew rail matching studio plotter
  const railRadius = 0.092, railLength = 9.4;
  const railGeom = new THREE.CylinderGeometry(railRadius, railRadius, railLength, 18);

  const railLeft = new THREE.Mesh(railGeom, chromeMat);
  railLeft.rotation.x = Math.PI / 2;
  railLeft.position.set(-3.85, 0.42, -1.35);
  railLeft.castShadow = true;
  scene.add(railLeft);

  const railRight = new THREE.Mesh(railGeom, chromeMat);
  railRight.rotation.x = Math.PI / 2;
  railRight.position.set(3.85, 0.42, -1.35);
  railRight.castShadow = true;
  scene.add(railRight);

  // Soft contact shadows on the wood beneath both side rails (grounds the machine on the desk)
  const shCanvas = document.createElement("canvas");
  shCanvas.width = 64; shCanvas.height = 8;
  const shCtx = shCanvas.getContext("2d");
  const shGrad = shCtx.createLinearGradient(0, 0, 64, 0);
  shGrad.addColorStop(0, "rgba(0,0,0,0)");
  shGrad.addColorStop(0.5, "rgba(0,0,0,0.6)");
  shGrad.addColorStop(1, "rgba(0,0,0,0)");
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 64, 8);
  const shTex = new THREE.CanvasTexture(shCanvas);
  const shMat = new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false });
  [-3.85, 3.85].forEach((sx) => {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 9.0), shMat);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(sx + (sx < 0 ? -0.05 : 0.05), 0.012, -1.35);
    scene.add(strip);
  });

  // Rear stabilizer guide rod tucked visibly below beam trim
  const rearRod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 7.7, 14), silverAlumMat);
  rearRod.rotation.z = Math.PI / 2;
  rearRod.position.set(0, 0.24, -5.32);
  scene.add(rearRod);

  // Multi-part CNC pillow blocks with silver bearing collars & hex bolts
  function createPillowBlock(x, z, mat = darkMetalMat) {
    const grp = new THREE.Group();
    grp.position.set(x, 0.34, z);

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.40, 0.62), mat);
    base.castShadow = true;
    base.receiveShadow = true;
    grp.add(base);

    const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 0.56), silverAlumMat);
    topCap.position.set(0, 0.21, 0);
    grp.add(topCap);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.70, 16), chromeMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.08, 0);
    grp.add(collar);

    const boltGeom = new THREE.CylinderGeometry(0.036, 0.036, 0.06, 6);
    const b1 = new THREE.Mesh(boltGeom, chromeMat);
    b1.position.set(0, 0.26, -0.17);
    const b2 = new THREE.Mesh(boltGeom, chromeMat);
    b2.position.set(0, 0.26, 0.17);
    grp.add(b1, b2);

    scene.add(grp);
  }
  createPillowBlock(-3.85, -5.8, darkMetalMat); // Top left clamp on beam
  createPillowBlock(3.85, -5.8, darkMetalMat);  // Top right clamp on beam
  createPillowBlock(-3.85, 2.5, darkMetalMat);  // Lower left desk clamp near front edge
  createPillowBlock(3.85, 2.5, darkMetalMat);   // Lower right desk clamp near front edge

  // Moving Gantry Assembly with CNC linear bearing T-joints
  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(0, 0, -4.5);
  scene.add(gantryGroup);

  function addLinearSlider(sx) {
    const sg = new THREE.Group();
    sg.position.set(sx, 0.42, 0);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.42, 0.64), silverAlumMat);
    body.castShadow = true;
    sg.add(body);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.78, 16), chromeMat);
    sleeve.rotation.x = Math.PI / 2;
    sg.add(sleeve);
    const innerCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.22, 16), darkMetalMat);
    innerCollar.rotation.z = Math.PI / 2;
    innerCollar.position.set(sx < 0 ? 0.26 : -0.26, 0, 0);
    sg.add(innerCollar);
    gantryGroup.add(sg);
  }
  addLinearSlider(-3.85);
  addLinearSlider(3.85);

  const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 8.1, 18), chromeMat);
  crossbar.rotation.z = Math.PI / 2;
  crossbar.position.set(0, 0.42, 0);
  crossbar.castShadow = true;
  gantryGroup.add(crossbar);

  // Moving Carriage Assembly: Sculpted brushed-silver cowl + dark optical base + chrome bar bushings
  const carriageGroup = new THREE.Group();
  carriageGroup.position.set(0, 0.42, 0);
  gantryGroup.add(carriageGroup);

  // Lower obsidian sensor/mount chassis
  const carriageBase = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.16, 0.68), darkMetalMat);
  carriageBase.position.set(0, -0.04, 0);
  carriageBase.castShadow = true;
  carriageGroup.add(carriageBase);

  // Brushed silver upper cowl (chamfered tiered silhouette matching bokenroo printhead)
  const carriageBody = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.28, 0.66), silverAlumMat);
  carriageBody.position.set(0, 0.16, 0);
  carriageBody.castShadow = true;
  carriageGroup.add(carriageBody);

  const carriagePlate = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.09, 0.54), chromeMat);
  carriagePlate.position.set(0, 0.33, 0);
  carriageGroup.add(carriagePlate);

  // Flanking chrome crossbar bushings around printhead
  const bushGeom = new THREE.CylinderGeometry(0.135, 0.135, 0.14, 16);
  const bushL = new THREE.Mesh(bushGeom, chromeMat);
  bushL.rotation.z = Math.PI / 2;
  bushL.position.set(-0.48, 0, 0);
  const bushR = new THREE.Mesh(bushGeom, chromeMat);
  bushR.rotation.z = Math.PI / 2;
  bushR.position.set(0.48, 0, 0);
  carriageGroup.add(bushL, bushR);

  const ledMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.035, 0.04), ledMat);
  led.position.set(0, 0.24, 0.335);
  carriageGroup.add(led);

  // Soft spot/point light under carriage illuminating paper
  const penGlowLight = new THREE.PointLight(0x38bdf8, 0.78, 3.0, 2);
  penGlowLight.position.set(0, -0.25, 0.22);
  carriageGroup.add(penGlowLight);

  const penHolder = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.28, 12), darkMetalMat);
  penHolder.position.set(0, -0.18, 0.22);
  penHolder.castShadow = false;
  carriageGroup.add(penHolder);

  const penTip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 12), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 }));
  penTip.rotation.x = Math.PI;
  penTip.position.set(0, -0.35, 0.22);
  penTip.castShadow = false;
  carriageGroup.add(penTip);

  // VIP Physical Stamp Mechanism (retracted out of view by default)
  const stampGroup = new THREE.Group();
  stampGroup.position.set(2.2, 25.0, -1.8);
  stampGroup.visible = false;
  scene.add(stampGroup);

  const stampRod = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.0, 16), chromeMat);
  stampRod.position.set(0, 2.0, 0);
  stampRod.castShadow = false;
  stampGroup.add(stampRod);

  const stampHead = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.6, 0.9), darkMetalMat);
  stampHead.position.set(0, 0, 0);
  stampHead.castShadow = true;
  stampGroup.add(stampHead);

  const stampFace = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.75), new THREE.MeshBasicMaterial({ color: 0x991b1b }));
  stampFace.position.set(0, -0.32, 0);
  stampGroup.add(stampFace);

  // Kinematic Coordinate Mapping
  function canvasXto3D(cx) {
    return ((cx / BUFFER_W) - 0.5) * paperW;
  }
  function canvasYto3D(cy) {
    // Mathematically exact mapping from buffer Y to 3D world Z matching paper UV coordinates & pen offset (+0.25)
    return -6.05 + (cy / BUFFER_H) * totalL;
  }

  // =========================================================================
  // 3B. PENCIL ASMR & PRINTER SOUND ENGINE (Web Audio API, 0 KB assets)
  // =========================================================================
  const chkPencilSfx = $("chkPencilSfx");
  if (chkPencilSfx && q.get("sfx") === "0") chkPencilSfx.checked = false;

  let audioCtx = null;
  let pencilGain = null;
  let paperResonanceFilter = null;
  let graphiteFilter = null;
  let noiseBuffer = null;
  let pencilFadeTimer = null;
  let prevPenX = null, prevPenY = null, prevPenT = 0;

  function isSfxEnabled() {
    return chkPencilSfx ? chkPencilSfx.checked : (q.get("sfx") !== "0");
  }

  function ensureAudioCtx() {
    if (!isSfxEnabled()) return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) {
      audioCtx = new Ctx();
      // Build 2-second textured noise buffer simulating paper grain + graphite friction
      const sr = audioCtx.sampleRate;
      const len = sr * 2;
      noiseBuffer = audioCtx.createBuffer(1, len, sr);
      const data = noiseBuffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        // Pink-ish noise shaping + subtle irregular fiber micro-bumps (~32 Hz & ~85 Hz)
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        const grain = 0.72 + 0.28 * Math.sin(i * 0.0048) * Math.cos(i * 0.0117);
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.28) * 1.45 * grain));
      }

      // Looping noise source -> Dual shaped bandpass filters (Paper Body + Crisp Graphite Tip) -> Master Gain
      const src = audioCtx.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;

      paperResonanceFilter = audioCtx.createBiquadFilter();
      paperResonanceFilter.type = "bandpass";
      paperResonanceFilter.frequency.value = 950;
      paperResonanceFilter.Q.value = 1.05;

      graphiteFilter = audioCtx.createBiquadFilter();
      graphiteFilter.type = "bandpass";
      graphiteFilter.frequency.value = 2850;
      graphiteFilter.Q.value = 1.65;

      const bodyGain = audioCtx.createGain();
      bodyGain.gain.value = 0.55;
      const tipGain = audioCtx.createGain();
      tipGain.gain.value = 0.45;

      pencilGain = audioCtx.createGain();
      pencilGain.gain.value = 0;

      src.connect(paperResonanceFilter);
      src.connect(graphiteFilter);
      paperResonanceFilter.connect(bodyGain);
      graphiteFilter.connect(tipGain);
      bodyGain.connect(pencilGain);
      tipGain.connect(pencilGain);
      pencilGain.connect(audioCtx.destination);
      src.start();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => { });
    }
    return audioCtx;
  }

  function triggerPencilStroke(cx, cy) {
    if (!isSfxEnabled()) return;
    const ctx = ensureAudioCtx();
    if (!ctx || ctx.state !== "running" || !pencilGain) return;

    const now = performance.now();
    if (prevPenX === null || now - prevPenT > 180) {
      prevPenX = cx; prevPenY = cy; prevPenT = now;
      return;
    }
    const dist = Math.hypot(cx - prevPenX, cy - prevPenY);
    const dt = Math.max(8, now - prevPenT);
    prevPenX = cx; prevPenY = cy; prevPenT = now;

    if (dist < 0.6) return;

    // Speed-responsive texture: fast border lines sound crisper, gentle curves sound softer
    const pxPerMs = Math.min(3.5, dist / dt);
    const targetVol = Math.min(0.18, 0.045 + pxPerMs * 0.048);
    const t = ctx.currentTime;

    graphiteFilter.frequency.setTargetAtTime(2500 + pxPerMs * 420, t, 0.02);
    paperResonanceFilter.frequency.setTargetAtTime(860 + pxPerMs * 110, t, 0.02);
    pencilGain.gain.setTargetAtTime(targetVol, t, 0.015);

    clearTimeout(pencilFadeTimer);
    pencilFadeTimer = setTimeout(() => {
      if (audioCtx && pencilGain) {
        pencilGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.022);
      }
      prevPenX = null;
    }, 75);
  }

  function playPaperFeedSound() {
    if (!isSfxEnabled()) return;
    const ctx = ensureAudioCtx();
    if (!ctx || ctx.state !== "running" || !noiseBuffer) return;

    const t = ctx.currentTime;
    // Soft paper rustle
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(520, t);
    filter.Q.value = 0.85;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.055, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

    src.connect(filter);
    filter.connect(g);
    g.connect(audioCtx.destination);
    src.start(t, Math.random() * 0.8, 0.26);

    // Subtle soft roller stepper hum
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.linearRampToValueAtTime(175, t + 0.16);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.001, t);
    og.gain.linearRampToValueAtTime(0.014, t + 0.03);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
    osc.connect(og);
    og.connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  function playStampThud() {
    if (!isSfxEnabled()) return;
    const ctx = ensureAudioCtx();
    if (!ctx || ctx.state !== "running") return;

    const t = ctx.currentTime;
    // Crisp low rubber stamp thud
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(125, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.14);

    // Tiny paper contact tap
    if (noiseBuffer) {
      const n = ctx.createBufferSource();
      n.buffer = noiseBuffer;
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 780;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.09, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      n.connect(f);
      f.connect(ng);
      ng.connect(audioCtx.destination);
      n.start(t, 0.1, 0.06);
    }
  }

  if (chkPencilSfx) {
    chkPencilSfx.onchange = () => {
      if (!chkPencilSfx.checked && audioCtx && pencilGain) {
        pencilGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.02);
      } else if (chkPencilSfx.checked) {
        ensureAudioCtx();
      }
    };
  }
  window.addEventListener("pointerdown", ensureAudioCtx, { passive: true });
  window.addEventListener("keydown", ensureAudioCtx, { passive: true });

  function setPenPosition(cx, cy) {
    carriageGroup.position.x = canvasXto3D(cx);
    gantryGroup.position.z = canvasYto3D(cy);
    markSceneDirty(true);
    triggerPencilStroke(cx, cy);
  }

  // =========================================================================
  // 4. REALISTIC AVATARS & ROBUST IMAGE LOADING
  // =========================================================================
  const REAL_AVATARS = [
    { name: "Sophia Vamp", handle: "sophia_vamp", src: "avatars/ref_sophia_vip.png" },
    { name: "Naya", handle: "naya", src: "avatars/ref_naya.png" },
    { name: "Simba Fx", handle: "simba_fx", src: "avatars/simba_fx.jpg" },
    { name: "Tesla", handle: "tesla", src: "avatars/ref_tesla.png" },
    { name: "Ayse", handle: "ayse", src: "avatars/ref_ayse.png" },
    { name: "Dzul Realty", handle: "dzul_realty", src: "avatars/dzul_realty.jpg" },
    { name: "Dek_$LM@", handle: "dek_slm", src: "avatars/dek_slm.jpg" },
    { name: "tiara abrhy", handle: "tiara_abrhy", src: "avatars/tiara_abrhy.jpg" },
    { name: "deltafatiaa", handle: "deltafatiaa", src: "avatars/deltafatiaa.jpg" },
    { name: "Nail Burak", handle: "nail_burak", src: "avatars/ref_nail.png" },
    { name: "Cat Lover", handle: "coolcat", src: "avatars/ref_cat.png" },
    { name: "Ronaldo", handle: "cristiano_ronaldo", src: "avatars/top1_man.jpg" },
    { name: "Bunyamin", handle: "bunyamin", src: "avatars/ref_bunyamin.png" },
    { name: "P R", handle: "pr_autumn", src: "avatars/ref_pr.png" },
    { name: "EFOLI", handle: "efoli_t", src: "avatars/ref_efoli.png" }
  ];
  let avatarCursor = 0;
  function getNextAvatar() {
    const a = REAL_AVATARS[avatarCursor % REAL_AVATARS.length];
    avatarCursor++;
    return a;
  }

  function createFallbackAvatar(name) {
    const cv = document.createElement("canvas");
    cv.width = 256; cv.height = 256;
    const cx = cv.getContext("2d");
    const raw = String(name || "User").trim();
    // Extract first true letter or digit (Unicode-aware) so emojis/symbols never render as '?' or blank
    const match = raw.match(/[\p{L}\p{N}]/u);
    const ch = (match ? match[0] : (Array.from(raw)[0] || "U")).toUpperCase();
    const colors = ["#2563eb", "#dc2626", "#059669", "#7c3aed", "#d97706", "#db2777"];
    const col = colors[Math.abs(ch.codePointAt(0) || 65) % colors.length];
    const g = cx.createLinearGradient(0, 0, 256, 256);
    g.addColorStop(0, col);
    g.addColorStop(1, "#1e293b");
    cx.fillStyle = g;
    cx.fillRect(0, 0, 256, 256);
    cx.fillStyle = "#ffffff";
    cx.font = "bold 110px sans-serif";
    cx.textAlign = "center";
    cx.textBaseline = "middle";
    cx.fillText(ch, 128, 134);
    return cv;
  }

  const imgCache = new Map();
  function loadImg(src, nameFallback = "User") {
    if (!src) return Promise.resolve(createFallbackAvatar(nameFallback));

    // Data-URI avatars (pre-transcoded JPEG from server.py) decode in <1ms with zero network round-trip
    if (src.startsWith("data:image/")) {
      if (imgCache.has(src)) return Promise.resolve(imgCache.get(src));
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          if (img.naturalWidth > 2 && img.naturalHeight > 2) {
            if (imgCache.size > 400) imgCache.delete(imgCache.keys().next().value);
            imgCache.set(src, img);
            resolve(img);
          } else {
            resolve(createFallbackAvatar(nameFallback));
          }
        };
        img.onerror = () => resolve(createFallbackAvatar(nameFallback));
        img.src = src;
      });
    }

    // If it's a remote URL (http/https) not already proxied, route through local /img?u= proxy to prevent CORS/tainted canvas
    if ((src.startsWith("http://") || src.startsWith("https://")) && !src.startsWith("/img")) {
      src = "/img?u=" + encodeURIComponent(src);
    }
    if (src.startsWith("/img") && location.port !== "8000") {
      src = "http://localhost:8000" + src;
    }

    // Only use embedded SVG assets (e.g. VIP crown vector), always load real 512px avatar images
    if (window.EMBEDDED_AVATARS) {
      const baseName = src.replace(/^.*\//, "").replace(/\.[^.]+$/, "");
      if (baseName === "vip_crown_top1" && window.EMBEDDED_AVATARS[baseName]) {
        src = window.EMBEDDED_AVATARS[baseName];
      }
    }

    if (imgCache.has(src)) return Promise.resolve(imgCache.get(src));
    return new Promise((resolve) => {
      let done = false;
      let retried = false;
      const finish = (resImg, cacheIt = false) => {
        if (!done) {
          done = true;
          if (cacheIt) imgCache.set(src, resImg);
          resolve(resImg);
        }
      };
      const timer = setTimeout(() => {
        finish(createFallbackAvatar(nameFallback), false);
      }, 2200);

      const attemptLoad = (urlToTry) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          if (img.naturalWidth > 2 && img.naturalHeight > 2) {
            clearTimeout(timer);
            finish(img, true);
          } else if (!retried && src.startsWith("/img")) {
            retried = true;
            setTimeout(() => attemptLoad(src + (src.includes("?") ? "&" : "?") + "r=1"), 350);
          } else {
            clearTimeout(timer);
            finish(createFallbackAvatar(nameFallback), false);
          }
        };
        img.onerror = () => {
          if (!retried && src.startsWith("/img")) {
            retried = true;
            setTimeout(() => attemptLoad(src + (src.includes("?") ? "&" : "?") + "r=1"), 350);
          } else {
            clearTimeout(timer);
            finish(createFallbackAvatar(nameFallback), false);
          }
        };
        img.src = urlToTry;
        if (img.complete && img.naturalWidth > 2) {
          clearTimeout(timer);
          finish(img, true);
        }
      };
      attemptLoad(src);
    });
  }

  const giftImgCache = new Map();
  function loadGiftImg(src) {
    if (!src) return Promise.resolve(null);
    if ((src.startsWith("http://") || src.startsWith("https://")) && !src.startsWith("/img")) {
      src = "/img?u=" + encodeURIComponent(src);
    }
    if (giftImgCache.has(src)) return Promise.resolve(giftImgCache.get(src));
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      let done = false;
      const finish = (res, cacheIt = false) => {
        if (!done) {
          done = true;
          if (cacheIt) giftImgCache.set(src, res);
          resolve(res);
        }
      };
      const timer = setTimeout(() => finish(null, false), 650);
      img.onload = () => {
        clearTimeout(timer);
        finish(img.naturalWidth > 2 ? img : null, img.naturalWidth > 2);
      };
      img.onerror = () => { clearTimeout(timer); finish(null, false); };
      img.src = src;
      if (img.complete && img.naturalWidth > 2) { clearTimeout(timer); finish(img, true); }
    });
  }

  function getGiftEmoji(giftName) {
    const g = String(giftName || "").toLowerCase();
    if (g.includes("rose")) return "🌹";
    if (g.includes("doughnut") || g.includes("donut")) return "🍩";
    if (g.includes("universe") || g.includes("galaxy") || g.includes("planet") || g.includes("nebula")) return "🌌";
    if (g.includes("lion")) return "🦁";
    if (g.includes("whale")) return "🐳";
    if (g.includes("castle")) return "🏰";
    if (g.includes("dragon")) return "🐉";
    if (g.includes("crown") || g.includes("top")) return "👑";
    if (g.includes("heart") || g.includes("love")) return "💖";
    if (g.includes("ice cream")) return "🍦";
    if (g.includes("perfume")) return "🧴";
    if (g.includes("butterfly")) return "🦋";
    if (g.includes("cap") || g.includes("hat")) return "🧢";
    if (g.includes("sunglass")) return "🕶️";
    if (g.includes("corgi")) return "🐶";
    if (g.includes("money")) return "💵";
    if (g.includes("firework")) return "🎆";
    if (g.includes("car") || g.includes("speedway")) return "🏎️";
    if (g.includes("jet") || g.includes("rocket")) return "🚀";
    if (g.includes("tiktok")) return "🎵";
    if (g.includes("gg")) return "🎮";
    if (g.includes("join") || g.includes("welcome")) return "👋";
    if (g.includes("comment") || g.includes("chat")) return "💬";
    if (g.includes("share")) return "↗️";
    if (g.includes("follow")) return "⭐";
    if (g.includes("tap")) return "❤️";
    return "🎁";
  }

  function drawGiftAttachment(ctx, bx, by, badgeR, giftImg, giftName, count = 1, borderColor = "#1c1917") {
    ctx.save();
    // Crisp circular sticker badge pinned to the corner of the avatar picture
    ctx.shadowColor = "rgba(0,0,0,0.28)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = "#fffdf7";
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    if (giftImg) {
      const pad = badgeR * 0.22;
      const s = (badgeR - pad) * 2;
      ctx.save();
      ctx.beginPath();
      ctx.arc(bx, by, badgeR - 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(giftImg, bx - s / 2, by - s / 2, s, s);
      ctx.restore();
    } else {
      ctx.font = `${Math.round(badgeR * 1.15)}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(getGiftEmoji(giftName), bx, by + 2);
    }

    if (count > 1) {
      const tagText = `x${count}`;
      ctx.font = "900 14px sans-serif";
      const tw = Math.max(24, ctx.measureText(tagText).width + 10);
      ctx.fillStyle = "#dc2626";
      ctx.beginPath();
      ctx.roundRect(bx - tw / 2, by + badgeR - 10, tw, 18, 9);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tagText, bx, by + badgeR - 1);
    }
    ctx.restore();
  }

  // =========================================================================
  // 5. GSAP DRAWING & KINEMATICS ENGINE
  // =========================================================================
  // Floating follower popup removed: FOLLOW @username prints directly on every card
  function showVipBanner() { }
  function hideVipBanner() { }

  function showPill(text) {
    if (!livePill) return;
    pillText.textContent = text;
    livePill.classList.remove("hidden");
  }
  function hidePill() {
    if (!livePill) return;
    livePill.classList.add("hidden");
  }

  // Draw Ornate Royal Crown, Flaming Wings, and TOP 1 Rank Badge (matching Image 1)
  function drawVipCrownOrnament(ctx, cx, cy, r, rankText = "TOP 1") {
    ctx.save();

    // 1. Left Flaming Wing
    ctx.save();
    const wingGradL = ctx.createLinearGradient(cx - r - 100, cy, cx - r, cy);
    wingGradL.addColorStop(0, "#92400e");
    wingGradL.addColorStop(0.5, "#d97706");
    wingGradL.addColorStop(1, "#fde047");
    ctx.fillStyle = wingGradL;
    ctx.strokeStyle = "#78350f";
    ctx.lineWidth = 2.5;

    ctx.beginPath();
    ctx.moveTo(cx - r * 0.7, cy - r * 0.7);
    ctx.bezierCurveTo(cx - r - 35, cy - r - 20, cx - r - 75, cy - r - 30, cx - r - 125, cy - r - 10);
    ctx.bezierCurveTo(cx - r - 95, cy - r + 10, cx - r - 65, cy - r + 20, cx - r - 50, cy - r + 45);
    ctx.bezierCurveTo(cx - r - 85, cy - r + 40, cx - r - 115, cy - r + 50, cx - r - 140, cy - r + 75);
    ctx.bezierCurveTo(cx - r - 110, cy - r + 80, cx - r - 80, cy - r + 85, cx - r - 60, cy - r + 105);
    ctx.bezierCurveTo(cx - r - 90, cy - r + 110, cx - r - 115, cy - r + 125, cx - r - 125, cy - r + 150);
    ctx.bezierCurveTo(cx - r - 90, cy - r + 140, cx - r - 55, cy - r + 130, cx - r * 0.6, cy - r * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Red wing feather accents
    ctx.strokeStyle = "#dc2626";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx - r - 115, cy - r - 5);
    ctx.quadraticCurveTo(cx - r - 55, cy - r + 15, cx - r * 0.7, cy - r * 0.5);
    ctx.moveTo(cx - r - 130, cy - r + 75);
    ctx.quadraticCurveTo(cx - r - 70, cy - r + 85, cx - r * 0.8, cy - r + 30);
    ctx.stroke();
    ctx.restore();

    // 2. Right Flaming Wing
    ctx.save();
    const wingGradR = ctx.createLinearGradient(cx + r, cy, cx + r + 100, cy);
    wingGradR.addColorStop(0, "#fde047");
    wingGradR.addColorStop(0.5, "#d97706");
    wingGradR.addColorStop(1, "#92400e");
    ctx.fillStyle = wingGradR;
    ctx.strokeStyle = "#78350f";
    ctx.lineWidth = 2.5;

    ctx.beginPath();
    ctx.moveTo(cx + r * 0.7, cy - r * 0.7);
    ctx.bezierCurveTo(cx + r + 35, cy - r - 20, cx + r + 75, cy - r - 30, cx + r + 125, cy - r - 10);
    ctx.bezierCurveTo(cx + r + 95, cy - r + 10, cx + r + 65, cy - r + 20, cx + r + 50, cy - r + 45);
    ctx.bezierCurveTo(cx + r + 85, cy - r + 40, cx + r + 115, cy - r + 50, cx + r + 140, cy - r + 75);
    ctx.bezierCurveTo(cx + r + 110, cy - r + 80, cx + r + 80, cy - r + 85, cx + r + 60, cy - r + 105);
    ctx.bezierCurveTo(cx + r + 90, cy - r + 110, cx + r + 115, cy - r + 125, cx + r + 125, cy - r + 150);
    ctx.bezierCurveTo(cx + r + 90, cy - r + 140, cx + r + 55, cy - r + 130, cx + r * 0.6, cy - r * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Red wing feather accents
    ctx.strokeStyle = "#dc2626";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx + r + 115, cy - r - 5);
    ctx.quadraticCurveTo(cx + r + 55, cy - r + 15, cx + r * 0.7, cy - r * 0.5);
    ctx.moveTo(cx + r + 130, cy - r + 75);
    ctx.quadraticCurveTo(cx + r + 70, cy - r + 85, cx + r * 0.8, cy - r + 30);
    ctx.stroke();
    ctx.restore();

    // 3. Ornate Double Golden Ring with Ruby Accents around Avatar
    const goldGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    goldGrad.addColorStop(0, "#fffbeb");
    goldGrad.addColorStop(0.25, "#fde047");
    goldGrad.addColorStop(0.55, "#eab308");
    goldGrad.addColorStop(0.85, "#ca8a04");
    goldGrad.addColorStop(1, "#854d0e");

    ctx.lineWidth = 8;
    ctx.strokeStyle = goldGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#dc2626";
    ctx.beginPath();
    ctx.arc(cx, cy, r + 9, 0, Math.PI * 2);
    ctx.stroke();

    // 4. Lower Filigree Crest
    ctx.fillStyle = goldGrad;
    ctx.strokeStyle = "#78350f";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 65, cy + r - 8);
    ctx.bezierCurveTo(cx - 35, cy + r + 25, cx + 35, cy + r + 25, cx + 65, cy + r - 8);
    ctx.bezierCurveTo(cx + 40, cy + r + 16, cx, cy + r + 24, cx, cy + r + 24);
    ctx.bezierCurveTo(cx, cy + r + 24, cx - 40, cy + r + 16, cx - 65, cy + r - 8);
    ctx.fill();
    ctx.stroke();

    // 5. Royal 5-Point Crown at Top
    const crownBaseY = cy - r + 4;
    const crownTopY = crownBaseY - 55;
    ctx.fillStyle = goldGrad;
    ctx.strokeStyle = "#78350f";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx - 60, crownBaseY);
    ctx.lineTo(cx - 68, crownTopY + 22);
    ctx.lineTo(cx - 36, crownTopY + 36);
    ctx.lineTo(cx, crownTopY); // Center tallest peak
    ctx.lineTo(cx + 36, crownTopY + 36);
    ctx.lineTo(cx + 68, crownTopY + 22);
    ctx.lineTo(cx + 60, crownBaseY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Center Ruby Gemstone on Crown
    const rubyGrad = ctx.createLinearGradient(cx - 10, crownTopY + 12, cx + 10, crownTopY + 28);
    rubyGrad.addColorStop(0, "#f87171");
    rubyGrad.addColorStop(0.5, "#dc2626");
    rubyGrad.addColorStop(1, "#7f1d1d");
    ctx.fillStyle = rubyGrad;
    ctx.strokeStyle = "#fef08a";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, crownTopY + 12);
    ctx.lineTo(cx + 8, crownTopY + 20);
    ctx.lineTo(cx, crownTopY + 28);
    ctx.lineTo(cx - 8, crownTopY + 20);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Side rubies
    ctx.beginPath(); ctx.arc(cx - 36, crownTopY + 38, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx + 36, crownTopY + 38, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // 6. Arched TOP 1 Plaque / Banner
    const plaqueY = crownBaseY - 6;
    ctx.fillStyle = rubyGrad;
    ctx.strokeStyle = goldGrad;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(cx - 46, plaqueY - 14, 92, 28, 6);
    ctx.fill();
    ctx.stroke();

    ctx.font = "900 19px Impact, 'Arial Black', sans-serif";
    ctx.fillStyle = "#fffbeb";
    ctx.textAlign = "center";
    ctx.fillText(rankText, cx, plaqueY + 7);

    ctx.restore();
  }

  // Cover-crop an avatar into a circle: centre-crop to a square (never stretch), bias slightly upward for faces
  function drawAvatarCover(ctx, img, cx, cy, r) {
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const s = Math.min(iw, ih);
    const sx = (iw - s) / 2;
    const sy = (ih - s) * 0.3;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, s, s, cx - r, cy - r, r * 2, r * 2);
  }

  // Draw Standard Card (matching Image 4 & Image 1 sequence) + FOLLOW @handle + Attached Gift Badge
  function animateStandardCard(timeline, x, y, w, h, name, avatarImg, handle = "", giftMeta = null) {
    const cx = x + w / 2;
    const showFollow = q.get("follow") === "1";
    // Large bold portrait filling ~78% of card width, with clean name strip underneath
    const r = showFollow ? Math.min(w * 0.35, h * 0.36) : Math.min(w * 0.39, h * 0.415);
    const cy = y + h * 0.04 + r;
    const nameFs = Math.round(Math.max(20, Math.min(34, h * 0.095)));
    const fk = Math.max(0.72, Math.min(1.1, w / 435));
    const cleanHandle = String(handle || name || "user").replace(/^@/, "").trim();

    // Step 1: Draw First Line across the top with corner tick marks (matching Image 1)
    const topProgress = { t: 0 };
    timeline.to(carriageGroup.position, { x: canvasXto3D(x), duration: 0.22 / speed, ease: "power2.out" });
    timeline.to(gantryGroup.position, { z: canvasYto3D(y + 14), duration: 0.22 / speed, ease: "power2.out" }, "<");

    timeline.to(topProgress, {
      t: 1,
      duration: 0.35 / speed,
      ease: "none",
      onStart: () => {
        ledMat.color.setHex(0xef4444);
        penGlowLight.color.setHex(0xf43f5e);
      },
      onUpdate: () => {
        const curX = x + w * topProgress.t;
        setPenPosition(curX, y);

        pCtx.strokeStyle = "#1c1917";
        pCtx.lineWidth = 4;
        pCtx.beginPath();
        pCtx.moveTo(x, y + 14);
        pCtx.lineTo(x, y);
        pCtx.lineTo(curX, y);
        pCtx.stroke();
        markPaperDirty();
      }
    });
    // Draw right corner tick
    timeline.call(() => {
      pCtx.beginPath();
      pCtx.moveTo(x + w, y);
      pCtx.lineTo(x + w, y + 14);
      pCtx.stroke();
      markPaperDirty();
    });

    // Step 2: "then it draws down nicely" - Move down to avatar circle & sketch photo
    timeline.to(carriageGroup.position, { x: canvasXto3D(cx + r), duration: 0.22 / speed, ease: "power2.out" });
    timeline.to(gantryGroup.position, { z: canvasYto3D(cy), duration: 0.22 / speed, ease: "power2.out" }, "<");

    const circleProgress = { t: 0 };
    timeline.to(circleProgress, {
      t: 1,
      duration: 0.75 / speed,
      ease: "none",
      onUpdate: () => {
        const theta = 2 * Math.PI * circleProgress.t - Math.PI / 2;
        const curX = cx + Math.cos(theta) * r;
        const curY = cy + Math.sin(theta) * r;
        setPenPosition(curX, curY);

        // Progressively reveal avatar inside circular clip
        pCtx.save();
        pCtx.beginPath();
        pCtx.arc(cx, cy, r, 0, 2 * Math.PI * circleProgress.t);
        pCtx.clip();
        if (avatarImg) drawAvatarCover(pCtx, avatarImg, cx, cy, r);
        pCtx.restore();

        // Stroke circular outline
        pCtx.lineWidth = 4;
        pCtx.strokeStyle = "#1c1917";
        pCtx.beginPath();
        pCtx.arc(cx, cy, r, -Math.PI / 2, theta);
        pCtx.stroke();
        markPaperDirty();
      },
      onComplete: () => {
        if (giftMeta && (giftMeta.count || 1) >= 5) {   // clean avatar; gift sticker only for combos
          const badgeR = Math.max(22, Math.round(r * 0.30));
          drawGiftAttachment(pCtx, cx + r * 0.72, cy + r * 0.72, badgeR, giftMeta.giftImg, giftMeta.giftName || "Rose", giftMeta.count || 1, "#1c1917");
          markPaperDirty(true);
        }
      }
    });

    // Step 3: Name handwriting with hearts + FOLLOW @handle shoutout inside the card
    const nameProgress = { t: 0 };
    const textStartX = x + 35, textEndX = x + w - 35, textY = y + h - Math.max(14, h * (showFollow ? 0.11 : 0.06));
    timeline.to(carriageGroup.position, { x: canvasXto3D(textStartX), duration: 0.18 / speed });
    timeline.to(gantryGroup.position, { z: canvasYto3D(textY), duration: 0.18 / speed }, "<");

    timeline.to(nameProgress, {
      t: 1,
      duration: 0.55 / speed,
      ease: "none",
      onStart: () => {
        pCtx.font = `italic bold ${nameFs}px sans-serif`;
        pCtx.fillStyle = "#1c1917";
        pCtx.textAlign = "center";
        pCtx.fillText("♡ " + name + " ♡", cx, textY, w - 32);

        if (showFollow) {
          pCtx.font = `900 ${Math.round(20 * fk)}px 'Arial Black', Impact, sans-serif`;
          pCtx.fillStyle = "#b91c1c";
          pCtx.fillText(`★ FOLLOW @${cleanHandle} ★`, cx, textY + Math.round(34 * fk), w - 32);
        }
        markPaperDirty();
      },
      onUpdate: () => {
        const curX = textStartX + (textEndX - textStartX) * nameProgress.t;
        const wiggle = Math.sin(nameProgress.t * Math.PI * 18) * 12;
        setPenPosition(curX, textY + wiggle);
      }
    });

    // Step 4: "then encloses the left frame" - Down right edge, bottom edge, up left edge
    const encloseProgress = { t: 0 };
    timeline.to(carriageGroup.position, { x: canvasXto3D(x + w), duration: 0.2 / speed });
    timeline.to(gantryGroup.position, { z: canvasYto3D(y + 14), duration: 0.2 / speed }, "<");

    timeline.to(encloseProgress, {
      t: 1,
      duration: 0.65 / speed,
      ease: "none",
      onUpdate: () => {
        const t = encloseProgress.t;
        let curX, curY;
        // 3 legs: down right (0..0.4), across bottom (0.4..0.8), up left (0.8..1.0)
        pCtx.strokeStyle = "#1c1917";
        pCtx.lineWidth = 4;
        pCtx.beginPath();
        pCtx.moveTo(x + w, y + 14);

        if (t <= 0.4) {
          const p = t / 0.4;
          curX = x + w; curY = y + 14 + (h - 14) * p;
          pCtx.lineTo(curX, curY);
        } else if (t <= 0.8) {
          const p = (t - 0.4) / 0.4;
          pCtx.lineTo(x + w, y + h);
          curX = x + w - w * p; curY = y + h;
          pCtx.lineTo(curX, curY);
        } else {
          const p = (t - 0.8) / 0.2;
          pCtx.lineTo(x + w, y + h);
          pCtx.lineTo(x, y + h);
          curX = x; curY = y + h - (h - 14) * p;
          pCtx.lineTo(curX, curY);
        }
        setPenPosition(curX, curY);
        pCtx.stroke();
        markPaperDirty();
      },
      onComplete: () => {
        markPaperDirty(true);
      }
    });
  }

  // Draw Community Card: Tappers ("tap"), Welcome Joins ("join"), Shares ("share"), Follows ("follow"), and Comments ("comment")
  function animateTapCard(timeline, x, y, w, h, name, avatarImg, taps, handle = "", socialMeta = null) {
    const kind = (socialMeta && socialMeta.kind) || "tap";
    const accentColor = kind === "join" ? "#0d9488" : (kind === "comment" ? "#2563eb" : (kind === "share" ? "#7c3aed" : (kind === "follow" ? "#d97706" : "#e11d48")));
    const ledHex = kind === "join" ? 0x10b981 : (kind === "comment" ? 0x38bdf8 : (kind === "share" ? 0xa855f7 : (kind === "follow" ? 0xf59e0b : 0xf43f5e)));
    const badgeType = kind === "join" ? "join" : (kind === "comment" ? "comment" : (kind === "share" ? "share" : (kind === "follow" ? "follow" : "tap")));

    const cx = x + w / 2;
    const showFollow = q.get("follow") === "1";
    const r = showFollow ? Math.min(w * 0.34, h * 0.35) : Math.min(w * 0.37, h * 0.385);
    const cy = y + h * 0.035 + r;
    const nameFs = Math.round(Math.max(19, Math.min(30, h * 0.088)));
    const fk = Math.max(0.72, Math.min(1.1, w / 435));
    const cleanHandle = String(handle || name || "user").replace(/^@/, "").trim();

    // Step 1: Draw crisp top line with corner ticks
    const topProgress = { t: 0 };
    timeline.to(carriageGroup.position, { x: canvasXto3D(x), duration: 0.22 / speed, ease: "power2.out" });
    timeline.to(gantryGroup.position, { z: canvasYto3D(y + 14), duration: 0.22 / speed, ease: "power2.out" }, "<");

    timeline.to(topProgress, {
      t: 1,
      duration: 0.35 / speed,
      ease: "none",
      onStart: () => {
        ledMat.color.setHex(ledHex);
        penGlowLight.color.setHex(ledHex);
      },
      onUpdate: () => {
        const curX = x + w * topProgress.t;
        setPenPosition(curX, y);

        pCtx.strokeStyle = "#1c1917";
        pCtx.lineWidth = 4;
        pCtx.beginPath();
        pCtx.moveTo(x, y + 14);
        pCtx.lineTo(x, y);
        pCtx.lineTo(curX, y);
        pCtx.stroke();
        markPaperDirty();
      }
    });

    timeline.call(() => {
      pCtx.strokeStyle = "#1c1917";
      pCtx.lineWidth = 4;
      pCtx.beginPath();
      pCtx.moveTo(x + w, y);
      pCtx.lineTo(x + w, y + 14);
      pCtx.stroke();
      markPaperDirty();
    });

    // Step 2: Large circular portrait with themed accent ring + corner badge
    timeline.to(carriageGroup.position, { x: canvasXto3D(cx + r), duration: 0.22 / speed, ease: "power2.out" });
    timeline.to(gantryGroup.position, { z: canvasYto3D(cy), duration: 0.22 / speed, ease: "power2.out" }, "<");

    const circleProgress = { t: 0 };
    timeline.to(circleProgress, {
      t: 1,
      duration: 0.75 / speed,
      ease: "none",
      onUpdate: () => {
        const theta = 2 * Math.PI * circleProgress.t - Math.PI / 2;
        const curX = cx + Math.cos(theta) * r;
        const curY = cy + Math.sin(theta) * r;
        setPenPosition(curX, curY);

        pCtx.save();
        pCtx.beginPath();
        pCtx.arc(cx, cy, r, 0, 2 * Math.PI * circleProgress.t);
        pCtx.clip();
        if (avatarImg) drawAvatarCover(pCtx, avatarImg, cx, cy, r);
        pCtx.restore();

        pCtx.lineWidth = 4;
        pCtx.strokeStyle = accentColor;
        pCtx.beginPath();
        pCtx.arc(cx, cy, r, -Math.PI / 2, theta);
        pCtx.stroke();
        markPaperDirty();
      },
      onComplete: () => {
        const badgeR = Math.max(20, Math.round(r * 0.27));
        drawGiftAttachment(pCtx, cx + r * 0.72, cy + r * 0.72, badgeR, null, badgeType, 1, accentColor);
        markPaperDirty(true);
      }
    });

    // Step 3: Name + Welcome / Comment / Tap line inside bottom strip
    const nameProgress = { t: 0 };
    const textStartX = x + 35, textEndX = x + w - 35, textY = y + h - Math.max(24, h * 0.095);
    timeline.to(carriageGroup.position, { x: canvasXto3D(textStartX), duration: 0.18 / speed });
    timeline.to(gantryGroup.position, { z: canvasYto3D(textY), duration: 0.18 / speed }, "<");

    timeline.to(nameProgress, {
      t: 1,
      duration: 0.55 / speed,
      ease: "none",
      onStart: () => {
        pCtx.font = `italic bold ${nameFs}px sans-serif`;
        pCtx.fillStyle = "#1c1917";
        pCtx.textAlign = "center";
        pCtx.fillText("♡ " + name + " ♡", cx, textY - (showFollow ? 12 : 4), w - 32);

        let subLine = "❤️ " + (taps || 20) + " taps";
        if (kind === "join") {
          subLine = "✨ Welcome! 👋";
        } else if (kind === "share") {
          subLine = "↗️ Shared the LIVE!";
        } else if (kind === "follow") {
          subLine = "⭐ New Follower!";
        } else if (kind === "comment") {
          const rawMsg = String((socialMeta && socialMeta.comment) || "").replace(/\s+/g, " ").trim();
          const clipped = rawMsg.length > 34 ? rawMsg.slice(0, 33).trimEnd() + "…" : rawMsg;
          subLine = "💬 “" + (clipped || "hi!") + "”";
        }

        pCtx.font = `bold ${Math.round((kind === "join" ? 16 : 14) * fk)}px sans-serif`;
        pCtx.fillStyle = accentColor;
        pCtx.fillText(subLine, cx, textY + Math.round(18 * fk), w - 28);

        if (showFollow) {
          pCtx.font = `900 ${Math.round(16 * fk)}px 'Arial Black', Impact, sans-serif`;
          pCtx.fillStyle = "#b91c1c";
          pCtx.fillText(`★ FOLLOW @${cleanHandle} ★`, cx, textY + Math.round(38 * fk), w - 32);
        }
        markPaperDirty();
      },
      onUpdate: () => {
        const curX = textStartX + (textEndX - textStartX) * nameProgress.t;
        const wiggle = Math.sin(nameProgress.t * Math.PI * 18) * 10;
        setPenPosition(curX, textY + wiggle);
      }
    });

    // Step 4: Enclose card frame
    const encloseProgress = { t: 0 };
    timeline.to(carriageGroup.position, { x: canvasXto3D(x + w), duration: 0.2 / speed });
    timeline.to(gantryGroup.position, { z: canvasYto3D(y + 14), duration: 0.2 / speed }, "<");

    timeline.to(encloseProgress, {
      t: 1,
      duration: 0.65 / speed,
      ease: "none",
      onUpdate: () => {
        const t = encloseProgress.t;
        let curX, curY;
        pCtx.strokeStyle = "#1c1917";
        pCtx.lineWidth = 4;
        pCtx.beginPath();
        pCtx.moveTo(x + w, y + 14);

        if (t <= 0.4) {
          const p = t / 0.4;
          curX = x + w; curY = y + 14 + (h - 14) * p;
          pCtx.lineTo(curX, curY);
        } else if (t <= 0.8) {
          const p = (t - 0.4) / 0.4;
          pCtx.lineTo(x + w, y + h);
          curX = x + w - w * p; curY = y + h;
          pCtx.lineTo(curX, curY);
        } else {
          const p = (t - 0.8) / 0.2;
          pCtx.lineTo(x + w, y + h);
          pCtx.lineTo(x, y + h);
          curX = x; curY = y + h - (h - 14) * p;
          pCtx.lineTo(curX, curY);
        }
        setPenPosition(curX, curY);
        pCtx.stroke();
        markPaperDirty();
      },
      onComplete: () => {
        markPaperDirty(true);
      }
    });
  }

  // Chinese Lantern Ornament (matching reference image)
  function drawChineseLantern(ctx, lx, ly, lwidth, lheight) {
    ctx.save();
    // Hanging cord from ceiling
    ctx.strokeStyle = "#b45309";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(lx, ly - 35);
    ctx.lineTo(lx, ly);
    ctx.stroke();

    // Top gold cap
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(lx - lwidth * 0.32, ly, lwidth * 0.64, 6);

    // Red ribbed body
    ctx.fillStyle = "#dc2626";
    ctx.beginPath();
    ctx.ellipse(lx, ly + lheight / 2, lwidth / 2, lheight / 2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Golden vertical ribs
    ctx.strokeStyle = "rgba(254, 240, 138, 0.8)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(lx, ly + lheight / 2, lwidth * 0.26, lheight / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx, ly + lheight);
    ctx.stroke();

    // Bottom gold cap
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(lx - lwidth * 0.32, ly + lheight - 6, lwidth * 0.64, 6);

    // Hanging gold tassel
    ctx.strokeStyle = "#d97706";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(lx, ly + lheight);
    ctx.lineTo(lx, ly + lheight + 22);
    ctx.stroke();
    ctx.fillStyle = "#dc2626";
    ctx.beginPath();
    ctx.arc(lx, ly + lheight + 7, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Blossom flower ornament
  function drawBlossom(ctx, px, py, size, petalColor, centerColor = "#f59e0b") {
    ctx.save();
    ctx.translate(px, py);
    ctx.fillStyle = petalColor;
    for (let i = 0; i < 6; i++) {
      ctx.rotate((Math.PI * 2) / 6);
      ctx.beginPath();
      ctx.ellipse(size * 0.62, 0, size * 0.52, size * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.12)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = centerColor;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Auspicious golden clouds (traditional swirling cloud arcs)
  function drawAuspiciousClouds(ctx, cx, cy, r) {
    ctx.save();
    ctx.strokeStyle = "rgba(217, 119, 6, 0.45)";
    ctx.lineWidth = 3.5;
    // Left cloud swirl
    ctx.beginPath();
    ctx.arc(cx - r - 25, cy - r * 0.3, 24, Math.PI * 0.6, Math.PI * 1.8);
    ctx.arc(cx - r - 8, cy - r * 0.5, 18, Math.PI * 0.9, Math.PI * 2.1);
    ctx.stroke();
    // Right cloud swirl
    ctx.beginPath();
    ctx.arc(cx + r + 25, cy - r * 0.3, 24, -Math.PI * 0.8, Math.PI * 0.4);
    ctx.arc(cx + r + 8, cy - r * 0.5, 18, -Math.PI * 1.1, Math.PI * 0.1);
    ctx.stroke();
    ctx.restore();
  }

  // Lotus base crest under portrait
  function drawLotusCrest(ctx, cx, cy, r) {
    ctx.save();
    const ly = cy + r;
    // Lotus curved petals (blue & white)
    ctx.fillStyle = "rgba(14, 165, 233, 0.25)";
    ctx.strokeStyle = "#0284c7";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 40, ly - 6);
    ctx.quadraticCurveTo(cx - 20, ly + 16, cx, ly + 8);
    ctx.quadraticCurveTo(cx + 20, ly + 16, cx + 40, ly - 6);
    ctx.quadraticCurveTo(cx + 18, ly + 4, cx, ly + 2);
    ctx.quadraticCurveTo(cx - 18, ly + 4, cx - 40, ly - 6);
    ctx.fill();
    ctx.stroke();

    // Center jewel / bead
    ctx.fillStyle = "#0284c7";
    ctx.beginPath();
    ctx.arc(cx, ly + 2, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  // Layered Pink Heart (matching reference image)
  function drawLayeredHeart(ctx, x, y, w, h) {
    ctx.save();
    const topCurveH = h * 0.3;
    // Outer salmon/pink heart
    ctx.fillStyle = "#fda4af";
    ctx.beginPath();
    ctx.moveTo(x, y + topCurveH);
    ctx.bezierCurveTo(x, y, x - w / 2, y, x - w / 2, y + topCurveH);
    ctx.bezierCurveTo(x - w / 2, y + (h + topCurveH) / 2, x, y + (h + topCurveH) / 2, x, y + h);
    ctx.bezierCurveTo(x, y + (h + topCurveH) / 2, x + w / 2, y + (h + topCurveH) / 2, x + w / 2, y + topCurveH);
    ctx.bezierCurveTo(x + w / 2, y, x, y, x, y + topCurveH);
    ctx.fill();
    ctx.strokeStyle = "#f43f5e";
    ctx.lineWidth = 3;
    ctx.stroke();

    // Inner white heart
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3;
    const iw = w * 0.58, ih = h * 0.58, iy = y + 10;
    const itop = ih * 0.3;
    ctx.beginPath();
    ctx.moveTo(x, iy + itop);
    ctx.bezierCurveTo(x, iy, x - iw / 2, iy, x - iw / 2, iy + itop);
    ctx.bezierCurveTo(x - iw / 2, iy + (ih + itop) / 2, x, iy + (ih + itop) / 2, x, iy + ih);
    ctx.bezierCurveTo(x, iy + (ih + itop) / 2, x + iw / 2, iy + (ih + itop) / 2, x + iw / 2, iy + itop);
    ctx.bezierCurveTo(x + iw / 2, iy, x, iy, x, iy + itop);
    ctx.stroke();
    ctx.restore();
  }

  // Festive artwork flanking Big VIP portrait (matching reference image)
  function drawBigVipFestiveArtwork(ctx, cx, cy, r) {
    // 1. Two hanging red Chinese lanterns at top-left
    drawChineseLantern(ctx, cx - r - 42, cy - r - 15, 38, 52);
    drawChineseLantern(ctx, cx - r - 88, cy - r + 30, 32, 44);

    // 2. Auspicious golden clouds
    drawAuspiciousClouds(ctx, cx, cy, r);

    // 3. Cherry blossoms (red and white)
    drawBlossom(ctx, cx + r + 46, cy - r + 36, 17, "#dc2626"); // Red blossom top right
    drawBlossom(ctx, cx + r + 82, cy - r + 80, 15, "#ffffff", "#dc2626"); // White blossom
    drawBlossom(ctx, cx + r + 56, cy + 24, 14, "#dc2626"); // Red blossom mid right
    drawBlossom(ctx, cx - r - 38, cy + 68, 13, "#ffffff", "#dc2626"); // White blossom lower left

    // 4. Lotus base crest under portrait
    drawLotusCrest(ctx, cx, cy, r);
  }

  // Regal corner flourish for Legendary VVIP double golden frame
  function drawRegalCornerFlourish(ctx, x, y, size, flipX = 1, flipY = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(flipX, flipY);
    ctx.strokeStyle = "#d97706";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(6, 6);
    ctx.lineTo(size, 6);
    ctx.moveTo(6, 6);
    ctx.lineTo(6, size);
    ctx.stroke();

    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.arc(14, 14, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Draw Big Card (Donut upwards, 30-99 coins): matches reference Image with Chinese lanterns, blossoms, layered heart & [ VIP ] stamp
  function animateBigCard(timeline, y, name, avatarImg, handle = "", giftText = "", rankText = "", giftMeta = null) {
    const w = 780, h = 620;
    const x = (BUFFER_W - w) / 2;
    const cx = BUFFER_W / 2;
    const cy = y + 225;
    const r = 126;
    const cleanHandle = String(handle || name || "vip").replace(/^@/, "").trim();

    // Step 1: Draw First Line across the top with corner tick marks (bold outer frame)
    const topProgress = { t: 0 };
    timeline.to(carriageGroup.position, { x: canvasXto3D(x), duration: 0.25 / speed, ease: "power2.out" });
    timeline.to(gantryGroup.position, { z: canvasYto3D(y + 16), duration: 0.25 / speed, ease: "power2.out" }, "<");

    timeline.to(topProgress, {
      t: 1,
      duration: 0.4 / speed,
      ease: "none",
      onStart: () => {
        ledMat.color.setHex(0xef4444);
        penGlowLight.color.setHex(0xf43f5e);
      },
      onUpdate: () => {
        const curX = x + w * topProgress.t;
        setPenPosition(curX, y);

        pCtx.strokeStyle = "#1c1917";
        pCtx.lineWidth = 6;
        pCtx.beginPath();
        pCtx.moveTo(x, y + 16);
        pCtx.lineTo(x, y);
        pCtx.lineTo(curX, y);
        pCtx.stroke();
        markPaperDirty();
      }
    });
    // Draw right corner tick & festive lanterns, blossoms, and lotus crest flanking portrait
    timeline.call(() => {
      pCtx.strokeStyle = "#1c1917";
      pCtx.lineWidth = 6;
      pCtx.beginPath();
      pCtx.moveTo(x + w, y);
      pCtx.lineTo(x + w, y + 16);
      pCtx.stroke();

      drawBigVipFestiveArtwork(pCtx, cx, cy, r);
      markPaperDirty();
    });

    // Step 2: Draw Avatar Circle with clean dark ring & sketch photo
    timeline.to(carriageGroup.position, { x: canvasXto3D(cx + r), duration: 0.2 / speed, ease: "power2.out" });
    timeline.to(gantryGroup.position, { z: canvasYto3D(cy), duration: 0.2 / speed, ease: "power2.out" }, "<");

    const circleProgress = { t: 0 };
    timeline.to(circleProgress, {
      t: 1,
      duration: 0.85 / speed,
      ease: "none",
      onUpdate: () => {
        const theta = 2 * Math.PI * circleProgress.t - Math.PI / 2;
        setPenPosition(cx + Math.cos(theta) * r, cy + Math.sin(theta) * r);

        pCtx.save();
        pCtx.beginPath();
        pCtx.arc(cx, cy, r, 0, 2 * Math.PI * circleProgress.t);
        pCtx.clip();
        if (avatarImg) drawAvatarCover(pCtx, avatarImg, cx, cy, r);
        pCtx.restore();

        pCtx.lineWidth = 5;
        pCtx.strokeStyle = "#1c1917";
        pCtx.beginPath();
        pCtx.arc(cx, cy, r, -Math.PI / 2, theta);
        pCtx.stroke();
        markPaperDirty();
      },
      onComplete: () => {
        if (giftMeta) {
          drawGiftAttachment(pCtx, cx + r * 0.72, cy + r * 0.72, 34, giftMeta.giftImg, giftMeta.giftName || "Doughnut", giftMeta.count || 1, "#d97706");
          markPaperDirty(true);
        }
      }
    });

    // Step 3: Draw Bottom-Left Layered Pink Heart + "thank you! ♡ [Name] 💙"
    const textProgress = { t: 0 };
    const textStartX = x + 40, textEndX = x + w - 200, textY = y + h - 80;
    timeline.to(carriageGroup.position, { x: canvasXto3D(textStartX), duration: 0.2 / speed });
    timeline.to(gantryGroup.position, { z: canvasYto3D(textY), duration: 0.2 / speed }, "<");

    timeline.to(textProgress, {
      t: 1,
      duration: 0.65 / speed,
      ease: "none",
      onStart: () => {
        // Draw Layered Pink Heart above text
        drawLayeredHeart(pCtx, x + 82, y + h - 165, 68, 62);

        // Cursive "thank you!"
        pCtx.font = "italic bold 32px 'Brush Script MT', cursive, Georgia, serif";
        pCtx.fillStyle = "#b45309";
        pCtx.textAlign = "left";
        pCtx.fillText("thank you!", x + 38, textY);

        // Supporter Name with emojis
        pCtx.font = "italic bold 28px sans-serif";
        pCtx.fillStyle = "#1c1917";
        pCtx.fillText("♡ " + name + " 💙 👓 ♡", x + 185, textY, w - 380);

        // Bottom shoutout: "Hit follow on @handle now."
        pCtx.font = "bold 24px 'Georgia', sans-serif";
        pCtx.fillStyle = "#b91c1c";
        pCtx.textAlign = "center";
        pCtx.fillText(`♡ Hit follow on @${cleanHandle} now. ♡`, cx, y + h - 22);

        markPaperDirty();
      },
      onUpdate: () => {
        const curX = textStartX + (textEndX - textStartX) * textProgress.t;
        const wiggle = Math.sin(textProgress.t * Math.PI * 18) * 12;
        setPenPosition(curX, textY + wiggle);
      }
    });

    // Step 4: Enclose the outer frame - Down right edge, across bottom, up left edge
    const encloseProgress = { t: 0 };
    timeline.to(carriageGroup.position, { x: canvasXto3D(x + w), duration: 0.2 / speed });
    timeline.to(gantryGroup.position, { z: canvasYto3D(y + 16), duration: 0.2 / speed }, "<");

    timeline.to(encloseProgress, {
      t: 1,
      duration: 0.7 / speed,
      ease: "none",
      onUpdate: () => {
        const t = encloseProgress.t;
        let curX, curY;
        pCtx.strokeStyle = "#1c1917";
        pCtx.lineWidth = 6;
        pCtx.beginPath();
        pCtx.moveTo(x + w, y + 16);

        if (t <= 0.4) {
          const p = t / 0.4;
          curX = x + w; curY = y + 16 + (h - 16) * p;
          pCtx.lineTo(curX, curY);
        } else if (t <= 0.8) {
          const p = (t - 0.4) / 0.4;
          pCtx.lineTo(x + w, y + h);
          curX = x + w - w * p; curY = y + h;
          pCtx.lineTo(curX, curY);
        } else {
          const p = (t - 0.8) / 0.2;
          pCtx.lineTo(x + w, y + h);
          pCtx.lineTo(x, y + h);
          curX = x; curY = y + h - (h - 16) * p;
          pCtx.lineTo(curX, curY);
        }
        setPenPosition(curX, curY);
        pCtx.stroke();
        markPaperDirty();
      },
      onComplete: () => {
        markPaperDirty(true);
      }
    });

    // Step 5: Physical Mechanical Stamp Drops to apply Slanted Red [ VIP ] rubber ink stamp
    timeline.to(carriageGroup.position, { x: 0, duration: 0.25 / speed });
    timeline.to(gantryGroup.position, { z: -4.78, duration: 0.25 / speed }, "<");

    const stampX = x + w - 120, stampY = y + h - 110;
    timeline.call(() => {
      stampGroup.position.set(canvasXto3D(stampX), 22.0, canvasYto3D(stampY));
      stampGroup.scale.set(1, 1, 1);
      stampGroup.visible = true;
    });
    timeline.to(stampGroup.position, { y: 0.45, duration: 0.26 / speed, ease: "power3.in" });
    timeline.to(stampGroup.scale, { y: 0.88, duration: 0.05 / speed });
    timeline.call(() => {
      // Slanted red rubber ink stamp [ VIP ] exactly matching reference image
      pCtx.save();
      pCtx.translate(x + w - 180, y + h - 135);
      pCtx.rotate(-0.16); // ~ -9 degrees tilt
      pCtx.fillStyle = "rgba(220, 38, 38, 0.08)";
      pCtx.fillRect(0, 0, 148, 56);
      pCtx.strokeStyle = "#b91c1c";
      pCtx.lineWidth = 4.5;
      pCtx.strokeRect(0, 0, 148, 56);
      // Inner thin border for authentic rubber stamp double-line
      pCtx.lineWidth = 1.5;
      pCtx.strokeRect(4, 4, 140, 48);
      pCtx.font = "900 34px 'Impact', 'Arial Black', sans-serif";
      pCtx.fillStyle = "#b91c1c";
      pCtx.textAlign = "center";
      pCtx.fillText("VIP", 74, 40);
      pCtx.restore();
      markPaperDirty(true);
      playStampThud();
    });
    timeline.to(stampGroup.scale, { y: 1.0, duration: 0.08 / speed });
    timeline.to(stampGroup.position, { y: 1.2, duration: 0.12 / speed, ease: "power1.out" });
    timeline.to(stampGroup.position, { y: 25.0, duration: 0.32 / speed, ease: "power2.in" });
    timeline.call(() => {
      stampGroup.visible = false;
    });
  }

  // Draw Legendary VVIP Masterpiece Card (100+ coins: Galaxy, Lion, Universe, Money Gun, etc.)
  function animateVvipCard(timeline, y, name, avatarImg, rank = 1, rankText = "LEGENDARY VVIP", crownImg = null, handle = "", giftMeta = null) {
    const w = 820, h = 680;
    const x = (BUFFER_W - w) / 2;
    const cx = BUFFER_W / 2;
    const cy = y + 255;
    const r = 128;
    const cleanHandle = String(handle || name || "vip").replace(/^@/, "").trim();

    // Phase 1: Draw Golden Double Outer Frame with Corner Royal Flourishes
    const topProgress = { t: 0 };
    timeline.to(carriageGroup.position, { x: canvasXto3D(x), duration: 0.25 / speed, ease: "power2.out" });
    timeline.to(gantryGroup.position, { z: canvasYto3D(y + 18), duration: 0.25 / speed, ease: "power2.out" }, "<");

    timeline.to(topProgress, {
      t: 1,
      duration: 0.42 / speed,
      ease: "none",
      onStart: () => {
        ledMat.color.setHex(0xf59e0b);
        penGlowLight.color.setHex(0xf59e0b);
      },
      onUpdate: () => {
        const curX = x + w * topProgress.t;
        setPenPosition(curX, y);

        // Outer Royal Gold border
        pCtx.strokeStyle = "#d97706";
        pCtx.lineWidth = 6;
        pCtx.beginPath();
        pCtx.moveTo(x, y + 18);
        pCtx.lineTo(x, y);
        pCtx.lineTo(curX, y);
        pCtx.stroke();

        // Inner fine obsidian line
        pCtx.strokeStyle = "#1c1917";
        pCtx.lineWidth = 2.5;
        pCtx.beginPath();
        pCtx.moveTo(x + 8, y + 18);
        pCtx.lineTo(x + 8, y + 8);
        pCtx.lineTo(Math.max(x + 8, curX - 8), y + 8);
        pCtx.stroke();
        markPaperDirty();
      }
    });

    timeline.call(() => {
      // Right corner ticks
      pCtx.strokeStyle = "#d97706";
      pCtx.lineWidth = 6;
      pCtx.beginPath();
      pCtx.moveTo(x + w, y);
      pCtx.lineTo(x + w, y + 18);
      pCtx.stroke();

      // Corner flourishes
      drawRegalCornerFlourish(pCtx, x, y, 40, 1, 1);
      drawRegalCornerFlourish(pCtx, x + w, y, 40, -1, 1);
      drawRegalCornerFlourish(pCtx, x, y + h, 40, 1, -1);
      drawRegalCornerFlourish(pCtx, x + w, y + h, 40, -1, -1);

      // Top Plaque: "👑 ★ LEGENDARY VVIP ★ 👑"
      pCtx.save();
      const plaqueW = 380, plaqueH = 38;
      const px = cx - plaqueW / 2, py = y + 14;
      pCtx.fillStyle = "#7f1d1d";
      pCtx.fillRect(px, py, plaqueW, plaqueH);
      pCtx.strokeStyle = "#f59e0b";
      pCtx.lineWidth = 3;
      pCtx.strokeRect(px, py, plaqueW, plaqueH);
      pCtx.font = "900 21px 'Impact', 'Arial Black', sans-serif";
      pCtx.fillStyle = "#fef08a";
      pCtx.textAlign = "center";
      pCtx.fillText("👑 ★ LEGENDARY VVIP ★ 👑", cx, py + 26);
      pCtx.restore();

      markPaperDirty();
    });

    // Phase 2: Sketch Avatar Portrait
    timeline.to(carriageGroup.position, { x: canvasXto3D(cx + r), duration: 0.2 / speed, ease: "power2.out" });
    timeline.to(gantryGroup.position, { z: canvasYto3D(cy), duration: 0.2 / speed, ease: "power2.out" }, "<");

    const circleProgress = { t: 0 };
    timeline.to(circleProgress, {
      t: 1,
      duration: 0.8 / speed,
      ease: "none",
      onUpdate: () => {
        const theta = 2 * Math.PI * circleProgress.t - Math.PI / 2;
        setPenPosition(cx + Math.cos(theta) * r, cy + Math.sin(theta) * r);

        pCtx.save();
        pCtx.beginPath();
        pCtx.arc(cx, cy, r, 0, 2 * Math.PI * circleProgress.t);
        pCtx.clip();
        if (avatarImg) drawAvatarCover(pCtx, avatarImg, cx, cy, r);
        pCtx.restore();

        markPaperDirty();
      }
    });

    // Phase 3: Pen moves up to trace Royal Crown & Flaming Angel Wings
    timeline.to(carriageGroup.position, { x: canvasXto3D(cx), duration: 0.2 / speed, ease: "power2.out" });
    timeline.to(gantryGroup.position, { z: canvasYto3D(cy - r - 55), duration: 0.2 / speed, ease: "power2.out" }, "<");

    const crownProgress = { t: 0 };
    timeline.to(crownProgress, {
      t: 1,
      duration: 0.65 / speed,
      ease: "none",
      onUpdate: () => {
        const a = crownProgress.t * Math.PI * 2;
        const curX = cx + Math.sin(a) * (r + 48);
        const curY = (cy - r - 30) + Math.cos(a) * 24;
        setPenPosition(curX, curY);
      }
    });

    // Draw Royal Crown, Wings, and Gold Rings
    timeline.call(() => {
      drawVipCrownOrnament(pCtx, cx, cy, r, rankText);
      if (giftMeta) {
        drawGiftAttachment(pCtx, cx - r * 0.78, cy + r * 0.65, 34, giftMeta.giftImg, giftMeta.giftName || "Galaxy", giftMeta.count || 1, "#d97706");
      }
      markPaperDirty(true);
    });

    // Phase 4: Handwriting & Prestigious Shoutouts
    timeline.call(() => {
      // Bottom-Left Script
      pCtx.save();
      pCtx.translate(x + 40, y + h - 130);
      pCtx.font = "italic bold 32px 'Brush Script MT', cursive, Georgia, serif";
      pCtx.fillStyle = "#b45309";
      pCtx.textAlign = "left";
      pCtx.fillText("thank you so much! 💖", 0, 0);

      pCtx.font = "900 32px sans-serif";
      pCtx.fillStyle = "#1c1917";
      pCtx.fillText(`👑 ♡ ${name} ♡ 👑`, 0, 42, w - 360);
      pCtx.restore();

      // Bottom Shoutout: "👑 ★ TOP SUPPORTER · Hit follow on @handle now! ★ 👑"
      pCtx.font = "900 24px 'Arial Black', Impact, sans-serif";
      pCtx.fillStyle = "#b91c1c";
      pCtx.textAlign = "center";
      pCtx.fillText(`👑 ★ TOP SUPPORTER · HIT FOLLOW ON @${cleanHandle} NOW! ★ 👑`, cx, y + h - 22);

      markPaperDirty(true);
    });

    // Phase 5: Enclose outer frame
    const encloseProgress = { t: 0 };
    timeline.to(carriageGroup.position, { x: canvasXto3D(x + w), duration: 0.22 / speed });
    timeline.to(gantryGroup.position, { z: canvasYto3D(y + 18), duration: 0.22 / speed }, "<");

    timeline.to(encloseProgress, {
      t: 1,
      duration: 0.72 / speed,
      ease: "none",
      onUpdate: () => {
        const t = encloseProgress.t;
        let curX, curY;
        pCtx.strokeStyle = "#d97706";
        pCtx.lineWidth = 6;
        pCtx.beginPath();
        pCtx.moveTo(x + w, y + 18);

        if (t <= 0.4) {
          const p = t / 0.4;
          curX = x + w; curY = y + 18 + (h - 18) * p;
          pCtx.lineTo(curX, curY);
        } else if (t <= 0.8) {
          const p = (t - 0.4) / 0.4;
          pCtx.lineTo(x + w, y + h);
          curX = x + w - w * p; curY = y + h;
          pCtx.lineTo(curX, curY);
        } else {
          const p = (t - 0.8) / 0.2;
          pCtx.lineTo(x + w, y + h);
          pCtx.lineTo(x, y + h);
          curX = x; curY = y + h - (h - 18) * p;
          pCtx.lineTo(curX, curY);
        }
        setPenPosition(curX, curY);
        pCtx.stroke();
        markPaperDirty();
      },
      onComplete: () => {
        markPaperDirty(true);
      }
    });

    // Phase 6: Physical Stamp Mechanism Drops to apply Slanted Gold/Ruby [ ★ LEGENDARY VVIP ★ ] Stamp
    timeline.to(carriageGroup.position, { x: 0, duration: 0.28 / speed });
    timeline.to(gantryGroup.position, { z: -4.78, duration: 0.28 / speed }, "<");

    const stampX = x + w - 120, stampY = y + h - 110;
    timeline.call(() => {
      stampGroup.position.set(canvasXto3D(stampX), 22.0, canvasYto3D(stampY));
      stampGroup.scale.set(1, 1, 1);
      stampGroup.visible = true;
    });
    timeline.to(stampGroup.position, { y: 0.45, duration: 0.28 / speed, ease: "power3.in" });
    timeline.to(stampGroup.scale, { y: 0.88, duration: 0.05 / speed });
    timeline.call(() => {
      pCtx.save();
      pCtx.translate(x + w - 215, y + h - 145);
      pCtx.rotate(-0.14); // ~ -8 degrees tilt
      pCtx.fillStyle = "rgba(180, 83, 9, 0.12)";
      pCtx.fillRect(0, 0, 195, 58);
      pCtx.strokeStyle = "#b45309";
      pCtx.lineWidth = 4.5;
      pCtx.strokeRect(0, 0, 195, 58);
      pCtx.strokeStyle = "#dc2626";
      pCtx.lineWidth = 1.5;
      pCtx.strokeRect(4, 4, 187, 50);
      pCtx.font = "900 24px 'Impact', 'Arial Black', sans-serif";
      pCtx.fillStyle = "#b45309";
      pCtx.textAlign = "center";
      pCtx.fillText("★ LEGENDARY VVIP ★", 97, 38);
      pCtx.restore();
      markPaperDirty(true);
      playStampThud();
    });
    timeline.to(stampGroup.scale, { y: 1.0, duration: 0.08 / speed });
    timeline.to(stampGroup.position, { y: 1.2, duration: 0.12 / speed, ease: "power1.out" });
    timeline.to(stampGroup.position, { y: 25.0, duration: 0.32 / speed, ease: "power2.in" });
    timeline.call(() => {
      stampGroup.visible = false;
    });
  }

  // =========================================================================
  // 6. PRINT QUEUE ENGINE & TIKTOK RANK TRACKER
  // =========================================================================
  const queue = [];
  const tapQueue = [];
  const joinQueue = [];
  const commentQueue = [];
  let lastGiftTimestamp = 0;
  let isPrinting = false;
  const userCoins = {};
  const chkDrawTaps = $("chkDrawTaps");
  const chkDrawJoins = $("chkDrawJoins");
  const chkDrawComments = $("chkDrawComments");
  const chkMockIdle = $("chkMockIdle");
  let lastActivityTimestamp = Date.now();
  let mockIdleStep = 0;

  // Track session leaderboard to detect TOP 1, TOP 2, TOP 3 gifters (matching Image 1)
  function trackUserRank(name, coins) {
    if (!name) return 1;
    userCoins[name] = (userCoins[name] || 0) + (coins || 1);
    const sorted = Object.keys(userCoins).sort((a, b) => userCoins[b] - userCoins[a]);
    return sorted.indexOf(name) + 1;
  }

  function isVvip(g) {
    if (g.vvip || g.giftType === "vvip") return true;
    if ((g.coins || 0) >= 100 || (g.unitCoins || 0) >= 100) return true;
    if (g.count >= 100) return true;
    const big = [
      "galaxy", "lion", "universe", "tiktok universe", "fireworks", "dragon", "rocket",
      "castle", "whale", "top 1", "phoenix", "legendary", "money gun", "corgi",
      "sports car", "interstellar", "falcon", "planet", "yacht", "private jet",
      "pegasus", "rosa nebula", "sunset speedway", "train", "motorcycle", "helicopter",
      "confetti", "hand hearts", "hand heart", "super", "leon the kitten"
    ];
    return big.includes(String(g.gift || "").toLowerCase());
  }

  function isBig(g) {
    if (isVvip(g)) return false;
    if (g.giftType === "big") return true;
    if ((g.coins || 0) >= 30 || (g.unitCoins || 0) >= 30) return true;
    if (g.count >= 30) return true;
    const big = ["doughnut", "donut", "hat", "cap", "sunglasses", "big", "perfume", "butterfly", "rosa"];
    return big.includes(String(g.gift || "").toLowerCase());
  }

  let lastRowWasPair = false; // Tracks if previous row had 2 cards
  let consecutivePairs = 0;   // Prevents repeating rigid 2-column grid rows back-to-back
  let openRightSlot = false;  // True when a Left-side card left room on Right for one partner
  let openLeftHandle = "";    // Tracks left card user so same user isn't placed next to themselves
  let openLeftRightEdge = 490; // Right edge of the open Left card to guarantee zero overlap
  let lastCardX = 294;        // Tracks previous single-card X position for natural zig-zag / variety

  const randInt = (min, max) => Math.floor(min + Math.random() * (max - min + 1));

  // ---------------------------------------------------------------------------------------------
  // FREE-FORM PLACEMENT (replaces the fixed "scroll 405px, 1-2 cards per row" rhythm)
  //  * every new card picks random columns and "drops" to the highest free spot (no overlaps)
  //  * the paper only feeds when the print zone is full, by a random amount
  //  * card size grows with how many times the same viewer has gifted (1st small -> 4th+ full size)
  // Add ?layout=classic to the URL to get the old behaviour back.
  // ---------------------------------------------------------------------------------------------
  const userPrints = {};
  const ZONE_TOP = TOP_GAP + 10;
  const ZONE_BOT = TOP_GAP + 920;
  const SIDE = 38, GAP = 24;

  function cardDims(level, isTap) {
    const lv = Math.max(1, Math.min(4, level));
    // Wide cards so two columns fill the sheet like the reference (max 462 = two columns across 1024)
    const baseW = isTap ? 420 : [390, 420, 445, 462][lv - 1];
    const w = Math.min(462, Math.round(baseW * (0.97 + Math.random() * 0.06)));
    const h = Math.round(w * (isTap ? 0.98 : (0.90 + Math.random() * 0.08)));
    return { w, h };
  }

  async function placeStandard(w, h, center = false) {
    const fits = (x, y) => {
      if (x < SIDE || x + w > BUFFER_W - SIDE) return false;
      for (const r of placedRects) {
        if (x < r.x + r.w + GAP && x + w + GAP > r.x && y < r.y + r.h + GAP && y + h + GAP > r.y) return false;
      }
      return true;
    };
    const commit = (x, y) => { placedRects.push({ x, y, w, h }); return { x, y, w, h }; };

    for (let attempt = 0; attempt < 4; attempt++) {
      const cands = [];
      for (let i = 0; i < 16; i++) {
        const x = center ? Math.round((BUFFER_W - w) / 2) : randInt(SIDE, BUFFER_W - SIDE - w);
        for (let y = ZONE_TOP; y + h <= ZONE_BOT; y += 8) {
          if (fits(x, y)) { cands.push({ x, y }); break; }
        }
      }
      if (cands.length) {
        const minY = Math.min(...cands.map(c => c.y));
        const near = cands.filter(c => c.y <= minY + 90);
        const c = near[randInt(0, near.length - 1)];
        const jy = randInt(0, 22);
        return commit(c.x, fits(c.x, c.y + jy) && c.y + jy + h <= ZONE_BOT ? c.y + jy : c.y);
      }
      // Print bed is full: smoothly roll sheet forward over the curved front lip
      let needS = Infinity;
      for (let i = 0; i < 16; i++) {
        const xx = center ? Math.round((BUFFER_W - w) / 2) : randInt(SIDE, BUFFER_W - SIDE - w);
        let top = Infinity;
        for (const r of placedRects) if (xx < r.x + r.w + GAP && xx + w + GAP > r.x) top = Math.min(top, r.y);
        needS = Math.min(needS, Math.max(0, ZONE_TOP + h + GAP - top));
      }
      const rollDist = Math.max(380, Math.min(820, (Number.isFinite(needS) ? needS : 500) + randInt(15, 45)));
      await animateScrollBuffer(rollDist);
    }
    await animateScrollBuffer(Math.max(460, h + GAP + 80));
    return commit(center ? Math.round((BUFFER_W - w) / 2) : randInt(SIDE, BUFFER_W - SIDE - w), ZONE_TOP + randInt(0, 30));
  }

  // Pick a natural non-repeating single-card slot across Left / Center / Right
  function pickOrganicSoloBox() {
    const zones = [
      { minX: 55, maxX: 155, minW: 425, maxW: 465 }, // Left-ish
      { minX: 235, maxX: 335, minW: 440, maxW: 495 }, // Center-ish
      { minX: 435, maxX: 530, minW: 425, maxW: 465 }  // Right-ish
    ];
    // Filter out zones too close to previous single card so paper never forms one straight line
    const choices = zones.filter(z => Math.abs(((z.minX + z.maxX) / 2) - lastCardX) > 125);
    const zone = choices[randInt(0, choices.length - 1)] || zones[1];
    const w = randInt(zone.minW, zone.maxW);
    const x = Math.min(BUFFER_W - w - 45, randInt(zone.minX, zone.maxX));
    const y = randInt(42, 66) + TOP_GAP;
    const h = randInt(325, 348);
    return { x, y, w, h };
  }

  function drawSmallCard(tl, cardX, cardY, g, avImg, isTap, w = 435, h = 340, giftImg = null) {
    if (g.isJoin) {
      animateTapCard(tl, cardX, cardY, w, h, g.name, avImg, 0, g.handle || g.name, { kind: "join" });
    } else if (g.isShare) {
      animateTapCard(tl, cardX, cardY, w, h, g.name, avImg, 0, g.handle || g.name, { kind: "share" });
    } else if (g.isFollow) {
      animateTapCard(tl, cardX, cardY, w, h, g.name, avImg, 0, g.handle || g.name, { kind: "follow" });
    } else if (g.isComment) {
      animateTapCard(tl, cardX, cardY, w, h, g.name, avImg, 0, g.handle || g.name, { kind: "comment", comment: g.comment || "" });
    } else if (isTap) {
      animateTapCard(tl, cardX, cardY, w, h, g.name, avImg, g.taps || 50, g.handle || g.name, { kind: "tap" });
    } else {
      animateStandardCard(tl, cardX, cardY, w, h, g.name, avImg, g.handle || g.name, { giftImg, giftName: g.gift || "Rose", count: g.count || 1 });
    }
  }

  function enqueue(g) {
    lastGiftTimestamp = Date.now();
    lastActivityTimestamp = Date.now();
    if (queue.length > 400) queue.shift();
    if (!g.avatar) {
      const mock = getNextAvatar();
      g.avatar = mock.src;
      if (!g.name) g.name = mock.name;
      if (!g.handle) g.handle = mock.handle;
    }
    if (!g.handle) {
      g.handle = String(g.name || "user").toLowerCase().replace(/\s+/g, "_");
    }
    g.isVvip = isVvip(g);
    g.isBig = isBig(g);

    // Calculate TikTok chat rank by true coin value (TOP 1, TOP 2, TOP 3, etc.)
    const coinVal = g.coins || (g.isVvip ? 1000 : (g.isBig ? 30 : (g.count || 1)));
    g.coins = coinVal;
    const trackedRank = trackUserRank(g.handle || g.name, coinVal);
    if (!g.rank) g.rank = trackedRank;
    g.rankText = `TOP ${g.rank}`;

    queue.push(g);
    showPill(`${g.name || "Viewer"} (${g.gift || "Gift"}) - added to the draw queue.`);
    processQueue();
  }

  function enqueueTap(t) {
    if (chkDrawTaps && !chkDrawTaps.checked) return;
    lastActivityTimestamp = Date.now();
    if (!t.avatar) {
      const mock = getNextAvatar();
      t.avatar = mock.src;
      if (!t.name) t.name = mock.name;
      if (!t.handle) t.handle = mock.handle;
    }
    if (!t.handle) {
      t.handle = String(t.name || "user").toLowerCase().replace(/\s+/g, "_");
    }
    t.isTap = true;
    if (tapQueue.length > 40) tapQueue.shift();
    tapQueue.push(t);
    showPill(`❤️ ${t.name || "Viewer"} tapped ${t.taps || 20} likes!`);
    processQueue();
  }

  function enqueueJoin(j) {
    if (chkDrawJoins && !chkDrawJoins.checked) return;
    lastActivityTimestamp = Date.now();
    if (!j.avatar) {
      const mock = getNextAvatar();
      j.avatar = mock.src;
      if (!j.name) j.name = mock.name;
      if (!j.handle) j.handle = mock.handle;
    }
    if (!j.handle) j.handle = String(j.name || "user").toLowerCase().replace(/\s+/g, "_");
    j.isJoin = true;
    if (joinQueue.some(item => item.handle === j.handle || item.name === j.name)) return;
    if (joinQueue.length >= 25) joinQueue.shift();
    joinQueue.push(j);
    showPill(`👋 Welcome ${j.name || "Viewer"}!`);
    processQueue();
  }

  function enqueueComment(c) {
    if (chkDrawComments && !chkDrawComments.checked) return;
    lastActivityTimestamp = Date.now();
    if (!c.avatar) {
      const mock = getNextAvatar();
      c.avatar = mock.src;
      if (!c.name) c.name = mock.name;
      if (!c.handle) c.handle = mock.handle;
    }
    if (!c.handle) c.handle = String(c.name || "user").toLowerCase().replace(/\s+/g, "_");
    c.isComment = true;
    if (commentQueue.length >= 30) commentQueue.shift();
    commentQueue.push(c);
    showPill(`💬 ${c.name || "Viewer"}: ${(c.comment || "").slice(0, 40)}`);
    processQueue();
  }

  function enqueueShare(s) {
    lastActivityTimestamp = Date.now();
    if (!s.avatar) {
      const mock = getNextAvatar();
      s.avatar = mock.src;
      if (!s.name) s.name = mock.name;
      if (!s.handle) s.handle = mock.handle;
    }
    if (!s.handle) s.handle = String(s.name || "user").toLowerCase().replace(/\s+/g, "_");
    s.isShare = true;
    if (commentQueue.length >= 30) commentQueue.shift();
    commentQueue.push(s);
    showPill(`↗️ ${s.name || "Viewer"} shared the LIVE!`);
    processQueue();
  }

  function enqueueFollow(f) {
    lastActivityTimestamp = Date.now();
    if (!f.avatar) {
      const mock = getNextAvatar();
      f.avatar = mock.src;
      if (!f.name) f.name = mock.name;
      if (!f.handle) f.handle = mock.handle;
    }
    if (!f.handle) f.handle = String(f.name || "user").toLowerCase().replace(/\s+/g, "_");
    f.isFollow = true;
    if (commentQueue.length >= 30) commentQueue.shift();
    commentQueue.push(f);
    showPill(`⭐ ${f.name || "Viewer"} followed the host!`);
    processQueue();
  }

  function canPrintIdleKind(kind) {
    if (queue.length > 0) return false;
    if (kind === "comment") return commentQueue.length > 0 && (!chkDrawComments || chkDrawComments.checked);
    if (kind === "tap") return tapQueue.length > 0 && (!chkDrawTaps || chkDrawTaps.checked);
    if (kind === "join") return joinQueue.length > 0 && (!chkDrawJoins || chkDrawJoins.checked);
    return false;
  }

  async function processQueue() {
    if (isPrinting) return;
    const hasGifts = queue.length > 0;
    if (!hasGifts && !canPrintIdleKind("comment") && !canPrintIdleKind("tap") && !canPrintIdleKind("join")) return;

    isPrinting = true;

    try {
      while (true) {
        let isTap = false;
        let g1 = null;

        // Priority: 1) Gifts (always #1) -> 2) Comments -> 3) Tappers -> 4) Welcome Joins
        if (queue.length > 0) {
          g1 = queue.shift();
          isTap = false;
        } else if (canPrintIdleKind("comment")) {
          g1 = commentQueue.shift();
          isTap = true;
        } else if (canPrintIdleKind("tap")) {
          g1 = tapQueue.shift();
          isTap = true;
        } else if (canPrintIdleKind("join")) {
          g1 = joinQueue.shift();
          isTap = true;
        } else {
          break;
        }

        const giftBacklog = queue.length;
        const totalBacklog = queue.length + commentQueue.length + tapQueue.length + joinQueue.length;

        // Balanced adaptive speed curve:
        // - Low activity / few or no orders waiting (totalBacklog <= 1): calm, slightly slower pace (~0.85x) so viewers can watch the sketching
        // - Normal activity (totalBacklog 2-4): balanced average speed (1.0x)
        // - Moderate queue (totalBacklog 5-8 or 2+ gifts): brisk 1.25x
        // - High rush (>8 items): clean ceiling at 1.5x max (never frantic or crazy)
        let speedMultiplier = 1.0;
        if (totalBacklog <= 1) {
          speedMultiplier = 0.85;
        } else if (totalBacklog <= 4) {
          speedMultiplier = 1.0;
        } else if (totalBacklog <= 8 || giftBacklog >= 2) {
          speedMultiplier = 1.25;
        } else {
          speedMultiplier = 1.5;
        }

        const effectiveSpeed = Math.max(0.6, Math.min(1.8, (speed || 1.0) * speedMultiplier));

        const tl = gsap.timeline({ onUpdate: () => markSceneDirty(true) });
        // Apply backlog acceleration to the actual card drawing (not just the return-home move)
        const baseSpeed = speed;
        speed = effectiveSpeed;

        try {
          if (g1.isVvip) {
            openRightSlot = false;
            openLeftHandle = "";
            lastRowWasPair = false;
            consecutivePairs = 0;
            lastCardX = 294;
            showPill(`👑 LEGENDARY VVIP: ${g1.name} — FOLLOW @${String(g1.handle || g1.name).replace(/^@/, '')}`);
            const [av1, crownImg, giftImg1] = await Promise.all([
              loadImg(g1.avatar, g1.name),
              loadImg("assets/vip_crown_top1.svg", "VVIP Crown"),
              loadGiftImg(g1.icon)
            ]);
            const vvipNeed = placedRects.reduce((m, r) => r.y < TOP_GAP + 735 ? Math.max(m, TOP_GAP + 735 - r.y) : m, 0);
            if (vvipNeed > 0) await animateScrollBuffer(Math.min(730, vvipNeed + 25));
            placedRects.push({ x: 0, y: TOP_GAP, w: BUFFER_W, h: 725 });
            animateVvipCard(tl, 35 + TOP_GAP, g1.name, av1, g1.rank, g1.rankText || "LEGENDARY VVIP", crownImg, g1.handle || g1.name, { giftImg: giftImg1, giftName: g1.gift || "Galaxy", count: g1.count || 1, coins: g1.coins || 1000 });
          } else if (g1.isBig) {
            openRightSlot = false;
            openLeftHandle = "";
            lastRowWasPair = false;
            consecutivePairs = 0;
            lastCardX = 294;
            showPill(`🍩 VIP (30+ Coins): ${g1.name} — FOLLOW @${String(g1.handle || g1.name).replace(/^@/, '')}`);
            const [av1, giftImg1] = await Promise.all([loadImg(g1.avatar, g1.name), loadGiftImg(g1.icon)]);
            // Smoothly roll completed sheet down enough for Big Card
            const vipNeed = placedRects.reduce((m, r) => r.y < TOP_GAP + 675 ? Math.max(m, TOP_GAP + 675 - r.y) : m, 0);
            if (vipNeed > 0) await animateScrollBuffer(Math.min(670, vipNeed + 25));
            placedRects.push({ x: 0, y: TOP_GAP, w: BUFFER_W, h: 665 });
            animateBigCard(tl, 35 + TOP_GAP, g1.name, av1, g1.handle || g1.name, "", g1.rankText || "VIP", { giftImg: giftImg1, giftName: g1.gift || "Doughnut", count: g1.count || 1, coins: g1.coins || 30 });
          } else {
            if (q.get("layout") !== "classic") {
              const hKey = String(g1.handle || g1.name || "").toLowerCase();
              let level = 1;
              if (!isTap) {
                userPrints[hKey] = (userPrints[hKey] || 0) + 1;
                level = Math.min(4, userPrints[hKey] + ((g1.count || 1) >= 10 ? 1 : 0));
              }
              const dims = cardDims(level, isTap);
              const socialPill = g1.isJoin
                ? `👋 Welcome: ${g1.name}!`
                : (g1.isShare
                  ? `↗️ ${g1.name} shared the LIVE!`
                  : (g1.isFollow
                    ? `⭐ ${g1.name} followed!`
                    : (g1.isComment ? `💬 ${g1.name}: ${(g1.comment || "").slice(0, 36)}` : `❤️ TAP HERO: ${g1.name} — ${g1.taps || 50} TAPS!`)));
              showPill(isTap ? socialPill : `🌹 Print: ${g1.name}${level > 1 ? " · supporter lvl " + level : ""}`);
              const needGiftIcon = !isTap && (g1.count || 1) >= 5;
              const [av1, giftImg1] = await Promise.all([loadImg(g1.avatar, g1.name), needGiftIcon ? loadGiftImg(g1.icon) : Promise.resolve(null)]);
              const box = await placeStandard(dims.w, dims.h, !!g1.forceSingle);
              drawSmallCard(tl, box.x, box.y, g1, av1, isTap, box.w, box.h, giftImg1);
            } else {
              // Standard gifts & Tap Heroes: organic scrapbook flow (mixes varied solo positions & uneven pairs)
              // Never locks into two rigid columns down the paper!
              const g1Handle = String(g1.handle || g1.name || "").toLowerCase();

              if (openRightSlot && !g1.forceSingle && g1Handle !== openLeftHandle) {
                // Complete the pair on the Right side with organic offset
                const xR = Math.max(openLeftRightEdge + 30, randInt(525, 560));
                const wR = Math.min(BUFFER_W - xR - 40, randInt(412, 442));
                const yR = randInt(42, 68) + TOP_GAP;
                const hR = randInt(322, 348);
                openRightSlot = false;
                openLeftHandle = "";
                lastRowWasPair = true;
                consecutivePairs++;
                lastCardX = xR;
                showPill(isTap ? `❤️ TAP HERO: ${g1.name} — ${g1.taps || 50} TAPS!` : `🌹 Print: ${g1.name}`);
                const needGiftIcon = !isTap && (g1.count || 1) >= 5;
              const [av1, giftImg1] = await Promise.all([loadImg(g1.avatar, g1.name), needGiftIcon ? loadGiftImg(g1.icon) : Promise.resolve(null)]);
                drawSmallCard(tl, xR, yR, g1, av1, isTap, wR, hR, giftImg1);
              } else {
                // Check if a different partner is waiting in queue for an optional pair row
                const partnerIdx = (!isTap && !g1.forceSingle)
                  ? queue.findIndex(item => !item.isVvip && !item.isBig && !item.forceSingle && (g1.forcePair || (String(item.handle || item.name || "").toLowerCase() !== g1Handle)))
                  : -1;

                // Allow pair rows organically (~50% after a solo row, max 1-2 pair rows before forcing an organic solo break)
                const wantPairNow = g1.forcePair || (!g1.forceSingle && consecutivePairs === 0 && (Math.random() < 0.55 || backlog > 6));

                if (wantPairNow && partnerIdx !== -1) {
                  const g2 = queue.splice(partnerIdx, 1)[0];
                  const x1 = randInt(42, 68), w1 = randInt(412, 438), y1 = randInt(42, 66) + TOP_GAP, h1 = randInt(320, 345);
                  const x2 = Math.max(x1 + w1 + 28, randInt(525, 558)), w2 = Math.min(BUFFER_W - x2 - 40, randInt(412, 438)), y2 = randInt(42, 66) + TOP_GAP, h2 = randInt(320, 345);
                  openRightSlot = false;
                  openLeftHandle = "";
                  lastRowWasPair = true;
                  consecutivePairs++;
                  lastCardX = 294;
                  showPill(`🌹 Print x2: ${g1.name} & ${g2.name}`);
                  const [av1, av2, giftImg1, giftImg2] = await Promise.all([
                    loadImg(g1.avatar, g1.name),
                    loadImg(g2.avatar, g2.name),
                    loadGiftImg(g1.icon),
                    loadGiftImg(g2.icon)
                  ]);
                  scrollBuffer(405);
                  animateStandardCard(tl, x1, y1, w1, h1, g1.name, av1, g1.handle || g1.name, { giftImg: giftImg1, giftName: g1.gift || "Rose", count: g1.count || 1 });
                  animateStandardCard(tl, x2, y2, w2, h2, g2.name, av2, g2.handle || g2.name, { giftImg: giftImg2, giftName: g2.gift || "Rose", count: g2.count || 1 });
                } else {
                  // Organic single card positioned across Left-ish / Center / Right-ish so nothing lines up in stiff tracks
                  const box = g1.forceSingle
                    ? { x: randInt(275, 315), y: randInt(45, 62) + TOP_GAP, w: 435, h: 340 }
                    : pickOrganicSoloBox();

                  // Only leave the right side open for a staggered follow-up ~50% of the time if card sits on the far left
                  const leaveRightOpen = !g1.forceSingle && consecutivePairs === 0 && box.x <= 125 && (box.x + box.w) <= 535 && Math.random() < 0.5;
                  openRightSlot = leaveRightOpen;
                  openLeftHandle = leaveRightOpen ? g1Handle : "";
                  openLeftRightEdge = box.x + box.w;
                  lastRowWasPair = false;
                  consecutivePairs = 0;
                  lastCardX = box.x;

                  showPill(isTap ? `❤️ TAP HERO: ${g1.name} — ${g1.taps || 50} TAPS!` : `🌹 Print: ${g1.name}`);
                  const needGiftIcon = !isTap && (g1.count || 1) >= 5;
              const [av1, giftImg1] = await Promise.all([loadImg(g1.avatar, g1.name), needGiftIcon ? loadGiftImg(g1.icon) : Promise.resolve(null)]);
                  scrollBuffer(405);
                  drawSmallCard(tl, box.x, box.y, g1, av1, isTap, box.w, box.h, giftImg1);
                }
              }
            }
          }

          // Return home tucked close to the top beam (z = -5.15) so the printed card below is 100% clear
          tl.to(carriageGroup.position, { x: 0, duration: 0.25 / effectiveSpeed });
          tl.to(gantryGroup.position, { z: -4.78, duration: 0.25 / effectiveSpeed }, "<");
          tl.call(() => {
            ledMat.color.setHex(0x38bdf8);
            penGlowLight.color.setHex(0x38bdf8);
            markSceneDirty(true);
          });

          speed = baseSpeed;
          await tl;
        } catch (cardErr) {
          speed = baseSpeed;
          console.error("Card drawing error (skipping gracefully):", cardErr);
        }
      }
    } catch (queueErr) {
      console.error("Queue loop error:", queueErr);
    } finally {
      isPrinting = false;
      lastActivityTimestamp = Date.now();
      hidePill();
    }
  }

  // Wake the printer for waiting comments, tappers, joins, or automatic mock data when idle
  const mockIdleComments = ["Please print me! 🔥", "Love this stream 💖", "Hello! 👋", "So cool!! ✨", "Print me next!!"];
  function enqueueMockIdleEvent() {
    if (q.get("empty") === "1") return;
    if (chkMockIdle && !chkMockIdle.checked) return;
    const mock = getNextAvatar();
    const step = mockIdleStep++ % 7;
    if (step === 0) {
      enqueue({ name: mock.name, handle: mock.handle, avatar: mock.src, gift: "Rose", count: 1 });
    } else if (step === 1 && (!chkDrawJoins || chkDrawJoins.checked)) {
      enqueueJoin({ name: mock.name, handle: mock.handle, avatar: mock.src, isJoin: true });
    } else if (step === 2 && (!chkDrawTaps || chkDrawTaps.checked)) {
      enqueueTap({ name: mock.name, handle: mock.handle, avatar: mock.src, taps: randInt(18, 95), isTap: true });
    } else if (step === 3) {
      enqueue({ name: mock.name, handle: mock.handle, avatar: mock.src, gift: "Doughnut", count: 1, coins: 30, giftType: "big" });
    } else if (step === 4 && (!chkDrawComments || chkDrawComments.checked)) {
      const msg = mockIdleComments[mockIdleStep % mockIdleComments.length];
      enqueueComment({ name: mock.name, handle: mock.handle, avatar: mock.src, comment: msg, isComment: true });
    } else if (step === 5) {
      enqueueShare({ name: mock.name, handle: mock.handle, avatar: mock.src, isShare: true });
    } else {
      enqueue({ name: mock.name, handle: mock.handle, avatar: mock.src, gift: "Galaxy", count: 1, coins: 1000, vvip: true });
    }
  }

  setInterval(() => {
    if (isPrinting) return;
    if (queue.length || commentQueue.length || tapQueue.length || joinQueue.length) {
      processQueue();
    } else if (Date.now() - lastActivityTimestamp >= 6500) {
      enqueueMockIdleEvent();
    }
  }, 1500);

  // Clear Paper Action
  function clearPaper() {
    queue.length = 0;
    tapQueue.length = 0;
    joinQueue.length = 0;
    commentQueue.length = 0;
    openRightSlot = false;
    openLeftHandle = "";
    lastRowWasPair = false;
    consecutivePairs = 0;
    lastCardX = 294;
    hideVipBanner();
    fillPaperBase(pCtx, 0, BUFFER_H);
    placedRects.length = 0;
    markPaperDirty(true);
    gsap.to(carriageGroup.position, { x: 0, duration: 0.3, onUpdate: () => markSceneDirty(true) });
    gsap.to(gantryGroup.position, { z: -4.5, duration: 0.3, onUpdate: () => markSceneDirty(true) });
    ledMat.color.setHex(0x38bdf8);
    penGlowLight.color.setHex(0x38bdf8);
    stampGroup.visible = false;
    stampGroup.position.set(2.2, 25.0, -1.8);
    markSceneDirty(true);
    hidePill();
  }

  // =========================================================================
  // 7. WEBSOCKET & BACKEND CONNECTOR (Compatible with server.py)
  // =========================================================================
  const WS_URL = (location.protocol === "https:" ? "wss://" : "ws://") + location.hostname + (location.port ? ":8765" : ":8765");
  let ws = null, retry = 1000, tiktok = "offline";
  const elDot = $("dot");
  const elStatus = $("statusText");
  const elUser = $("user");
  const btnConn = $("btnConn");

  function applyRemoteConfig(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    if (cfg.chkDrawJoins !== undefined && chkDrawJoins) chkDrawJoins.checked = !!cfg.chkDrawJoins;
    if (cfg.chkDrawComments !== undefined && chkDrawComments) chkDrawComments.checked = !!cfg.chkDrawComments;
    if (cfg.chkDrawTaps !== undefined && chkDrawTaps) chkDrawTaps.checked = !!cfg.chkDrawTaps;
    if (cfg.chkMockIdle !== undefined && chkMockIdle) chkMockIdle.checked = !!cfg.chkMockIdle;
    if (cfg.chkPencilSfx !== undefined && chkPencilSfx) chkPencilSfx.checked = !!cfg.chkPencilSfx;
    if (cfg.speed !== undefined) {
      const sp = parseFloat(cfg.speed);
      if (!isNaN(sp) && sp > 0) {
        speed = sp;
        const spEl = $("speed");
        if (spEl) spEl.value = sp;
      }
    }
    if (cfg.split !== undefined) {
      applySplit(!!cfg.split);
    }
  }

  function handleIncomingMessage(m) {
    if (!m || typeof m !== "object") return;
    if (m.type === "gift") enqueue(m);
    else if (m.type === "tap") enqueueTap(m);
    else if (m.type === "join") enqueueJoin(m);
    else if (m.type === "comment") enqueueComment(m);
    else if (m.type === "share") enqueueShare(m);
    else if (m.type === "follow") enqueueFollow(m);
    else if (m.type === "clear") clearPaper();
    else if (m.type === "config") applyRemoteConfig(m.config || m);
    else if (m.type === "status") {
      tiktok = m.tiktok;
      setStatus(true, tiktok === "connected" ? `LIVE: @${m.user}` : m.msg || "TikTok idle");
    }
  }

  const ctrlBroadcast = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("tiktok_printer_channel") : null;
  if (ctrlBroadcast) {
    ctrlBroadcast.onmessage = (ev) => {
      handleIncomingMessage(ev.data);
    };
  }

  function setStatus(local, text) {
    if (elDot) elDot.className = "dot " + (local ? (tiktok === "connected" ? "ok" : "warn") : "");
    if (elStatus) elStatus.textContent = text;
    if (btnConn) btnConn.textContent = tiktok === "offline" ? "Start" : "Stop";
  }

  function openWs() {
    try { ws = new WebSocket(WS_URL); } catch (e) { return setTimeout(openWs, retry); }
    ws.onopen = () => {
      retry = 1000;
      setStatus(true, "Local server connected");
      const urlUser = (q.get("user") || "").trim().replace(/^@/, "");
      if (urlUser) {
        if (elUser) elUser.value = urlUser;
        if (tiktok === "offline") ws.send(JSON.stringify({ type: "connect", username: urlUser }));
      }
    };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      handleIncomingMessage(m);
    };
    ws.onclose = () => {
      tiktok = "offline";
      setStatus(false, "No server - retrying…");
      setTimeout(openWs, retry);
      retry = Math.min(retry * 1.5, 8000);
    };
    ws.onerror = () => ws.close();
  }

  if (btnConn) {
    btnConn.onclick = () => {
      if (!ws || ws.readyState !== 1) {
        setStatus(false, "Local server not running - start server.py first");
        return;
      }
      if (tiktok === "offline") {
        const u = elUser.value.trim().replace(/^@/, "");
        if (!u) return elUser.focus();
        ws.send(JSON.stringify({ type: "connect", username: u }));
      } else ws.send(JSON.stringify({ type: "disconnect" }));
    };
  }

  // =========================================================================
  // 8. CONTROLS, BUTTONS & SPLIT MODE
  // =========================================================================
  const btnToggleControls = $("btnToggleControls");
  const controlsEl = $("controls");
  const btnHideControls = $("btnHideControls");
  if (btnToggleControls && controlsEl) {
    btnToggleControls.onclick = () => {
      controlsEl.classList.toggle("collapsed");
    };
  }
  if (btnHideControls) {
    btnHideControls.onclick = () => {
      document.body.classList.add("nocontrols");
      try { localStorage.setItem("overlay_nocontrols", "1"); } catch (_) {}
    };
  }

  if ($("btnTestPair")) {
    $("btnTestPair").onclick = () => {
      const mock1 = getNextAvatar();
      const mock2 = getNextAvatar();
      enqueue({ name: mock1.name, avatar: mock1.src, gift: "Rose", count: 1, forcePair: true });
      enqueue({ name: mock2.name, avatar: mock2.src, gift: "Rose", count: 1, forcePair: true });
    };
  }
  if ($("btnTestSingle")) {
    $("btnTestSingle").onclick = () => {
      const mock = getNextAvatar();
      enqueue({ name: mock.name, avatar: mock.src, gift: "Rose", count: 1, forceSingle: true });
    };
  }
  if ($("btnTest")) {
    $("btnTest").onclick = () => {
      const mock = getNextAvatar();
      enqueue({ name: mock.name, avatar: mock.src, gift: "Rose", count: 1 });
    };
  }
  if ($("btnTestBig")) {
    $("btnTestBig").onclick = () => {
      enqueue({ name: "Dek_$LM@", handle: "dek_slm", avatar: "avatars/dek_slm.jpg", gift: "Doughnut", count: 1, coins: 30, giftType: "big" });
    };
  }
  if ($("btnVvip")) {
    $("btnVvip").onclick = () => {
      enqueue({ name: "Simba Fx", handle: "simba_fx", avatar: "avatars/simba_fx.jpg", gift: "Galaxy", count: 1, coins: 1000, vvip: true });
    };
  }
  if ($("btnTop1")) {
    $("btnTop1").onclick = () => {
      enqueue({ name: "Ronaldo", handle: "cristiano_ronaldo", avatar: "avatars/top1_man.jpg", gift: "TikTok Universe", count: 1, coins: 44999, vvip: true, rank: 1, rankText: "TOP 1" });
    };
  }
  if ($("btnTestTap")) {
    $("btnTestTap").onclick = () => {
      const mock = getNextAvatar();
      enqueueTap({ name: mock.name, handle: mock.handle, avatar: mock.src, taps: 50, isTap: true });
    };
  }
  if ($("btnTestJoin")) {
    $("btnTestJoin").onclick = () => {
      const mock = getNextAvatar();
      enqueueJoin({ name: mock.name, handle: mock.handle, avatar: mock.src, isJoin: true });
    };
  }
  if ($("btnTestComment")) {
    const sampleComments = ["Please print me! 🔥", "Love this stream 💖", "Hello from Kenya! 👋", "So cool!! ✨", "Me next please!!"];
    let cIdx = 0;
    $("btnTestComment").onclick = () => {
      const mock = getNextAvatar();
      const msg = sampleComments[cIdx++ % sampleComments.length];
      enqueueComment({ name: mock.name, handle: mock.handle, avatar: mock.src, comment: msg, isComment: true });
    };
  }
  if (q.get("demo") === "top1") {
    setTimeout(() => {
      if ($("btnTop1")) $("btnTop1").click();
    }, 500);
  }
  if ($("btnClear")) $("btnClear").onclick = clearPaper;

  // Split Video & Background Music Controls (only loads/decodes video when Split Mode is active)
  const musicInput = $("musicInput");
  const btnPickMusic = $("btnPickMusic");
  const bgMusic = new Audio();
  bgMusic.loop = true;
  bgMusic.volume = 0.45;
  if (q.get("music")) {
    bgMusic.src = q.get("music");
    bgMusic.play().catch(() => { });
  }
  if (q.get("video") && robloxVideo) {
    robloxVideo.dataset.src = q.get("video");
  }

  if (robloxVideo) {
    robloxVideo.onplaying = () => { if (robloxPlaceholder) robloxPlaceholder.style.display = "none"; };
  }
  function applySplit(val) {
    isSplit = !!val;
    document.body.classList.toggle("split", isSplit);
    if (chkSplit) chkSplit.checked = isSplit;
    if (robloxVideo) {
      if (isSplit) {
        if (!robloxVideo.getAttribute("src") && robloxVideo.dataset.src) {
          robloxVideo.src = robloxVideo.dataset.src;
        }
        robloxVideo.play().catch(() => { robloxVideo.muted = true; robloxVideo.play().catch(() => { }); });
      } else {
        robloxVideo.pause();
      }
    }
    setTimeout(resizeRenderer, 50);
  }
  if (chkSplit) chkSplit.onchange = () => applySplit(chkSplit.checked);

  // Choose Custom Video (Roblox gameplay, Campfire, etc.)
  if (btnPickVideo && videoInput) btnPickVideo.onclick = () => videoInput.click();
  if (btnBrowseVideo && videoInput) btnBrowseVideo.onclick = () => videoInput.click();
  if (videoInput && robloxVideo) {
    videoInput.onchange = () => {
      const file = videoInput.files && videoInput.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      robloxVideo.src = url;
      robloxVideo.dataset.src = url;
      if (robloxPlaceholder) robloxPlaceholder.style.display = "none";
      applySplit(true);
      robloxVideo.play().catch(() => { });
    };
  }

  // Choose Background Music (MP3 / WAV / audio loop)
  if (btnPickMusic && musicInput) btnPickMusic.onclick = () => musicInput.click();
  if (musicInput) {
    musicInput.onchange = () => {
      const file = musicInput.files && musicInput.files[0];
      if (!file) return;
      bgMusic.src = URL.createObjectURL(file);
      bgMusic.muted = false;
      bgMusic.play().catch(() => { });
      if (btnMuteVideo) btnMuteVideo.textContent = "🔊 Sound";
      if (btnPickMusic) btnPickMusic.textContent = "🎵 Playing";
    };
  }

  // Mute / Unmute Toggle (controls both Split Video sound and Background Music)
  if (btnMuteVideo) {
    btnMuteVideo.onclick = () => {
      const currentlyMuted = robloxVideo ? robloxVideo.muted : bgMusic.muted;
      const nextMuted = !currentlyMuted;
      if (robloxVideo) robloxVideo.muted = nextMuted;
      bgMusic.muted = nextMuted;
      if (!nextMuted && bgMusic.src && bgMusic.paused) bgMusic.play().catch(() => { });
      btnMuteVideo.textContent = nextMuted ? "🔇 Muted" : "🔊 Sound";
    };
  }

  applySplit(isSplit);

  // =========================================================================
  // 9. ON-DEMAND ANIMATION LOOP & INIT (0% GPU/CPU when idle, 30 FPS when printing)
  // =========================================================================
  let lastFrameTime = 0;
  const targetFrameInterval = 1000 / 30; // 30 FPS cap during active printing (matches OBS stream FPS)
  function animate(timestamp = 0) {
    requestAnimationFrame(animate);
    if (document.hidden) return;
    if (timestamp - lastFrameTime < targetFrameInterval - 1) return;

    // Throttled canvas texture upload: max ~20 FPS texture bus transfer
    if (paperDirty && (timestamp - lastTexUpload >= (BUF_SCALE > 1.2 ? 64 : 48))) {
      paperTexture.needsUpdate = true;
      paperDirty = false;
      sceneDirty = true;
      lastTexUpload = timestamp;
    }

    // Zero-load idle: skip WebGL rendering entirely when nothing in the scene has changed
    if (!sceneDirty && !isPrinting) return;

    lastFrameTime = timestamp;
    sceneDirty = false;
    renderer.render(scene, camera);
  }

  resizeRenderer();
  animate();
  openWs();

  // Populate initial batch of cards on load only if explicitly requested (?init=1 or ?vip / ?top1)
  if (q.get("init") === "1" || q.has("vip") || q.has("top1")) {
    (async () => {
      if (q.has("vip") || q.has("top1")) {
        // Render VIP TOP 1 Card mid-print (matching Reference 1: media_1794389722400_8825aeff.png)
        const [ronaldo, crownSvg, couple, ever2, lami] = await Promise.all([
          loadImg("avatars/top1_man.jpg", "Ronaldo"),
          loadImg("assets/vip_crown_top1.svg", "VIP Crown"),
          loadImg("avatars/couple.jpg", "#evermendoza.07"),
          loadImg("avatars/evermendoza2.jpg", "#evermendoza.07"),
          loadImg("avatars/lami.jpg", "Lami¿?")
        ]);

        const w = 680, h = 510;
        const x = (BUFFER_W - w) / 2;
        const cx = BUFFER_W / 2;
        const y = 145;
        const cy = y + 215;
        const r = 95;

        // 1. Top line with corner ticks (generous margins, width = 680 on 1024 buffer)
        pCtx.strokeStyle = "#1c1917";
        pCtx.lineWidth = 4.5;
        pCtx.beginPath();
        pCtx.moveTo(x, y + 18);
        pCtx.lineTo(x, y);
        pCtx.lineTo(x + w, y);
        pCtx.lineTo(x + w, y + 18);
        pCtx.stroke();

        // 2. Avatar Photo
        pCtx.save();
        pCtx.beginPath();
        pCtx.arc(cx, cy, r, 0, Math.PI * 2);
        pCtx.clip();
        if (ronaldo) drawAvatarCover(pCtx, ronaldo, cx, cy, r);
        pCtx.restore();

        // 3. Ornate Royal Crown, Flaming Wings, and TOP 1 Plaque
        if (crownSvg) {
          const scale = (r * 2) / 196;
          const sw = 500 * scale;
          const sh = 380 * scale;
          pCtx.drawImage(crownSvg, cx - 250 * scale, cy - 210 * scale, sw, sh);
        } else {
          drawVipCrownOrnament(pCtx, cx, cy, r, "TOP 1");
        }

        // If completed mode requested (?vip=done), also enclose frame and stamp VIP
        if (q.get("vip") === "done") {
          // Cursive script
          pCtx.save();
          pCtx.translate(x + 36, cy + 145);
          pCtx.rotate(-0.06);
          pCtx.font = "italic bold 32px cursive, sans-serif";
          pCtx.fillStyle = "#dc2626";
          pCtx.textAlign = "left";
          pCtx.fillText("thank you! 💖", 0, 0);
          pCtx.restore();

          // User name
          pCtx.font = "900 36px sans-serif";
          pCtx.fillStyle = "#1c1917";
          pCtx.textAlign = "center";
          pCtx.fillText("♡ Ronaldo ♡", cx, cy + 205);

          // Enclose frame
          pCtx.strokeStyle = "#1c1917";
          pCtx.lineWidth = 4.5;
          pCtx.strokeRect(x, y, w, h);

          // Red VIP Stamp
          pCtx.save();
          pCtx.translate(x + w - 165, cy + 125);
          pCtx.rotate(0.04);
          pCtx.strokeStyle = "#dc2626";
          pCtx.lineWidth = 4;
          pCtx.strokeRect(0, 0, 130, 48);
          pCtx.font = "900 28px 'Impact', 'Arial Black', sans-serif";
          pCtx.fillStyle = "#dc2626";
          pCtx.textAlign = "center";
          pCtx.fillText("VIP", 65, 34);
          pCtx.restore();
        }

        // Background rows below (scrolled down)
        const y2 = y + h + 120;
        const wStd = 435, hStd = 340;
        const x2L = 50, x2R = 539;
        pCtx.strokeStyle = "#1c1917";
        pCtx.lineWidth = 4;
        pCtx.strokeRect(x2L, y2, wStd, hStd);
        pCtx.strokeRect(x2R, y2, wStd, hStd);

        placedRects.push({ x, y, w, h });
        placedRects.push({ x: x2L, y: y2, w: wStd, h: hStd });
        placedRects.push({ x: x2R, y: y2, w: wStd, h: hStd });

        markPaperDirty(true);
        // Park carriage right at the laurel crest (cx, cy + r + 15) exactly matching Reference 1!
        setPenPosition(cx, cy + r + 15);
        ledMat.color.setHex(0xef4444);
        penGlowLight.color.setHex(0xf43f5e);
        return;
      }

      const [ever, couple, ever2, lami] = await Promise.all([
        loadImg("avatars/evermendoza.jpg", "#evermendoza.07"),
        loadImg("avatars/couple.jpg", "#evermendoza.07"),
        loadImg("avatars/evermendoza2.jpg", "#evermendoza.07"),
        loadImg("avatars/lami.jpg", "Lami¿?")
      ]);

      // Row 1 (Top centered card matching "v"): #evermendoza.07
      const w = 435, h = 340;
      const x1 = (BUFFER_W - w) / 2, y1 = 170;
      pCtx.strokeStyle = "#1c1917";
      pCtx.lineWidth = 4;
      pCtx.strokeRect(x1, y1, w, h);

      const cx1 = x1 + w / 2, cy1 = y1 + 148, r1 = 132;
      pCtx.save();
      pCtx.beginPath();
      pCtx.arc(cx1, cy1, r1, 0, Math.PI * 2);
      pCtx.clip();
      if (ever) drawAvatarCover(pCtx, ever, cx1, cy1, r1);
      pCtx.restore();

      pCtx.beginPath();
      pCtx.arc(cx1, cy1, r1, 0, Math.PI * 2);
      pCtx.strokeStyle = "#1c1917";
      pCtx.lineWidth = 4;
      pCtx.stroke();

      pCtx.font = "italic bold 25px sans-serif";
      pCtx.fillStyle = "#1c1917";
      pCtx.textAlign = "center";
      pCtx.fillText("♡ #evermendoza.07 ♡", cx1, y1 + h - 22);

      // Row 2 (Two cards side-by-side matching "v"): Couple (left) & #evermendoza.07 (right)
      const y2 = 550;
      // Left Card
      const x2L = 50;
      pCtx.strokeStyle = "#1c1917";
      pCtx.lineWidth = 4;
      pCtx.strokeRect(x2L, y2, w, h);

      const cx2L = x2L + w / 2, cy2L = y2 + 148;
      pCtx.save();
      pCtx.beginPath();
      pCtx.arc(cx2L, cy2L, r1, 0, Math.PI * 2);
      pCtx.clip();
      if (couple) drawAvatarCover(pCtx, couple, cx2L, cy2L, r1);
      pCtx.restore();

      pCtx.beginPath();
      pCtx.arc(cx2L, cy2L, r1, 0, Math.PI * 2);
      pCtx.strokeStyle = "#1c1917";
      pCtx.lineWidth = 4;
      pCtx.stroke();

      pCtx.font = "italic bold 25px sans-serif";
      pCtx.fillStyle = "#1c1917";
      pCtx.textAlign = "center";
      pCtx.fillText("♡ 🌹 🌹 ♡", cx2L, y2 + h - 22);

      // Right Card
      const x2R = 539;
      pCtx.strokeStyle = "#1c1917";
      pCtx.lineWidth = 4;
      pCtx.strokeRect(x2R, y2, w, h);

      const cx2R = x2R + w / 2, cy2R = y2 + 148;
      pCtx.save();
      pCtx.beginPath();
      pCtx.arc(cx2R, cy2R, r1, 0, Math.PI * 2);
      pCtx.clip();
      if (ever2) drawAvatarCover(pCtx, ever2, cx2R, cy2R, r1);
      pCtx.restore();

      pCtx.beginPath();
      pCtx.arc(cx2R, cy2R, r1, 0, Math.PI * 2);
      pCtx.strokeStyle = "#1c1917";
      pCtx.lineWidth = 4;
      pCtx.stroke();

      pCtx.font = "italic bold 25px sans-serif";
      pCtx.fillStyle = "#1c1917";
      pCtx.textAlign = "center";
      pCtx.fillText("♡ #evermendoza.07 ♡", cx2R, y2 + h - 22);

      // Row 3 (Rolling over the curved front edge matching "v"): Lami¿?
      const y3 = 930;
      const x3 = (BUFFER_W - w) / 2;
      pCtx.strokeStyle = "#1c1917";
      pCtx.lineWidth = 4;
      pCtx.strokeRect(x3, y3, w, h);

      const cx3 = x3 + w / 2, cy3 = y3 + 148;
      pCtx.save();
      pCtx.beginPath();
      pCtx.arc(cx3, cy3, r1, 0, Math.PI * 2);
      pCtx.clip();
      if (lami) drawAvatarCover(pCtx, lami, cx3, cy3, r1);
      pCtx.restore();

      pCtx.beginPath();
      pCtx.arc(cx3, cy3, r1, 0, Math.PI * 2);
      pCtx.strokeStyle = "#1c1917";
      pCtx.lineWidth = 4;
      pCtx.stroke();

      pCtx.font = "italic bold 25px sans-serif";
      pCtx.fillStyle = "#1c1917";
      pCtx.textAlign = "center";
      pCtx.fillText("♡ Lami¿? 🌹 🍒 ♡", cx3, y3 + h - 22);

      placedRects.push({ x: x1, y: y1, w, h });
      placedRects.push({ x: x2L, y: y2, w, h });
      placedRects.push({ x: x2R, y: y2, w, h });
      placedRects.push({ x: x3, y: y3, w, h });

      markPaperDirty(true);
      // Park carriage neatly on the top edge of Card 1 hovering above the avatar (matching reference "v")
      setPenPosition(cx1, y1 + 15);
      ledMat.color.setHex(0xef4444);
      penGlowLight.color.setHex(0xf43f5e);
    })();
  }
})();