/*  
**      Trabalho Final - Computacão Gráfica
**      EDUARDO VITOR PORFIRIO - 2221101030
**      WELLINTON MATHEUS GONÇALVES BAO - 2221101045
*/

import * as THREE from 'three';
import { GLTFLoader } from '../js/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from '../js/jsm/loaders/FBXLoader.js';
import { Monster } from './classMonster.js';

let scene;
let camera;
let renderer;
let objects = [];
let kaiserGet = 0;

// ============================================================
// MONSTER (Perseguidor)
// ============================================================
let monster = null;
let mainSceneModel = null; // Referência ao modelo principal (para ground alignment)
const MONSTER_CATCH_DISTANCE = 1.5; // Distância para pegar o player
let isGameOver = false;
let monsterActive = false; // Flag para ativar o monstro (só após pegar primeira lata + timer)
let monsterTimerStarted = false; // Se o timer já começou
const MONSTER_DELAY_SECONDS = 30; // 2 minutos de delay após pegar primeira lata
let monsterCountdown = MONSTER_DELAY_SECONDS; // Contador regressivo

// Array para objetos coletáveis (com nome)
const collectibles = {}; // { 'nome': { model, position, collected } }

// ============================================================
// TRUMP INTERACTION SYSTEM
// ============================================================
let trumpModel = null;           // Referência ao modelo do Trump
let trumpInteracted = false;     // Se já interagiu com o Trump
const TRUMP_INTERACTION_DISTANCE = 3.5; // Distância para interagir
const trumpPosition = new THREE.Vector3(1, 0, -14); // Posição do Trump

// Áudio do Trump
const trumpAudio = new Audio('./src/sounds/WhatsApp Ptt 2025-12-14 at 10.46.32 PM.ogg');
trumpAudio.volume = 0.8;

// Áudio de perseguição (quando o monstro aparece)
const chaseAudio = new Audio('./src/sounds/1396191307877191712.ogg');
chaseAudio.volume = 1.0;
const COLLECT_DISTANCE = 2.0; // Distância para coletar objeto
const COLLECT_KEY = 'KeyE'; // Tecla para coletar

const clock = new THREE.Clock();

// Array para armazenar AnimationMixers (modelos com animação)
const animationMixers = [];

// ========== DEBUG CONFIG ==========
const DEBUG_PHYSICS = false;  // Ativa/desativa visualização dos colliders
let debugLines = null;       // Objeto Three.js para desenhar os colliders
// ==================================

// Player configuration (será controlado pelo Rapier)
const player = {
    height: 1.7,
    radius: 0.3,
    eyeHeight: 1.6,
    position: new THREE.Vector3(0.90, 6, -1)
};

// Rapier - Mundo físico e componentes do player
let RAPIER = null;           // Módulo Rapier após init()
let world = null;            // Mundo físico
let playerRigidBody = null;  // Corpo rígido do player
let playerCollider = null;   // Collider (cápsula) do player
let characterController = null; // Controller para movimento suave

// ============================================================
// SISTEMA DE PORTAS INTERATIVAS (DESABILITADO)
// O modelo GLTF não tem portas separadas do frame, então não é
// possível fazer interação sem editar o modelo 3D.
// Para reabilitar, mude DOORS_ENABLED para true.
// ============================================================
const DOORS_ENABLED = false;  // <<< MUDE PARA true PARA REABILITAR

const doors = [];            // Array de objetos de porta
let nearestDoor = null;      // Porta mais próxima do jogador
const DOOR_INTERACTION_DISTANCE = 2.5; // Distância máxima para interagir

/**
 * Estrutura de uma porta:
 * {
 *   mesh: THREE.Mesh,       // O objeto 3D da porta
 *   isOpen: boolean,        // Estado atual
 *   targetRotation: number, // Rotação alvo (para animação suave)
 *   pivotPoint: THREE.Vector3, // Ponto de rotação (dobradiça)
 *   openAngle: number,      // Ângulo quando aberta (em radianos)
 *   rotationAxis: string    // Eixo de rotação ('y' geralmente)
 * }
 */

/* =========================
   RAPIER PHYSICS
========================= */

/**
 * Inicializa o motor de física Rapier
 * - Carrega o módulo WASM
 * - Cria o mundo com gravidade
 * - Cria o player (rigid body + collider + character controller)
 */
async function initRapier() {
    console.log('Initializing Rapier physics...');
    
    // 1. Aguarda o WASM carregar
    // O RAPIER foi importado no HTML, então acessamos via window
    RAPIER = await import('https://cdn.skypack.dev/@dimforge/rapier3d-compat');
    await RAPIER.init();
    console.log('Rapier WASM loaded!');
    
    // 2. Cria o mundo físico com gravidade (Y = -9.81 m/s²)
    const gravity = { x: 0.0, y: -9.81, z: 0.0 };
    world = new RAPIER.World(gravity);
    console.log('Physics world created with gravity:', gravity);
    
    // 3. Cria o rigid body do player (Kinematic = controlado por código, não por física)
    const playerBodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(player.position.x, player.position.y, player.position.z);
    playerRigidBody = world.createRigidBody(playerBodyDesc);
    console.log('Player rigid body created at:', player.position);
    
    // 4. Cria o collider do player (cápsula: cilindro com hemisférios nas pontas)
    // Altura total = height, raio = radius
    // A cápsula no Rapier é definida por half-height (metade do cilindro) + raio
    const halfHeight = (player.height - 2 * player.radius) / 2; // altura do cilindro central
    const playerColliderDesc = RAPIER.ColliderDesc.capsule(halfHeight, player.radius);
    playerCollider = world.createCollider(playerColliderDesc, playerRigidBody);
    console.log('Player capsule collider created. halfHeight:', halfHeight, 'radius:', player.radius);
    
    // 5. Cria o Character Controller (gerencia colisões suaves, step-up, slopes, etc.)
    // O parâmetro é o "offset" - distância mínima entre o player e obstáculos
    characterController = world.createCharacterController(0.01);
    
    // Configurações do character controller:
    // - Autostep: permite subir degraus automaticamente
    //   (maxHeight, minWidth, includeDynamicBodies)
    characterController.enableAutostep(0.5, 0.2, false);
    
    // - Snap to ground: gruda no chão ao descer rampas/escadas
    characterController.enableSnapToGround(0.5);
    
    // - Slide: permite deslizar em superfícies inclinadas
    characterController.setSlideEnabled(true);
    
    console.log('Character controller created with autostep and snap-to-ground enabled');
    
    return true;
}

/**
 * Atualiza a visualização de debug dos colliders Rapier
 * 
 * Usa o método debugRender() do Rapier para obter as linhas
 * de todos os colliders e desenha com Three.js LineSegments
 */
function updateDebugRenderer() {
    if (!DEBUG_PHYSICS || !world) return;
    
    // Obtém os buffers de debug do Rapier
    const { vertices, colors } = world.debugRender();
    
    // Remove o objeto anterior se existir
    if (debugLines) {
        scene.remove(debugLines);
        debugLines.geometry.dispose();
        debugLines.material.dispose();
    }
    
    // Cria nova geometria com os vértices
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    
    // Material com cores por vértice
    const material = new THREE.LineBasicMaterial({ 
        vertexColors: true,
        transparent: true,
        opacity: 0.8
    });
    
    // Cria o objeto de linhas
    debugLines = new THREE.LineSegments(geometry, material);
    debugLines.name = 'RapierDebug';
    scene.add(debugLines);
}

/**
 * Cria colliders Rapier a partir de um modelo GLTF
 * 
 * Para cada mesh do modelo, cria um Trimesh collider que segue
 * a geometria exata. Trimeshes são estáticos (Fixed rigid body).
 * 
 * @param {THREE.Object3D} model - O modelo GLTF carregado
 */
function buildRapierColliders(model) {
    if (!RAPIER || !world) {
        console.warn('Rapier not initialized, skipping collider creation');
        return;
    }
    
    console.log('Building Rapier colliders from model...');
    let collidersCreated = 0;
    let meshesSkipped = 0;
    let meshesProcessed = 0;
    
    model.traverse((obj) => {
        if (!obj.isMesh) return;
        
        meshesProcessed++;
        const meshName = obj.name || `unnamed_${meshesProcessed}`;
        
        const geometry = obj.geometry;
        if (!geometry || !geometry.attributes.position) {
            console.log('  Skipped (no geometry):', meshName);
            meshesSkipped++;
            return;
        }
        
        // Log detalhado do mesh
        const vertexCount = geometry.attributes.position.count;
        console.log(`  Processing: ${meshName} (${vertexCount} vertices)`);
        
        // ============================================================
        // FILTROS - Pular meshes que não devem ter colisão
        // ============================================================
        
        const material = obj.material;
        const name = (meshName).toLowerCase();
        
        // Lista de palavras-chave para IGNORAR (sem colisão)
        // Adicione ou remova palavras conforme necessário
        const skipKeywords = [
            'leaf',      // folhas
            'foliage',   // vegetação
            'particle',  // partículas
            'sprite',    // sprites 2D
            'decal',     // decals
            'cloud',     // nuvens
            'sky'        // céu
            // NOTA: 'grass' removido para permitir terreno com grama
        ];
        
        // Pular por palavra-chave no nome
        if (skipKeywords.some(kw => name.includes(kw))) {
            console.log('    -> Skipped (keyword match):', meshName);
            meshesSkipped++;
            return;
        }
        
        // Pular materiais muito transparentes (mas não semi-transparentes)
        if (material && material.transparent && material.opacity < 0.3) {
            console.log('    -> Skipped (very transparent):', meshName);
            meshesSkipped++;
            return;
        }
        
        try {
            // 1. Obter a matriz de transformação mundial do mesh
            obj.updateWorldMatrix(true, false);
            const worldMatrix = obj.matrixWorld;
            
            // 2. Clonar a geometria e aplicar a transformação
            const clonedGeometry = geometry.clone();
            clonedGeometry.applyMatrix4(worldMatrix);
            
            // 3. Extrair vértices (Float32Array)
            const positions = clonedGeometry.attributes.position.array;
            const vertices = new Float32Array(positions);
            
            // 4. Extrair índices (Uint32Array)
            let indices;
            if (clonedGeometry.index) {
                // Geometria indexada
                indices = new Uint32Array(clonedGeometry.index.array);
            } else {
                // Geometria não-indexada: criar índices sequenciais
                const numVertices = positions.length / 3;
                indices = new Uint32Array(numVertices);
                for (let i = 0; i < numVertices; i++) {
                    indices[i] = i;
                }
            }
            
            // 5. Criar Trimesh collider description
            const colliderDesc = RAPIER.ColliderDesc.trimesh(vertices, indices);
            
            if (colliderDesc) {
                // Trimesh precisa estar anexado a um rigid body Fixed (estático)
                const rigidBodyDesc = RAPIER.RigidBodyDesc.fixed();
                const rigidBody = world.createRigidBody(rigidBodyDesc);
                world.createCollider(colliderDesc, rigidBody);
                
                console.log('    -> Collider created successfully');
                collidersCreated++;
            } else {
                console.warn('    -> Failed: colliderDesc is null for', meshName);
                meshesSkipped++;
            }
            
            // Limpar geometria clonada
            clonedGeometry.dispose();
            
        } catch (err) {
            console.warn('    -> EXCEPTION creating collider for:', meshName);
            console.warn('       Error:', err.message);
            console.warn('       Stack:', err.stack);
            meshesSkipped++;
        }
    });
    
    console.log('='.repeat(50));
    console.log(`RAPIER COLLIDERS SUMMARY:`);
    console.log(`  Total meshes processed: ${meshesProcessed}`);
    console.log(`  Colliders created: ${collidersCreated}`);
    console.log(`  Meshes skipped: ${meshesSkipped}`);
    console.log('='.repeat(50));
}

