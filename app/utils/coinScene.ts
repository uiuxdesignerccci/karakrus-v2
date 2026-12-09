import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { coinPose } from "./coinMotion";
import type { Room, Side } from "../../shared/types/game";

export function createCoinScene(
  canvas: HTMLCanvasElement,
  context: WebGL2RenderingContext,
  faces: Record<Side, HTMLImageElement>,
) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    context,
    antialias: true,
    powerPreference: "low-power",
  });
  const resources: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(resource: T): T => {
    resources.push(resource);
    return resource;
  };
  const dispose = () => {
    for (const resource of resources.reverse()) resource.dispose();
    resources.length = 0;
    renderer.dispose();
    renderer.forceContextLoss();
  };
  try {
    renderer.setPixelRatio(
      Math.min(
        window.devicePixelRatio || 1,
        window.innerWidth <= 860 ? 1.25 : 1.5,
      ),
    );
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#150d25");
    scene.fog = new THREE.Fog("#150d25", 12, 32);
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    const environment = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    try {
      scene.environment = keep(pmrem.fromScene(environment, 0.04)).texture;
    } finally {
      environment.dispose();
      pmrem.dispose();
    }
    scene.environmentIntensity = 0.8;
    scene.add(new THREE.HemisphereLight("#efe1ff", "#23122e", 0.7));
    const key = new THREE.DirectionalLight("#fff0d3", 2.6);
    key.position.set(-3, 7, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(
      window.innerWidth <= 860 ? 512 : 1024,
      window.innerWidth <= 860 ? 512 : 1024,
    );
    Object.assign(key.shadow.camera, {
      left: -6,
      right: 6,
      top: 5,
      bottom: -5,
      near: 0.1,
      far: 20,
    });
    key.shadow.normalBias = 0.035;
    key.shadow.bias = -0.00015;
    scene.add(key);
    resources.push({ dispose: () => key.shadow.dispose() });
    const rimLight = new THREE.DirectionalLight("#aaafff", 2.5);
    rimLight.position.set(4, 4, -5);
    scene.add(rimLight);

    function texture(
      draw: (ctx: CanvasRenderingContext2D, size: number) => void,
      size = 512,
    ) {
      const source = document.createElement("canvas");
      source.width = source.height = size;
      const ctx = source.getContext("2d");
      if (!ctx) throw new Error("Canvas drawing is unavailable.");
      draw(ctx, size);
      return keep(new THREE.CanvasTexture(source));
    }
    const felt = texture((ctx, size) => {
      const pixels = ctx.createImageData(size, size);
      for (let i = 0; i < pixels.data.length; i += 4) {
        const shade = 100 + ((i * 13 + (i >>> 4) * 17) % 80);
        pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = shade;
        pixels.data[i + 3] = 255;
      }
      ctx.putImageData(pixels, 0, 0);
    }, 128);
    felt.wrapS = felt.wrapT = THREE.RepeatWrapping;
    felt.repeat.set(180, 180);
    const floor = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(180, 180)),
      keep(
        new THREE.MeshStandardMaterial({
          color: "#241131",
          roughness: 1,
          map: felt,
          bumpMap: felt,
          bumpScale: 0.025,
        }),
      ),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const faceMaterial = (side: Side) => {
      const artwork = texture((ctx, size) =>
        ctx.drawImage(faces[side], 0, 0, size, size),
      );
      artwork.colorSpace = THREE.SRGBColorSpace;
      return keep(
        new THREE.MeshBasicMaterial({
          map: artwork,
          // The SVG already shades its faces; preserve its palette under the scene lights.
          toneMapped: false,
        }),
      );
    };
    const edgeTexture = texture((ctx, size) => {
      ctx.fillStyle = "#c86400";
      ctx.fillRect(0, 0, size, size / 2);
      ctx.fillStyle = "#1a4fb5";
      ctx.fillRect(0, size / 2, size, size / 2);
    }, 64);
    edgeTexture.colorSpace = THREE.SRGBColorSpace;
    const edge = keep(
      new THREE.MeshStandardMaterial({
        map: edgeTexture,
        metalness: 0.65,
        roughness: 0.32,
      }),
    );
    const bodyGeometry = keep(new THREE.CylinderGeometry(0.64, 0.64, 0.15, 80));
    const materials = [edge, faceMaterial("kara"), faceMaterial("krus")];
    const ridgeGeometry = keep(new THREE.BoxGeometry(0.018, 0.13, 0.025));

    function coin() {
      const group = new THREE.Group();
      const body = new THREE.Mesh(bodyGeometry, materials);
      body.castShadow = true;
      group.add(body);
      const ridges = new THREE.InstancedMesh(ridgeGeometry, edge, 80);
      const placement = new THREE.Object3D();
      for (let i = 0; i < 80; i++) {
        const angle = (i * Math.PI) / 40;
        placement.position.set(
          Math.sin(angle) * 0.635,
          0,
          Math.cos(angle) * 0.635,
        );
        placement.rotation.y = angle;
        placement.updateMatrix();
        ridges.setMatrixAt(i, placement.matrix);
      }
      keep(ridges);
      group.add(ridges);
      scene.add(group);
      return group;
    }
    const coins = [coin(), coin(), coin()];
    const shadowTexture = texture((ctx, size) => {
      const gradient = ctx.createRadialGradient(
        size / 2,
        size / 2,
        0,
        size / 2,
        size / 2,
        size / 2,
      );
      gradient.addColorStop(0, "#00000090");
      gradient.addColorStop(1, "#00000000");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
    }, 64);
    const shadowGeometry = keep(new THREE.PlaneGeometry(2.2, 2.2));
    const shadows = coins.map(() => {
      const shadow = new THREE.Mesh(
        shadowGeometry,
        keep(
          new THREE.MeshBasicMaterial({
            map: shadowTexture,
            transparent: true,
            depthWrite: false,
          }),
        ),
      );
      shadow.rotation.x = -Math.PI / 2;
      scene.add(shadow);
      return shadow;
    });
    const point = new THREE.Vector3();
    const spinAxis = new THREE.Vector3(0, 1, 0);
    const spinRotation = new THREE.Quaternion();
    let compact = false;
    function resize(width: number, height: number) {
      const pixelRatio = Math.min(
        window.devicePixelRatio || 1,
        window.innerWidth <= 860 ? 1.25 : 1.5,
      );
      if (renderer.getPixelRatio() !== pixelRatio)
        renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      compact = height < 80;
      const distance = compact
        ? 4.4 / (Math.tan(THREE.MathUtils.degToRad(16)) * camera.aspect)
        : Math.max(
            7,
            3.65 / (Math.tan(THREE.MathUtils.degToRad(16)) * camera.aspect),
          );
      const targetHeight = compact ? 0.25 : 0.65;
      camera.position.set(0, targetHeight + distance * 0.46, distance * 0.888);
      camera.lookAt(0, targetHeight, 0);
      camera.updateProjectionMatrix();
    }
    return {
      resize,
      draw(room: Room, at: number, reducedMotion: boolean) {
        const poses = coins.map((mesh, i) => {
          const pose = coinPose(room, i, at, reducedMotion);
          const size = compact ? 0.6 : 1;
          const y = compact
            ? (pose.y - pose.height) * size +
              pose.height * (pose.motion === "dropping" ? 0.3 : 0.045)
            : pose.y;
          const z = compact ? pose.z * 0.1 : pose.z;
          mesh.scale.setScalar(size);
          mesh.position.set(pose.x, y, z);
          mesh.rotation.set(pose.rx, pose.yaw, 0, "YXZ");
          mesh.quaternion.multiply(
            spinRotation.setFromAxisAngle(spinAxis, pose.spin),
          );
          const shadow = shadows[i]!;
          shadow.position.set(pose.x, 0.004, z);
          shadow.scale.setScalar(size * (1 + pose.height * 0.12));
          shadow.material.opacity = Math.max(0.18, 0.75 - pose.height * 0.2);
          point.set(pose.x, 0, pose.z + 0.75).project(camera);
          return {
            ...pose,
            labelX: (point.x + 1) * 50,
            labelY: Math.min(85, (1 - point.y) * 50),
          };
        });
        renderer.render(scene, camera);
        return { poses, calls: renderer.info.render.calls };
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
