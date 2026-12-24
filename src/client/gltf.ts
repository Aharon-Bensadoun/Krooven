import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Lecteur de modèles dont les images passent par une balise image : une page intégrée interdit de les relire autrement. */
export function gltfLoader() {
  return new GLTFLoader().register((parser) => {
    parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
    return { name: 'KROOVEN_images' };
  });
}
