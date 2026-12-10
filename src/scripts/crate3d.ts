// Vinyllådan i 3D: en orange plastback med skivor i omslag.
// Ta tag i en kant på backen och lyft (dra uppåt) så häller den ut skivorna.
// Skakar man den riktigt snabbt flyger de ut. Skivorna kan sedan dras runt och spelas.
// Three.js ritar, cannon-es sköter fysiken. Måtten är i meter (som i verkligheten).
import * as THREE from "three";
import * as CANNON from "cannon-es";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

type Rec = { title: string; meta: string; src?: string; audio?: string; href: string; buy?: string; soon: boolean };

// ---------- mått och känsla ----------
const SLEEVE = 0.315; // ett LP-omslag är 31,5 cm
const SLEEVE_T = 0.008;
const CRATE = { w: 0.40, d: 0.36, h: 0.24, wall: 0.012 };
const LIFT = 0.12; // så högt backen lyfts när man håller i den
const MAX_TILT = THREE.MathUtils.degToRad(80); // så långt backen kan luta när man svingar den
const POUR_FROM = THREE.MathUtils.degToRad(30); // vid den här lutningen börjar skivorna glida ut
const TILT_PER_SPEED = 0.5; // radianer lutning per m/s: högre = lättare att hälla
const FLING_SPEED = 2.2; // m/s: så snabbt man måste skaka för att skivorna ska flyga ut
const ORANGE = "#f0651a";
const COVERS = ["#d33a2c", "#e9e5dc", "#c9b48f", "#1d1d1d", "#2f4a3a", "#e8b33a", "#3b4a6b", "#ededeb", "#8e5a3c", "#5b5b5b"];

const G_FLOOR = 1, G_REC = 2, G_CRATE = 4;

