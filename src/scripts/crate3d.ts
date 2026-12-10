// Vinyllådan i 3D: en orange plastback med skivor i omslag.
// Besökaren lyfter backen och skakar den, skivorna flyger ut på golvet,
// kan dras runt och spelas genom att man trycker på dem.
// Three.js ritar, cannon-es sköter fysiken. Måtten är i meter (som i verkligheten).
import * as THREE from "three";
import * as CANNON from "cannon-es";

type Rec = { title: string; meta: string; src?: string; audio?: string; href: string; soon: boolean };

// ---------- mått ----------
const SLEEVE = 0.315; // ett LP-omslag är 31,5 cm
const SLEEVE_T = 0.008;
const CRATE = { w: 0.40, d: 0.36, h: 0.24, wall: 0.012 };
const LIFT = 0.13; // så högt lådan lyfts när man håller i den
const ORANGE = "#f26a1b";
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
	const mobile = matchMedia("(pointer: coarse)").matches;

	// ---------- renderare, scen, kamera ----------
	const renderer = new THREE.WebGLRenderer({ antialias: true });
	renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFSoftShadowMap;
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.05;
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	mount.append(renderer.domElement);
	const canvas = renderer.domElement;
	canvas.tabIndex = 0;
	canvas.setAttribute("aria-label", "A crate of records. Lift it and shake it, then tap a record to listen.");

	const scene = new THREE.Scene();
	scene.background = new THREE.Color("#070707");
	scene.fog = new THREE.Fog("#070707", 2, 5);
	const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 30);

	// ljus: varmt huvudljus snett framifrån-vänster, svagt fyllnadsljus
	scene.add(new THREE.HemisphereLight("#fff4e6", "#1a1410", 0.55));
	const sun = new THREE.DirectionalLight("#fff1dd", 2.6);
	sun.position.set(-1.2, 3.2, 1.8);
	sun.castShadow = true;
	sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
	Object.assign(sun.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 0.5, far: 8 });
	sun.shadow.bias = -0.0004;
	sun.shadow.normalBias = 0.01;
	sun.shadow.radius = 4;
	scene.add(sun);
	const rim = new THREE.DirectionalLight("#9fb6ff", 0.5);
	rim.position.set(1.5, 1.2, -2);
	scene.add(rim);

	// golv: mörk betong med lite struktur
	const floorTex = new THREE.CanvasTexture(noiseCanvas(256));
	floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
	floorTex.repeat.set(10, 10);
	floorTex.colorSpace = THREE.SRGBColorSpace;
	const floorMesh = new THREE.Mesh(
		new THREE.PlaneGeometry(14, 14),
		new THREE.MeshStandardMaterial({ color: "#3a3836", map: floorTex, roughness: 0.92 }),
	);
	floorMesh.rotation.x = -Math.PI / 2;
	floorMesh.receiveShadow = true;
	scene.add(floorMesh);

	// ---------- fysik ----------
	const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
	world.broadphase = new CANNON.SAPBroadphase(world);
	world.allowSleep = true;
	(world.solver as CANNON.GSSolver).iterations = 14;
	world.defaultContactMaterial.friction = 0.38;
	world.defaultContactMaterial.restitution = 0.12;
	const floorBody = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane(), collisionFilterGroup: G_FLOOR });
	floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
	world.addBody(floorBody);
	let wallBodies: CANNON.Body[] = [];

	// ---------- plastbacken ----------
	const crate = new THREE.Group();
	scene.add(crate);
	const plastic = (alpha?: THREE.Texture) =>
		new THREE.MeshStandardMaterial({ color: ORANGE, roughness: 0.42, metalness: 0, alphaMap: alpha, alphaTest: alpha ? 0.5 : 0, side: alpha ? THREE.DoubleSide : THREE.FrontSide });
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
	const label = add(new THREE.PlaneGeometry(0.1, 0.066), new THREE.MeshStandardMaterial({ color: "#ffffff", map: labelTex, roughness: 0.95 }), w * 0.24, h * 0.42, d / 2 + 0.0035);
	label.castShadow = false;

	// fysik-kropp för backen (styrs av användaren)
	const crateBody = new CANNON.Body({ type: CANNON.Body.KINEMATIC, collisionFilterGroup: G_CRATE, collisionFilterMask: G_REC });
	crateBody.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, 0.01, d / 2)), new CANNON.Vec3(0, 0.01, 0));
	crateBody.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, 0.012)), new CANNON.Vec3(0, h / 2, d / 2));
	crateBody.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, 0.012)), new CANNON.Vec3(0, h / 2, -d / 2));
	crateBody.addShape(new CANNON.Box(new CANNON.Vec3(0.012, h / 2, d / 2)), new CANNON.Vec3(-w / 2, h / 2, 0));
	crateBody.addShape(new CANNON.Box(new CANNON.Vec3(0.012, h / 2, d / 2)), new CANNON.Vec3(w / 2, h / 2, 0));
	world.addBody(crateBody);

	// ---------- skivorna ----------
	type Item = Rec & { group: THREE.Group; sleeve: THREE.Mesh; disc: THREE.Mesh; body: CANNON.Body | null; inCrate: boolean; slot: number; out: number; spin: number; born: number };
	const loader = new THREE.TextureLoader();
	const sleeveGeo = new THREE.BoxGeometry(SLEEVE, SLEEVE, SLEEVE_T);
	const discGeo = new THREE.CylinderGeometry(0.149, 0.149, 0.003, 64);
	discGeo.rotateX(Math.PI / 2); // skivans axel längs omslagets normal
	const edgeMat = new THREE.MeshStandardMaterial({ color: "#cfc6b4", roughness: 0.9 });
	const discSide = new THREE.MeshStandardMaterial({ color: "#111", roughness: 0.4 });
	const pickables: THREE.Object3D[] = [];

	const items: Item[] = data.map((rec, i) => {
		const group = new THREE.Group();
		const coverTex = new THREE.CanvasTexture(coverCanvas(rec, i));
		coverTex.colorSpace = THREE.SRGBColorSpace;
		coverTex.anisotropy = 4;
		const backTex = new THREE.CanvasTexture(backCanvas(rec, i));
		backTex.colorSpace = THREE.SRGBColorSpace;
		const coverMat = new THREE.MeshStandardMaterial({ map: coverTex, roughness: 0.75 });
		const sleeve = new THREE.Mesh(sleeveGeo, [edgeMat, edgeMat, edgeMat, edgeMat, coverMat, new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.8 })]);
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
	// riktiga beats längst fram, så de syns och flyger ut först
	const order = [...items].sort((a, b) => Number(a.soon) - Number(b.soon));
	order.forEach((it, i) => (it.slot = i));
	const queue = [...order];
	function placeInCrate(it: Item, t: number, shake: number) {
		const n = items.length;
		const z = d / 2 - 0.04 - it.slot * ((d - 0.08) / Math.max(1, n - 1));
		const wob = Math.sin(t * 31 + it.slot * 1.7) * 0.05 * shake;
		it.group.position.set(Math.sin(it.slot * 2.1) * 0.008, 0.012 + SLEEVE / 2 + Math.abs(wob) * 0.1, z);
		it.group.rotation.set(-0.16 - it.slot * 0.004 + wob, Math.sin(it.slot * 1.3) * 0.02, Math.sin(it.slot * 3.7) * 0.012);
	}
	items.forEach((it) => placeInCrate(it, 0, 0));
	for (const m of crate.children) if (m.userData.crate) pickables.push(m);

	// ---------- kamera och gränser ----------
	let W = 1, H = 1;
	const bounds = { x: 1, zNear: 1, zFar: -1 };
	const ray = new THREE.Raycaster();
	const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
	const v3 = new THREE.Vector3();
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
		const need = camera.aspect < 1 ? 0.58 : 1.1; // halva golvbredden som ska synas vid lådan
		const dist = Math.max(1.35, need / Math.tan(hf / 2));
		const el = THREE.MathUtils.degToRad(camera.aspect < 1 ? 44 : 38);
		const target = new THREE.Vector3(0, 0.05, camera.aspect < 1 ? -0.1 : -0.12);
		camera.position.set(0, Math.sin(el) * dist, Math.cos(el) * dist).add(target);
		camera.lookAt(target);
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();
		(scene.fog as THREE.Fog).near = dist * 0.95;
		(scene.fog as THREE.Fog).far = dist * 2.1;

		// osynliga väggar runt det golv som syns i bild
		const near = hitFloor(1, -0.92), far = hitFloor(0, 0.62);
		bounds.x = Math.max(0.35, (near?.x ?? 1) - 0.04);
		bounds.zNear = (near?.z ?? 1) - 0.02;
		bounds.zFar = far?.z ?? -1.2;
		for (const b of wallBodies) world.removeBody(b);
		const T = 0.5, HH = 1.5;
		const mk = (hx: number, hz: number, x: number, z: number) => {
			const b = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Box(new CANNON.Vec3(hx, HH, hz)), collisionFilterGroup: G_FLOOR });
			b.position.set(x, HH, z);
			world.addBody(b);
			return b;
		};
		const midZ = (bounds.zNear + bounds.zFar) / 2, halfZ = (bounds.zNear - bounds.zFar) / 2;
		wallBodies = [
			mk(bounds.x + T * 2, T, 0, bounds.zNear + T),
			mk(bounds.x + T * 2, T, 0, bounds.zFar - T),
			mk(T, halfZ + T * 2, -bounds.x - T, midZ),
			mk(T, halfZ + T * 2, bounds.x + T, midZ),
		];
		if (tips.start.classList.contains("is-on")) placeStartTip();
	}

	// ---------- lådans läge ----------
	const cr = {
		pos: new THREE.Vector3(0, 0, 0.02), target: new THREE.Vector3(0, 0, 0.02),
		y: 0, vel: new THREE.Vector3(), tilt: new THREE.Vector2(), kick: 0, kickDir: new THREE.Vector2(0, 1), shake: 0,
	};
	crateBody.position.set(cr.pos.x, 0, cr.pos.z);

	function placeStartTip() {
		const p = new THREE.Vector3(cr.pos.x - w / 2, h + 0.12, cr.pos.z).project(camera);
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

	// ---------- skivor flyger ur backen ----------
	let emptyAt = 0;
	const recShape = new CANNON.Box(new CANNON.Vec3(SLEEVE / 2, SLEEVE / 2, 0.007));
	function eject(count: number, dir: THREE.Vector2, power: number) {
		if (!queue.length) return;
		const u = dir.clone().normalize();
		cr.kick = 1; cr.kickDir.copy(u);
		tips.start.classList.remove("is-on");
		crate.updateMatrixWorld(true);
		for (let n = 0; n < count && queue.length; n++) {
			const it = queue.shift()!;
			it.inCrate = false;
			scene.attach(it.group); // behåll läget i världen
			const body = new CANNON.Body({
				mass: 0.22, shape: recShape, linearDamping: 0.08, angularDamping: 0.12,
				collisionFilterGroup: G_REC, collisionFilterMask: G_FLOOR | G_REC, // krockar med backen först efter en stund
				sleepSpeedLimit: 0.06, sleepTimeLimit: 0.6,
			});
			body.position.set(it.group.position.x + u.x * 0.14, it.group.position.y + 0.18, it.group.position.z + u.y * 0.14);
			body.quaternion.set(it.group.quaternion.x, it.group.quaternion.y, it.group.quaternion.z, it.group.quaternion.w);
			const sp = (1.4 + power * 0.8) * (0.75 + Math.random() * 0.5);
			const side = (Math.random() - 0.5) * 0.9;
			body.velocity.set((u.x - u.y * side) * sp + cr.vel.x * 0.3, 1.5 + Math.random() * 1.1, (u.y + u.x * side) * sp + cr.vel.z * 0.3);
			body.angularVelocity.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 9);
			world.addBody(body);
			it.body = body;
			it.born = performance.now();
		}
		if (!queue.length && !emptyAt) emptyAt = performance.now();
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

	type Hold =
		| { kind: "crate"; id: number; off: THREE.Vector3; t: number; sx: number; sy: number; moved: boolean; peak: THREE.Vector2; lastEject: number; lt: number; last: THREE.Vector3; v: THREE.Vector2 }
		| { kind: "rec"; id: number; it: Item; c: CANNON.PointToPointConstraint; hand: CANNON.Body; t: number; sx: number; sy: number; moved: boolean };
	let hold: Hold | null = null;
	const handY = 0.16;

	canvas.addEventListener("pointerdown", (e) => {
		const p = pick(e);
		if (!p) return;
		e.preventDefault();
		canvas.setPointerCapture(e.pointerId);
		const now = performance.now();
		if (p.kind === "crate") {
			const f = hitFloor(ndc(e).x, ndc(e).y, LIFT * 0.5) ?? cr.pos.clone();
			f.y = LIFT * 0.5;
			hold = { kind: "crate", id: e.pointerId, off: cr.target.clone().sub(f).setY(0), t: now, sx: e.clientX, sy: e.clientY, moved: false, peak: new THREE.Vector2(), lastEject: 0, lt: now, last: f.clone(), v: new THREE.Vector2() };
			canvas.style.cursor = "grabbing";
		} else {
			const b = p.it.body!;
			b.wakeUp();
			const local = b.pointToLocalFrame(new CANNON.Vec3(p.point.x, p.point.y, p.point.z));
			const hand = new CANNON.Body({ type: CANNON.Body.KINEMATIC, collisionFilterGroup: 0, collisionFilterMask: 0 });
			hand.position.set(p.point.x, Math.max(handY, p.point.y), p.point.z);
			world.addBody(hand);
			const c = new CANNON.PointToPointConstraint(b, local, hand, new CANNON.Vec3(0, 0, 0), 4);
			world.addConstraint(c);
			b.linearDamping = 0.6; b.angularDamping = 0.6;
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
			const f = hitFloor(n.x, n.y, LIFT * 0.5);
			if (!f) return;
			cr.target.set(
				THREE.MathUtils.clamp(f.x + hold.off.x, -bounds.x + w / 2, bounds.x - w / 2),
				0,
				THREE.MathUtils.clamp(f.z + hold.off.z, bounds.zFar + d / 2, bounds.zNear - d / 2),
			);
			// hastighet (m/s) mätt på fingret, oberoende av bildfrekvensen
			const now = performance.now(), dtm = Math.max(8, now - hold.lt) / 1000;
			const raw = new THREE.Vector2((f.x - hold.last.x) / dtm, (f.z - hold.last.z) / dtm);
			hold.v.lerp(raw, 0.6);
			hold.last.copy(f); hold.lt = now;
			shakeCheck(now, hold.v);
		} else {
			const f = hitFloor(n.x, n.y, handY);
			if (!f) return;
			hold.hand.position.set(
				THREE.MathUtils.clamp(f.x, -bounds.x + 0.1, bounds.x - 0.1), handY,
				THREE.MathUtils.clamp(f.z, bounds.zFar + 0.1, bounds.zNear - 0.1),
			);
		}
	});
	const release = (e: PointerEvent) => {
		if (!hold || e.pointerId !== hold.id) return;
		const hd = hold;
		hold = null;
		canvas.style.cursor = "";
		const quick = !hd.moved && performance.now() - hd.t < 350;
		if (hd.kind === "crate") {
			if (quick) eject(2, new THREE.Vector2(Math.random() - 0.5, 1), 0.4);
		} else {
			world.removeConstraint(hd.c);
			world.removeBody(hd.hand);
			hd.it.body!.linearDamping = 0.08; hd.it.body!.angularDamping = 0.12;
			if (quick) toggle(hd.it);
		}
	};
	canvas.addEventListener("pointerup", release);
	canvas.addEventListener("pointercancel", release);
	canvas.addEventListener("keydown", (e) => {
		if (e.key !== "Enter" && e.key !== " ") return;
		e.preventDefault();
		eject(3, new THREE.Vector2(Math.random() - 0.5, 1), 0.8);
	});

	// skakning = backen rör sig snabbt och tvärstannar eller vänder; skivorna fortsätter åt det hållet
	function shakeCheck(now: number, v: THREE.Vector2) {
		if (!hold || hold.kind !== "crate") return;
		const speed = v.length(), peak = hold.peak.length();
		if (speed > peak) { hold.peak.copy(v); return; }
		const reversed = speed > 0.05 && v.dot(hold.peak) / (peak * speed) < -0.2;
		if (peak > 0.7 && (speed < peak * 0.35 || reversed) && now - hold.lastEject > 140) {
			eject(Math.min(4, Math.max(1, Math.round(peak * 0.9))), hold.peak.clone(), Math.min(2, peak / 1.5));
			hold.lastEject = now;
			hold.peak.set(0, 0);
		}
	}

	addEventListener("resize", fit);
	fit();
	document.fonts.ready.then(() => { placeStartTip(); tips.start.classList.add("is-on"); });

	// ---------- loopen ----------
	const clock = new THREE.Clock();
	const qTilt = new THREE.Quaternion(), axis = new THREE.Vector3();
	let messShown = false;
	function frame() {
		const dt = Math.min(0.05, clock.getDelta());
		const now = performance.now();
		const t = now / 1000;

		// backen: följer fingret, lyfts när man håller i den, lutar efter rörelsen
		const held = hold?.kind === "crate";
		const prev = cr.pos.clone();
		cr.pos.lerp(cr.target, 1 - Math.pow(0.0004, dt));
		cr.y += ((held ? LIFT : 0) - cr.y) * (1 - Math.pow(0.002, dt));
		const vel = cr.pos.clone().sub(prev).divideScalar(Math.max(dt, 1e-3));
		cr.vel.lerp(vel, 0.5);
		// håller man still räknas det som ett tvärstopp
		if (hold?.kind === "crate" && now - hold.lt > 50) { hold.v.set(0, 0); shakeCheck(now, hold.v); }
		cr.shake = Math.min(1, cr.shake * Math.pow(0.05, dt) + (held ? cr.vel.length() * dt * 2 : 0));
		cr.kick = Math.max(0, cr.kick - dt * 3.5);
		const tx = THREE.MathUtils.clamp(cr.vel.x * 0.22, -0.45, 0.45) + cr.kickDir.x * Math.sin(cr.kick * Math.PI) * 0.5;
		const tz = THREE.MathUtils.clamp(cr.vel.z * 0.22, -0.45, 0.45) + cr.kickDir.y * Math.sin(cr.kick * Math.PI) * 0.5;
		cr.tilt.x += (tx - cr.tilt.x) * (1 - Math.pow(0.001, dt));
		cr.tilt.y += (tz - cr.tilt.y) * (1 - Math.pow(0.001, dt));
		const ang = Math.hypot(cr.tilt.x, cr.tilt.y);
		if (ang > 1e-4) qTilt.setFromAxisAngle(axis.set(cr.tilt.y / ang, 0, -cr.tilt.x / ang), ang);
		else qTilt.identity();
		crate.position.set(cr.pos.x, cr.y, cr.pos.z);
		crate.quaternion.copy(qTilt);
		crateBody.velocity.set((cr.pos.x - crateBody.position.x) / Math.max(dt, 1e-3), (cr.y - crateBody.position.y) / Math.max(dt, 1e-3), (cr.pos.z - crateBody.position.z) / Math.max(dt, 1e-3));
		crateBody.position.set(cr.pos.x, cr.y, cr.pos.z);
		crateBody.quaternion.set(qTilt.x, qTilt.y, qTilt.z, qTilt.w);

		for (const it of items) if (it.inCrate) placeInCrate(it, t, cr.shake);

		world.step(1 / 60, dt, 4);

		for (const it of items) {
			if (it.body) {
				// en kort stund efter att skivan flugit ut börjar den krocka med backen
				if (it.body.collisionFilterMask !== (G_FLOOR | G_REC | G_CRATE) && now - it.born > 650) it.body.collisionFilterMask = G_FLOOR | G_REC | G_CRATE;
				it.group.position.set(it.body.position.x, it.body.position.y, it.body.position.z);
				it.group.quaternion.set(it.body.quaternion.x, it.body.quaternion.y, it.body.quaternion.z, it.body.quaternion.w);
			}
			// skivan som spelas glider ut ur omslaget och snurrar
			const on = playing === it && !audio.paused;
			it.out += ((on ? 1 : 0) - it.out) * (1 - Math.pow(0.02, dt));
			if (on) it.spin += dt * 3.5;
			it.disc.position.set(it.out * SLEEVE * 0.55, 0, 0);
			it.disc.rotation.set(0, 0, it.spin);
		}

		if (emptyAt && !messShown && now - emptyAt > 1400) {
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