// ============================================================
// SISTEMA DE TELAS (Loading, Título, Jogo)
// ============================================================

let gameState = 'loading'; // 'loading' | 'title' | 'playing' | 'victory'
let loadingScreen = null;
let titleScreen = null;
let victoryScreen = null;
let loadingProgress = 0;
let totalLoadingSteps = 4; // Rapier, Cena, Lanterna, Props

// Áudio do menu
let menuMusic = null;
const MENU_MUSIC_VOLUME = 0.5; // Volume da música (0.0 a 1.0)

// Áudio ambiente do jogo
let gameAmbientMusic = null;
const GAME_AMBIENT_VOLUME = 0.6; // Volume do ambiente (0.0 a 1.0)

/**
 * Cria a tela de carregamento
 */
function createLoadingScreen() {
    loadingScreen = document.createElement('div');
    loadingScreen.id = 'loading-screen';
    loadingScreen.innerHTML = `
        <div class="loading-content">
            <h1 class="loading-title">ENCONTRE AS KAISER</h1>
            <div class="loading-bar-container">
                <div class="loading-bar" id="loading-bar"></div>
            </div>
            <p class="loading-text" id="loading-text">Inicializando...</p>
            <p class="loading-percent" id="loading-percent">0%</p>
        </div>
    `;
    
    const style = document.createElement('style');
    style.textContent = `
        #loading-screen {
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: linear-gradient(135deg, #0a0a0a 0%, #1a1a2e 50%, #0a0a0a 100%);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 9999;
            transition: opacity 0.5s ease;
        }
        
        .loading-content {
            text-align: center;
            color: white;
            font-family: 'Segoe UI', Arial, sans-serif;
        }
        
        .loading-title {
            font-size: 3rem;
            margin-bottom: 40px;
            text-shadow: 0 0 20px rgba(255, 200, 100, 0.5);
            animation: pulse 2s ease-in-out infinite;
        }
        
        @keyframes pulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.7; }
        }
        
        .loading-bar-container {
            width: 400px;
            height: 8px;
            background: rgba(255, 255, 255, 0.1);
            border-radius: 4px;
            overflow: hidden;
            margin: 0 auto 20px;
        }
        
        .loading-bar {
            width: 0%;
            height: 100%;
            background: linear-gradient(90deg, #ffd700, #ff8c00);
            border-radius: 4px;
            transition: width 0.3s ease;
        }
        
        .loading-text {
            font-size: 1rem;
            color: #888;
            margin-bottom: 10px;
        }
        
        .loading-percent {
            font-size: 1.5rem;
            color: #ffd700;
            font-weight: bold;
        }
        
        #title-screen {
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: linear-gradient(135deg, #0a0a0a 0%, #1a1a2e 50%, #0a0a0a 100%);
            display: flex;
            justify-content: center;
            align-items: center;
            flex-direction: column;
            z-index: 9998;
            opacity: 0;
            transition: opacity 0.5s ease;
            pointer-events: none;
        }
        
        #title-screen.visible {
            opacity: 1;
            pointer-events: auto;
        }
        
        .title-main {
            font-family: 'Segoe UI', Arial, sans-serif;
            font-size: 4rem;
            color: white;
            text-shadow: 0 0 30px rgba(255, 200, 100, 0.6),
                         0 0 60px rgba(255, 150, 50, 0.3);
            margin-bottom: 20px;
            animation: titleGlow 3s ease-in-out infinite;
        }
        
        @keyframes titleGlow {
            0%, 100% { text-shadow: 0 0 30px rgba(255, 200, 100, 0.6), 0 0 60px rgba(255, 150, 50, 0.3); }
            50% { text-shadow: 0 0 50px rgba(255, 200, 100, 0.8), 0 0 100px rgba(255, 150, 50, 0.5); }
        }
        
        .title-subtitle {
            font-family: 'Segoe UI', Arial, sans-serif;
            font-size: 1.2rem;
            color: #666;
            margin-bottom: 60px;
        }
        
        .title-press-start {
            font-family: 'Segoe UI', Arial, sans-serif;
            font-size: 1.5rem;
            color: #ffd700;
            animation: blink 1.5s ease-in-out infinite;
        }
        
        @keyframes blink {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.3; }
        }
        
        .title-controls {
            position: absolute;
            bottom: 40px;
            color: #555;
            font-family: 'Consolas', monospace;
            font-size: 0.9rem;
            text-align: center;
        }
        
        .title-controls span {
            color: #888;
            margin: 0 10px;
        }
    `;
    
    document.head.appendChild(style);
    document.body.appendChild(loadingScreen);
}

/**
 * Atualiza o progresso da tela de carregamento
 */
function updateLoadingProgress(step, message) {
    loadingProgress = step;
    const percent = Math.round((step / totalLoadingSteps) * 100);
    
    const bar = document.getElementById('loading-bar');
    const text = document.getElementById('loading-text');
    const percentEl = document.getElementById('loading-percent');
    
    if (bar) bar.style.width = percent + '%';
    if (text) text.textContent = message;
    if (percentEl) percentEl.textContent = percent + '%';
}

/**
 * Inicializa a música do menu
 */
function initMenuMusic() {
    menuMusic = new Audio('./src/sounds/770378__looplicator__85-bpm-industrial-ambient-loop-8129-wav.wav');
    menuMusic.loop = true;
    menuMusic.volume = 0; // Começa mudo para fade in
    console.log('🎵 Menu music loaded');
}

/**
 * Toca a música do menu com fade in
 */
function playMenuMusic() {
    if (!menuMusic) return;
    
    menuMusic.play().then(() => {
        // Fade in suave
        let vol = 0;
        const fadeIn = setInterval(() => {
            vol += 0.05;
            if (vol >= MENU_MUSIC_VOLUME) {
                vol = MENU_MUSIC_VOLUME;
                clearInterval(fadeIn);
            }
            menuMusic.volume = vol;
        }, 100);
        console.log('🎵 Menu music playing');
    }).catch(err => {
        console.log('🎵 Music autoplay blocked, will play on interaction');
    });
}

/**
 * Para a música do menu com fade out
 */
function stopMenuMusic() {
    if (!menuMusic) return;
    
    // Fade out suave
    const fadeOut = setInterval(() => {
        if (menuMusic.volume > 0.05) {
            menuMusic.volume -= 0.05;
        } else {
            menuMusic.volume = 0;
            menuMusic.pause();
            clearInterval(fadeOut);
            console.log('🎵 Menu music stopped');
        }
    }, 100);
}

/**
 * Inicializa a música ambiente do jogo
 */
function initGameAmbient() {
    gameAmbientMusic = new Audio('./src/sounds/557211__klankbeeld__hamlet-field-summer-night-short-01-200707_0193.wav');
    gameAmbientMusic.loop = true;
    gameAmbientMusic.volume = 0; // Começa mudo para fade in
    console.log('🦗 Game ambient music loaded');
}

/**
 * Toca a música ambiente do jogo com fade in
 */
function playGameAmbient() {
    if (!gameAmbientMusic) return;
    
    gameAmbientMusic.play().then(() => {
        // Fade in suave
        let vol = 0;
        const fadeIn = setInterval(() => {
            vol += 0.03;
            if (vol >= GAME_AMBIENT_VOLUME) {
                vol = GAME_AMBIENT_VOLUME;
                clearInterval(fadeIn);
            }
            gameAmbientMusic.volume = vol;
        }, 100);
        console.log('🦗 Game ambient music playing');
    }).catch(err => {
        console.log('🦗 Game ambient autoplay blocked');
    });
}

/**
 * Cria a tela de título
 */
function createTitleScreen() {
    titleScreen = document.createElement('div');
    titleScreen.id = 'title-screen';
    titleScreen.innerHTML = `
        <h1 class="title-main"> Em busca da cervejinha... </h1>
        <p class="title-subtitle">Mo sede nesse karai</p>
        <p class="title-press-start">— Pressione ENTER para iniciar —</p>
        <div class="title-controls">
            <span>WASD</span> Mover |
            <span>MOUSE</span> Olhar |
            <span>SPACE</span> Pular |
            <span>F</span> Lanterna
        </div>
    `;
    document.body.appendChild(titleScreen);
}

/**
 * Cria a tela de vitória
 */
