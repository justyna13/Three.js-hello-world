import * as THREE from "three";
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

window.THREE = THREE;
const w = window.innerWidth;
const h = window.innerHeight;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, w / h, 0.1, 1000);
camera.position.z = 5;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(w, h);
document.body.appendChild(renderer.domElement);

const earthGroup = new THREE.Group();
earthGroup.rotation.z = -23.4 * Math.PI / 180;
scene.add(earthGroup);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.03;

const loader = new THREE.TextureLoader();
const geometry = new THREE.IcosahedronGeometry(1, 12);
const earthTexture = loader.load("../assets/Earth_Texture_Full.webp");
earthTexture.colorSpace = THREE.SRGBColorSpace;
const material = new THREE.MeshStandardMaterial({
    map: earthTexture
});

const earthMesh = new THREE.Mesh(geometry, material);
earthGroup.add(earthMesh);


const sunLight = new THREE.DirectionalLight(0xffffff);
sunLight.position.set(-2, 0.5, 2);
scene.add(sunLight);

// Światła miast: dodawane do koloru Ziemi, widoczne tylko po nocnej stronie
const lightsTexture = loader.load("../assets/Earth_Lights.png");
lightsTexture.colorSpace = THREE.SRGBColorSpace;

const lightsMat = new THREE.ShaderMaterial({
    uniforms: {
        lightsMap: { value: lightsTexture },
        sunDirection: { value: sunLight.position.clone().normalize() },
        intensity: { value: 1.5 }
    },
    vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;

        void main() {
            vUv = uv;
            vWorldNormal = mat3(modelMatrix) * normal;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    `,
    fragmentShader: `
        uniform sampler2D lightsMap;
        uniform vec3 sunDirection;
        uniform float intensity;
        varying vec2 vUv;
        varying vec3 vWorldNormal;

        void main() {
            // 1 = pełne słońce, 0 = granica dnia i nocy, -1 = środek nocy
            float sun = dot(normalize(vWorldNormal), sunDirection);
            float night = 1.0 - smoothstep(-0.2, 0.1, sun);

            gl_FragColor = vec4(texture2D(lightsMap, vUv).rgb * night * intensity, 1.0);
            #include <colorspace_fragment>
        }
    `,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false
});

const lightsMesh = new THREE.Mesh(geometry, lightsMat);
lightsMesh.scale.setScalar(1.002);
earthMesh.add(lightsMesh); // dziecko earthMesh, więc obraca się razem z Ziemią

// Atmosfera (efekt Fresnela): im bliżej krawędzi tarczy, tym mocniejsza poświata.
// outer = false: niebieska krawędź na powierzchni Ziemi
// outer = true: poświata wokół Ziemi, zanikająca w stronę kosmosu
function createAtmosphere({ scale, power, intensity, outer = false }) {
    const atmosphereMat = new THREE.ShaderMaterial({
        uniforms: {
            glowColor: { value: new THREE.Color(0x3d9bff) },
            sunDirection: { value: sunLight.position.clone().normalize() },
            power: { value: power },
            intensity: { value: intensity },
            radius: { value: scale } // Ziemia ma promień 1
        },
        defines: outer ? { OUTER: "" } : {},
        vertexShader: `
            varying vec3 vWorldNormal;
            varying vec3 vWorldPosition;
            varying vec3 vFromCenter;

            void main() {
                vec4 worldPosition = modelMatrix * vec4(position, 1.0);
                vWorldPosition = worldPosition.xyz;
                vFromCenter = worldPosition.xyz - modelMatrix[3].xyz;
                vWorldNormal = mat3(modelMatrix) * normal;
                gl_Position = projectionMatrix * viewMatrix * worldPosition;
            }
        `,
        fragmentShader: `
            uniform vec3 glowColor;
            uniform vec3 sunDirection;
            uniform float power;
            uniform float intensity;
            uniform float radius;
            varying vec3 vWorldNormal;
            varying vec3 vWorldPosition;
            varying vec3 vFromCenter;

            void main() {
                vec3 normal = normalize(vWorldNormal);
                vec3 viewDir = normalize(cameraPosition - vWorldPosition);

                #ifdef OUTER
                    // punkt promienia widzenia najbliższy środkowi Ziemi:
                    // odległość 1 = krawędź Ziemi (rim = 1), radius = skraj atmosfery (rim = 0)
                    vec3 closest = vFromCenter - viewDir * dot(vFromCenter, viewDir);
                    float r2 = radius * radius;
                    float rim = sqrt(clamp((r2 - dot(closest, closest)) / (r2 - 1.0), 0.0, 1.0));
                    normal = normalize(closest);
                #else
                    float rim = 1.0 - clamp(dot(normal, viewDir), 0.0, 1.0);
                #endif

                // poświata gaśnie po nocnej stronie
                float day = smoothstep(-0.4, 0.5, dot(normal, sunDirection));

                gl_FragColor = vec4(glowColor * pow(rim, power) * day * intensity, 1.0);
                #include <colorspace_fragment>
            }
        `,
        side: outer ? THREE.BackSide : THREE.FrontSide,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
    });

    const mesh = new THREE.Mesh(geometry, atmosphereMat);
    mesh.scale.setScalar(scale);
    return mesh;
}

earthGroup.add(createAtmosphere({ scale: 1.004, power: 4, intensity: 0.9 }));
earthGroup.add(createAtmosphere({ scale: 1.07, power: 4, intensity: 0.9, outer: true }));

function createStars(count = 3000) {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const position = new THREE.Vector3();
    const color = new THREE.Color();

    for (let i = 0; i < count; i++) {
        // losowy punkt na sferze, w odległości 50-300 od środka
        position.randomDirection().multiplyScalar(THREE.MathUtils.randFloat(50, 300));
        position.toArray(positions, i * 3);

        // biel z lekkim niebieskim odcieniem, różna jasność
        color.setHSL(0.6, 0.3, THREE.MathUtils.randFloat(0.4, 1));
        color.toArray(colors, i * 3);
    }

    const starsGeometry = new THREE.BufferGeometry();
    starsGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    starsGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const starsMaterial = new THREE.PointsMaterial({
        size: 1.5,
        sizeAttenuation: false,
        vertexColors: true
    });

    return new THREE.Points(starsGeometry, starsMaterial);
}

const stars = createStars(2000);
scene.add(stars);

function animate() {
    requestAnimationFrame(animate);

    earthMesh.rotation.x += 0.001;
    earthMesh.rotation.y += 0.002;
    controls.update();
    renderer.render(scene, camera);
}

animate();