export function startCrate(root: HTMLElement) {
	const mount = root.querySelector<HTMLElement>("[data-gl]")!;
	const data: Rec[] = JSON.parse(root.dataset.records!);
	const tips = {
		start: root.querySelector<HTMLElement>('[data-tip="start"]')!,
		mess: root.querySelector<HTMLElement>('[data-tip="mess"]')!,
		explore: root.querySelector<HTMLElement>('[data-tip="explore"]')!,
	};
	const toast = root.querySelector<HTMLElement>("[data-toast]")!;
	const bar = root.querySelector<HTMLElement>("[data-bar]")!;
	const barTitle = root.querySelector<HTMLElement>("[data-bar-title]")!;
	const barMeta = root.querySelector<HTMLElement>("[data-bar-meta]")!;
	const barToggle = root.querySelector<HTMLButtonElement>("[data-bar-toggle]")!;
	const barLink = root.querySelector<HTMLAnchorElement>("[data-bar-link]")!;
	const barBuy = root.querySelector<HTMLAnchorElement>("[data-bar-buy]")!;
	const mobile = matchMedia("(pointer: coarse)").matches;
	const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

	// ---------- renderare, scen, kamera ----------
	const renderer = new THREE.WebGLRenderer({ antialias: true });
	renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFSoftShadowMap;
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.0;
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	mount.append(renderer.domElement);
	const canvas = renderer.domElement;
	canvas.tabIndex = 0;
	canvas.setAttribute("aria-label", "A crate of records. Grab an edge and lift it to pour them out, then tap a record to listen.");

	const scene = new THREE.Scene();
	scene.background = new THREE.Color("#070707");
	scene.fog = new THREE.Fog("#070707", 2, 5);
	// mjuka reflexer i plasten och omslagen (ett neutralt "rum")
	const pmrem = new THREE.PMREMGenerator(renderer);
	scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
	scene.environmentIntensity = 0.28;
	const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 30);

	// ljus: en mjuk spotlight ovanifrån som ger en ljuskägla på golvet, resten faller i mörker
	scene.add(new THREE.HemisphereLight("#fff4e6", "#140f0b", 0.25));
	const spot = new THREE.SpotLight("#ffefd9", 38, 9, THREE.MathUtils.degToRad(38), 0.85, 1.6);
	spot.position.set(-0.7, 3.4, 1.4);
	spot.target.position.set(0, 0, -0.1);
	spot.castShadow = true;
	spot.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
	spot.shadow.bias = -0.0003;
	spot.shadow.normalBias = 0.012;
	spot.shadow.camera.near = 1; spot.shadow.camera.far = 7;
	scene.add(spot, spot.target);
	const rim = new THREE.DirectionalLight("#a9bcff", 0.35);
	rim.position.set(1.8, 1.4, -2.2);
	scene.add(rim);

	// golv: mörk betong med lite struktur
	const floorTex = new THREE.CanvasTexture(noiseCanvas(256));
	floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
	floorTex.repeat.set(10, 10);
	floorTex.colorSpace = THREE.SRGBColorSpace;
	const floorMesh = new THREE.Mesh(
		new THREE.PlaneGeometry(14, 14),
		new THREE.MeshStandardMaterial({ color: "#3a3836", map: floorTex, roughness: 0.94, envMapIntensity: 0.2 }),
	);
	floorMesh.rotation.x = -Math.PI / 2;
	floorMesh.receiveShadow = true;
	scene.add(floorMesh);

	// ---------- fysik (lugn och stabil: låg studs, hög friktion, små tidssteg) ----------
	const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
	world.broadphase = new CANNON.SAPBroadphase(world);
	world.allowSleep = true;
	(world.solver as CANNON.GSSolver).iterations = 24;
	(world.solver as CANNON.GSSolver).tolerance = 1e-5;
	world.defaultContactMaterial.friction = 0.55;
	world.defaultContactMaterial.restitution = 0.0;
	world.defaultContactMaterial.contactEquationStiffness = 5e6;
	world.defaultContactMaterial.contactEquationRelaxation = 4;
	world.defaultContactMaterial.frictionEquationStiffness = 5e6;
	world.defaultContactMaterial.frictionEquationRelaxation = 4;
	const floorBody = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane(), collisionFilterGroup: G_FLOOR });
	floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
	world.addBody(floorBody);
	let wallBodies: CANNON.Body[] = [];
	const recMat = new CANNON.Material("rec"), wallMat = new CANNON.Material("wall");
	world.addContactMaterial(new CANNON.ContactMaterial(recMat, wallMat, { friction: 0, restitution: 0 }));

	// ---------- plastbacken ----------
	const crate = new THREE.Group();
	scene.add(crate);
	const plastic = (alpha?: THREE.Texture) =>
		new THREE.MeshPhysicalMaterial({
			color: ORANGE, roughness: 0.48, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.5, envMapIntensity: 0.6,
			alphaMap: alpha, alphaTest: alpha ? 0.5 : 0, side: alpha ? THREE.DoubleSide : THREE.FrontSide,
		});
	const longWall = new THREE.CanvasTexture(slotsCanvas(640, Math.round(640 * CRATE.h / CRATE.w), false));
	const shortWall = new THREE.CanvasTexture(slotsCanvas(576, Math.round(576 * CRATE.h / CRATE.d), true));
	const solid = plastic();
	const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
		const m = new THREE.Mesh(geo, mat);
		m.position.set(x, y, z);
		m.castShadow = true; m.receiveShadow = true;
		m.userData.crate = true;
		crate.add(m);
		return m;
	};
	const { w, d, h, wall } = CRATE;
	add(new THREE.BoxGeometry(w, 0.012, d), solid, 0, 0.006, 0); // botten
	add(new THREE.BoxGeometry(w, h, wall), plastic(longWall), 0, h / 2, d / 2 - wall / 2); // fram
	add(new THREE.BoxGeometry(w, h, wall), plastic(longWall), 0, h / 2, -d / 2 + wall / 2); // bak
	add(new THREE.BoxGeometry(wall, h, d), plastic(shortWall), -w / 2 + wall / 2, h / 2, 0); // vänster
	add(new THREE.BoxGeometry(wall, h, d), plastic(shortWall), w / 2 - wall / 2, h / 2, 0); // höger
	// tjock kant runt överkanten, foten och hörnstolparna (som på en hopfällbar back)
	const rimT = 0.02, rimH = 0.016;
	add(new THREE.BoxGeometry(w + 0.006, rimH, rimT), solid, 0, h - rimH / 2, d / 2 - rimT / 2);
	add(new THREE.BoxGeometry(w + 0.006, rimH, rimT), solid, 0, h - rimH / 2, -d / 2 + rimT / 2);
	add(new THREE.BoxGeometry(rimT, rimH, d), solid, -w / 2 + rimT / 2, h - rimH / 2, 0);
	add(new THREE.BoxGeometry(rimT, rimH, d), solid, w / 2 - rimT / 2, h - rimH / 2, 0);
	add(new THREE.BoxGeometry(w + 0.012, 0.034, d + 0.012), solid, 0, 0.017, 0);
	for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.BoxGeometry(0.026, h, 0.026), solid, sx * (w / 2 - 0.01), h / 2, sz * (d / 2 - 0.01));
	add(new THREE.BoxGeometry(0.016, h - 0.05, 0.016), solid, 0, h / 2, d / 2 - 0.004); // mittstolpe fram
	add(new THREE.BoxGeometry(0.016, h - 0.05, 0.016), solid, 0, h / 2, -d / 2 + 0.004);
	// etikett i kartong på framsidan
	const labelTex = new THREE.CanvasTexture(labelCanvas());
	labelTex.colorSpace = THREE.SRGBColorSpace;
	const label = add(new THREE.PlaneGeometry(0.1, 0.066), new THREE.MeshStandardMaterial({ color: "#ffffff", map: labelTex, roughness: 0.95, envMapIntensity: 0.2 }), w * 0.24, h * 0.42, d / 2 + 0.0035);
	label.castShadow = false;

	// Backens fysik-kropp: styrs av handen när man håller i den, annars står den på golvet (eller på skivorna)
	const CRATE_MASS = 0.7;
	const crateBody = new CANNON.Body({
		mass: CRATE_MASS, collisionFilterGroup: G_CRATE, collisionFilterMask: G_FLOOR | G_REC,
		linearDamping: 0.2, angularDamping: 0.5, sleepSpeedLimit: 0.25, sleepTimeLimit: 0.3, allowSleep: true,
	});
	const T = 0.014; // väggarna är lite tjockare i fysiken så att inget smiter igenom
	crateBody.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, T, d / 2)), new CANNON.Vec3(0, T, 0));
	crateBody.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, T)), new CANNON.Vec3(0, h / 2, d / 2 - T));
	crateBody.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, T)), new CANNON.Vec3(0, h / 2, -d / 2 + T));
	crateBody.addShape(new CANNON.Box(new CANNON.Vec3(T, h / 2, d / 2)), new CANNON.Vec3(-w / 2 + T, h / 2, 0));
	crateBody.addShape(new CANNON.Box(new CANNON.Vec3(T, h / 2, d / 2)), new CANNON.Vec3(w / 2 - T, h / 2, 0));
	crateBody.position.set(0, 0.001, 0.02);
	world.addBody(crateBody);
	function setCrateHeld(on: boolean) {
		if (on) {
			crateBody.type = CANNON.Body.KINEMATIC;
			crateBody.mass = 0;
		} else {
			crateBody.type = CANNON.Body.DYNAMIC;
			crateBody.mass = CRATE_MASS;
		}
		crateBody.updateMassProperties();
		crateBody.wakeUp();
	}

	// ---------- skivorna ----------
	type Item = Rec & { group: THREE.Group; sleeve: THREE.Mesh; disc: THREE.Mesh; body: CANNON.Body | null; inCrate: boolean; slot: number; out: number; spin: number; born: number };
	const loader = new THREE.TextureLoader();
	const sleeveGeo = new THREE.BoxGeometry(SLEEVE, SLEEVE, SLEEVE_T);
	const discGeo = new THREE.CylinderGeometry(0.149, 0.149, 0.003, 64);
	discGeo.rotateX(Math.PI / 2); // skivans axel längs omslagets normal
	const edgeMat = new THREE.MeshStandardMaterial({ color: "#cfc6b4", roughness: 0.9, envMapIntensity: 0.3 });
	const discSide = new THREE.MeshStandardMaterial({ color: "#111", roughness: 0.4 });
	const pickables: THREE.Object3D[] = [];

	const items: Item[] = data.map((rec, i) => {
		const group = new THREE.Group();
		const coverTex = new THREE.CanvasTexture(coverCanvas(rec, i));
		coverTex.colorSpace = THREE.SRGBColorSpace;
		coverTex.anisotropy = 8;
		const backTex = new THREE.CanvasTexture(backCanvas(rec, i));
		backTex.colorSpace = THREE.SRGBColorSpace;
		const coverMat = new THREE.MeshPhysicalMaterial({ map: coverTex, roughness: 0.62, clearcoat: 0.15, clearcoatRoughness: 0.6, envMapIntensity: 0.45 });
		const sleeve = new THREE.Mesh(sleeveGeo, [edgeMat, edgeMat, edgeMat, edgeMat, coverMat, new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.8, envMapIntensity: 0.3 })]);
		sleeve.castShadow = true; sleeve.receiveShadow = true;
		group.add(sleeve);

		// skivan ligger inne i omslaget och glider ut när den spelas
		let discTop: THREE.Material;
		if (rec.src) {
			const t = loader.load(rec.src, (tex) => {
				// den riktiga vinylen ritas på omslaget när bilden har laddat
				coverTex.image = coverCanvas(rec, i, tex.image as HTMLImageElement);
				coverTex.needsUpdate = true;
			});
			t.colorSpace = THREE.SRGBColorSpace;
			discTop = new THREE.MeshStandardMaterial({ map: t, roughness: 0.3, metalness: 0.35, transparent: true, alphaTest: 0.5 });
		} else {
			const t = new THREE.CanvasTexture(discCanvas(rec, i));
			t.colorSpace = THREE.SRGBColorSpace;
			discTop = new THREE.MeshStandardMaterial({ map: t, roughness: 0.35, metalness: 0.1 });
		}
		const disc = new THREE.Mesh(discGeo, [discSide, discTop, discTop]);
		disc.castShadow = true;
		group.add(disc);

		sleeve.userData.rec = i; disc.userData.rec = i;
		pickables.push(sleeve, disc);
		crate.add(group);
		return { ...rec, group, sleeve, disc, body: null, inCrate: true, slot: i, out: 0, spin: 0, born: 0 };
	});
	// riktiga beats längst fram, så de syns och åker ut först
	const order = [...items].sort((a, b) => Number(a.soon) - Number(b.soon));
	order.forEach((it, i) => (it.slot = i));
	const queue = [...order];
	function placeInCrate(it: Item, lean: number) {
		const n = items.length;
		const z = d / 2 - 0.04 - it.slot * ((d - 0.08) / Math.max(1, n - 1));
		it.group.position.set(Math.sin(it.slot * 2.1) * 0.006, 0.014 + SLEEVE / 2, z);
		it.group.rotation.set(-0.16 - it.slot * 0.004 + lean, Math.sin(it.slot * 1.3) * 0.015, Math.sin(it.slot * 3.7) * 0.01);
	}
	items.forEach((it) => placeInCrate(it, 0));
	for (const m of crate.children) if (m.userData.crate) pickables.push(m);

	// ---------- kamera och gränser ----------
	let W = 1, H = 1;
	const bounds = { x: 1, zNear: 1, zFar: -1 };
	const ray = new THREE.Raycaster();
	const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
	const camBase = new THREE.Vector3(), camTarget = new THREE.Vector3();
	function hitFloor(nx: number, ny: number, y = 0) {
		ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
		floorPlane.constant = -y;
		return ray.ray.intersectPlane(floorPlane, new THREE.Vector3());
	}
	function fit() {
		W = mount.clientWidth; H = mount.clientHeight;
		renderer.setSize(W, H, false);
		camera.aspect = W / H;
		const vf = THREE.MathUtils.degToRad(camera.fov);
		const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
		const need = camera.aspect < 1 ? 0.58 : 1.1; // halva golvbredden som ska synas vid backen
		const dist = Math.max(1.35, need / Math.tan(hf / 2));
		const el = THREE.MathUtils.degToRad(camera.aspect < 1 ? 44 : 38);
		camTarget.set(0, 0.05, camera.aspect < 1 ? -0.1 : -0.12);
		camBase.set(0, Math.sin(el) * dist, Math.cos(el) * dist).add(camTarget);
		camera.position.copy(camBase);
		camera.lookAt(camTarget);
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();
		(scene.fog as THREE.Fog).near = dist * 0.95;
		(scene.fog as THREE.Fog).far = dist * 2.1;

		// osynliga väggar runt det golv som syns i bild
		const near = hitFloor(1, -0.92), far = hitFloor(0, 0.3); // bakkanten ligger under texten, så inget hamnar bakom den
		bounds.x = Math.max(0.35, (near?.x ?? 1) - SLEEVE * 0.42); // så att hela omslaget syns även vid kanten
		bounds.zNear = (near?.z ?? 1) - 0.02;
		bounds.zFar = (far?.z ?? -1.2) + 0.08;
		for (const b of wallBodies) world.removeBody(b);
		const TW = 0.5, HH = 0.8; // höga osynliga väggar (utan friktion, så att inget kan stå och luta mot dem)
		const mk = (hx: number, hz: number, x: number, z: number) => {
			const b = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Box(new CANNON.Vec3(hx, HH, hz)), material: wallMat, collisionFilterGroup: G_FLOOR });
			b.position.set(x, HH, z);
			world.addBody(b);
			return b;
		};
		const midZ = (bounds.zNear + bounds.zFar) / 2, halfZ = (bounds.zNear - bounds.zFar) / 2;
		wallBodies = [
			mk(bounds.x + TW * 2, TW, 0, bounds.zNear + TW),
			mk(bounds.x + TW * 2, TW, 0, bounds.zFar - TW),
			mk(TW, halfZ + TW * 2, -bounds.x - TW, midZ),
			mk(TW, halfZ + TW * 2, bounds.x + TW, midZ),
		];
		// tak, så att inget kan flyga upp ur bild
		const roof = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Box(new CANNON.Vec3(bounds.x + 1, 0.1, halfZ + 1)), material: wallMat, collisionFilterGroup: G_FLOOR });
		roof.position.set(0, 0.75, midZ);
		world.addBody(roof);
		wallBodies.push(roof);
		if (tips.start.classList.contains("is-on")) placeStartTip();
	}

	function placeStartTip() {
		const p = new THREE.Vector3(crateBody.position.x - w / 2, h + 0.12, crateBody.position.z).project(camera);
		const sx = (p.x * 0.5 + 0.5) * W, sy = (-p.y * 0.5 + 0.5) * H;
		const r = tips.start.getBoundingClientRect();
		tips.start.style.left = Math.max(12, Math.min(W - r.width - 12, sx - r.width * 0.7)) + "px";
		tips.start.style.top = Math.max(84, sy - r.height) + "px";
	}

	// ---------- ljud ----------
	const audio = new Audio();
	audio.preload = "none";
	let playing: Item | null = null;
	const syncBar = () => {
		barToggle.textContent = audio.paused ? "▶" : "❚❚";
		barToggle.setAttribute("aria-label", audio.paused ? "Play" : "Pause");
	};
	function toggle(it: Item) {
		if (it.soon || !it.audio) { flash(`${it.title} · coming soon`); return; }
		if (playing === it) { audio.paused ? audio.play() : audio.pause(); return; }
		playing = it;
		audio.src = it.audio;
		audio.play().catch(() => {});
		barTitle.textContent = it.title;
		barMeta.textContent = it.meta;
		barLink.href = it.href;
		barBuy.href = it.buy ?? it.href;
		bar.hidden = false;
		syncBar();
	}
	audio.addEventListener("play", syncBar);
	audio.addEventListener("pause", syncBar);
	barToggle.addEventListener("click", () => playing && toggle(playing));
	let toastTimer = 0;
	function flash(msg: string) {
		toast.textContent = msg;
		toast.classList.add("is-on");
		clearTimeout(toastTimer);
		toastTimer = window.setTimeout(() => toast.classList.remove("is-on"), 1600);
	}

	// ---------- skivor lämnar backen ----------
	let emptyAt = 0;
	// fysiken är lite tjockare än omslaget så att staplar ligger still
	const recShape = new CANNON.Box(new CANNON.Vec3(SLEEVE / 2, SLEEVE / 2, 0.008));
	const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
	/** Skapar en fysik-skiva av en skiva som står i backen. */
	function release(it: Item, pos: THREE.Vector3, vel: THREE.Vector3, spin: number) {
		it.inCrate = false;
		scene.attach(it.group);
		const body = new CANNON.Body({
			mass: 0.25, shape: recShape, material: recMat, linearDamping: 0.25, angularDamping: 0.6,
			collisionFilterGroup: G_REC, collisionFilterMask: G_FLOOR | G_REC, // krockar med backen först när den är ute
			sleepSpeedLimit: 0.25, sleepTimeLimit: 0.25, allowSleep: true,
		});
		body.position.set(pos.x, pos.y, pos.z);
		it.group.getWorldQuaternion(tmpQ);
		body.quaternion.set(tmpQ.x, tmpQ.y, tmpQ.z, tmpQ.w);
		body.velocity.set(vel.x, vel.y, vel.z);
		body.angularVelocity.set((Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin * 0.5, (Math.random() - 0.5) * spin);
		world.addBody(body);
		it.body = body;
		it.born = performance.now();
		tips.start.classList.remove("is-on");
		if (!queue.length && !emptyAt) emptyAt = performance.now();
	}
	/** Häller: den skiva som ligger närmast den sänkta kanten glider ut över kanten. */
	function pourOne(down: THREE.Vector3) {
		// välj skivan närmast kanten som pekar nedåt
		crate.updateMatrixWorld(true);
		let best = 0, bestDot = -Infinity;
		queue.forEach((it, i) => { it.group.getWorldPosition(tmpV); const dt = tmpV.sub(crate.position).dot(down); if (dt > bestDot) { bestDot = dt; best = i; } });
		const it = queue.splice(best, 1)[0];
		it.group.getWorldPosition(tmpV);
		// flytta ut den över kanten så att den inte startar inne i väggen
		const reach = Math.abs(down.x) * w / 2 + Math.abs(down.z) * d / 2 + 0.04;
		const p = new THREE.Vector3(crate.position.x + down.x * reach, Math.max(tmpV.y, 0.2), crate.position.z + down.z * reach);
		const v = down.clone().multiplyScalar(0.55 + Math.random() * 0.35).add(new THREE.Vector3((Math.random() - 0.5) * 0.15, -0.2, (Math.random() - 0.5) * 0.15));
		release(it, p, v, 1.5);
	}
	/** Slänger: en riktigt snabb skakning kastar ut skivor åt det hållet backen rörde sig. */
	function fling(dir: THREE.Vector2, power: number) {
		const u = dir.clone().normalize();
		for (let n = 0; n < Math.min(2, queue.length); n++) {
			const it = queue.shift()!;
			it.group.getWorldPosition(tmpV);
			const p = new THREE.Vector3(tmpV.x + u.x * 0.12, tmpV.y + 0.2, tmpV.z + u.y * 0.12);
			const sp = (0.9 + power * 0.5) * (0.8 + Math.random() * 0.4);
			release(it, p, new THREE.Vector3(u.x * sp, 1.2 + Math.random() * 0.5, u.y * sp), 5);
		}
	}

	// ---------- pekare ----------
	const ndc = (e: { clientX: number; clientY: number }) => {
		const r = canvas.getBoundingClientRect();
		return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
	};
	function pick(e: { clientX: number; clientY: number }) {
		ray.setFromCamera(ndc(e), camera);
		const hit = ray.intersectObjects(pickables, false)[0];
		if (!hit) return null;
		if (hit.object.userData.crate) return { kind: "crate" as const, point: hit.point };
		const it = items[hit.object.userData.rec as number];
		if (it.inCrate) return { kind: "crate" as const, point: hit.point };
		return { kind: "rec" as const, it, point: hit.point };
	}
	// tomma golvet får skrolla sidan på mobilen, men inte när man tar i något
	canvas.addEventListener("touchstart", (e) => { if (pick(e.touches[0])) e.preventDefault(); }, { passive: false });

	// Backen: tar man i kanten och drar uppåt tippas den (och häller). Tar man mitt på flyttas den.
	type CrateHold = {
		kind: "crate"; id: number; t: number; sx: number; sy: number; moved: boolean;
		off: THREE.Vector3; heading: number;
		v: THREE.Vector2; peak: THREE.Vector2; last: THREE.Vector3; lt: number; lastFling: number;
	};
	type RecHold = { kind: "rec"; id: number; it: Item; c: CANNON.PointToPointConstraint; hand: CANNON.Body; t: number; sx: number; sy: number; moved: boolean };
	let hold: CrateHold | RecHold | null = null;
	const handY = 0.14;
	const cr = { target: new THREE.Vector3(0, 0, 0.02), pos: new THREE.Vector3(0, 0, 0.02), y: 0, lean: new THREE.Vector2(), heading: 0 };

	canvas.addEventListener("pointerdown", (e) => {
		const p = pick(e);
		if (!p) return;
		e.preventDefault();
		canvas.setPointerCapture(e.pointerId);
		const now = performance.now();
		if (p.kind === "crate") {
			const f = hitFloor(ndc(e).x, ndc(e).y, LIFT) ?? new THREE.Vector3();
			// börja från där backen står nu (den kan ha vält eller knuffats)
			cr.pos.set(crateBody.position.x, 0, crateBody.position.z);
			cr.target.copy(cr.pos);
			cr.y = crateBody.position.y;
			const eu = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(crateBody.quaternion.x, crateBody.quaternion.y, crateBody.quaternion.z, crateBody.quaternion.w), "YXZ");
			cr.heading = eu.y;
			setCrateHeld(true);
			hold = {
				kind: "crate", id: e.pointerId, t: now, sx: e.clientX, sy: e.clientY, moved: false,
				off: cr.target.clone().sub(f).setY(0), heading: cr.heading,
				v: new THREE.Vector2(), peak: new THREE.Vector2(), last: f.clone(), lt: now, lastFling: 0,
			};
			canvas.style.cursor = "grabbing";
		} else {
			const b = p.it.body!;
			b.wakeUp();
			const local = b.pointToLocalFrame(new CANNON.Vec3(p.point.x, p.point.y, p.point.z));
			const hand = new CANNON.Body({ type: CANNON.Body.KINEMATIC, collisionFilterGroup: 0, collisionFilterMask: 0 });
			hand.position.set(p.point.x, Math.max(handY, p.point.y), p.point.z);
			world.addBody(hand);
			const c = new CANNON.PointToPointConstraint(b, local, hand, new CANNON.Vec3(0, 0, 0), 3);
			world.addConstraint(c);
			b.linearDamping = 0.85; b.angularDamping = 0.9;
			hold = { kind: "rec", id: e.pointerId, it: p.it, c, hand, t: now, sx: e.clientX, sy: e.clientY, moved: false };
			canvas.style.cursor = "grabbing";
		}
	});
	canvas.addEventListener("pointermove", (e) => {
		if (!hold) {
			if (e.pointerType === "mouse") canvas.style.cursor = pick(e) ? "grab" : "";
			return;
		}
		if (e.pointerId !== hold.id) return;
		if (Math.hypot(e.clientX - hold.sx, e.clientY - hold.sy) > 7) hold.moved = true;
		const n = ndc(e);
		if (hold.kind === "crate") {
			const f = hitFloor(n.x, n.y, LIFT);
			if (!f) return;
			cr.target.set(f.x + hold.off.x, 0, f.z + hold.off.z);
			cr.target.x = THREE.MathUtils.clamp(cr.target.x, -bounds.x + w / 2, bounds.x - w / 2);
			cr.target.z = THREE.MathUtils.clamp(cr.target.z, bounds.zFar + d / 2, bounds.zNear - d / 2);
			// hastighet (m/s) mätt på fingret, oberoende av bildfrekvensen
			const now = performance.now(), dtm = Math.max(8, now - hold.lt) / 1000;
			hold.v.lerp(new THREE.Vector2((f.x - hold.last.x) / dtm, (f.z - hold.last.z) / dtm), 0.6);
			hold.last.copy(f); hold.lt = now;
			shakeCheck(now);
		} else {
			const f = hitFloor(n.x, n.y, handY);
			if (!f) return;
			hold.hand.position.set(
				THREE.MathUtils.clamp(f.x, -bounds.x + 0.1, bounds.x - 0.1), handY,
				THREE.MathUtils.clamp(f.z, bounds.zFar + 0.1, bounds.zNear - 0.1),
			);
		}
	});
	const releasePointer = (e: PointerEvent) => {
		if (!hold || e.pointerId !== hold.id) return;
		const hd = hold;
		hold = null;
		canvas.style.cursor = "";
		const quick = !hd.moved && performance.now() - hd.t < 350;
		if (hd.kind === "crate") {
			// släpp: backen blir en vanlig sak som faller ner och landar (på golvet eller på skivorna)
			setCrateHeld(false);
			crateBody.velocity.set(hd.v.x * 0.4, 0, hd.v.y * 0.4);
			crateBody.angularVelocity.set(0, 0, 0);
			if (quick) flash("Swing the crate to pour the records out");
		} else {
			world.removeConstraint(hd.c);
			world.removeBody(hd.hand);
			hd.it.body!.linearDamping = 0.22; hd.it.body!.angularDamping = 0.55;
			if (quick) toggle(hd.it);
		}
	};
	canvas.addEventListener("pointerup", releasePointer);
	canvas.addEventListener("pointercancel", releasePointer);
	canvas.addEventListener("keydown", (e) => {
		if (e.key !== "Enter" && e.key !== " ") return;
		e.preventDefault();
		if (queue.length) pourOne(new THREE.Vector3(0, 0, 1));
	});

	// riktigt snabb skakning (fram och tillbaka) slänger ut skivor
	function shakeCheck(now: number) {
		if (!hold || hold.kind !== "crate") return;
		const v = hold.v, speed = v.length(), peak = hold.peak.length();
		if (speed > peak) { hold.peak.copy(v); return; }
		const reversed = speed > 0.05 && v.dot(hold.peak) / (peak * speed) < -0.2;
		if (peak > FLING_SPEED && (speed < peak * 0.3 || reversed) && now - hold.lastFling > 180 && queue.length) {
			fling(hold.peak.clone(), Math.min(2, peak / FLING_SPEED));
			hold.lastFling = now;
			hold.peak.set(0, 0);
		} else if (speed < peak * 0.3 || reversed) hold.peak.set(0, 0);
	}

	addEventListener("resize", fit);
	fit();
	document.fonts.ready.then(() => { placeStartTip(); tips.start.classList.add("is-on"); });

	// ---------- loopen ----------
	const clock = new THREE.Clock();
	const qHead = new THREE.Quaternion(), qTilt = new THREE.Quaternion(), qAll = new THREE.Quaternion();
	const Y = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3();
	let pourAcc = 0, messShown = false, last = 0;
	function frame() {
		const dt = Math.min(0.05, clock.getDelta());
		const now = performance.now();
		const t = now / 1000;
		const ease = (r: number) => 1 - Math.pow(r, dt); // jämn utjämning oberoende av bildfrekvens

		if (hold?.kind === "crate") {
			// håller man still räknas det som ett tvärstopp
			if (now - hold.lt > 50) { hold.v.set(0, 0); shakeCheck(now); }
			// backen följer handen dit man drar den
			cr.pos.lerp(cr.target, ease(0.0004));
			cr.y += (LIFT - cr.y) * ease(0.004);
			// den lutar åt det håll man svingar den (framkanten sjunker), som ett tungt föremål
			const sp = hold.v.length();
			const want = sp > 1e-3 ? hold.v.clone().multiplyScalar(Math.min(MAX_TILT, sp * TILT_PER_SPEED) / sp) : new THREE.Vector2();
			cr.lean.lerp(want, ease(0.001));
		} else {
			cr.lean.multiplyScalar(1 - ease(0.02));
		}
		const leanAng = cr.lean.length();
		if (hold?.kind === "crate") {
			qHead.setFromAxisAngle(Y, cr.heading);
			if (leanAng > 1e-4) qTilt.setFromAxisAngle(axis.set(cr.lean.y / leanAng, 0, -cr.lean.x / leanAng), leanAng); else qTilt.identity();
			qAll.copy(qTilt).multiply(qHead);
			const next = new THREE.Vector3(cr.pos.x, cr.y + Math.sin(leanAng) * d * 0.35, cr.pos.z);
			const inv = 1 / Math.max(dt, 1e-3);
			crateBody.velocity.set((next.x - crateBody.position.x) * inv, (next.y - crateBody.position.y) * inv, (next.z - crateBody.position.z) * inv);
			crateBody.position.set(next.x, next.y, next.z);
			crateBody.quaternion.set(qAll.x, qAll.y, qAll.z, qAll.w);
			crateBody.angularVelocity.set(0, 0, 0);

			// lutar backen tillräckligt glider skivorna ut över framkanten, fortare ju brantare
			if (leanAng > POUR_FROM && queue.length) {
				pourAcc += dt * (2 + ((leanAng - POUR_FROM) / (MAX_TILT - POUR_FROM)) * 8);
				const down = new THREE.Vector3(cr.lean.x, 0, cr.lean.y).normalize();
				while (pourAcc >= 1 && queue.length) { pourAcc -= 1; pourOne(down); }
			} else pourAcc = Math.min(pourAcc, 0.6);
		}

		// skivorna i backen lutar lite med
		for (const it of items) if (it.inCrate) placeInCrate(it, THREE.MathUtils.clamp(-cr.lean.y * 0.3, -0.15, 0.15));

		// fysiken i små fasta steg; ritningen interpoleras så att inget hackar
		world.step(1 / 120, dt, 10);

		crate.position.set(crateBody.interpolatedPosition.x, crateBody.interpolatedPosition.y, crateBody.interpolatedPosition.z);
		crate.quaternion.set(crateBody.interpolatedQuaternion.x, crateBody.interpolatedQuaternion.y, crateBody.interpolatedQuaternion.z, crateBody.interpolatedQuaternion.w);
		if (crateBody.position.y < -0.1 || Math.abs(crateBody.position.x) > bounds.x + 0.3) { crateBody.position.set(0, 0.3, 0); crateBody.velocity.set(0, 0, 0); }
		// välter backen på egen hand rinner skivorna ut
		const up = new THREE.Vector3(0, 1, 0).applyQuaternion(crate.quaternion);
		if (!hold && up.y < 0.55 && queue.length && now - last > 140) {
			last = now;
			pourOne(new THREE.Vector3(up.x, 0, up.z).normalize());
		}

		for (const it of items) {
			if (it.body) {
				// när skivan är ute ur backen får den krocka med den igen
				if (it.body.collisionFilterMask !== (G_FLOOR | G_REC | G_CRATE) && now - it.born > 500) it.body.collisionFilterMask = G_FLOOR | G_REC | G_CRATE;
				const ip = it.body.interpolatedPosition, iq = it.body.interpolatedQuaternion;
				// nästan stilla skivor ritas med lite utjämning, så att små darrningar i fysiken inte syns
				const slow = it.body.sleepState === CANNON.Body.SLEEPING || it.body.velocity.length() < 0.08;
				const k = slow ? ease(0.002) : 1;
				it.group.position.lerp(tmpV.set(ip.x, ip.y, ip.z), k);
				it.group.quaternion.slerp(tmpQ.set(iq.x, iq.y, iq.z, iq.w), k);
				// en skiva som blivit stående på kanten (mot en vägg eller backen) får en liten knuff så att den lägger sig
				if (hold?.kind !== "rec" || hold.it !== it) {
					const nrm = tmpV.set(0, 0, 1).applyQuaternion(tmpQ.set(it.body.quaternion.x, it.body.quaternion.y, it.body.quaternion.z, it.body.quaternion.w));
					if (Math.abs(nrm.y) < 0.6 && it.body.velocity.length() < 0.05 && it.body.position.y < SLEEVE * 0.6 && now - it.born > 1500) {
						const out = new THREE.Vector3(nrm.x, 0, nrm.z).normalize();
						// knuffa mot mitten av golvet
						if (out.x * -it.body.position.x + out.z * ((bounds.zNear + bounds.zFar) / 2 - it.body.position.z) < 0) out.negate();
						it.body.wakeUp();
						it.body.applyImpulse(new CANNON.Vec3(out.x * 0.05, 0, out.z * 0.05), new CANNON.Vec3(0, SLEEVE * 0.4, 0)); // punkten är relativ till skivans mitt
						it.born = now - 600; // vänta en stund innan nästa knuff
					}
				}
				// säkerhetsnät: hamnar en skiva utanför golvet läggs den tillbaka
				if (Math.abs(it.body.position.x) > bounds.x + 0.3 || it.body.position.z > bounds.zNear + 0.3 || it.body.position.z < bounds.zFar - 0.3 || it.body.position.y < -0.1) {
					it.body.position.set(THREE.MathUtils.clamp(it.body.position.x, -bounds.x + 0.2, bounds.x - 0.2), 0.3, THREE.MathUtils.clamp(it.body.position.z, bounds.zFar + 0.2, bounds.zNear - 0.2));
					it.body.velocity.set(0, 0, 0);
				}
			}
			// skivan som spelas glider ut ur omslaget och snurrar
			const on = playing === it && !audio.paused;
			it.out += ((on ? 1 : 0) - it.out) * ease(0.05);
			if (on) it.spin += dt * 3.5;
			it.disc.position.set(it.out * SLEEVE * 0.55, 0, 0);
			it.disc.rotation.set(0, 0, it.spin);
		}

		// kameran andas långsamt (nästan omärkligt) för att scenen ska kännas levande
		if (!reduce) {
			camera.position.set(camBase.x + Math.sin(t * 0.13) * 0.025, camBase.y + Math.sin(t * 0.09) * 0.012, camBase.z);
			camera.lookAt(camTarget);
		}

		if (emptyAt && !messShown && now - emptyAt > 1600) {
			messShown = true;
			tips.mess.classList.add("is-on");
			setTimeout(() => tips.explore.classList.add("is-on"), 1800);
		}

		renderer.render(scene, camera);
		requestAnimationFrame(frame);
	}
	requestAnimationFrame(frame);
}

