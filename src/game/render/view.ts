import {
  Color, DirectionalLight, Fog, HemisphereLight, IcosahedronGeometry, InstancedMesh, MeshLambertMaterial,
  Object3D, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from 'three';
import { wrapAngle, type CarState } from '../../sim/car.ts';
import { PLAYER, type Race } from '../../sim/race.ts';
import { pointAt, type Track } from '../../sim/track.ts';
import type { CarModel, Models } from './models.ts';
import { createScenery } from './scenery.ts';
import { createTrackMesh } from './trackMesh.ts';

const MAX_PIXEL_RATIO = 2;
const MIN_PIXEL_RATIO = 0.75;
const SLOW_FRAME_MS = 19;
const QUALITY_CHECK_FRAMES = 120;
/** Longer frames are loading or a hidden tab, not a slow graphics card. */
const HICCUP_SECONDS = 0.08;
const GOOD_CHECKS_TO_RECOVER = 6;
const MAX_RECOVERIES = 4;
const SHADOW_RANGE = 48;
const SUN_OFFSET = new Vector3(-38, 62, -30);
const PUFFS = 72;
const PUFF_LIFE = 0.75;
const WHEEL_RADIUS = 0.45;

export type CameraMode = 'chase' | 'orbit';

interface Pose {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
}

function blendPose(track: Track, a: CarState, b: CarState, t: number): Pose {
  const s = b.s;
  const here = pointAt(track, s);
  const ahead = pointAt(track, s + 4);
  const alongRoad = Math.cos(wrapAngle(b.heading - Math.atan2(here.tx, here.tz)));
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    y: here.y,
    heading: a.heading + wrapAngle(b.heading - a.heading) * t,
    pitch: -Math.atan2(ahead.y - here.y, 4) * alongRoad,
  };
}

