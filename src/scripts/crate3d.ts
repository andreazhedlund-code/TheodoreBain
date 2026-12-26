// Vinyllådan i 3D: en orange plastback med skivor i omslag.
import { blobUrl } from "./seekable";
// Besökaren lyfter backen och flyttar den fritt. Svingar man den lutar den och skivorna
// glider ut; skakar man riktigt snabbt flyger de ut. Skivorna kan dras runt och spelas.
// Three.js ritar, Rapier sköter fysiken (stabil när saker ligger i högar). Måtten är i meter.
import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { buildDeck, DECK, PLATTER_TOP } from "./deck3d";

type Rec = { title: string; meta: string; src?: string; cover?: string; demo?: boolean; audio?: string; href: string; buy?: string; soon: boolean };

// ---------- mått och känsla ----------
const SLEEVE = 0.315; // ett LP-omslag är 31,5 cm
const SLEEVE_T = 0.004; // tunt omslag (det ritas så; fysiken är lite tjockare)
const SLEEVE_R = 0.007; // lätt rundade hörn
const CRATE = { w: 0.40, d: 0.36, h: 0.24, wall: 0.012 };
const LIFT = 0.12; // så högt backen lyfts när man håller i den
const MAX_TILT = THREE.MathUtils.degToRad(80); // så långt backen kan luta när man svingar den
const POUR_FROM = THREE.MathUtils.degToRad(30); // vid den här lutningen börjar skivorna glida ut
const TILT_PER_SPEED = 0.5; // radianer lutning per m/s: högre = lättare att hälla
const FLING_SPEED = 2.2; // m/s: så snabbt man måste skaka för att skivorna ska flyga ut
const ORANGE = "#f0651a";
const COVERS = ["#d33a2c", "#e9e5dc", "#c9b48f", "#1d1d1d", "#2f4a3a", "#e8b33a", "#3b4a6b", "#ededeb", "#8e5a3c", "#5b5b5b"];

// kollisionsgrupper: (vilken grupp man är i << 16) | (vilka grupper man krockar med)
const G_FLOOR = 1, G_REC = 2, G_CRATE = 4;
const groups = (member: number, filter: number) => (member << 16) | filter;
const tmpV2 = new THREE.Vector3();

const DECK_H = 0.088 + 0.1; // platta + lock