// ================= texturer (ritas i canvas) =================

function noiseCanvas(n: number) {
	const c = document.createElement("canvas");
	c.width = c.height = n;
	const g = c.getContext("2d")!;
	const img = g.createImageData(n, n);
	for (let i = 0; i < n * n; i++) {
		const v = 120 + Math.random() * 40 + (Math.random() < 0.02 ? -40 : 0);
		img.data[i * 4] = v; img.data[i * 4 + 1] = v * 0.98; img.data[i * 4 + 2] = v * 0.95; img.data[i * 4 + 3] = 255;
	}
	g.putImageData(img, 0, 0);
	return c;
}

/** Vit = plast, svart = hål. Sneda avlånga hål i två fält, som på en hopfällbar back. */
function slotsCanvas(cw: number, ch: number, handle: boolean) {
	const c = document.createElement("canvas");
	c.width = cw; c.height = ch;
	const g = c.getContext("2d")!;
	g.fillStyle = "#fff"; g.fillRect(0, 0, cw, ch);
	g.fillStyle = "#000";
	const top = ch * (handle ? 0.36 : 0.16), bottom = ch * 0.8;
	const rows = handle ? 2 : 3;
	const rowH = (bottom - top) / rows;
	const panels = 2, pad = cw * 0.06, gap = cw * 0.05;
	const pw = (cw - pad * 2 - gap) / panels;
	for (let p = 0; p < panels; p++) {
		const x0 = pad + p * (pw + gap);
		const step = cw * 0.03, sw = cw * 0.011, sl = rowH * 0.22;
		for (let r = 0; r < rows; r++) {
			const y0 = top + r * rowH + rowH * 0.12, y1 = y0 + rowH * 0.76;
			for (let x = x0 + sl; x < x0 + pw - sw; x += step) {
				g.beginPath();
				g.moveTo(x, y0); g.lineTo(x + sw, y0); g.lineTo(x + sw - sl, y1); g.lineTo(x - sl, y1);
				g.closePath(); g.fill();
			}
		}
	}
	if (handle) {
		// handtagshål upptill
		const hw = cw * 0.36, hh = ch * 0.13, hx = (cw - hw) / 2, hy = ch * 0.1;
		g.beginPath();
		g.roundRect(hx, hy, hw, hh, hh / 2);
		g.fill();
	}
	return c;
}