/** Low-poly smoke and dust. A fixed pool, so nothing is allocated while racing. */
function createPuffs(scene: Scene) {
  const material = new MeshLambertMaterial({ color: '#ffffff', transparent: true, opacity: 0.75 });
  const mesh = new InstancedMesh(new IcosahedronGeometry(1, 0), material, PUFFS);
  mesh.frustumCulled = false;
  const puffs = Array.from({ length: PUFFS }, () => ({ x: 0, y: 0, z: 0, age: PUFF_LIFE, size: 1 }));
  const dummy = new Object3D();
  const smoke = new Color('#f2f2f2');
  const dust = new Color('#dcc08a');
  for (let i = 0; i < PUFFS; i += 1) mesh.setColorAt(i, smoke);
  scene.add(mesh);
  let cursor = 0;
  return {
    emit(x: number, y: number, z: number, dusty: boolean): void {
      const p = puffs[cursor]!;
      p.x = x + (Math.random() - 0.5) * 0.6;
      p.y = y + 0.25;
      p.z = z + (Math.random() - 0.5) * 0.6;
      p.age = 0;
      p.size = 0.2 + Math.random() * 0.22;
      mesh.setColorAt(cursor, dusty ? dust : smoke);
      mesh.instanceColor!.needsUpdate = true;
      cursor = (cursor + 1) % PUFFS;
    },
    update(dt: number): void {
      puffs.forEach((p, i) => {
        p.age = Math.min(PUFF_LIFE, p.age + dt);
        const life = p.age / PUFF_LIFE;
        p.y += dt * 1.4;
        dummy.position.set(p.x, p.y, p.z);
        dummy.scale.setScalar(life >= 1 ? 0 : p.size * (1 + life * 1.8) * (1 - life * life));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

export async function createView(canvas: HTMLCanvasElement, track: Track, models: Models) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const bestRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
  let pixelRatio = bestRatio;

  const scene = new Scene();
  scene.fog = new Fog('#bfe3df', 170, 520);
  const camera = new PerspectiveCamera(60, 1, 0.5, 1000);
  scene.add(new HemisphereLight('#dff4ff', '#9fb98a', 2.1));
  const sun = new DirectionalLight('#fff0d0', 2.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -SHADOW_RANGE;
  sun.shadow.camera.right = SHADOW_RANGE;
  sun.shadow.camera.top = SHADOW_RANGE;
  sun.shadow.camera.bottom = -SHADOW_RANGE;
  sun.shadow.camera.far = 180;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  const scenery = createScenery(track, models);
  scene.add(scenery.group, scenery.backdrop, createTrackMesh(track));
  models.cars.forEach((c) => scene.add(c.root));
  const puffs = createPuffs(scene);

  const eye = new Vector3();
  const look = new Vector3();
  const spin = models.cars.map(() => 0);
  const lean = models.cars.map(() => 0);
  const dive = models.cars.map(() => 0);
  let viewAngle: number | null = null;
  let shake = 0;
  let clock = 0;

  function resize(): void {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (w === 0 || h === 0) return;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  let frames = 0;
  let frameTotal = 0;
  let slowChecks = 0;
  let goodChecks = 0;
  let recoveries = 0;
  let fps = 0;
  /** Lowers the resolution when the laptop cannot hold 60 frames per second. */
  function watchQuality(dt: number): void {
    if (dt === 0 || dt > HICCUP_SECONDS) return;
    frames += 1;
    frameTotal += dt * 1000;
    if (frames < QUALITY_CHECK_FRAMES) return;
    const average = frameTotal / frames;
    fps = Math.round(1000 / average);
    frames = 0;
    frameTotal = 0;
    slowChecks = average > SLOW_FRAME_MS ? slowChecks + 1 : 0;
    goodChecks = average > SLOW_FRAME_MS ? 0 : goodChecks + 1;
    // Smooth for a while: the slow patch was probably another program, so try sharper again.
    if (goodChecks >= GOOD_CHECKS_TO_RECOVER && pixelRatio < bestRatio && recoveries < MAX_RECOVERIES) {
      goodChecks = 0;
      recoveries += 1;
      pixelRatio = Math.min(bestRatio, pixelRatio + 0.25);
      resize();
    }
    // One slow stretch can be another program, two in a row is the graphics card.
    if (slowChecks >= 2 && pixelRatio > MIN_PIXEL_RATIO) {
      slowChecks = 0;
      pixelRatio = Math.max(MIN_PIXEL_RATIO, pixelRatio - 0.25);
      resize();
    }
  }

  function drawCar(model: CarModel, i: number, state: CarState, previous: CarState, pose: Pose, dt: number): void {
    model.root.position.set(pose.x, pose.y, pose.z);
    model.root.rotation.set(pose.pitch, pose.heading, 0, 'YXZ');
    const ease = 1 - Math.exp(-8 * dt);
    const sideForce = state.yawRate * state.speed;
    lean[i]! += (sideForce * 0.0042 - lean[i]!) * ease;
    const push = (state.speed - previous.speed) * 60;
    dive[i]! += (Math.max(-0.07, Math.min(0.07, -push * 0.0026)) - dive[i]!) * ease;
    model.body.rotation.set(dive[i]!, 0, lean[i]!);
    spin[i]! += (state.speed * dt) / WHEEL_RADIUS;
    model.wheels.forEach((w) => w.rotation.set(spin[i]!, 0, 0));
    const wheelTurn = Math.max(-0.45, Math.min(0.45, (state.yawRate * 9) / Math.max(6, Math.abs(state.speed))));
    model.frontWheels.forEach((w) => w.rotation.set(spin[i]!, wheelTurn, 0));

    const dusty = state.offRoad && Math.abs(state.speed) > 8;
    if ((state.slip > 3.4 || dusty) && Math.random() < dt * 45) {
      puffs.emit(pose.x - Math.sin(pose.heading) * 1.6, pose.y, pose.z - Math.cos(pose.heading) * 1.6, dusty);
    }
  }

  function chase(pose: Pose, car: CarState, dt: number): void {
    viewAngle = viewAngle === null ? pose.heading : viewAngle + wrapAngle(pose.heading - viewAngle) * (1 - Math.exp(-5.5 * dt));
    const pace = Math.min(1, Math.max(0, car.speed) / 62);
    const back = 8.2 + pace * 1.6;
    const behind = pointAt(track, car.s - back * 0.9);
    eye.set(pose.x - Math.sin(viewAngle) * back, Math.max(pose.y, behind.y) + 3.7 - pace * 0.35, pose.z - Math.cos(viewAngle) * back);
    look.set(pose.x + Math.sin(viewAngle) * 7, pose.y + 1.5, pose.z + Math.cos(viewAngle) * 7);
    shake = Math.max(0, shake - dt * 2.4);
    const jolt = shake * shake * 0.5;
    camera.position.set(eye.x + (Math.random() - 0.5) * jolt, eye.y + (Math.random() - 0.5) * jolt, eye.z + (Math.random() - 0.5) * jolt);
    camera.lookAt(look);
    const fov = 58 + pace * pace * 17;
    if (Math.abs(camera.fov - fov) > 0.02) {
      camera.fov += (fov - camera.fov) * (1 - Math.exp(-4 * dt));
      camera.updateProjectionMatrix();
    }
  }

  function orbit(pose: Pose): void {
    viewAngle = null;
    const a = pose.heading + 0.6 + clock * 0.06;
    camera.position.set(pose.x + Math.sin(a) * 15, pose.y + 4.6, pose.z + Math.cos(a) * 15);
    look.set(pose.x, pose.y + 2.6, pose.z);
    camera.lookAt(look);
  }

  function draw(race: Race, mode: CameraMode, dt: number): void {
    clock += dt;
    const t = race.blend();
    const cars = race.cars();
    let focus: Pose | null = null;
    cars.forEach((car, i) => {
      const pose = blendPose(track, car.previous, car.state, t);
      drawCar(models.cars[i]!, i, car.state, car.previous, pose, dt);
      if (i === PLAYER) focus = pose;
    });
    const player = focus! as Pose;
    if (mode === 'chase') chase(player, cars[PLAYER]!.state, dt);
    else orbit(player);

    puffs.update(dt);
    scenery.update(clock);
    scenery.backdrop.position.set(camera.position.x, 0, camera.position.z);
    const reach = mode === 'chase' ? 26 : 0;
    sun.target.position.set(player.x + Math.sin(player.heading) * reach, player.y, player.z + Math.cos(player.heading) * reach);
    sun.position.copy(sun.target.position).add(SUN_OFFSET);
    renderer.render(scene, camera);
    watchQuality(dt);
  }

  await renderer.compileAsync(scene, camera);
  return {
    draw,
    /** Shakes the camera after a crash. */
    jolt(strength: number): void {
      shake = Math.min(1, Math.max(shake, strength));
    },
    stats: () => ({ fps, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, pixelRatio }),
  };
}

export type View = Awaited<ReturnType<typeof createView>>;
