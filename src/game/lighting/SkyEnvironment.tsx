"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  BackSide,
  Color,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  Vector3,
  type WebGLRenderTarget,
} from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { ambient } from "@/game/ambient/ambientState";
import { EVENINGS } from "@/game/evening/evenings";
import { useEveningStore } from "@/store/eveningStore";
import {
  ENVIRONMENT,
  GOLDEN_HOUR as G,
  DUSK,
  lightProgress,
  sunDirectionAt,
} from "./lightingConfig";

/** Light progress (0..1) the sun must move before the environment is drawn again. */
const REFRESH_STEP = 0.02;

/**
 * Soft image-based light from tonight's own sky. A copy of the sky (sunset glow on one side,
 * cooler blue on the other, earth below) is blurred into an environment map, so models and
 * textured surfaces pick up colour from the direction they face, not just the flat
 * hemisphere fill. It is redrawn as the sun sinks, and fades as dusk falls.
 *
 * Built from the sky rather than a photographed HDRI: a fixed daytime HDRI would keep
 * lighting the village blue-white long after sunset.
 */
export function SkyEnvironment() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const look = EVENINGS[useEveningStore((s) => s.kind)].look;
  const last = useRef(-1);
  const target = useRef<WebGLRenderTarget | null>(null);

  const { envScene, sky, ground, generator } = useMemo(() => {
    const envScene = new Scene();
    const sky = new Sky();
    sky.scale.setScalar(1000);
    sky.material.uniforms.showSunDisc!.value = 0;
    sky.material.uniforms.cloudCoverage!.value = 0;
    envScene.add(sky);
    // The lower half: earth, so surfaces facing down don't catch sky light.
    const ground = new Mesh(
      new SphereGeometry(400, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new MeshBasicMaterial({ side: BackSide }),
    );
    envScene.add(ground);
    return { envScene, sky, ground, generator: new PMREMGenerator(gl) };
  }, [gl]);

  useEffect(() => {
    const skyLook = look.sky ?? G.sky;
    const u = sky.material.uniforms;
    u.turbidity!.value = skyLook.turbidity;
    u.rayleigh!.value = skyLook.rayleigh;
    u.mieCoefficient!.value = G.sky.mieCoefficient;
    u.mieDirectionalG!.value = G.sky.mieDirectionalG;
    sky.visible = !look.whiteout;
    last.current = -1;
  }, [look, sky]);

  useEffect(
    () => () => {
      scene.environment = null;
      target.current?.dispose();
      generator.dispose();
      sky.geometry.dispose();
      sky.material.dispose();
      ground.geometry.dispose();
      (ground.material as MeshBasicMaterial).dispose();
    },
    [scene, generator, sky, ground],
  );

  const sun = useMemo(() => new Vector3(), []);
  const groundColour = useMemo(() => new Color(), []);
  const goldenGround = useMemo(() => new Color(G.groundColor), []);
  const duskGround = useMemo(() => new Color(DUSK.groundColor), []);

  useFrame(() => {
    const p = lightProgress(ambient.dayProgress);
    scene.environmentIntensity =
      (ENVIRONMENT.golden + (ENVIRONMENT.dusk - ENVIRONMENT.golden) * p) * look.fill;
    if (Math.abs(p - last.current) < REFRESH_STEP) return;
    last.current = p;

    sky.material.uniforms.sunPosition!.value.copy(sunDirectionAt(ambient.dayProgress, sun));
    groundColour
      .lerpColors(goldenGround, duskGround, p)
      .multiplyScalar(ENVIRONMENT.groundBrightness);
    (ground.material as MeshBasicMaterial).color.copy(groundColour);
    envScene.background = look.whiteout ? new Color(G.fogColor) : null;

    const next = generator.fromScene(envScene, 0, 1, 2000);
    target.current?.dispose();
    target.current = next;
    scene.environment = next.texture;
  });

  return null;
}