function createVictoryScreen() {
    victoryScreen = document.createElement('div');
    victoryScreen.id = 'victory-screen';
    victoryScreen.innerHTML = `
        <div class="victory-content">
            <h1 class="victory-title">🎉 VOCÊ VENCEU! 🎉</h1>
            <p class="victory-subtitle">Encontrou todas as latas de Kaiser!</p>
            <img src="./src/textures/peixinho.png" alt="Peixinho" class="victory-image" />
            <p class="victory-restart">— Pressione ENTER para jogar novamente —</p>
        </div>
    `;
    
    const style = document.createElement('style');
    style.textContent = `
        #victory-screen {
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0, 0, 0, 0.95);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 10000;
            opacity: 0;
            transition: opacity 0.8s ease;
            pointer-events: none;
        }
        
        #victory-screen.visible {
            opacity: 1;
            pointer-events: auto;
        }
        
        .victory-content {
            text-align: center;
            color: white;
            font-family: 'Segoe UI', Arial, sans-serif;
        }
        
        .victory-title {
            font-size: 4rem;
            color: #ffd700;
            text-shadow: 0 0 30px rgba(255, 215, 0, 0.8),
                         0 0 60px rgba(255, 215, 0, 0.5);
            margin-bottom: 20px;
            animation: victoryPulse 1.5s ease-in-out infinite;
        }
        
        @keyframes victoryPulse {
            0%, 100% { transform: scale(1); }
            50% { transform: scale(1.05); }
        }
        
        .victory-subtitle {
            font-size: 1.5rem;
            color: #aaa;
            margin-bottom: 40px;
        }
        
        .victory-image {
            max-width: 400px;
            max-height: 400px;
            border-radius: 20px;
            box-shadow: 0 0 40px rgba(255, 215, 0, 0.5);
            margin-bottom: 40px;
            animation: imageFloat 3s ease-in-out infinite;
        }
        
        @keyframes imageFloat {
            0%, 100% { transform: translateY(0); }
            50% { transform: translateY(-15px); }
        }
        
        .victory-restart {
            font-size: 1.2rem;
            color: #ffd700;
            animation: blink 1.5s ease-in-out infinite;
        }
    `;
    
    document.head.appendChild(style);
    document.body.appendChild(victoryScreen);
}

/**
 * Mostra a tela de vitória
 */
function showVictoryScreen() {
    gameState = 'victory';
    
    // Liberar o pointer lock
    document.exitPointerLock();
    
    // Parar música ambiente
    if (gameAmbientMusic) {
        gameAmbientMusic.pause();
    }
    
    // Mostrar tela de vitória com fade in
    setTimeout(() => {
        if (victoryScreen) {
            victoryScreen.classList.add('visible');
        }
    }, 100);
    
    // Listener para reiniciar
    window.addEventListener('keydown', handleVictoryRestart);
    
    console.log('🏆 Victory screen shown!');
}

/**
 * Reinicia o jogo quando pressiona ENTER na tela de vitória
 */
function handleVictoryRestart(e) {
    if (gameState !== 'victory') return;
    if (e.code !== 'Enter') return;
    
    window.removeEventListener('keydown', handleVictoryRestart);
    window.location.reload(); // Recarrega a página para reiniciar
}

// ============================================================
// GAME OVER SCREEN (Monstro pegou o player)
// ============================================================

let gameOverScreen = null;

/**
 * Cria a tela de Game Over
 */
function createGameOverScreen() {
    gameOverScreen = document.createElement('div');
    gameOverScreen.id = 'gameover-screen';
    gameOverScreen.innerHTML = `
        <div class="gameover-content">
            <h1 class="gameover-title">💀 GAME OVER 💀</h1>
            <p class="gameover-subtitle">O monstro te pegou!</p>
            <p class="gameover-restart">— Pressione ENTER para tentar novamente —</p>
        </div>
    `;
    
    const style = document.createElement('style');
    style.textContent = `
        #gameover-screen {
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(80, 0, 0, 0.95);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 10000;
            opacity: 0;
            transition: opacity 0.5s ease;
            pointer-events: none;
        }
        
        #gameover-screen.visible {
            opacity: 1;
            pointer-events: auto;
        }
        
        .gameover-content {
            text-align: center;
            color: white;
            font-family: 'Segoe UI', Arial, sans-serif;
        }
        
        .gameover-title {
            font-size: 4rem;
            color: #ff3333;
            text-shadow: 0 0 30px rgba(255, 0, 0, 0.8),
                         0 0 60px rgba(255, 0, 0, 0.5);
            margin-bottom: 20px;
            animation: gameoverPulse 1s ease-in-out infinite;
        }
        
        @keyframes gameoverPulse {
            0%, 100% { transform: scale(1); text-shadow: 0 0 30px rgba(255, 0, 0, 0.8); }
            50% { transform: scale(1.05); text-shadow: 0 0 50px rgba(255, 0, 0, 1); }
        }
        
        .gameover-subtitle {
            font-size: 1.5rem;
            color: #ccc;
            margin-bottom: 40px;
        }
        
        .gameover-restart {
            font-size: 1.2rem;
            color: #ff6666;
            animation: blink 1.5s ease-in-out infinite;
        }
    `;
    
    document.head.appendChild(style);
    document.body.appendChild(gameOverScreen);
}

/**
 * Dispara o Game Over quando o monstro pega o player
 */
function triggerGameOver() {
    if (isGameOver) return;
    
    isGameOver = true;
    gameState = 'gameover';
    
    console.log('💀 Game Over! Monster caught you!');
    
    // Liberar o pointer lock
    document.exitPointerLock();
    
    // Parar música ambiente
    if (gameAmbientMusic) {
        gameAmbientMusic.pause();
    }
    
    // Mostrar tela de game over
    setTimeout(() => {
        if (gameOverScreen) {
            gameOverScreen.classList.add('visible');
        }
    }, 100);
    
    // Listener para reiniciar
    window.addEventListener('keydown', handleGameOverRestart);
}

/**
 * Reinicia o jogo quando pressiona ENTER na tela de Game Over
 */
function handleGameOverRestart(e) {
    if (gameState !== 'gameover') return;
    if (e.code !== 'Enter') return;
    
    window.removeEventListener('keydown', handleGameOverRestart);
    window.location.reload();
}

/**
 * Transição da tela de loading para título
 */
function showTitleScreen() {
    gameState = 'title';
    
    // Fade out loading screen
    if (loadingScreen) {
        loadingScreen.style.opacity = '0';
        setTimeout(() => {
            loadingScreen.style.display = 'none';
        }, 500);
    }
    
    // Show title screen
    setTimeout(() => {
        if (titleScreen) {
            titleScreen.classList.add('visible');
        }
        // Tocar música do menu
        playMenuMusic();
    }, 300);
    
    // Listener para iniciar o jogo
    window.addEventListener('keydown', handleStartGame);
}

/**
 * Inicia o jogo quando pressiona ENTER
 */
function handleStartGame(e) {
    if (gameState !== 'title') return;
    if (e.code !== 'Enter' && e.code !== 'Space') return;
    
    gameState = 'playing';
    window.removeEventListener('keydown', handleStartGame);
    
    // Parar música do menu com fade out
    stopMenuMusic();
    
    // Iniciar música ambiente do jogo
    playGameAmbient();
    
    // Tocar áudio de introdução do jogo
    playGameIntro();
    
    // Fade out title screen
    if (titleScreen) {
        titleScreen.style.opacity = '0';
        setTimeout(() => {
            titleScreen.style.display = 'none';
        }, 500);
    }
    
    // Solicitar pointer lock para controle do mouse
    document.body.requestPointerLock();
    
    console.log('🎮 Game started!');
}

// Áudio de introdução do jogo
const gameIntroAudio = new Audio('./src/sounds/Recording (3).m4a');
gameIntroAudio.volume = 1.0;

/**
 * Toca o áudio de introdução quando o jogo inicia
 */
function playGameIntro() {
    gameIntroAudio.currentTime = 0;
    gameIntroAudio.play().then(() => {
        console.log('🎬 Game intro audio playing!');
    }).catch(err => {
        console.log('🎬 Intro audio blocked:', err);
    });
}

// Criar telas ao carregar
createLoadingScreen();
createTitleScreen();
createVictoryScreen();
createGameOverScreen();
initMenuMusic();
initGameAmbient();

// Função de vitória movida para o sistema de coleta no init()
// A lógica de vitória agora está em collectNearestItem()


