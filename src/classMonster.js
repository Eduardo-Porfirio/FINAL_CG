import * as THREE from 'three';
import { FBXLoader } from '../js/jsm/loaders/FBXLoader.js';

export class Monster {
    constructor(scene, renderer, position = new THREE.Vector3(0, 0, 0)) {
        this.scene = scene;
        this.renderer = renderer;
        this.position = position;

        this.model = null;
        this.mixer = null;
        this.speed = 3.5; // Velocidade reduzida (era 15, agora 3.5 - um pouco mais lento que o player)
        this.minDistanceToPlayer = 1.8; // Distância mínima para parar (não cola no player)

        this.raycaster = new THREE.Raycaster();
        this.down = new THREE.Vector3(0, -1, 0);
        this.extraLift = 0.5;
        this.heightOffset = 0;
    }

    async load(path) {
        const loader = new FBXLoader();
        const tl = new THREE.TextureLoader();

        // ===== TEXTURAS CORPO =====
        const baseColor = tl.load('../src/textures/monster/Demon2_BaseColor.png');
        const normalMap = tl.load('../src/textures/monster/Demon2_Normal_OpenGL.png');
        const roughnessMap = tl.load('../src/textures/monster/Demon2_Roughness.png');
        const metalnessMap = tl.load('../src/textures/monster/Demon2_Metallic.png');
        const aoMap = tl.load('../src/textures/monster/Demon1_AO.png');

        // ===== TEXTURAS BOLA =====
        const ballBase = tl.load('../src/textures/monster/Ball_BaseColor.png');
        const ballNormal = tl.load('../src/textures/monster/Ball_Normal_OpenGL.png');
        const ballRough = tl.load('../src/textures/monster/Ball_Roughness.png');
        const ballMetal = tl.load('../src/textures/monster/Ball_Metallic.png');
        const ballAO = tl.load('../src/textures/monster/Ball_AO.png');
        const ballEmissive = tl.load('../src/textures/monster/Ball_Emissive.png');

        return new Promise((resolve, reject) => {
            loader.load(path, fbx => {
                this.model = fbx;
                const root = new THREE.Group();
                root.position.copy(this.position);

                this.scene.add(root);

                root.add(this.model);

                root.rotation.set(-Math.PI / 2, Math.PI, 0);

                root.scale.setScalar(0.01);
                this.model = root;


                // this.model.rotation.set(-Math.PI / 2, Math.PI, 0);
                // this.model.scale.set(0.002, 0.002, 0.002);
                this.model.position.copy(this.position);

                const box = new THREE.Box3().setFromObject(this.model);
                const size = new THREE.Vector3();
                box.getSize(size);
                this.heightOffset = size.y / 2;

                const bodyMaterial = new THREE.MeshStandardMaterial({
                    map: baseColor,
                    normalMap,
                    roughnessMap,
                    metalnessMap,
                    aoMap,
                    roughness: 1.0,
                    metalness: 0.0
                });
                bodyMaterial.normalScale.set(1, -1);

                const ballMaterial = new THREE.MeshStandardMaterial({
                    map: ballBase,
                    normalMap: ballNormal,
                    roughnessMap: ballRough,
                    metalnessMap: ballMetal,
                    aoMap: ballAO,
                    emissiveMap: ballEmissive,
                    emissive: new THREE.Color(0xffffff),
                    emissiveIntensity: 1.5
                });
                ballMaterial.normalScale.set(1, -1);

                this.model.traverse(obj => {
                    if (!obj.isMesh) return;
                    if (!obj.geometry.attributes.uv2 && obj.geometry.attributes.uv) {
                        obj.geometry.setAttribute(
                            'uv2',
                            new THREE.BufferAttribute(
                                obj.geometry.attributes.uv.array,
                                2
                            )
                        );
                    }

                    if (obj.name === 'Demon-mesh') {
                        obj.material = bodyMaterial;
                    } 
                    else if (obj.name === 'Ball-mesh') {
                        obj.material = ballMaterial;
                    }

                    obj.castShadow = true;
                    obj.receiveShadow = true;
                });
                

                // ===== ANIMAÇÃO =====
                if (fbx.animations.length) {
                    this.mixer = new THREE.AnimationMixer(this.model);
                    const clip = fbx.animations[2] || fbx.animations[0];
                    const action = this.mixer.clipAction(clip);
                    action.setLoop(THREE.LoopRepeat);
                    action.setEffectiveTimeScale(0.3); // 👈 desacelera bastante
                    action.play();


                    console.log(
                                'Animações do monstro:',
                                fbx.animations.map(a => a.name)
                            );
                }

                this.scene.add(this.model);
                resolve();
            }, undefined, reject);
        });
    }

    alignToGround(groundMesh) {
        if (!this.model) return;

        const origin = this.model.position.clone();
        origin.y += 1000;

        this.raycaster.set(origin, this.down);
        this.raycaster.far = 2000;

        const hit = this.raycaster.intersectObject(groundMesh, true);
        if (hit.length) {
            this.model.position.y =
                hit[0].point.y + this.heightOffset + this.extraLift;
        }
    }

    update(delta, playerPosition) {
        if (!this.model) return;
        
        // Verificar se playerPosition é válido
        if (!playerPosition || isNaN(playerPosition.x) || isNaN(playerPosition.z)) {
            return;
        }

        this.mixer?.update(delta);

        // Olhar para o player (apenas rotação horizontal)
        const target = playerPosition.clone();
        target.y = this.model.position.y;
        this.model.lookAt(target);

        // Calcular distância 2D até o player
        const dx = playerPosition.x - this.model.position.x;
        const dz = playerPosition.z - this.model.position.z;
        const distance2D = Math.sqrt(dx * dx + dz * dz);

        // Só move se ainda não estiver perto o suficiente do player
        if (distance2D > this.minDistanceToPlayer && !isNaN(distance2D)) {
            const dir = new THREE.Vector3()
                .subVectors(playerPosition, this.model.position)
                .setY(0)
                .normalize();

            // Verificar se direção é válida antes de aplicar
            if (!isNaN(dir.x) && !isNaN(dir.z)) {
                this.model.position.add(dir.multiplyScalar(this.speed * delta));
            }
        }
    }
}
