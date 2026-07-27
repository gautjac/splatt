import { useEffect, useRef } from "react";
import * as THREE from "three";

interface Props {
  imageUrl: string;
  // Gyro control (mobile) toggled from parent; parent handles the iOS permission tap.
  gyroEnabled: boolean;
  onLoaded?: () => void;
  onError?: () => void;
}

const prefersReduced =
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Renders an equirectangular panorama on the inside of a sphere and lets the
 * viewer look around: pointer-drag orbit of the camera's own rotation, slow
 * idle auto-drift, and optional device-orientation (gyro) control on mobile.
 */
export default function PanoViewer({ imageUrl, gyroEnabled, onLoaded, onError }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const gyroRef = useRef(gyroEnabled);
  gyroRef.current = gyroEnabled;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const scene = new THREE.Scene();
    // Wider FOV = you take in more of the scene at once, so it feels like you
    // are standing back from it rather than pressed up against the texture.
    const camera = new THREE.PerspectiveCamera(84, 1, 0.1, 1100);
    camera.position.set(0, 0, 0.01);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.cursor = "grab";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.display = "block";

    // Inside-out sphere: flip on X so the texture reads correctly (un-mirrored)
    // from the center. The negative scale reverses the winding, so the inner
    // surface becomes FRONT-facing — rendering it needs FrontSide, NOT BackSide.
    // (scale(-1) + BackSide double-flips and culls the faces we look at → a
    // blank sphere, which read as a black void.)
    const geometry = new THREE.SphereGeometry(500, 64, 40);
    geometry.scale(-1, 1, 1);

    const material = new THREE.MeshBasicMaterial({
      color: 0x223055, // shown until texture loads
      side: THREE.FrontSide,
    });
    const sphere = new THREE.Mesh(geometry, material);
    scene.add(sphere);

    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin("anonymous");
    let disposed = false;
    loader.load(
      imageUrl,
      (texture) => {
        if (disposed) {
          texture.dispose();
          return;
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.wrapS = THREE.RepeatWrapping; // help the left/right seam wrap
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        texture.needsUpdate = true;
        material.color.set(0xffffff);
        material.map = texture;
        material.needsUpdate = true;
        renderer.render(scene, camera); // paint the first textured frame immediately
        onLoaded?.();
      },
      undefined,
      () => onError?.()
    );

    // ---- look controls: spherical angles ----
    let lon = 0; // yaw (deg)
    let lat = 0; // pitch (deg)
    let targetLon = 0;
    let targetLat = 0;
    let isDragging = false;
    let px = 0;
    let py = 0;
    let lastInteract = performance.now();

    // gyro
    let gyroActive = false;
    let deviceAlpha = 0;
    let deviceBeta = 0;
    let deviceGamma = 0;
    let screenOrient = 0;

    const markInteract = () => (lastInteract = performance.now());

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      px = e.clientX;
      py = e.clientY;
      renderer.domElement.style.cursor = "grabbing";
      renderer.domElement.setPointerCapture?.(e.pointerId);
      markInteract();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - px;
      const dy = e.clientY - py;
      px = e.clientX;
      py = e.clientY;
      // drag right → look right; drag up → look up
      targetLon -= dx * 0.13;
      targetLat += dy * 0.13;
      targetLat = Math.max(-85, Math.min(85, targetLat));
      markInteract();
    };
    const onPointerUp = (e: PointerEvent) => {
      isDragging = false;
      renderer.domElement.style.cursor = "grab";
      renderer.domElement.releasePointerCapture?.(e.pointerId);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camera.fov = Math.max(38, Math.min(100, camera.fov + e.deltaY * 0.03));
      camera.updateProjectionMatrix();
      markInteract();
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

    const onDeviceOrientation = (e: DeviceOrientationEvent) => {
      if (e.alpha == null || e.beta == null || e.gamma == null) return;
      deviceAlpha = THREE.MathUtils.degToRad(e.alpha);
      deviceBeta = THREE.MathUtils.degToRad(e.beta);
      deviceGamma = THREE.MathUtils.degToRad(e.gamma);
      screenOrient = THREE.MathUtils.degToRad(
        (typeof window.orientation === "number" ? window.orientation : 0) || 0
      );
      gyroActive = true;
      markInteract();
    };
    window.addEventListener("deviceorientation", onDeviceOrientation, true);

    // gyro → quaternion (standard three.js DeviceOrientationControls math)
    const zee = new THREE.Vector3(0, 0, 1);
    const euler = new THREE.Euler();
    const q0 = new THREE.Quaternion();
    const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -PI/2 around X
    const gyroQuat = new THREE.Quaternion();
    const applyGyro = () => {
      euler.set(deviceBeta, deviceAlpha, -deviceGamma, "YXZ");
      gyroQuat.setFromEuler(euler);
      gyroQuat.multiply(q1);
      gyroQuat.multiply(q0.setFromAxisAngle(zee, -screenOrient));
      camera.quaternion.copy(gyroQuat);
    };

    // ---- resize ----
    const resize = () => {
      const w = mount.clientWidth || window.innerWidth;
      const h = mount.clientHeight || window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    // ---- render loop ----
    const target = new THREE.Vector3();
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const useGyro = gyroRef.current && gyroActive;

      if (useGyro) {
        applyGyro();
      } else {
        // idle auto-drift after ~3.5s of no interaction
        const idle = performance.now() - lastInteract > 3500;
        if (idle && !prefersReduced) targetLon += 0.02;

        // ease toward targets
        lon += (targetLon - lon) * 0.09;
        lat += (targetLat - lat) * 0.09;

        const phi = THREE.MathUtils.degToRad(90 - lat);
        const theta = THREE.MathUtils.degToRad(lon);
        target.setFromSphericalCoords(1, phi, theta);
        camera.lookAt(target);
      }
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      window.removeEventListener("deviceorientation", onDeviceOrientation, true);
      material.map?.dispose();
      material.dispose();
      geometry.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
    };
  }, [imageUrl, onLoaded, onError]);

  return <div ref={mountRef} className="absolute inset-0 h-full w-full" />;
}