async function init() {
    // Mostrar progresso inicial
    updateLoadingProgress(0, 'Preparando o ambiente...');
    
    initScene();
    initCamera();
    scene.add(camera);
    initRenderer();
    addLight();
    
    updateLoadingProgress(1, 'Carregando física...');

    console.log("Objetos adicionados globalmente", objects.length);
    console.log(objects);

    // 1. Inicializar Rapier (mundo físico + player)
    try {
        await initRapier();
        console.log('Rapier initialized successfully!');
        updateLoadingProgress(2, 'Carregando cenário...');
    } catch (err) {
        console.error('Failed to initialize Rapier:', err);
    }

    // 2. Carregar modelo principal
    try {
        await loadGLTFModel(
            './src/textures/abandoned_farm__psx_environment/scene.gltf',
            new THREE.Vector3(0, 0, 0),
            1,
            0
        );
        console.log('Main scene loaded.');
        updateLoadingProgress(3, 'Carregando objetos...');
    } catch (err) {
        console.error('Failed to load main scene (continuing):', err);
    }

    // Carregar lanterna
    flashlight();

    // ============================================================
    // 3. ADICIONAR OBJETOS DECORATIVOS E PROPS
    // Use a GUI de debug (canto superior esquerdo) para ver coordenadas!
    // ============================================================

    // TESTE: Carregar Trump FBX diretamente
    const fbxLoader = new FBXLoader();
    const textureLoader = new THREE.TextureLoader();
    
    // Carregar texturas do Trump (cabeça e corpo)
    const trumpHeadTexture = textureLoader.load('./src/textures/donald-trump/textures/RGB_029bc8162a0b407fa6b53d6d697eb0fb_Trump.jpeg');
    const trumpBodyTexture = textureLoader.load('./src/textures/donald-trump/textures/IMG_1100.jpeg');
    
    fbxLoader.load('./src/textures/donald-trump/source/Dancing Twerk.fbx', (fbx) => {
        console.log('🇺🇸 Trump FBX loaded!', fbx);
        
        // Modelos FBX geralmente são muito grandes (em centímetros)
        fbx.scale.setScalar(0.1); // Converter cm para metros
        fbx.position.set(1, 0, -14); // Posição perto do player
        fbx.rotation.y = Math.PI; // Virado para o player
        
        // Log dos meshes para debug
        console.log('🔍 Trump meshes:');
        
        // Coletar todos os meshes primeiro para atribuir texturas por índice
        let meshIndex = 0;
        
        // Aplicar texturas e configurar sombras
        fbx.traverse((obj) => {
            if (obj.isMesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
                
                const meshName = obj.name.toLowerCase();
                console.log(`   Mesh[${meshIndex}]: "${obj.name}"`);
                
                // Atribuir textura baseado no NOME DO MESH:
                // object_3 = Cabeça (textura Trump.jpeg) - ÚLTIMO mesh é a cabeça!
                // object_0, object_1, object_2 = Corpo (textura IMG_1100.jpeg)
                let texture;
                if (meshName.includes('object_1') || meshName.includes('head') || meshName.includes('face')) {
                    texture = trumpHeadTexture;
                    console.log(`      -> Aplicando textura CABEÇA`);
                } else {
                    texture = trumpBodyTexture;
                    console.log(`      -> Aplicando textura CORPO`);
                }

                // Aplicar textura ao material (cada mesh tem material único)
                if (obj.material) {
                    obj.material.map = texture;
                    obj.material.needsUpdate = true;
                }
                
                meshIndex++;
            }
        });
        
        scene.add(fbx);
        
        // Guardar referência global ao modelo do Trump
        trumpModel = fbx;
        
        // Tocar animação se existir
        if (fbx.animations && fbx.animations.length > 0) {
            const mixer = new THREE.AnimationMixer(fbx);
            fbx.animations.forEach((clip) => {
                mixer.clipAction(clip).play();
            });
            animationMixers.push(mixer);
            console.log('💃 Trump animation playing!');
        }
    }, (progress) => {
        console.log('Loading Trump FBX...', (progress.loaded / progress.total * 100).toFixed(1) + '%');
    }, (error) => {
        console.error('❌ Failed to load Trump FBX:', error);
    });

    addModelToScene(
        './src/textures/cow (1)/scene.gltf',
        new THREE.Vector3(5, 0, -3),  // posição
        0.1,                          // escala (era 0.005, agora 4x maior)
        0,                             // rotação Y
        false,
        true                       // false = decorativo (sem colisão)
    );
    addModelToScene(
        './src/textures/cow (1)/scene.gltf',
        new THREE.Vector3(14, 0, -8),  // posição
        0.1,                          // escala (era 0.005, agora 4x maior)
        Math.PI / 2,                             // rotação Y
        false,
        true                       // false = decorativo (sem colisão)
    );
    //Adiciona Kaiser 1 (coletável)
    addModelToScene(
        'src/textures/kaiser__can/scene.gltf',
        new THREE.Vector3(-3, 0.5, -17),  // posição
        0.1,
        Math.PI,                             // rotação Y
        false,
        false,
        'Kaiser 1'                          // nome para coleta
    );

    //Adiciona Kaiser 2 (coletável)
    addModelToScene(
        'src/textures/kaiser__can/scene.gltf',
        new THREE.Vector3(72, 14.5, 38),  // posição
        0.1,
        Math.PI / 4,                             // rotação Y
        false,
        false,
        'Kaiser 2'                          // nome para coleta
    );

    //Adiciona Kaiser 3 (coletável)
    addModelToScene(
        'src/textures/kaiser__can/scene.gltf',
        new THREE.Vector3(-28, 3.5, -36),  // posição
        0.1,
        -Math.PI / 2,                             // rotação Y
        false,
        false,
        'Kaiser 3'                          // nome para coleta
    );

    // ============================================================
    // 4. INICIALIZAR O MONSTRO PERSEGUIDOR
    // ============================================================
    try {
        monster = new Monster(scene, renderer, new THREE.Vector3(26, 0, 9));
        await monster.load('./src/textures/monster/monstro_primeiro.fbx');
        
        // Esconder o monstro inicialmente (só aparece após timer)
        if (monster.model) {
            monster.model.visible = false;
        }
        
        console.log('👹 Monster loaded (hidden until first Kaiser + 2 min timer)');
    } catch (err) {
        console.error('Failed to load monster:', err);
    }

    // Finalizar loading
    updateLoadingProgress(4, 'Pronto!');
    
    // Pequeno delay para mostrar 100%
    await new Promise(resolve => setTimeout(resolve, 500));
    
    // Mostrar tela de título
    showTitleScreen();
    
    // Posição inicial do player (Rapier vai gerenciar depois)
    camera.position.copy(player.position);

    const freeCam = new FreeCam(camera, document.body);

    window.addEventListener('resize', onWindowResize);
    
    // ============================================================
    // SISTEMA DE COLETA (Tecla E)
    // ============================================================
    let nearestCollectible = null;
    
    /**
     * Verifica qual objeto coletável está mais próximo do player
     */
    function findNearestCollectible() {
        let nearest = null;
        let minDist = COLLECT_DISTANCE;
        
        for (const name in collectibles) {
            const item = collectibles[name];
            if (item.collected) continue;
            
            const dist = camera.position.distanceTo(item.position);
            if (dist < minDist) {
                minDist = dist;
                nearest = name;
            }
        }
        
        nearestCollectible = nearest;
        return nearest;
    }
    
    // Som de coleta
    const collectSound = new Audio('./src/sounds/kaiser-na-mao.mp3');
    collectSound.volume = 0.7;
    
    /**
     * Coleta o objeto mais próximo
     */
    function collectNearestItem() {
        if (!nearestCollectible) return;
        
        const item = collectibles[nearestCollectible];
        if (!item || item.collected) return;
        
        // Marcar como coletado
        item.collected = true;
        
        // Remover modelo da cena
        scene.remove(item.model);
        
        // Remover luz de destaque também
        if (item.light) {
            scene.remove(item.light);
        }
        
        // Tocar som de coleta
        collectSound.currentTime = 0; // Reinicia o som caso já esteja tocando
        collectSound.play();
        
        // Incrementar contador de Kaiser
        kaiserGet++;
        
        console.log(`🍺 Coletou: ${nearestCollectible}! (${kaiserGet}/3)`);
        
        // ============================================================
        // ATIVAR TIMER DO MONSTRO NA PRIMEIRA LATA
        // ============================================================
        if (kaiserGet === 1 && !monsterTimerStarted) {
            monsterTimerStarted = true;
            monsterCountdown = MONSTER_DELAY_SECONDS;
            console.log(`👹 Timer do monstro iniciado! ${MONSTER_DELAY_SECONDS} segundos até ele aparecer...`);
            
            // Esconder o monstro inicialmente (se não estiver escondido)
            if (monster && monster.model) {
                monster.model.visible = false;
            }
        }
        
        // Verificar vitória
        if (kaiserGet >= 3) {
            setTimeout(() => {
                showVictoryScreen();
            }, 500);
        }
        
        nearestCollectible = null;
    }
    
    // Listener para tecla E (coleta e interação com Trump)
    window.addEventListener('keydown', (e) => {
        if (gameState !== 'playing') return;
        if (e.code === COLLECT_KEY) {
            // Prioridade: Trump > Coletáveis
            if (nearTrump && !trumpInteracted) {
                interactWithTrump();
            } else {
                collectNearestItem();
            }
        }
    });
    
    /**
     * Atualiza o indicador de coleta (mostrar "Pressione E")
     */
    function updateCollectIndicator() {
        findNearestCollectible();
        
        // Você pode usar o mesmo sistema de interactionIndicator existente
        // ou criar um novo. Aqui vou reaproveitar se existir.
        const indicator = document.getElementById('interaction-indicator');
        if (indicator && nearestCollectible) {
            indicator.textContent = `[E] Pegar ${nearestCollectible}`;
            indicator.style.display = 'block';
        }
    }

    function animate() {
        requestAnimationFrame(animate);
        
        const deltaTime = clock.getDelta();
        
        // Atualiza a física do Rapier (se inicializado)
        if (world) {
            world.step();
        }
        
        // Atualiza visualização de debug dos colliders
        updateDebugRenderer();
        
        // Atualiza animação das portas
        updateDoors(deltaTime);
        
        // Atualiza indicador de interação
        updateInteractionIndicator();
        
        // Atualiza indicador de coleta
        updateCollectIndicator();
        
        // Verifica proximidade do Trump e atualiza indicador
        checkTrumpProximity();
        updateTrumpIndicator();
        
        // Atualiza GUI de debug
        updateDebugGUI();
        
        // Atualiza animações dos modelos
        animationMixers.forEach(mixer => mixer.update(deltaTime));
        
        // ============================================================
        // LÓGICA DO MONSTRO COM TIMER
        // ============================================================
        if (gameState === 'playing' && !isGameOver) {
            
            // Atualizar timer do monstro (só se já pegou a primeira lata)
            if (monsterTimerStarted && !monsterActive) {
                const prevCountdown = monsterCountdown;
                monsterCountdown -= deltaTime;
                
                // Log a cada 30 segundos
                const prev30 = Math.floor(prevCountdown / 30);
                const curr30 = Math.floor(monsterCountdown / 30);
                if (prev30 !== curr30 && monsterCountdown > 0) {
                    const mins = Math.floor(monsterCountdown / 60);
                    const secs = Math.floor(monsterCountdown % 60);
                    console.log(`👹 Monstro aparece em: ${mins}:${secs.toString().padStart(2, '0')}`);
                }
                
                // Aviso quando faltar 30, 10, 5 segundos
                if (prevCountdown > 30 && monsterCountdown <= 30) {
                    console.log('⚠️ AVISO: Monstro aparece em 30 segundos!');
                }
                if (prevCountdown > 10 && monsterCountdown <= 10) {
                    console.log('🚨 PERIGO: Monstro aparece em 10 segundos!');
                }
                if (prevCountdown > 5 && monsterCountdown <= 5) {
                    console.log('💀 CORRA! Monstro aparece em 5 segundos!');
                }
                
                // Ativar monstro quando timer acabar
                if (monsterCountdown <= 0) {
                    monsterActive = true;
                    if (monster && monster.model) {
                        monster.model.visible = true;
                        
                        // Garantir posição inicial válida (caso tenha virado NaN)
                        if (isNaN(monster.model.position.x) || isNaN(monster.model.position.z)) {
                            monster.model.position.set(26, 0, 9); // Resetar para posição inicial
                        }
                        
                        console.log('👹👹👹 O MONSTRO APARECEU! CORRA! 👹👹👹');
                        console.log('Monster position:', monster.model.position);
                        
                        // Tocar áudio de perseguição (uma vez)
                        chaseAudio.currentTime = 0;
                        chaseAudio.play().catch(e => console.log('Erro ao tocar áudio de perseguição:', e));
                    }
                }
            }
            
            // Atualiza o monstro perseguidor (só se estiver ativo)
            if (monster && monster.model && monsterActive) {
                monster.update(deltaTime, camera.position);
                
                // Alinhar ao chão usando Three.js raycast
                if (mainSceneModel) {
                    const monsterPos = monster.model.position;
                    
                    // Só faz raycast se a posição for válida
                    if (!isNaN(monsterPos.x) && !isNaN(monsterPos.z)) {
                        // Criar raycaster para o monstro
                        const monsterRaycaster = new THREE.Raycaster();
                        const rayOrigin = new THREE.Vector3(monsterPos.x, 100, monsterPos.z);
                        const rayDir = new THREE.Vector3(0, -1, 0);
                        
                        monsterRaycaster.set(rayOrigin, rayDir);
                        monsterRaycaster.far = 200;
                        
                        // Intersectar com o modelo principal (incluindo todos os filhos)
                        const hits = monsterRaycaster.intersectObject(mainSceneModel, true);
                        
                        if (hits.length > 0) {
                            // Pegar o primeiro hit (mais próximo)
                            const groundY = hits[0].point.y;
                            // Offset para o monstro não ficar enterrado
                            const monsterHeightOffset = 0.1;
                            monster.model.position.y = groundY + monsterHeightOffset;
                        }
                    }
                }
                
                // Verificar se o monstro pegou o player
                const monsterWorldPos = new THREE.Vector3();
                monster.model.getWorldPosition(monsterWorldPos);
                
                // Comparar apenas no plano XZ (ignorar altura)
                const playerPos2D = new THREE.Vector2(camera.position.x, camera.position.z);
                const monsterPos2D = new THREE.Vector2(monsterWorldPos.x, monsterWorldPos.z);
                const distToMonster = playerPos2D.distanceTo(monsterPos2D);
                
                if (distToMonster < MONSTER_CATCH_DISTANCE) {
                    console.log('💀 Monster caught you! Distance:', distToMonster);
                    triggerGameOver();
                }
            }
        }
        
        freeCam.update(deltaTime);
        renderer.render(scene, camera);
    }

    animate();
}

