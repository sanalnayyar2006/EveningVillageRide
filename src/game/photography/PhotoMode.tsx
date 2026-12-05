"use client";

import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useMemo, useRef } from "react";
import { PerspectiveCamera, type Vector3 } from "three";
import { castCameraRay, groundHitDistance } from "@/game/camera/cameraRay";
import { events } from "@/game/core/events";
import { FRAME_ORDER, MAX_DT } from "@/game/core/frameOrder";
import { input } from "@/game/core/input/InputManager";
import { dateKey } from "@/game/evening/evenings";
import { DAILY_STARS, dailyMoment } from "@/game/moments/daily";
import { aimedAt, judgeView, type BlockedTest, type MomentScore } from "@/game/moments/judge";
import { momentById } from "@/game/moments/moments";
import { filterById } from "@/game/unlocks/unlocks";
import { DEFAULT_PLACE, landmarkAt } from "@/game/world/data/landmarks";
import { useBikeStore } from "@/store/bikeStore";
import { useGalleryStore } from "@/store/galleryStore";
import { earnedFrom, useJournalStore } from "@/store/journalStore";
import { usePhotoStore } from "@/store/photoStore";
import { usePlayerStore } from "@/store/playerStore";
import { useWardrobeStore } from "@/store/wardrobeStore";
import { approach } from "@/utils/math";
import { canFilterPhotos, capturePhoto } from "./capture";
import { PHOTO_CONFIG } from "./photoConfig";

/** Seconds between updates of the viewfinder's subject label. */
const PREVIEW_SECONDS = 0.25;

/**
 * The phone flow (GameplaySystem.md §4):
 * C → bike brakes to a stop → phone comes out → photo mode → Esc/C → phone away → ride on.
 * Also opens and closes the album with G while riding, cycles camera filters
 * with F, and judges each photo against the photo list and the daily photo.
 * Lives inside <Physics>, to check what's in the way.
 */
export function PhotoMode() {
  const busy = useRef(false);
  /** What the photo about to be taken caught, judged from this frame's camera; null if no shot. */
  const pendingShot = useRef<MomentScore[] | null>(null);
  const sincePreview = useRef(0);
  const { world, rapier } = useRapier();
  const blocked = useMemo<BlockedTest>(() => {
    const ray = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    return (from: Vector3, direction: Vector3, distance: number) =>
      distance > 0 &&
      (castCameraRay(world, ray, from, direction, distance) !== null ||
        groundHitDistance(from, direction, distance) !== null);
  }, [world, rapier]);

  useFrame((_, frameDelta) => {
    const dt = Math.min(frameDelta, MAX_DT);
    const { state, transition } = usePlayerStore.getState();
    const photo = usePhotoStore.getState();
    const { rig } = photo;
    const bike = useBikeStore.getState().telemetry;

    switch (state) {
      case "cycling":
        if (input.wasPressed("phone")) transition("stopping");
        else if (input.wasPressed("gallery")) transition("viewingGallery");
        break;

      case "stopping":
        if (input.wasPressed("phone") || input.wasPressed("exit")) {
          transition("cycling");
        } else if (Math.abs(bike.speed) < PHOTO_CONFIG.stoppedSpeed) {
          photo.resetRig();
          photo.setHud({
            place: landmarkAt(bike.x, bike.z)?.name ?? DEFAULT_PLACE,
            subject: null,
            tip: null,
          });
          transition("takingPhoto");
        }
        break;

      case "takingPhoto": {
        if (
          !rig.closing &&
          rig.raise === 1 &&
          (input.wasPressed("phone") || input.wasPressed("exit"))
        ) {
          rig.closing = true;
        }
        const seconds = rig.closing ? PHOTO_CONFIG.lowerSeconds : PHOTO_CONFIG.raiseSeconds;
        rig.raise = approach(rig.raise, rig.closing ? 0 : 1, dt / seconds);
        photo.setHud({ ready: rig.raise === 1 && !rig.closing });
        if (photo.hud.ready && canFilterPhotos && input.wasPressed("filter")) {
          useWardrobeStore.getState().cycleFilter(earnedFrom(useJournalStore.getState()));
        }
        if (rig.closing && rig.raise === 0) transition("cycling");
        break;
      }

      case "viewingGallery":
        if (input.wasPressed("gallery")) transition("cycling");
        break;
    }
  }, FRAME_ORDER.player);

  // The shutter is read before the frame is drawn, while this frame's input is still live.
  // The viewfinder's subject label is refreshed a few times a second from the same view.
  useFrame(({ camera }, delta) => {
    const { hud, setHud } = usePhotoStore.getState();
    if (!hud.ready || !(camera instanceof PerspectiveCamera)) return;
    const shutter = input.wasClicked() || input.wasPressed("shutter");
    if (shutter && !busy.current) {
      pendingShot.current = judgeView(camera, blocked);
      return;
    }
    sincePreview.current += delta;
    if (sincePreview.current < PREVIEW_SECONDS) return;
    sincePreview.current = 0;
    const aimed = aimedAt(judgeView(camera, blocked));
    setHud({
      subject: aimed ? momentById(aimed.id).title : null,
      tip: aimed && aimed.stars < 3 ? (aimed.tips[0] ?? null) : null,
    });
  }, FRAME_ORDER.shutter);

  // ...and the picture is taken just after, from the finished frame.
  useFrame(({ gl }) => {
    const scores = pendingShot.current;
    if (!scores) return;
    pendingShot.current = null;
    busy.current = true;
    const bike = useBikeStore.getState().telemetry;
    const { rig, setLastShot } = usePhotoStore.getState();
    const id = crypto.randomUUID();
    const landmark = landmarkAt(bike.x, bike.z);
    const counted = scores.filter((s) => s.stars > 0);
    const filter = filterById(useWardrobeStore.getState().filter).css;
    events.emit("photo:taken", { id });

    capturePhoto(gl.domElement, filter)
      .then(async (shot) => {
        const { record, recordDaily } = useJournalStore.getState();
        const progress = counted.map((score) => ({ score, progress: record(id, score) }));
        const today = dailyMoment();
        const daily =
          counted.some((s) => s.id === today && s.stars >= DAILY_STARS) && recordDaily(dateKey());
        // Show the moment that moved the list on most; otherwise the best one caught.
        const shown =
          progress.find((p) => p.progress === "first") ??
          progress.find((p) => p.progress === "better") ??
          progress[0];
        const also = progress
          .filter((p) => p !== shown && p.progress !== "same")
          .map((p) => p.score.id);
        setLastShot({
          id,
          url: URL.createObjectURL(shot.image),
          moment: shown ? { ...shown, also } : null,
          daily,
        });
        await useGalleryStore.getState().add({
          id,
          takenAt: new Date().toISOString(),
          position: [bike.x, bike.y, bike.z],
          heading: bike.heading + rig.yaw,
          landmarkId: landmark?.id ?? null,
          place: landmark?.name ?? DEFAULT_PLACE,
          moments: counted.map(({ id: moment, stars }) => ({ id: moment, stars })),
          ...shot,
        });
      })
      .catch((error: unknown) => console.error("[photo] capture failed", error))
      .finally(() => {
        busy.current = false;
      });
  }, FRAME_ORDER.photoCapture);

  return null;
}