export async function startCrate(root: HTMLElement) {
	await RAPIER.init();
	const mount = root.querySelector<HTMLElement>("[data-gl]")!;
	const data: Rec[] = JSON.parse(root.dataset.records!);
	const tips = {
		start: root.querySelector<HTMLElement>('[data-tip="start"]')!,
		mess: root.querySelector<HTMLElement>('[data-tip="mess"]')!,
		explore: root.querySelector<HTMLElement>('[data-tip="explore"]')!,
	};
	const toast = root.querySelector<HTMLElement>("[data-toast]")!;
	const bar = root.querySelector<HTMLElement>("[data-bar]")!;
	const barTitle = root.querySelector<HTMLAnchorElement>("[data-bar-title]")!;
	const barMeta = root.querySelector<HTMLElement>("[data-bar-meta]")!;
	const barToggle = root.querySelector<HTMLButtonElement>("[data-bar-toggle]")!;
	const barBuy = root.querySelector<HTMLAnchorElement>("[data-bar-buy]")!;
	const barScrub = root.querySelector<HTMLInputElement>("[data-bar-scrub]")!;
	const barCur = root.querySelector<HTMLElement>("[data-bar-cur]")!;
	const barDur = root.querySelector<HTMLElement>("[data-bar-dur]")!;
	const mobile = matchMedia("(pointer: coarse)").matches;
	const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

	// ---------- renderare, scen, kamera ----------
	const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); // genomskinlig: sidans egen bakgrund syns bakom
	renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFSoftShadowMap;
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.0;
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	mount.append(renderer.domElement);
	const canvas = renderer.domElement;
	canvas.tabIndex = 0;
	canvas.setAttribute("aria-label", "A crate of records. Lift it and swing it to pour them out, then tap a record to listen.");

	const scene = new THREE.Scene();
	renderer.setClearColor(0x000000, 0); // ingen egen bakgrund, samma som resten av sidan
	scene.fog = new THREE.Fog("#121212", 2, 5); // samma grå som bakgrunden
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

	// golv: osynligt, visar bara skuggorna (sidans svarta brusbakgrund syns igenom)
	const floorMesh = new THREE.Mesh(
		new THREE.PlaneGeometry(14, 14),
		new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.75 }),
	);
	floorMesh.rotation.x = -Math.PI / 2;
	floorMesh.receiveShadow = true;
	scene.add(floorMesh);

	// ---------- fysik ----------
	const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
	const STEP = 1 / 120;
	world.timestep = STEP;
	world.numSolverIterations = 8;
	// golvet är en tjock låda (inte ett tunt plan), så inget kan sjunka igenom
	world.createCollider(
		RAPIER.ColliderDesc.cuboid(10, 0.5, 10).setTranslation(0, -0.5, 0)
			// lite halt golv: omslag som lutar mot något glider ner och lägger sig, i stället för att bli stående
			.setFriction(0.22).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0)
			.setCollisionGroups(groups(G_FLOOR, G_REC | G_CRATE)),
	);
	let wallColliders: RAPIER.Collider[] = [];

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
	const crateBody = world.createRigidBody(
		RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.002, 0.02).setLinearDamping(0.3).setAngularDamping(0.6).setCcdEnabled(true),
	);
	const T = 0.012; // väggtjocklek i fysiken
	const crateCol = (hx: number, hy: number, hz: number, x: number, y: number, z: number) =>
		world.createCollider(
			RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setMass(0.14).setFriction(0.15).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0)
				.setCollisionGroups(groups(G_CRATE, G_FLOOR | G_REC)),
			crateBody,
		);
	crateCol(w / 2, T, d / 2, 0, T, 0);
	crateCol(w / 2, h / 2, T, 0, h / 2, d / 2 - T);
	crateCol(w / 2, h / 2, T, 0, h / 2, -d / 2 + T);
	crateCol(T, h / 2, d / 2, -w / 2 + T, h / 2, 0);
	crateCol(T, h / 2, d / 2, w / 2 - T, h / 2, 0);
	function setCrateHeld(on: boolean) {
		crateBody.setBodyType(on ? RAPIER.RigidBodyType.KinematicPositionBased : RAPIER.RigidBodyType.Dynamic, true);
		if (!on) crateBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
	}

	// ---------- skivorna ----------
	type Item = Rec & { group: THREE.Group; sleeve: THREE.Mesh; disc: THREE.Mesh; body: RAPIER.RigidBody | null; col: RAPIER.Collider | null; inCrate: boolean; slot: number; out: number; spin: number; born: number; nudged: number; nudges: number; face: number; steerUntil: number };
	const loader = new THREE.TextureLoader();
	const sleeveGeo = sleeveGeometry();
	const discGeo = new THREE.CylinderGeometry(0.149, 0.149, 0.003, 64);
	discGeo.rotateX(Math.PI / 2); // skivans axel längs omslagets normal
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
		// kanten har samma färg som omslaget (ingen vit ram), bara lite mörkare
		const edgeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(rec.soon ? COVERS[i % COVERS.length] : "#0c0c0c").multiplyScalar(0.8), roughness: 0.85, envMapIntensity: 0.3 });
		const sleeve = new THREE.Mesh(sleeveGeo, [coverMat, new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.8, envMapIntensity: 0.3 }), edgeMat]);
		sleeve.castShadow = true; sleeve.receiveShadow = true;
		group.add(sleeve);

		// eget omslag (record sleeve) ritas på fodralet när bilden har laddat
		let vinylImg: HTMLImageElement | undefined;
		if (rec.cover) loader.load(rec.cover, (tex) => {
			coverTex.image = coverCanvas(rec, i, vinylImg, tex.image as HTMLImageElement);
			coverTex.needsUpdate = true;
		});
		// skivan ligger inne i omslaget och glider ut när den spelas
		let discTop: THREE.Material;
		if (rec.src) {
			const t = loader.load(rec.src, (tex) => {
				// den riktiga vinylen ritas på omslaget när bilden har laddat
				vinylImg = tex.image as HTMLImageElement;
				if (!rec.cover) { coverTex.image = coverCanvas(rec, i, vinylImg); coverTex.needsUpdate = true; }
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
		return { ...rec, group, sleeve, disc, body: null, col: null, inCrate: true, slot: i, out: 0, spin: 0, born: 0, nudged: 0, nudges: 0, face: 1, steerUntil: 0 };
	});
	// riktiga beats längst fram, så de syns och åker ut först
	const order = [...items].sort((a, b) => Number(a.soon) - Number(b.soon) || Number(!!b.demo) - Number(!!a.demo));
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

	// ---------- skivspelaren ----------
	const deck = buildDeck();
	scene.add(deck.group);
	pickables.push(...deck.pickables);
	const deckBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
	// en låda för plattan med stängt lock (skivor kan landa ovanpå)
	world.createCollider(
		RAPIER.ColliderDesc.cuboid(DECK.w / 2, (DECK_H) / 2, DECK.d / 2).setTranslation(0, DECK_H / 2, 0)
			.setFriction(0.3).setRestitution(0).setCollisionGroups(groups(G_FLOOR, G_REC | G_CRATE)),
		deckBody,
	);
	const ARM_START = deck.armAngleFor(0.142), ARM_END = deck.armAngleFor(0.062);
	const qFlat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
	function placeDeck() {
		const wide = camera.aspect >= 1;
		// dator: längst bak till höger. mobil: längst bak i mitten.
		const z = bounds.zFar + DECK.d / 2 + (wide ? 0.06 : 0.03);
		const x = wide ? xAt(z) - DECK.w / 2 - 0.08 : 0;
		const ry = wide ? -0.22 : 0;
		deck.group.position.set(x, 0, z);
		deck.group.rotation.set(0, ry, 0);
		deck.group.updateMatrixWorld(true);
		const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0));
		deckBody.setTranslation({ x, y: 0, z }, true);
		deckBody.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
	}
	/** ligger punkten (x, z) över skivspelaren, med marginal m? */
	function overDeck(p: THREE.Vector3, m = 0) {
		const l = deck.group.worldToLocal(tmpV2.set(p.x, 0, p.z));
		return Math.abs(l.x) < DECK.w / 2 + m && Math.abs(l.z) < DECK.d / 2 + m;
	}
	/** flyttar ut en punkt ur skivspelarens yta (backen ska inte kunna gå igenom den) */
	function pushOffDeck(p: THREE.Vector3, mx: number, mz: number) {
		const l = deck.group.worldToLocal(tmpV2.set(p.x, 0, p.z));
		const ox = DECK.w / 2 + mx - Math.abs(l.x), oz = DECK.d / 2 + mz - Math.abs(l.z);
		if (ox <= 0 || oz <= 0) return;
		if (ox < oz) l.x += Math.sign(l.x || 1) * ox; else l.z += Math.sign(l.z || 1) * oz;
		const w2 = deck.group.localToWorld(l);
		p.x = w2.x; p.z = w2.z;
	}

	// ---------- kamera och gränser ----------
	let W = 1, H = 1;
	// golvet är ett trapets som följer bildens kanter: smalare nära kameran, bredare längre bak
	const bounds = { x: 1, xNear: 1, xFar: 1, zNear: 1, zFar: -1 };
	const xAt = (z: number) => bounds.xNear + (bounds.xFar - bounds.xNear) * THREE.MathUtils.clamp((bounds.zNear - z) / (bounds.zNear - bounds.zFar), 0, 1);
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

		// osynliga väggar (och tak) runt det golv som syns i bild; bakkanten ligger framför texten
		const farY = camera.aspect < 1 ? 0.3 : 0.4;
		const near = hitFloor(1, -0.92), far = hitFloor(0.96, farY);
		bounds.xNear = Math.max(0.35, (near?.x ?? 1) - SLEEVE * 0.42);
		bounds.xFar = Math.max(bounds.xNear, (far?.x ?? 1) - SLEEVE * 0.42);
		bounds.x = bounds.xFar;
		bounds.zNear = (near?.z ?? 1) - 0.02;
		bounds.zFar = (far?.z ?? -1.2) + 0.08;
		for (const c of wallColliders) world.removeCollider(c, false);
		const TW = 0.5, HH = 0.8;
		const mk = (hx: number, hy: number, hz: number, x: number, y: number, z: number) =>
			world.createCollider(
				RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z)
					// utan friktion, så att inget kan stå och luta mot en osynlig vägg
					.setFriction(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0)
					.setCollisionGroups(groups(G_FLOOR, G_REC | G_CRATE)),
			);
		const midZ = (bounds.zNear + bounds.zFar) / 2, halfZ = (bounds.zNear - bounds.zFar) / 2;
		// snedställda sidoväggar längs bildens kanter
		const side = (sx: number) => {
			const ax = sx * bounds.xNear, az = bounds.zNear, bx = sx * bounds.xFar, bz = bounds.zFar;
			const len = Math.hypot(bx - ax, bz - az), ang = Math.atan2(bx - ax, bz - az);
			// normalen utåt (bort från mitten)
			let nx = (bz - az) / len, nz = -(bx - ax) / len;
			if (nx * sx < 0) { nx = -nx; nz = -nz; }
			const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang);
			return world.createCollider(
				RAPIER.ColliderDesc.cuboid(TW, HH, len / 2 + TW * 3)
					.setTranslation((ax + bx) / 2 + nx * TW, HH, (az + bz) / 2 + nz * TW)
					.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
					.setFriction(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0)
					.setCollisionGroups(groups(G_FLOOR, G_REC | G_CRATE)),
			);
		};
		wallColliders = [
			mk(bounds.x + TW * 2, HH, TW, 0, HH, bounds.zNear + TW),
			mk(bounds.x + TW * 2, HH, TW, 0, HH, bounds.zFar - TW),
			side(-1), side(1),
			mk(bounds.x + 1, 0.1, halfZ + 1, 0, 0.85, midZ), // tak
		];
		placeDeck();
		if (tips.start.classList.contains("is-on")) placeStartTip();
	}

	function placeStartTip() {
		const t = crateBody.translation();
		const p = new THREE.Vector3(t.x - w / 2, h + 0.12, t.z).project(camera);
		const sx = (p.x * 0.5 + 0.5) * W, sy = (-p.y * 0.5 + 0.5) * H;
		const r = tips.start.getBoundingClientRect();
		tips.start.style.left = Math.max(12, Math.min(W - r.width - 12, sx - r.width * 0.7)) + "px";
		tips.start.style.top = Math.max(84, sy - r.height) + "px";
	}

	// ---------- ljud ----------
	const audio = new Audio();
	audio.preload = "none";
	const syncBar = () => {
		barToggle.textContent = audio.paused ? "▶" : "❚❚";
		barToggle.setAttribute("aria-label", audio.paused ? "Play" : "Pause");
	};
	// Skivan läggs på tallriken: locket öppnas, en ev. gammal skiva åker tillbaka i sitt omslag,
	// den nya flyger dit, armen svänger in och sänks ("drop the needle"), musiken startar och locket stängs.
	let onDeck: Item | null = null;
	let deckBusy = false, seq = 0;
	const deckState = { lid: 0, swing: 0, lift: 0, spin: 0, angle: 0 };
	type Tw = { k: keyof typeof deckState; from: number; to: number; t0: number; dur: number; done: () => void };
	let tweens: Tw[] = [];
	const tweenTo = (k: Tw["k"], to: number, dur: number) => new Promise<void>((done) => {
		tweens = tweens.filter((t) => t.k !== k);
		tweens.push({ k, from: deckState[k], to, t0: performance.now(), dur, done });
	});
	const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
	type Flight = { from: THREE.Vector3; fromQ: THREE.Quaternion; t0: number; dur: number; toDeck: boolean };
	const flights = new Map<Item, Flight>();
	function fly(it: Item, toDeck: boolean, dur: number) {
		scene.attach(it.disc);
		flights.set(it, { from: it.disc.position.clone(), fromQ: it.disc.quaternion.clone(), t0: performance.now(), dur, toDeck });
	}
	const platterPose = (p: THREE.Vector3, q: THREE.Quaternion) => {
		p.set(DECK.platter.x, PLATTER_TOP + 0.0016, DECK.platter.z);
		deck.group.localToWorld(p);
		q.copy(deck.group.quaternion).multiply(tmpQ2.setFromAxisAngle(Y, -deckState.angle)).multiply(qFlat);
	};
	const tmpQ2 = new THREE.Quaternion();
	function showBar(it: Item) {
		barTitle.textContent = it.title;
		barTitle.href = it.href;
		barMeta.textContent = it.meta;
		barBuy.href = it.buy ?? it.href;
		bar.hidden = false;
		syncBar();
	}
	async function playOnDeck(it: Item) {
		if (it.soon || !it.audio) { flash(`${it.title} · coming soon`); return; }
		if (onDeck === it && !deckBusy) { audio.paused ? audio.play().catch(() => {}) : audio.pause(); return; }
		const my = ++seq;
		deckBusy = true;
		audio.pause();
		clearLid();
		const old = onDeck;
		onDeck = it;
		showBar(it);
		await Promise.all([tweenTo("lid", 1, 650), tweenTo("swing", 0, 650)]);
		if (my !== seq) return;
		if (old && old !== it) fly(old, false, 700);
		fly(it, true, 850);
		await wait(900);
		if (my !== seq) return;
		try { audio.src = await blobUrl(it.audio); } catch { audio.src = it.audio; } // spolbar kopia
		if (my !== seq) return;
		audio.load();
		await tweenTo("swing", 1, 750);
		if (my !== seq) return;
		deckBusy = false; // armen sänks
		await wait(380);
		if (my !== seq) return;
		audio.play().catch(() => {});
		await wait(400);
		if (my !== seq) return;
		tweenTo("lid", 0, 900);
	}
	/** skivor som ligger på locket knuffas ner innan det öppnas */
	function clearLid() {
		for (const o of items) {
			if (!o.body) continue;
			const t = o.body.translation();
			if (t.y > DECK_H * 0.7 && overDeck(tmpV.set(t.x, 0, t.z), 0.02)) {
				const l = deck.group.worldToLocal(tmpV.set(t.x, 0, t.z));
				const dir = new THREE.Vector3(l.x >= 0 ? 0.6 : -0.6, 0, 1).applyQuaternion(deck.group.quaternion);
				o.body.setLinvel({ x: dir.x, y: 0.6, z: dir.z }, true);
			}
		}
	}
	audio.addEventListener("ended", () => { if (!deckBusy) tweenTo("swing", 0, 900); });
	function deckTap() {
		if (onDeck) { if (!deckBusy) { if (deckState.swing < 0.99) { audio.currentTime = 0; tweenTo("swing", 1, 700).then(() => audio.play().catch(() => {})); } else audio.paused ? audio.play().catch(() => {}) : audio.pause(); } }
		else flash("Tap a record, or drag one onto the deck");
	}
	// spolbar i listen längst ner
	const fmt = (t: number) => (isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}` : "–:––");
	let scrubbing = false;
	const paintSeek = () => {
		const p = audio.duration ? audio.currentTime / audio.duration : 0;
		if (!scrubbing) barScrub.value = String(Math.round(p * 1000));
		barScrub.style.setProperty("--p", `${(Number(barScrub.value) / 10).toFixed(2)}%`);
		barCur.textContent = fmt(audio.currentTime);
		barDur.textContent = fmt(audio.duration);
	};
	audio.addEventListener("timeupdate", paintSeek);
	audio.addEventListener("loadedmetadata", paintSeek);
	audio.addEventListener("emptied", paintSeek);
	const seekTo = () => {
		if (audio.duration) audio.currentTime = (Number(barScrub.value) / 1000) * audio.duration;
		paintSeek();
	};
	barScrub.addEventListener("pointerdown", (e) => { e.stopPropagation(); scrubbing = true; });
	addEventListener("pointerup", () => (scrubbing = false));
	barScrub.addEventListener("input", seekTo);
	barScrub.addEventListener("change", () => { seekTo(); scrubbing = false; });
	audio.addEventListener("play", syncBar);
	audio.addEventListener("pause", syncBar);
	barToggle.addEventListener("click", () => { if (onDeck) deckTap(); });
	let toastTimer = 0;
	function flash(msg: string) {
		toast.textContent = msg;
		toast.classList.add("is-on");
		clearTimeout(toastTimer);
		toastTimer = window.setTimeout(() => toast.classList.remove("is-on"), 1600);
	}

	// ---------- skivor lämnar backen ----------
	let emptyAt = 0;
	const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
	// i fysiken är omslaget 1 cm tjockt (det ritas tunnare) så att högar ligger stabilt
	const REC_HALF_T = 0.005, EDGE_R = 0.0035;
	/** I luften vrider sig omslaget gärna så att framsidan landar uppåt (oftast, inte alltid). */
	function aimFace(it: Item, upChance: number, ms: number) {
		it.face = Math.random() < upChance ? 1 : -1;
		it.steerUntil = performance.now() + ms;
	}
	function release(it: Item, pos: THREE.Vector3, vel: THREE.Vector3, spin: number) {
		it.inCrate = false;
		scene.attach(it.group);
		it.group.getWorldQuaternion(tmpQ);
		const body = world.createRigidBody(
			RAPIER.RigidBodyDesc.dynamic()
				.setTranslation(pos.x, pos.y, pos.z)
				.setRotation({ x: tmpQ.x, y: tmpQ.y, z: tmpQ.z, w: tmpQ.w })
				.setLinvel(vel.x, vel.y, vel.z)
				.setAngvel({ x: (Math.random() - 0.5) * spin, y: (Math.random() - 0.5) * spin * 0.5, z: (Math.random() - 0.5) * spin })
				.setLinearDamping(0.3).setAngularDamping(0.8)
				.setCcdEnabled(true),
		);
		const col = world.createCollider(
			// rundade kanter: ett omslag kan inte balansera på kanten utan tippar och lägger sig
			RAPIER.ColliderDesc.roundCuboid(SLEEVE / 2 - EDGE_R, SLEEVE / 2 - EDGE_R, REC_HALF_T - EDGE_R, EDGE_R).setMass(0.25).setFriction(0.6).setRestitution(0)
				// krockar med backen först när den är ute
				.setCollisionGroups(groups(G_REC, G_FLOOR | G_REC)),
			body,
		);
		it.body = body; it.col = col;
		it.born = performance.now();
		aimFace(it, 0.8, 1500);
		tips.start.classList.remove("is-on");
		if (!queue.length && !emptyAt) emptyAt = performance.now();
	}
	/** Häller: den skiva som ligger närmast den sänkta kanten glider ut över kanten. */
	function pourOne(down: THREE.Vector3) {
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
		if (hit.object.userData.deck || (onDeck && hit.object === onDeck.disc)) return { kind: "deck" as const, point: hit.point };
		if (hit.object.userData.crate) return { kind: "crate" as const, point: hit.point };
		const it = items[hit.object.userData.rec as number];
		if (it.inCrate) return { kind: "crate" as const, point: hit.point };
		return { kind: "rec" as const, it, point: hit.point };
	}
	// tomma golvet får skrolla sidan på mobilen, men inte när man tar i något
	canvas.addEventListener("touchstart", (e) => { if (pick(e.touches[0])) e.preventDefault(); }, { passive: false });

	type CrateHold = {
		kind: "crate"; id: number; t: number; sx: number; sy: number; moved: boolean;
		off: THREE.Vector3; v: THREE.Vector2; peak: THREE.Vector2; last: THREE.Vector3; lt: number; lastFling: number;
	};
	// en skiva hålls i en mjuk fjäder mellan handen och punkten man tog tag i
	type RecHold = { kind: "rec"; id: number; it: Item; local: THREE.Vector3; target: THREE.Vector3; t: number; sx: number; sy: number; moved: boolean };
	type DeckHold = { kind: "deck"; id: number; t: number; sx: number; sy: number; moved: boolean };
	let hold: CrateHold | RecHold | DeckHold | null = null;
	const handY = 0.14;
	const cr = { target: new THREE.Vector3(0, 0, 0.02), pos: new THREE.Vector3(0, 0, 0.02), y: 0, lean: new THREE.Vector2(), heading: 0 };

	canvas.addEventListener("pointerdown", (e) => {
		const p = pick(e);
		if (!p) return;
		e.preventDefault();
		canvas.setPointerCapture(e.pointerId);
		const now = performance.now();
		if (p.kind === "deck") {
			hold = { kind: "deck", id: e.pointerId, t: now, sx: e.clientX, sy: e.clientY, moved: false };
		} else if (p.kind === "crate") {
			const f = hitFloor(ndc(e).x, ndc(e).y, LIFT) ?? new THREE.Vector3();
			// börja från där backen står nu (den kan ha vält eller knuffats)
			const t = crateBody.translation(), q = crateBody.rotation();
			cr.pos.set(t.x, 0, t.z);
			cr.target.copy(cr.pos);
			cr.y = t.y;
			cr.heading = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w), "YXZ").y;
			setCrateHeld(true);
			hold = {
				kind: "crate", id: e.pointerId, t: now, sx: e.clientX, sy: e.clientY, moved: false,
				off: cr.target.clone().sub(f).setY(0), v: new THREE.Vector2(), peak: new THREE.Vector2(), last: f.clone(), lt: now, lastFling: 0,
			};
			canvas.style.cursor = "grabbing";
		} else {
			const b = p.it.body!;
			b.wakeUp();
			const t = b.translation(), q = b.rotation();
			const local = p.point.clone().sub(new THREE.Vector3(t.x, t.y, t.z)).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w).invert());
			b.setLinearDamping(4); b.setAngularDamping(4);
			hold = { kind: "rec", id: e.pointerId, it: p.it, local, target: new THREE.Vector3(p.point.x, Math.max(handY, p.point.y), p.point.z), t: now, sx: e.clientX, sy: e.clientY, moved: false };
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
			cr.target.z = THREE.MathUtils.clamp(cr.target.z, bounds.zFar + d / 2, bounds.zNear - d / 2);
			const cx = xAt(cr.target.z + d / 2) - w / 2;
			cr.target.x = THREE.MathUtils.clamp(cr.target.x, -cx, cx);
			pushOffDeck(cr.target, w / 2 + 0.01, d / 2 + 0.01);
			// hastighet (m/s) mätt på fingret, oberoende av bildfrekvensen
			const now = performance.now(), dtm = Math.max(8, now - hold.lt) / 1000;
			hold.v.lerp(new THREE.Vector2((f.x - hold.last.x) / dtm, (f.z - hold.last.z) / dtm), 0.6);
			hold.last.copy(f); hold.lt = now;
			shakeCheck(now);
		} else if (hold.kind === "rec") {
			const f = hitFloor(n.x, n.y, handY);
			if (!f) return;
			hold.target.set(
				THREE.MathUtils.clamp(f.x, -xAt(f.z) + 0.1, xAt(f.z) - 0.1), handY,
				THREE.MathUtils.clamp(f.z, bounds.zFar + 0.1, bounds.zNear - 0.1),
			);
			// över skivspelaren lyfts omslaget över locket
			if (overDeck(hold.target, 0.05)) hold.target.y = DECK_H + 0.12;
		}
	});
	const releasePointer = (e: PointerEvent) => {
		if (!hold || e.pointerId !== hold.id) return;
		const hd = hold;
		hold = null;
		canvas.style.cursor = "";
		const quick = !hd.moved && performance.now() - hd.t < 350;
		if (hd.kind === "deck") {
			if (quick) deckTap();
		} else if (hd.kind === "crate") {
			// släpp: backen blir en vanlig sak som landar (på golvet eller på skivorna)
			setCrateHeld(false);
			crateBody.setLinvel({ x: hd.v.x * 0.4, y: 0, z: hd.v.y * 0.4 }, true);
			if (quick) flash("Swing the crate to pour the records out");
		} else {
			hd.it.body!.setLinearDamping(0.3); hd.it.body!.setAngularDamping(0.8);
			if (quick) playOnDeck(hd.it);
			else if (hd.moved && overDeck(hd.target, 0.02)) {
				// släppt över skivspelaren: skivan läggs på, omslaget glider ner framför
				const b = hd.it.body!;
				const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(deck.group.quaternion);
				b.setLinvel({ x: dir.x * 1.1, y: 0.4, z: dir.z * 1.1 }, true);
				aimFace(hd.it, 0.9, 1400);
				playOnDeck(hd.it);
			} else if (hd.moved) {
				// kastad skiva: landar troligen med framsidan upp. Ligger den på baksidan får den en liten lyft så den hinner vända.
				const b = hd.it.body!, rq = b.rotation();
				const faceY = tmpV.set(0, 0, 1).applyQuaternion(tmpQ.set(rq.x, rq.y, rq.z, rq.w)).y;
				aimFace(hd.it, 0.9, 1400);
				if (hd.it.face > 0 && faceY < 0.3) { const lv = b.linvel(); b.setLinvel({ x: lv.x, y: Math.max(lv.y, 0) + 1.6, z: lv.z }, true); }
			}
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
	let pourAcc = 0, messShown = false, lastAutoPour = 0, acc = 0;
	/** I luften vrids omslaget mjukt mot vald sida, oftast framsidan upp. Körs i varje fysiksteg. */
	function steer(it: Item, now: number) {
		const b = it.body!;
		if (now > it.steerUntil || b.translation().y < 0.03 || (hold?.kind === "rec" && hold.it === it)) return;
		const q = b.rotation();
		const nrm = new THREE.Vector3(0, 0, 1).applyQuaternion(tmpQ.set(q.x, q.y, q.z, q.w));
		const want = new THREE.Vector3(0, it.face, 0);
		const ang = nrm.angleTo(want);
		if (ang < 0.05) return;
		const axis = new THREE.Vector3().crossVectors(nrm, want);
		if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0).applyQuaternion(tmpQ);
		axis.normalize().multiplyScalar(Math.min(20, ang * 12));
		const av = b.angvel(), k = 0.2;
		b.setAngvel({ x: av.x + (axis.x - av.x) * k, y: av.y * (1 - k * 0.5), z: av.z + (axis.z - av.z) * k }, true);
	}
	function physicsStep(now: number) {
		for (const it of items) if (it.body) steer(it, now);
		// handen som håller en skiva: en dämpad fjäder mot målpunkten
		if (hold?.kind === "rec" && hold.it.body) {
			const b = hold.it.body, t = b.translation(), q = b.rotation(), lv = b.linvel(), av = b.angvel();
			const r = hold.local.clone().applyQuaternion(tmpQ.set(q.x, q.y, q.z, q.w));
			const pt = r.clone().add(tmpV.set(t.x, t.y, t.z));
			// hastigheten i greppunkten
			const vp = new THREE.Vector3(av.x, av.y, av.z).cross(r).add(new THREE.Vector3(lv.x, lv.y, lv.z));
			const k = 260, c = 18, m = 0.25;
			const imp = hold.target.clone().sub(pt).multiplyScalar(k).sub(vp.multiplyScalar(c)).multiplyScalar(m * STEP);
			b.applyImpulseAtPoint({ x: imp.x, y: imp.y + 9.81 * m * STEP * 0.6, z: imp.z }, { x: pt.x, y: pt.y, z: pt.z }, true);
		}
		world.step();
		for (const it of items) {
			if (!it.body || !it.col) continue;
			// när skivan är ute ur backen får den krocka med den igen
			if (now - it.born > 500 && it.col.collisionGroups() !== groups(G_REC, G_FLOOR | G_REC | G_CRATE)) it.col.setCollisionGroups(groups(G_REC, G_FLOOR | G_REC | G_CRATE));
		}
	}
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
			crateBody.setNextKinematicTranslation({ x: cr.pos.x, y: cr.y + Math.sin(leanAng) * d * 0.35, z: cr.pos.z });
			crateBody.setNextKinematicRotation({ x: qAll.x, y: qAll.y, z: qAll.z, w: qAll.w });

			// lutar backen tillräckligt glider skivorna ut över framkanten, fortare ju brantare
			if (leanAng > POUR_FROM && queue.length) {
				pourAcc += dt * (2 + ((leanAng - POUR_FROM) / (MAX_TILT - POUR_FROM)) * 8);
				const down = new THREE.Vector3(cr.lean.x, 0, cr.lean.y).normalize();
				while (pourAcc >= 1 && queue.length) { pourAcc -= 1; pourOne(down); }
			} else pourAcc = Math.min(pourAcc, 0.6);
		}

		// skivorna i backen lutar lite med
		for (const it of items) if (it.inCrate) placeInCrate(it, THREE.MathUtils.clamp(-cr.lean.y * 0.3, -0.15, 0.15));

		// fysiken i små fasta steg
		acc += dt;
		let steps = 0;
		while (acc >= STEP && steps < 8) { physicsStep(now); acc -= STEP; steps++; }
		if (steps === 8) acc = 0;

		const ct = crateBody.translation(), cq = crateBody.rotation();
		crate.position.set(ct.x, ct.y, ct.z);
		crate.quaternion.set(cq.x, cq.y, cq.z, cq.w);
		if (ct.y < -0.1 || Math.abs(ct.x) > bounds.x + 0.3) { crateBody.setTranslation({ x: 0, y: 0.3, z: 0 }, true); crateBody.setLinvel({ x: 0, y: 0, z: 0 }, true); }
		// välter backen på egen hand rinner skivorna ut
		const up = new THREE.Vector3(0, 1, 0).applyQuaternion(crate.quaternion);
		if (!hold && up.y < 0.55 && queue.length && now - lastAutoPour > 140) {
			lastAutoPour = now;
			pourOne(new THREE.Vector3(up.x, 0, up.z).normalize());
		}

		for (const it of items) {
			if (it.body) {
				const p = it.body.translation(), q = it.body.rotation();
				it.group.position.set(p.x, p.y, p.z);
				it.group.quaternion.set(q.x, q.y, q.z, q.w);
				// en skiva som blivit stående eller lutar (mot backen eller en vägg) får en knuff nertill så att den glider ner och lägger sig
				const held = hold?.kind === "rec" && hold.it === it;
				if (!held && now - it.born > 1500 && now - it.nudged > 700 && it.nudges < 10) {
					const qq = tmpQ.set(q.x, q.y, q.z, q.w);
					const nrm = tmpV.set(0, 0, 1).applyQuaternion(qq);
					const lv = it.body.linvel();
					if (Math.abs(nrm.y) < 0.5 && Math.hypot(lv.x, lv.y, lv.z) < 0.08 && p.y < SLEEVE * 0.75) {
						// omslagets "uppåt"-kant och åt vilket håll den lutar
						const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(qq), ay = new THREE.Vector3(0, 1, 0).applyQuaternion(qq);
						const up = Math.abs(ax.y) > Math.abs(ay.y) ? ax.multiplyScalar(Math.sign(ax.y)) : ay.multiplyScalar(Math.sign(ay.y));
						const lean = new THREE.Vector3(up.x, 0, up.z);
						if (lean.lengthSq() < 1e-4) lean.set(nrm.x, 0, nrm.z);
						lean.normalize();
						// dra underkanten bort från det den lutar mot
						const foot = { x: p.x - up.x * SLEEVE * 0.45, y: p.y - up.y * SLEEVE * 0.45, z: p.z - up.z * SLEEVE * 0.45 };
						it.body.applyImpulseAtPoint({ x: -lean.x * 0.22, y: 0.03, z: -lean.z * 0.22 }, foot, true);
						it.nudged = now; it.nudges++;
					}
				}
				// säkerhetsnät: hamnar en skiva utanför golvet läggs den tillbaka
				if (Math.abs(p.x) > bounds.x + 0.3 || p.z > bounds.zNear + 0.3 || p.z < bounds.zFar - 0.3 || p.y < -0.05) {
					it.body.setTranslation({ x: THREE.MathUtils.clamp(p.x, -bounds.x + 0.2, bounds.x - 0.2), y: 0.3, z: THREE.MathUtils.clamp(p.z, bounds.zFar + 0.2, bounds.zNear - 0.2) }, true);
					it.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
				}
			}
			// skivan på väg till eller från tallriken, eller på den
			const fl = flights.get(it);
			if (fl) {
				const k = Math.min(1, (now - fl.t0) / fl.dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
				const tp = new THREE.Vector3(), tq = new THREE.Quaternion();
				if (fl.toDeck) platterPose(tp, tq);
				else { it.group.updateMatrixWorld(); it.group.getWorldPosition(tp); it.group.getWorldQuaternion(tq); }
				it.disc.position.lerpVectors(fl.from, tp, e);
				it.disc.position.y += Math.sin(Math.PI * e) * 0.16;
				it.disc.quaternion.slerpQuaternions(fl.fromQ, tq, e);
				if (k >= 1) {
					flights.delete(it);
					if (!fl.toDeck) { it.group.attach(it.disc); it.disc.position.set(0, 0, 0); it.disc.rotation.set(0, 0, 0); }
				}
			} else if (onDeck === it && it.disc.parent === scene) {
				platterPose(it.disc.position, it.disc.quaternion);
			}
		}

		// skivspelaren: lock, arm, tallrik och lampa
		tweens = tweens.filter((tw) => {
			const k = Math.min(1, (now - tw.t0) / tw.dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
			deckState[tw.k] = tw.from + (tw.to - tw.from) * e;
			if (k >= 1) { tw.done(); return false; }
			return true;
		});
		const playingNow = !!onDeck && !audio.paused;
		// armen lyfts när den rör sig eller musiken är pausad, och vilar nere på armstödet
		const liftTo = deckState.swing < 0.02 ? 0 : deckBusy || audio.paused || deckState.swing < 0.98 ? 1 : 0;
		deckState.lift += (liftTo - deckState.lift) * ease(0.02);
		deckState.spin += ((playingNow ? 3.49 : 0) - deckState.spin) * ease(playingNow ? 0.3 : 0.15);
		deckState.angle += deckState.spin * dt;
		const prog = audio.duration ? Math.min(1, audio.currentTime / audio.duration) : 0;
		deck.armYaw.rotation.y = deckState.swing * (ARM_START + (ARM_END - ARM_START) * prog);
		deck.armTilt.rotation.x = -deckState.lift * 0.075;
		deck.lidHinge.rotation.x = -deckState.lid * 1.2;
		deck.platter.rotation.y = -deckState.angle;
		deck.led.emissiveIntensity += ((playingNow ? 2.2 : 0) - deck.led.emissiveIntensity) * ease(0.1);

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

/** Omslaget: tunn platta med lätt rundade hörn. Grupper: 0 framsida, 1 baksida, 2 kant. */
function sleeveGeometry() {
	const h = SLEEVE / 2, r = SLEEVE_R;
	const shape = new THREE.Shape();
	shape.moveTo(-h + r, -h);
	shape.lineTo(h - r, -h); shape.quadraticCurveTo(h, -h, h, -h + r);
	shape.lineTo(h, h - r); shape.quadraticCurveTo(h, h, h - r, h);
	shape.lineTo(-h + r, h); shape.quadraticCurveTo(-h, h, -h, h - r);
	shape.lineTo(-h, -h + r); shape.quadraticCurveTo(-h, -h, -h + r, -h);
	const cap = new THREE.ShapeGeometry(shape, 6).toNonIndexed();
	const pos = cap.getAttribute("position"), uv = cap.getAttribute("uv");
	for (let k = 0; k < uv.count; k++) uv.setXY(k, (pos.getX(k) + h) / SLEEVE, (pos.getY(k) + h) / SLEEVE);
	const front = cap.clone().translate(0, 0, SLEEVE_T / 2);
	const back = cap.clone().rotateY(Math.PI).translate(0, 0, -SLEEVE_T / 2);
	// bara kanten från en extrudering (locken har vi redan)
	const ex = new THREE.ExtrudeGeometry(shape, { depth: SLEEVE_T, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -SLEEVE_T / 2);
	const g = ex.groups[1];
	const side = new THREE.BufferGeometry();
	for (const name of ["position", "normal", "uv"]) {
		const a = ex.getAttribute(name);
		side.setAttribute(name, new THREE.BufferAttribute((a.array as Float32Array).slice(g.start * a.itemSize, (g.start + g.count) * a.itemSize), a.itemSize));
	}
	return mergeGeometries([front, back, side], true)!;
}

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

function coverCanvas(rec: Rec, i: number, vinyl?: HTMLImageElement, sleeveArt?: HTMLImageElement) {
	const S = 512;
	const c = document.createElement("canvas");
	c.width = c.height = S;
	const g = c.getContext("2d")!;
	if (sleeveArt) {
		g.drawImage(sleeveArt, 0, 0, S, S);
	} else if (!rec.soon) {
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
	// demo: en röd rund klisterlapp så man ser vilken skiva som går att testa
	if (rec.demo) {
		const cx = S * 0.8, cy = S * 0.2, r = S * 0.14;
		g.save();
		g.shadowColor = "rgba(0,0,0,.45)"; g.shadowBlur = 10; g.shadowOffsetY = 3;
		g.fillStyle = "#d33a2c"; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
		g.restore();
		g.translate(cx, cy); g.rotate(-0.25);
		g.fillStyle = "#fff"; g.textAlign = "center";
		g.font = "40px Comico, Anton, sans-serif"; g.fillText("DEMO", 0, 6);
		g.font = "15px 'JetBrains Mono', monospace"; g.fillText("PLAY ME", 0, 30);
		g.setTransform(1, 0, 0, 1, 0, 0); g.textAlign = "start";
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