/* =========================
   SCENE
========================= */
function initScene() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);
    scene.fog = new THREE.Fog(0x000000, 10, 35);
}

/* =========================
   CAMERA
========================= */
function initCamera() {
    camera = new THREE.PerspectiveCamera(
        75,
        window.innerWidth / window.innerHeight,
        0.1,
        1000
    );
    camera.position.set(0, 1.6, 5);
}

/* =========================
   RENDERER
========================= */
function initRenderer() {
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;

    document.body.appendChild(renderer.domElement);
}

/* =========================
   LIGHT
========================= */
function addLight() {
    const ambient = new THREE.AmbientLight(0x404040, 0.4);
    scene.add(ambient);

    const moonLight = new THREE.DirectionalLight(0x9db4ff, 0.6);
    moonLight.position.set(5, 10, 5);
    moonLight.castShadow = true;
    scene.add(moonLight);
}

/* =========================
   ADICIONAR MODELO À CENA (Helper)
========================= */

/**
 * Adiciona um modelo GLTF à cena (decorativo ou com colisão, com ou sem animação)
 * 
 * @param {string} path - Caminho do arquivo GLTF
 * @param {THREE.Vector3} position - Posição no mundo (use a GUI de debug para ver coordenadas)
 * @param {number} scale - Escala do modelo (1 = tamanho original)
 * @param {number} rotationY - Rotação em radianos no eixo Y (0 = sem rotação)
 * @param {boolean} hasCollider - Se true, cria collider Rapier (player colide com objeto)
 * @param {boolean|number} playAnimation - Se true, toca todas animações. Se number, toca animação específica por índice
 * @param {string|null} name - Nome único do objeto (para coletáveis/referência global)
 * 
 * @example
 * // Decorativo (sem colisão, sem animação)
 * addModelToScene('./src/textures/cow/scene.gltf', new THREE.Vector3(5, 0, -3), 0.5, 0, false);
 * 
 * // Com colisão
 * addModelToScene('./src/textures/barril/scene.gltf', new THREE.Vector3(2, 0, 1), 1.0, 0, true);
 * 
 * // Com animação (toca a primeira animação)
 * addModelToScene('./src/textures/animal/scene.gltf', new THREE.Vector3(0, 0, 0), 1.0, 0, false, true);
 * 
 * // Coletável com nome (para pegar com E)
 * addModelToScene('./src/textures/item/scene.gltf', new THREE.Vector3(0, 0, 0), 1.0, 0, false, false, 'item1');
 */
function addModelToScene(path, position, scale, rotationY = 0, hasCollider = false, playAnimation = false, name = null) {
    const loader = new GLTFLoader();
    loader.load(path, (gltf) => {
        const model = gltf.scene;
        
        model.scale.setScalar(scale);
        model.position.copy(position);
        model.rotation.y = rotationY;
        
        // Configurar sombras
        model.traverse((obj) => {
            if (obj.isMesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
            }
        });
        
        scene.add(model);
        
        // Criar collider Rapier se necessário
        if (hasCollider && world && RAPIER) {
            buildRapierColliders(model);
            console.log(`✅ Model added WITH collision: ${path}`);
        } else {
            console.log(`🎨 Model added (decorative): ${path}`);
        }
        
        // ============================================================
        // ANIMAÇÕES
        // ============================================================
        if (playAnimation !== false && gltf.animations && gltf.animations.length > 0) {
            const mixer = new THREE.AnimationMixer(model);
            
            // Listar animações disponíveis
            console.log(`🎬 Animations found in ${path}:`);
            gltf.animations.forEach((clip, i) => {
                console.log(`   [${i}] "${clip.name}" (${clip.duration.toFixed(2)}s)`);
            });
            
            if (playAnimation === true) {
                // Tocar TODAS as animações
                gltf.animations.forEach((clip) => {
                    const action = mixer.clipAction(clip);
                    action.play();
                });
                console.log(`▶️ Playing ALL animations`);
            } else if (typeof playAnimation === 'number') {
                // Tocar animação específica por índice
                const clipIndex = Math.min(playAnimation, gltf.animations.length - 1);
                const clip = gltf.animations[clipIndex];
                const action = mixer.clipAction(clip);
                action.play();
                console.log(`▶️ Playing animation [${clipIndex}]: "${clip.name}"`);
            }
            
            // Adicionar mixer ao array global para update no loop
            animationMixers.push(mixer);
        } else if (playAnimation !== false) {
            console.log(`⚠️ No animations found in ${path}`);
        }
        
        // ============================================================
        // REGISTRAR OBJETO COLETÁVEL (APENAS Kaiser)
        // ============================================================
        if (name && name.toLowerCase().includes('kaiser')) {
            // Criar luz de destaque para Kaiser (suave, apenas para destacar)
            const itemLight = new THREE.PointLight(0xffffcc, 3, 6); // Luz branca/amarelada suave
            itemLight.position.copy(position);
            itemLight.position.y += 0.3; // Bem perto do item
            scene.add(itemLight);
            
            collectibles[name] = {
                model: model,
                position: position.clone(),
                collected: false,
                light: itemLight
            };
            console.log(`🎯 Collectible registered: "${name}" at (${position.x}, ${position.y}, ${position.z}) ✨`);
        } else if (name) {
            // Objeto com nome mas NÃO coletável (ex: perseguidor)
            console.log(`🏷️ Named object (not collectible): "${name}" at (${position.x}, ${position.y}, ${position.z})`);
        }
        
        console.log(`   Position: (${position.x}, ${position.y}, ${position.z}) | Scale: ${scale}`);
        
    }, undefined, (error) => {
        console.error(`❌ Failed to load model: ${path}`, error);
    });
}

/* =========================
   LOAD GLTF (Cena Principal)
========================= */
function loadGLTFModel(path, position, scale, rotationY) {
    const loader = new GLTFLoader();
    return new Promise((resolve, reject) => {
        loader.load(
            path,
            (gltf) => {
                const model = gltf.scene;

                model.position.copy(position);
                model.scale.setScalar(scale);
                model.rotation.y = rotationY;

                // ============================================================
                // DEBUG: Listar todos os objetos do GLTF para encontrar portas
                // ============================================================
                console.log('=== GLTF STRUCTURE ANALYSIS ===');
                
                // Verificar se há animações no GLTF
                if (gltf.animations && gltf.animations.length > 0) {
                    console.log('🎬 ANIMATIONS FOUND:', gltf.animations.length);
                    gltf.animations.forEach((anim, i) => {
                        console.log(`  Animation ${i}: "${anim.name}" (${anim.duration.toFixed(2)}s)`);
                    });
                } else {
                    console.log('❌ No animations in this GLTF');
                }
                
                // Listar todos os objetos com nomes que parecem ser portas
                // Apenas registrar meshes que são PORTAS REAIS (não frames)
                const doorKeywords = ['_door_', '_door3_'];
                
                // Keywords para EXCLUIR (frames, molduras, containers)
                const excludeKeywords = [
                    'plane025', 'plane027',  // Portas de vidro grandes (parecem ser frames)
                    'plane030', 'plane031',  // Possíveis frames
                    'contwindow',            // Container de janela
                    'frame', 'moldura'       // Palavras genéricas
                ];
                
                const potentialDoors = [];
                const allObjects = [];
                
                model.traverse((obj) => {
                    // Guardar referência de todos os objetos com nome
                    if (obj.name) {
                        allObjects.push({
                            name: obj.name,
                            type: obj.type,
                            isMesh: obj.isMesh,
                            position: obj.position.clone()
                        });
                        
                        // Verificar se é uma MESH de porta (não Object3D pai)
                        const nameLower = obj.name.toLowerCase();
                        
                        // Verificar se contém keyword de porta
                        const isDoorKeyword = doorKeywords.some(kw => nameLower.includes(kw));
                        
                        // Verificar se deve ser excluído
                        const isExcluded = excludeKeywords.some(kw => nameLower.includes(kw));
                        
                        if (DOORS_ENABLED && obj.isMesh && isDoorKeyword && !isExcluded) {
                            potentialDoors.push(obj);
                            console.log(`🚪 DOOR REGISTERED: "${obj.name}" (${obj.type})`);
                            
                            // REGISTRAR PORTA PARA INTERAÇÃO!
                            registerDoor(obj);
                        } else if (DOORS_ENABLED && obj.isMesh && isDoorKeyword && isExcluded) {
                            console.log(`⛔ DOOR EXCLUDED (frame?): "${obj.name}"`);
                        }
                    }
                    
                    if (obj.isMesh) {
                        obj.castShadow = true;
                        obj.receiveShadow = true;

                        // PSX look (opcional)
                        if (obj.material && obj.material.map) {
                            obj.material.map.magFilter = THREE.NearestFilter;
                            obj.material.map.minFilter = THREE.NearestFilter;
                        }
                    }
                });
                
                // Mostrar estatísticas
                console.log(`📊 Total objects with names: ${allObjects.length}`);
                console.log(`🚪 Doors registered for interaction: ${doors.length}`);
                
                // Listar TODOS os nomes únicos (para análise manual)
                const uniqueNames = [...new Set(allObjects.map(o => o.name))];
                console.log('📋 All unique object names:', uniqueNames);
                
                // Guardar portas potenciais para acesso global
                window.potentialDoors = potentialDoors;
                window.gltfObjects = allObjects;
                
                console.log('=== END GLTF ANALYSIS ===');
                console.log('💡 TIP: Press E near a door to open/close it!');
                // ============================================================
                
                console.log('Model loaded:', model);
                scene.add(model);
                
                // Guardar referência para raycast do monstro
                mainSceneModel = model;
                
                // Criar colliders Rapier a partir do modelo
                buildRapierColliders(model);
                
                resolve(model);
            },
            undefined,
            (error) => {
                console.error('Erro ao carregar GLTF:', error);
                reject(error);
            }
        );
    });
}