function labelCanvas() {
	const c = document.createElement("canvas");
	c.width = 300; c.height = 200;
	const g = c.getContext("2d")!;
	g.fillStyle = "#c8a77c"; g.fillRect(0, 0, 300, 200);
	for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(90,60,30,${Math.random() * 0.12})`; g.fillRect(Math.random() * 300, Math.random() * 200, 2, 2); }
	g.fillStyle = "#2a1d10";
	g.font = "44px Comico, Anton, sans-serif";
	g.textAlign = "center";
	g.fillText("THEODORE", 150, 80);
	g.fillText("BAIN", 150, 128);
	g.font = "20px 'JetBrains Mono', monospace";
	g.fillText("CRATE 01", 150, 170);
	return c;
}

function coverCanvas(rec: Rec, i: number, vinyl?: HTMLImageElement) {
	const S = 512;
	const c = document.createElement("canvas");
	c.width = c.height = S;
	const g = c.getContext("2d")!;
	if (!rec.soon) {
		g.fillStyle = "#0c0c0c"; g.fillRect(0, 0, S, S);
		if (vinyl) g.drawImage(vinyl, S * 0.12, S * 0.06, S * 0.88, S * 0.88);
		const grd = g.createLinearGradient(0, S * 0.55, 0, S);
		grd.addColorStop(0, "rgba(0,0,0,0)"); grd.addColorStop(1, "rgba(0,0,0,.85)");
		g.fillStyle = grd; g.fillRect(0, 0, S, S);
		g.fillStyle = "#ededeb";
		g.font = "92px Anton, Impact, sans-serif";
		g.fillText(rec.title.toUpperCase(), 30, S - 62);
		g.font = "20px 'JetBrains Mono', monospace";
		g.fillStyle = "#d33a2c";
		g.fillText("THEODORE BAIN", 32, 46);
		g.fillStyle = "#bdbdbb";
		g.fillText(rec.meta.toUpperCase(), 32, S - 28);
	} else {
		const bg = COVERS[i % COVERS.length];
		g.fillStyle = bg; g.fillRect(0, 0, S, S);
		const dark = ["#1d1d1d", "#2f4a3a", "#3b4a6b", "#5b5b5b", "#8e5a3c", "#d33a2c"].includes(bg);
		const ink = dark ? "#ededeb" : "#111";
		// enkel grafik: en stor cirkel eller ränder
		g.globalAlpha = 0.18;
		g.fillStyle = ink;
		if (i % 2) { g.beginPath(); g.arc(S * 0.68, S * 0.4, S * 0.3, 0, Math.PI * 2); g.fill(); }
		else for (let y = 0; y < S; y += 36) g.fillRect(0, y, S, 12);
		g.globalAlpha = 1;
		g.fillStyle = ink;
		g.font = "150px Comico, Anton, sans-serif";
		g.fillText(rec.title.replace("No. ", ""), 28, S - 80);
		g.font = "22px 'JetBrains Mono', monospace";
		g.fillText("THEODORE BAIN", 32, 48);
		g.fillText("COMING SOON", 32, S - 34);
	}
	// lite slitage
	for (let k = 0; k < 500; k++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; g.fillRect(Math.random() * S, Math.random() * S, 2, 2); }
	return c;
}

function backCanvas(rec: Rec, i: number) {
	const S = 256;
	const c = document.createElement("canvas");
	c.width = c.height = S;
	const g = c.getContext("2d")!;
	g.fillStyle = rec.soon ? COVERS[(i + 3) % COVERS.length] : "#141414"; g.fillRect(0, 0, S, S);
	g.fillStyle = "rgba(128,128,128,.5)";
	g.font = "12px 'JetBrains Mono', monospace";
	g.fillText(`THEODORE BAIN · ${rec.title.toUpperCase()}`, 16, 30);
	for (let y = 56; y < 200; y += 16) g.fillRect(16, y, 80 + Math.random() * 120, 4);
	return c;
}

function discCanvas(rec: Rec, i: number) {
	const S = 512;
	const c = document.createElement("canvas");
	c.width = c.height = S;
	const g = c.getContext("2d")!;
	g.fillStyle = "#0b0b0b"; g.fillRect(0, 0, S, S);
	for (let r = S * 0.49; r > S * 0.18; r -= 3) { g.strokeStyle = `rgba(255,255,255,${0.02 + Math.random() * 0.04})`; g.beginPath(); g.arc(S / 2, S / 2, r, 0, Math.PI * 2); g.stroke(); }
	g.fillStyle = COVERS[i % COVERS.length];
	g.beginPath(); g.arc(S / 2, S / 2, S * 0.17, 0, Math.PI * 2); g.fill();
	g.fillStyle = "#111"; g.font = "28px 'JetBrains Mono', monospace"; g.textAlign = "center";
	g.fillText(rec.title.toUpperCase(), S / 2, S / 2 - 30);
	g.beginPath(); g.fillStyle = "#e9e9e6"; g.arc(S / 2, S / 2, 7, 0, Math.PI * 2); g.fill();
	return c;
}
