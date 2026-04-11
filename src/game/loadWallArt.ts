import * as THREE from "three";
import { WALL_ART_PATHS } from "./wallArtAssets";

export async function loadWallArtTextures(): Promise<THREE.Texture[]> {
  const loader = new THREE.TextureLoader();
  const loaded = await Promise.all(
    WALL_ART_PATHS.map(
      (url) =>
        new Promise<THREE.Texture>((resolve, reject) => {
          loader.load(url, resolve, undefined, reject);
        }),
    ),
  );
  for (const tex of loaded) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
  }
  return loaded;
}