/* =========================
   RESIZE
========================= */
function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

// ============================================================
// FLASHLIGHT (Lanterna)
// ============================================================

// Variáveis globais da lanterna
let flashlightModel = null;   // Modelo 3D da lanterna
let flashlightLight = null;   // SpotLight da lanterna
let flashlightOn = true;      // Estado ligado/desligado

/**
 * Carrega e configura a lanterna do jogador
 * - Modelo 3D posicionado como em FPS
 * - SpotLight para iluminação
 * - Toggle com tecla F
 */
function flashlight() {
    console.log('Loading flashlight...');
    
    // ============================================================
    // CONFIGURAÇÕES DA LANTERNA - AJUSTE CONFORME NECESSÁRIO
    // ============================================================
    
    // Cor da luz (branco levemente amarelado = lanterna realista)
    const lightColor = 0xfff5e6;
    
    // Intensidade da luz (quanto maior, mais forte)
    // Típico: 1.0 a 5.0
    const lightIntensity = 7.0;
    
    // Distância máxima que a luz alcança (em metros)
    // Típico: 15 a 30 para lanterna
    const lightDistance = 35;
    
    // Ângulo do cone de luz (em radianos)
    // Math.PI / 6 = 30 graus, Math.PI / 4 = 45 graus
    const lightAngle = Math.PI / 4;
    
    // Suavidade da borda do cone (0 = borda dura, 1 = muito suave)
    // Típico: 0.3 a 0.5
    const lightPenumbra = 0.2;
    
    // Decaimento da luz com distância (2 = fisicamente correto)
    const lightDecay = 2;
    
    // ============================================================
    // CRIAR LUZ SPOTLIGHT
    // ============================================================
    
    flashlightLight = new THREE.SpotLight(
        lightColor,
        lightIntensity,
        lightDistance,
        lightAngle,
        lightPenumbra,
        lightDecay
    );
    
    // Posição da luz (na frente da câmera, levemente abaixo)
    flashlightLight.position.set(0, 0, 0);
    
    // Target da luz (para onde ela aponta)
    // Precisa estar na cena para funcionar
    const lightTarget = new THREE.Object3D();
    lightTarget.position.set(0, 0, -1); // Aponta para frente
    camera.add(lightTarget);
    flashlightLight.target = lightTarget;
    
    // Configurar sombras da lanterna
    flashlightLight.castShadow = true;
    flashlightLight.shadow.mapSize.width = 512;
    flashlightLight.shadow.mapSize.height = 512;
    flashlightLight.shadow.camera.near = 0.1;
    flashlightLight.shadow.camera.far = lightDistance;
    
    // Adicionar luz à câmera (segue o player)
    camera.add(flashlightLight);
    
    console.log('Flashlight SpotLight created');
    
    // ============================================================
    // CARREGAR MODELO 3D DA LANTERNA
    // ============================================================
    
    const loader = new GLTFLoader();
    loader.load('./src/textures/flashlight/scene.gltf', (gltf) => {
        flashlightModel = gltf.scene;
        
        // ============================================================
        // POSIÇÃO DO MODELO - ESTILO FPS
        // ============================================================
        
        // Escala do modelo
        flashlightModel.scale.setScalar(4.0);
        
        // Posição: canto inferior direito da tela
        // X positivo = direita, Y negativo = baixo, Z negativo = frente
        flashlightModel.position.set(
            0.35,   // Mais para a direita
            -0.35,  // Mais para baixo
            -0.6    // Distância da câmera
        );
        
        // Rotação para apontar para frente
        // Ajuste esses valores se o modelo estiver virado errado
        flashlightModel.rotation.set(
            0.01,           // Leve inclinação para cima (pitch)
            Math.PI / 1.65,       // Virado 180° (se necessário)
            0          // Sem roll
        );
        
        // Adicionar à câmera
        camera.add(flashlightModel);
        objects["Flashlight"] = flashlightModel;

        console.log('Flashlight model loaded and positioned');
        
    }, undefined, (error) => {
        console.error('Failed to load flashlight model:', error);
    });
    
    // ============================================================
    // TOGGLE DA LANTERNA (Tecla F)
    // ============================================================
    
    window.addEventListener('keydown', (e) => {
        if (e.code === 'KeyF') {
            toggleFlashlight();
        }
    });
}

// Som da lanterna (ligar/desligar)
const flashlightSound = new Audio('./src/sounds/WhatsApp Ptt 2025-12-14 at 10.52.33 PM.ogg');
flashlightSound.volume = 0.6;

/**
 * Liga/desliga a lanterna
 */
function toggleFlashlight() {
    flashlightOn = !flashlightOn;
    
    if (flashlightLight) {
        flashlightLight.visible = flashlightOn;
    }
    
    // Tocar som de toggle
    flashlightSound.currentTime = 0; // Reinicia caso já esteja tocando
    flashlightSound.play();
    
    console.log('Flashlight:', flashlightOn ? 'ON' : 'OFF');
}

// ============================================================
// SISTEMA DE PORTAS - FUNÇÕES
// ============================================================

/**
 * Registra uma porta para ser interativa
 * @param {THREE.Object3D} mesh - O mesh da porta
 */
function registerDoor(mesh) {
    // Calcular o bounding box para encontrar o ponto de pivô (dobradiça)
    const box = new THREE.Box3().setFromObject(mesh);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    
    // Guardar a rotação inicial
    const initialRotation = mesh.rotation.y;
    
    // Criar objeto de porta
    const door = {
        mesh: mesh,
        isOpen: false,
        isAnimating: false,
        initialRotation: initialRotation,
        targetRotation: initialRotation,
        openAngle: Math.PI / 2,  // 90 graus
        animationSpeed: 3.0,     // Velocidade de abertura/fechamento
        center: center.clone(),
        name: mesh.name
    };
    
    doors.push(door);
    console.log(`🚪 Door registered: "${mesh.name}"`);
}

/**
 * Encontra a porta mais próxima do jogador
 * @returns {Object|null} - Objeto da porta ou null
 */
function findNearestDoor() {
    if (doors.length === 0) return null;
    
    const playerPos = camera.position;
    let nearest = null;
    let nearestDistance = DOOR_INTERACTION_DISTANCE;
    
    for (const door of doors) {
        // Calcular posição mundial da porta
        const doorWorldPos = new THREE.Vector3();
        door.mesh.getWorldPosition(doorWorldPos);
        
        const distance = playerPos.distanceTo(doorWorldPos);
        
        if (distance < nearestDistance) {
            nearestDistance = distance;
            nearest = door;
        }
    }
    
    return nearest;
}

/**
 * Alterna o estado da porta (abre/fecha)
 * @param {Object} door - Objeto da porta
 */
function toggleDoor(door) {
    if (!door || door.isAnimating) return;
    
    door.isOpen = !door.isOpen;
    door.isAnimating = true;
    
    // Calcular rotação alvo
    if (door.isOpen) {
        door.targetRotation = door.initialRotation + door.openAngle;
        console.log(`🚪 Opening door: "${door.name}"`);
    } else {
        door.targetRotation = door.initialRotation;
        console.log(`🚪 Closing door: "${door.name}"`);
    }
}

/**
 * Atualiza a animação de todas as portas
 * Chamar no loop de animação
 * @param {number} deltaTime - Tempo desde o último frame
 */
function updateDoors(deltaTime) {
    for (const door of doors) {
        if (!door.isAnimating) continue;
        
        const currentRotation = door.mesh.rotation.y;
        const diff = door.targetRotation - currentRotation;
        
        // Se chegou perto o suficiente, finalizar
        if (Math.abs(diff) < 0.01) {
            door.mesh.rotation.y = door.targetRotation;
            door.isAnimating = false;
            continue;
        }
        
        // Interpolar suavemente
        const step = Math.sign(diff) * door.animationSpeed * deltaTime;
        
        // Não ultrapassar o alvo
        if (Math.abs(step) > Math.abs(diff)) {
            door.mesh.rotation.y = door.targetRotation;
            door.isAnimating = false;
        } else {
            door.mesh.rotation.y += step;
        }
    }
    
    // Atualizar porta mais próxima (para UI)
    nearestDoor = findNearestDoor();
}

/**
 * Tenta interagir com a porta mais próxima
 */
function interactWithNearestDoor() {
    const door = findNearestDoor();
    if (door) {
        toggleDoor(door);
    } else {
        console.log('No door nearby to interact with');
    }
}

// Event listener para interação com portas (Tecla E)
window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyE') {
        interactWithNearestDoor();
    }
});

// ============================================================
// UI INDICATOR - Mostra quando pode interagir
// ============================================================

let interactionIndicator = null;

function createInteractionIndicator() {
    // Criar elemento HTML para mostrar "Press E to interact"
    interactionIndicator = document.createElement('div');
    interactionIndicator.id = 'interaction-indicator';
    interactionIndicator.innerHTML = 'Pressione <strong>E</strong> para interagir';
    interactionIndicator.style.cssText = `
        position: fixed;
        bottom: 30%;
        left: 50%;
        transform: translateX(-50%);
        background: rgba(0, 0, 0, 0.7);
        color: white;
        padding: 10px 20px;
        border-radius: 5px;
        font-family: Arial, sans-serif;
        font-size: 14px;
        display: none;
        pointer-events: none;
        z-index: 1000;
    `;
    document.body.appendChild(interactionIndicator);
}

