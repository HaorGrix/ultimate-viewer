// Entry for the vendored three.js bundle (src/webview/libs/three-viewer.min.js). Rebuild: see documentation/engines/3d-maps.md.
// Only the classes the 3D viewer uses are exported, so the bundle stays small.
export {
    WebGLRenderer, Scene, PerspectiveCamera, Color, AmbientLight, DirectionalLight, HemisphereLight, GridHelper, Mesh, Points, Group, Object3D,
    BufferGeometry, BufferAttribute, Float32BufferAttribute, MeshStandardMaterial, MeshBasicMaterial, PointsMaterial, LineBasicMaterial,
    Box3, Vector3, Sphere, DoubleSide, LoadingManager, REVISION,
} from 'three';
export { OrbitControls } from 'three/addons/controls/OrbitControls.js';
export { STLLoader } from 'three/addons/loaders/STLLoader.js';
export { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
export { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
export { PCDLoader } from 'three/addons/loaders/PCDLoader.js';
export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
export { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
export { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
export { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
export { USDLoader } from 'three/addons/loaders/USDLoader.js';