function updateInteractionIndicator() {
    if (!interactionIndicator) return;
    
    if (nearestDoor) {
        interactionIndicator.style.display = 'block';
        const action = nearestDoor.isOpen ? 'fechar' : 'abrir';
        interactionIndicator.innerHTML = `Pressione <strong>E</strong> para ${action}`;
    } else {
        interactionIndicator.style.display = 'none';
    }
}

// Criar indicador ao iniciar
createInteractionIndicator();

// ============================================================
// TRUMP INTERACTION - Legenda e Sistema de Interação
// ============================================================

let trumpSubtitle = null;
let nearTrump = false;

/**
 * Cria o elemento de legenda do Trump (estilo meme)
 */
function createTrumpSubtitle() {
    trumpSubtitle = document.createElement('div');
    trumpSubtitle.id = 'trump-subtitle';
    trumpSubtitle.style.cssText = `
        position: fixed;
        bottom: 15%;
        left: 50%;
        transform: translateX(-50%);
        background: rgba(0, 0, 0, 0.85);
        color: #fff;
        padding: 20px 40px;
        border-radius: 10px;
        font-family: 'Impact', 'Arial Black', sans-serif;
        font-size: 28px;
        text-align: center;
        display: none;
        pointer-events: none;
        z-index: 2000;
        border: 3px solid #ffd700;
        text-transform: uppercase;
        letter-spacing: 2px;
        text-shadow: 2px 2px 4px rgba(0,0,0,0.8);
        max-width: 80%;
        animation: subtitlePop 0.3s ease-out;
    `;
    
    // Adicionar animação CSS
    const style = document.createElement('style');
    style.textContent = `
        @keyframes subtitlePop {
            0% { transform: translateX(-50%) scale(0.8); opacity: 0; }
            100% { transform: translateX(-50%) scale(1); opacity: 1; }
        }
        
        @keyframes subtitleGlow {
            0%, 100% { border-color: #ffd700; }
            50% { border-color: #ff6b00; }
        }
    `;
    document.head.appendChild(style);
    document.body.appendChild(trumpSubtitle);
}

/**
 * Mostra a legenda do Trump com o texto
 */
function showTrumpSubtitle(text, duration = 5000) {
    if (!trumpSubtitle) return;
    
    trumpSubtitle.textContent = text;
    trumpSubtitle.style.display = 'block';
    trumpSubtitle.style.animation = 'subtitlePop 0.3s ease-out, subtitleGlow 1s ease-in-out infinite';
    
    // Esconder após a duração
    setTimeout(() => {
        trumpSubtitle.style.display = 'none';
    }, duration);
}

/**
 * Faz o Trump se virar para olhar para o player
 */
function trumpLookAtPlayer() {
    if (!trumpModel || !camera) return;
    
    // Calcular direção do Trump para o player
    const trumpPos = trumpModel.position.clone();
    const playerPos = camera.position.clone();
    
    // Ignorar altura (Y) para rotação horizontal apenas
    playerPos.y = trumpPos.y;
    
    // Calcular ângulo
    const direction = new THREE.Vector3().subVectors(playerPos, trumpPos);
    const angle = Math.atan2(direction.x, direction.z);
    
    // Animar a rotação suavemente
    const startRotation = trumpModel.rotation.y;
    const targetRotation = angle;
    const duration = 500; // ms
    const startTime = performance.now();
    
    function animateRotation() {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(elapsed / duration, 1);
        
        // Easing suave
        const eased = 1 - Math.pow(1 - progress, 3);
        
        // Interpolar rotação
        trumpModel.rotation.y = startRotation + (targetRotation - startRotation) * eased;
        
        if (progress < 1) {
            requestAnimationFrame(animateRotation);
        }
    }
    
    animateRotation();
}

/**
 * Interage com o Trump (toca áudio, vira, mostra legenda)
 */
function interactWithTrump() {
    if (!trumpModel || trumpInteracted) return;
    
    // Marcar como já interagido (para não repetir)
    trumpInteracted = true;
    
    console.log('🇺🇸 Interacting with Trump!');
    
    // 1. Fazer Trump olhar para o player
    trumpLookAtPlayer();
    
    // 2. Tocar áudio
    trumpAudio.currentTime = 0;
    trumpAudio.play();
    
    // 3. Mostrar legenda (ajuste o texto como quiser!)
    showTrumpSubtitle('Bah ne que vontade de tomar uma kaizer bem geladinha', 6000);
    
    // Permitir interagir novamente após o áudio terminar
    trumpAudio.onended = () => {
        setTimeout(() => {
            trumpInteracted = false;
            console.log('🇺🇸 Trump ready for interaction again!');
        }, 3000); // 3 segundos após o áudio terminar
    };
}

/**
 * Verifica se o player está perto do Trump
 */
function checkTrumpProximity() {
    if (!trumpModel || !camera) return false;
    
    const dist = camera.position.distanceTo(trumpPosition);
    nearTrump = dist < TRUMP_INTERACTION_DISTANCE;
    
    return nearTrump;
}

/**
 * Atualiza o indicador de interação do Trump
 */
function updateTrumpIndicator() {
    if (!interactionIndicator) return;
    
    if (nearTrump && !trumpInteracted) {
        interactionIndicator.style.display = 'block';
        interactionIndicator.innerHTML = `Pressione <strong>E</strong> para falar com Trump 🇺🇸`;
    }
}

// Criar legenda do Trump ao iniciar
createTrumpSubtitle();

// ============================================================
// DEBUG GUI - Mostra coordenadas e informações úteis
// ============================================================

let debugGUI = null;
const DEBUG_GUI_ENABLED = true;  // Mude para false para desabilitar

function createDebugGUI() {
    if (!DEBUG_GUI_ENABLED) return;
    
    debugGUI = document.createElement('div');
    debugGUI.id = 'debug-gui';
    debugGUI.style.cssText = `
        position: fixed;
        top: 10px;
        left: 10px;
        background: rgba(0, 0, 0, 0.8);
        color: #00ff00;
        padding: 15px;
        border-radius: 8px;
        font-family: 'Consolas', 'Monaco', monospace;
        font-size: 13px;
        min-width: 220px;
        pointer-events: none;
        z-index: 1000;
        border: 1px solid #00ff00;
    `;
    
    debugGUI.innerHTML = `
        <div style="color: #ffff00; font-weight: bold; margin-bottom: 10px; border-bottom: 1px solid #444; padding-bottom: 5px;">
            📍 DEBUG INFO
        </div>
        <div id="debug-position">Position: X: 0.00 | Y: 0.00 | Z: 0.00</div>
        <div id="debug-rotation">Rotation: Pitch: 0° | Yaw: 0°</div>
        <div id="debug-fps" style="margin-top: 8px;">FPS: 0</div>
        <div id="debug-grounded">Grounded: false</div>
        <div id="debug-kaiser" style="margin-top: 8px; color: #ffd700; font-size: 14px;">🍺 Kaiser: 0/3</div>
        <div style="margin-top: 10px; border-top: 1px solid #444; padding-top: 8px;">
            <div style="color: #ff4444; font-weight: bold; margin-bottom: 5px;">👹 MONSTER</div>
            <div id="debug-monster-timer">Timer: Aguardando...</div>
            <div id="debug-monster-pos">Pos: ---</div>
            <div id="debug-monster-dist">Dist: ---</div>
            <div id="debug-monster-status">Status: Inativo</div>
        </div>
        <div style="margin-top: 10px; color: #888; font-size: 11px; border-top: 1px solid #444; padding-top: 8px;">
            <div><span style="color:#fff">WASD</span> Mover</div>
            <div><span style="color:#fff">SPACE</span> Pular</div>
            <div><span style="color:#fff">F</span> Lanterna</div>
            <div><span style="color:#fff">E</span> Coletar</div>
            <div><span style="color:#fff">ESC</span> Liberar mouse</div>
        </div>
    `;
    
    document.body.appendChild(debugGUI);
}

// Variáveis para cálculo de FPS
let frameCount = 0;
let lastFPSUpdate = performance.now();
let currentFPS = 0;

function updateDebugGUI() {
    if (!DEBUG_GUI_ENABLED || !debugGUI) return;
    
    // Calcular FPS
    frameCount++;
    const now = performance.now();
    if (now - lastFPSUpdate >= 1000) {
        currentFPS = frameCount;
        frameCount = 0;
        lastFPSUpdate = now;
    }
    
    // Atualizar posição
    const pos = camera.position;
    const posElement = document.getElementById('debug-position');
    if (posElement) {
        posElement.innerHTML = `
            <span style="color:#ff6666">X:</span> ${pos.x.toFixed(2)} | 
            <span style="color:#66ff66">Y:</span> ${pos.y.toFixed(2)} | 
            <span style="color:#6666ff">Z:</span> ${pos.z.toFixed(2)}
        `;
    }
    
    // Atualizar rotação (convertendo radianos para graus)
    const rotElement = document.getElementById('debug-rotation');
    if (rotElement) {
        const pitchDeg = THREE.MathUtils.radToDeg(camera.rotation.x).toFixed(1);
        const yawDeg = THREE.MathUtils.radToDeg(camera.rotation.y).toFixed(1);
        rotElement.innerHTML = `
            <span style="color:#ffaa66">Pitch:</span> ${pitchDeg}° | 
            <span style="color:#66aaff">Yaw:</span> ${yawDeg}°
        `;
    }
    
    // Atualizar FPS
    const fpsElement = document.getElementById('debug-fps');
    if (fpsElement) {
        const fpsColor = currentFPS >= 50 ? '#00ff00' : currentFPS >= 30 ? '#ffff00' : '#ff0000';
        fpsElement.innerHTML = `<span style="color:${fpsColor}">FPS:</span> ${currentFPS}`;
    }
    
    // Atualizar estado grounded
    const groundedElement = document.getElementById('debug-grounded');
    if (groundedElement && characterController) {
        const grounded = characterController.computedGrounded();
        const groundedColor = grounded ? '#00ff00' : '#ff6666';
        groundedElement.innerHTML = `<span style="color:${groundedColor}">Grounded:</span> ${grounded}`;
    }
    
    // Atualizar contador de Kaiser
    const kaiserElement = document.getElementById('debug-kaiser');
    if (kaiserElement) {
        const kaiserColor = kaiserGet >= 3 ? '#00ff00' : '#ffd700';
        kaiserElement.innerHTML = `<span style="color:${kaiserColor}">🍺 Kaiser: ${kaiserGet}/3</span>`;
    }
    
    // ============================================================
    // ATUALIZAR INFO DO MONSTRO
    // ============================================================
    
    // Timer do monstro
    const timerElement = document.getElementById('debug-monster-timer');
    if (timerElement) {
        if (!monsterTimerStarted) {
            timerElement.innerHTML = `<span style="color:#888">Timer: Pegue a 1ª Kaiser</span>`;
        } else if (!monsterActive) {
            const mins = Math.floor(monsterCountdown / 60);
            const secs = Math.floor(monsterCountdown % 60);
            const timeStr = `${mins}:${secs.toString().padStart(2, '0')}`;
            const timerColor = monsterCountdown <= 30 ? '#ff4444' : monsterCountdown <= 60 ? '#ffaa00' : '#00ff00';
            timerElement.innerHTML = `<span style="color:${timerColor}">Timer: ${timeStr}</span>`;
        } else {
            timerElement.innerHTML = `<span style="color:#ff0000; font-weight:bold">⚠️ MONSTRO ATIVO!</span>`;
        }
    }
    
    // Posição do monstro
    const monsterPosElement = document.getElementById('debug-monster-pos');
    if (monsterPosElement && monster && monster.model) {
        const mPos = new THREE.Vector3();
        monster.model.getWorldPosition(mPos);
        monsterPosElement.innerHTML = `<span style="color:#ff6666">Pos:</span> X:${mPos.x.toFixed(1)} Y:${mPos.y.toFixed(1)} Z:${mPos.z.toFixed(1)}`;
    }
    
    // Distância do monstro ao player
    const monsterDistElement = document.getElementById('debug-monster-dist');
    if (monsterDistElement && monster && monster.model) {
        const mPos = new THREE.Vector3();
        monster.model.getWorldPosition(mPos);
        const dist = camera.position.distanceTo(mPos);
        const distColor = dist < 5 ? '#ff0000' : dist < 15 ? '#ffaa00' : '#00ff00';
        monsterDistElement.innerHTML = `<span style="color:${distColor}">Dist: ${dist.toFixed(1)}m</span>`;
    }
    
    // Status do monstro
    const monsterStatusElement = document.getElementById('debug-monster-status');
    if (monsterStatusElement) {
        let status, statusColor;
        if (!monsterTimerStarted) {
            status = 'Dormindo';
            statusColor = '#888888';
        } else if (!monsterActive) {
            status = 'Esperando...';
            statusColor = '#ffaa00';
        } else {
            status = 'PERSEGUINDO!';
            statusColor = '#ff0000';
        }
        monsterStatusElement.innerHTML = `<span style="color:${statusColor}">Status: ${status}</span>`;
    }
}

// Criar GUI ao iniciar
createDebugGUI();


/* =========================
   FREE CAMERA (First Person Controller)
========================= */
class FreeCam {
    constructor(camera, domElement) {
        this.camera = camera;
        this.domElement = domElement;

        // ============================================================
        // CONFIGURAÇÕES DE MOVIMENTO - AJUSTE ESSES VALORES CONFORME NECESSÁRIO
        // ============================================================
        
        // Velocidade de caminhada em metros por segundo
        // Valor típico: 3.0 a 5.0 (humano caminhando = ~1.4, correndo = ~5.0)
        this.moveSpeed = 4.0;
        
        // Sensibilidade do mouse para rotação da câmera
        // Valores menores = mais lento, maiores = mais rápido
        // Típico: 0.001 a 0.003
        this.rotationSpeed = 0.002;
        
        // Força do pulo em metros por segundo (velocidade inicial para cima)
        // Valor típico: 5.0 a 8.0 (quanto maior, mais alto o pulo)
        this.jumpForce = 7.0;
        
        // Gravidade aplicada ao player em m/s²
        // Valor real: 9.81, valores maiores = queda mais rápida e responsiva
        // 30-40 é comum em jogos para sensação mais "arcade"
        this.gravity = 35.0;
        
        // ============================================================
        // ESTADO INTERNO - NÃO MODIFICAR DIRETAMENTE
        // ============================================================
        
        this.keys = {};
        this.pointerLocked = false;
        this.pitch = 0; // Rotação vertical (olhar cima/baixo)
        this.yaw = 0;   // Rotação horizontal (olhar esquerda/direita)
        
        // Velocidade vertical do player (para pulo/queda quando sem Rapier)
        this.verticalVelocity = 0;
        
        // Flag para evitar pulos múltiplos no ar
        this.isGrounded = false;
        
        // Ordem YXZ evita gimbal lock para câmera em primeira pessoa
        this.camera.rotation.order = 'YXZ';
        
        this.initPointerLock();
        this.addEventListeners();
    }

    initPointerLock() {
        this.domElement.addEventListener('click', () => {
            this.domElement.requestPointerLock();
        });

        document.addEventListener('pointerlockchange', () => {
            this.pointerLocked = document.pointerLockElement === this.domElement;
        });
    }

    addEventListeners() {
        window.addEventListener('keydown', (e) => (this.keys[e.code] = true));
        window.addEventListener('keyup', (e) => (this.keys[e.code] = false));

        this.domElement.addEventListener('mousemove', (e) => {
            if (this.pointerLocked) {
                this.yaw -= e.movementX * this.rotationSpeed;
                this.pitch -= e.movementY * this.rotationSpeed;
                
                // Limita o pitch para não virar de cabeça para baixo
                // -PI/2 = olhando direto para baixo, +PI/2 = olhando direto para cima
                this.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.pitch));

                this.camera.rotation.set(this.pitch, this.yaw, 0);
            }
        });
    }

    update(deltaTime) {
        // Usa o deltaTime passado pelo loop de animação
        // Limita delta para evitar problemas com frame drops grandes
        const clampedDelta = Math.min(deltaTime, 0.1);
        
        // ============================================================
        // CALCULAR DIREÇÃO DE MOVIMENTO BASEADA NA CÂMERA
        // ============================================================
        
        // Direção para frente (onde a câmera está olhando, ignorando Y)
        const direction = new THREE.Vector3();
        this.camera.getWorldDirection(direction);
        direction.y = 0; // Remove componente vertical
        direction.normalize();

        // Direção para a direita (perpendicular à frente)
        const right = new THREE.Vector3();
        right.crossVectors(direction, this.camera.up).normalize();

        // ============================================================
        // CONSTRUIR VETOR DE MOVIMENTO DESEJADO
        // ============================================================
        
        const desiredMovement = new THREE.Vector3(0, 0, 0);
        const moveAmount = this.moveSpeed * clampedDelta;
        
        // WASD para movimento horizontal
        if (this.keys['KeyW']) desiredMovement.addScaledVector(direction, moveAmount);
        if (this.keys['KeyS']) desiredMovement.addScaledVector(direction, -moveAmount);
        if (this.keys['KeyA']) desiredMovement.addScaledVector(right, -moveAmount);
        if (this.keys['KeyD']) desiredMovement.addScaledVector(right, moveAmount);

        // ============================================================
        // FÍSICA COM RAPIER (se disponível)
        // ============================================================
        
        if (world && characterController && playerCollider && playerRigidBody) {
            // --- USAR RAPIER PARA COLISÃO ---
            
            // Aplicar gravidade ao movimento vertical
            this.verticalVelocity -= this.gravity * clampedDelta;
            
            // Verificar se está no chão usando o Character Controller
            // O método groundedHeight retorna true se o player está em contato com o chão
            this.isGrounded = characterController.computedGrounded();
            
            // Pulo: só permite se estiver no chão
            if (this.keys['Space'] && this.isGrounded) {
                this.verticalVelocity = this.jumpForce;
            }
            
            // Adicionar movimento vertical ao vetor desejado
            desiredMovement.y = this.verticalVelocity * clampedDelta;
            
            // ============================================================
            // CHARACTER CONTROLLER - CALCULA MOVIMENTO COM COLISÃO
            // ============================================================
            
            // computeColliderMovement: calcula o movimento possível considerando colisões
            // Parâmetros:
            //   - playerCollider: o collider do player (cápsula)
            //   - desiredMovement: vetor de movimento desejado {x, y, z}
            //   - filterFlags (opcional): filtros de colisão
            //   - filterGroups (opcional): grupos de colisão
            characterController.computeColliderMovement(
                playerCollider,
                { x: desiredMovement.x, y: desiredMovement.y, z: desiredMovement.z }
            );
            
            // Obtém o movimento corrigido (após resolver colisões)
            const correctedMovement = characterController.computedMovement();
            
            // Se colidiu com algo embaixo, zerar velocidade vertical
            if (correctedMovement.y > -0.001 && this.verticalVelocity < 0) {
                this.verticalVelocity = 0;
            }
            
            // Se colidiu com algo em cima, zerar velocidade vertical
            if (correctedMovement.y < desiredMovement.y - 0.001 && this.verticalVelocity > 0) {
                this.verticalVelocity = 0;
            }
            
            // ============================================================
            // APLICAR POSIÇÃO CORRIGIDA AO RIGID BODY
            // ============================================================
            
            // Obter posição atual do rigid body
            const currentPos = playerRigidBody.translation();
            
            // Calcular nova posição
            const newPos = {
                x: currentPos.x + correctedMovement.x,
                y: currentPos.y + correctedMovement.y,
                z: currentPos.z + correctedMovement.z
            };
            
            // Aplicar nova posição (kinematic = controlado por código)
            playerRigidBody.setNextKinematicTranslation(newPos);
            
            // ============================================================
            // SINCRONIZAR CÂMERA COM O PLAYER
            // ============================================================
            
            // Atualiza posição do player (para referência)
            player.position.set(newPos.x, newPos.y, newPos.z);
            
            // Posiciona a câmera na altura dos olhos
            // eyeHeight define a distância dos olhos até o centro do corpo
            camera.position.set(
                newPos.x,
                newPos.y + player.eyeHeight - player.height / 2, // Ajuste para centro da cápsula
                newPos.z
            );
            
        } else {
            // --- FALLBACK SEM RAPIER (movimento livre) ---
            
            player.position.add(desiredMovement);
            
            // Controles verticais manuais (debug)
            if (this.keys['Space']) player.position.y += this.moveSpeed * clampedDelta;
            if (this.keys['ShiftLeft']) player.position.y -= this.moveSpeed * clampedDelta;
            
            camera.position.copy(player.position);
        }
    }
}
init();