// Skivspelaren i rummet: en egen design (ingen kopia av någon modell, inga märken).
// Matt grafitplatta med en tunn röd linje i framkant, borstad aluminiumtallrik med svart filtmatta,
// rak tonarm med motvikt, två rattar och en lampa, och ett lock i akryl som speglar ljuset.
// Bara utseendet finns här; rörelser och klick sköts i crate3d.ts. Måtten är i meter.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export const DECK = {
	w: 0.44, d: 0.35,
	feet: 0.016, // fötternas höjd
	body: 0.072, // plattans tjocklek
	lid: 0.1, // lockets höjd
	platter: { x: -0.06, z: 0.0, r: 0.156, h: 0.022 },
	pivot: { x: 0.163, z: -0.1 },
	arm: 0.235, // från tonarmens vridpunkt till nålen
};
export const DECK_TOP = DECK.feet + DECK.body; // plattans ovansida
export const PLATTER_TOP = DECK_TOP + DECK.platter.h; // där skivan ligger

export type Deck = {
	group: THREE.Group;
	platter: THREE.Group;
	armYaw: THREE.Group;
	armTilt: THREE.Group;
	lidHinge: THREE.Group;
	led: THREE.MeshStandardMaterial;
	pickables: THREE.Object3D[];
	/** tonarmens vinkel (runt y) när nålen ligger på radien r från tallrikens mitt */
	armAngleFor: (r: number) => number;
};

export function buildDeck(): Deck {
	const group = new THREE.Group();
	const pickables: THREE.Object3D[] = [];
	const add = <T extends THREE.Object3D>(o: T, parent: THREE.Object3D = group) => {
		o.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.castShadow = true; m.receiveShadow = true; m.userData.deck = true; pickables.push(m); } });
		parent.add(o);
		return o;
	};

	const graphite = new THREE.MeshPhysicalMaterial({ color: "#1c1d20", roughness: 0.55, metalness: 0.1, clearcoat: 0.35, clearcoatRoughness: 0.45, envMapIntensity: 0.5 });
	const alu = new THREE.MeshStandardMaterial({ color: "#d9dadb", metalness: 1, roughness: 0.28, envMapIntensity: 1.1 });
	const aluDark = new THREE.MeshStandardMaterial({ color: "#8d8f92", metalness: 1, roughness: 0.35, envMapIntensity: 1 });
	const black = new THREE.MeshStandardMaterial({ color: "#0c0c0c", roughness: 0.6 });
	const red = new THREE.MeshStandardMaterial({ color: "#d33a2c", roughness: 0.45, emissive: "#d33a2c", emissiveIntensity: 0.15 });

	// platta med mjukt rundade kanter
	const body = new THREE.Mesh(new RoundedBoxGeometry(DECK.w, DECK.body, DECK.d, 4, 0.01), graphite);
	body.position.y = DECK.feet + DECK.body / 2;
	add(body);
	// tunn röd linje längs framkanten (signaturdetaljen)
	const line = new THREE.Mesh(new THREE.BoxGeometry(DECK.w * 0.86, 0.003, 0.0015), red);
	line.position.set(0, DECK.feet + DECK.body * 0.32, DECK.d / 2 + 0.0002);
	add(line);
	// fötter
	for (const [fx, fz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
		const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, DECK.feet, 24), black);
		foot.position.set(fx * (DECK.w / 2 - 0.045), DECK.feet / 2, fz * (DECK.d / 2 - 0.045));
		add(foot);
		const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.0235, 0.0235, 0.003, 24), alu);
		ring.position.set(foot.position.x, DECK.feet - 0.002, foot.position.z);
		add(ring);
	}

	// tallrik: borstad aluminiumkant, svart filtmatta, spindel
	const P = DECK.platter;
	const platter = new THREE.Group();
	platter.position.set(P.x, DECK_TOP, P.z);
	group.add(platter);
	const rim = new THREE.Mesh(new THREE.CylinderGeometry(P.r, P.r * 0.985, P.h, 96), [alu, alu, aluDark]);
	rim.position.y = P.h / 2;
	add(rim, platter);
	const mat = new THREE.Mesh(new THREE.CylinderGeometry(P.r - 0.006, P.r - 0.006, 0.002, 96), new THREE.MeshStandardMaterial({ map: matTexture(), roughness: 0.95 }));
	mat.position.y = P.h + 0.001;
	add(mat, platter);
	const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.02, 16), alu);
	spindle.position.y = P.h + 0.01;
	add(spindle, platter);

	// tonarm: fot, vridpunkt, rak arm, nålhuvud och motvikt
	const A = DECK.pivot;
	const base = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.012, 48), alu);
	base.position.set(A.x, DECK_TOP + 0.006, A.z);
	add(base);
	const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.03, 24), aluDark);
	pillar.position.set(A.x, DECK_TOP + 0.027, A.z);
	add(pillar);
	const pivotY = PLATTER_TOP + 0.003 + 0.012; // nålen hamnar på skivans yta när armen är nere
	const armYaw = new THREE.Group();
	armYaw.position.set(A.x, pivotY, A.z);
	group.add(armYaw);
	const armTilt = new THREE.Group();
	armYaw.add(armTilt);
	const gimbal = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.026, 24), alu);
	gimbal.rotation.z = Math.PI / 2;
	add(gimbal, armTilt);
	const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, DECK.arm - 0.02, 16), alu);
	tube.rotation.x = Math.PI / 2;
	tube.position.z = (DECK.arm - 0.02) / 2;
	add(tube, armTilt);
	const shell = new THREE.Mesh(new THREE.BoxGeometry(0.017, 0.004, 0.032), alu);
	shell.position.set(-0.004, -0.002, DECK.arm - 0.004);
	shell.rotation.y = 0.35;
	add(shell, armTilt);
	const cart = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.009, 0.018), red);
	cart.position.set(-0.004, -0.008, DECK.arm);
	cart.rotation.y = 0.35;
	add(cart, armTilt);
	const lift = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.012, 0.004), alu); // fingerlyft
	lift.position.set(0.009, 0.002, DECK.arm - 0.012);
	add(lift, armTilt);
	const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.04, 12), aluDark);
	stub.rotation.x = Math.PI / 2;
	stub.position.z = -0.03;
	add(stub, armTilt);
	const weight = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.026, 32), [alu, aluDark, aluDark]);
	weight.rotation.x = Math.PI / 2;
	weight.position.z = -0.052;
	add(weight, armTilt);
	// armstöd
	const restPost = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, pivotY - DECK_TOP - 0.004, 12), aluDark);
	restPost.position.set(A.x + 0.012, DECK_TOP + (pivotY - DECK_TOP - 0.004) / 2, A.z + DECK.arm * 0.62);
	add(restPost);
	const restCup = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.004, 0.008), black);
	restCup.position.set(restPost.position.x - 0.006, pivotY - 0.006, restPost.position.z);
	add(restCup);

	// rattar och lampa
	const knob = (x: number, z: number, r: number) => {
		const k = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.04, 0.014, 48), [alu, alu, aluDark]);
		k.position.set(x, DECK_TOP + 0.007, z);
		add(k);
		const collar = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.25, r * 1.25, 0.002, 48), aluDark);
		collar.position.set(x, DECK_TOP + 0.001, z);
		add(collar);
	};
	knob(0.172, 0.075, 0.016);
	knob(0.172, 0.135, 0.012);
	const led = new THREE.MeshStandardMaterial({ color: "#3a1210", emissive: "#ff3b2a", emissiveIntensity: 0 });
	const ledMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.002, 16), led);
	ledMesh.position.set(0.135, DECK_TOP + 0.001, 0.148);
	add(ledMesh);

	// lock i akryl, med gångjärn i bakkanten
	const lidHinge = new THREE.Group();
	lidHinge.position.set(0, DECK_TOP + 0.002, -DECK.d / 2 + 0.004);
	group.add(lidHinge);
	const acrylic = new THREE.MeshPhysicalMaterial({
		color: "#ffffff", roughness: 0.03, metalness: 0, transparent: true, opacity: 0.1,
		clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.2, specularIntensity: 1, side: THREE.DoubleSide, depthWrite: false,
	});
	const lw = DECK.w - 0.004, ld = DECK.d - 0.006, lh = DECK.lid;
	const lidGeo = new THREE.BoxGeometry(lw, lh, ld);
	const invisible = new THREE.MeshBasicMaterial({ visible: false });
	const lid = new THREE.Mesh(lidGeo, [acrylic, acrylic, acrylic, invisible, acrylic, acrylic]);
	lid.position.set(0, lh / 2, ld / 2);
	lid.renderOrder = 2;
	lid.userData.deck = true;
	lidHinge.add(lid);
	pickables.push(lid);
	// kanterna på akrylen syns som tunna ljusa linjer, så locket läses som glas
	const edges = new THREE.LineSegments(new THREE.EdgesGeometry(lidGeo), new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.22, depthWrite: false }));
	edges.position.copy(lid.position);
	edges.renderOrder = 3;
	lidHinge.add(edges);
	for (const hx of [-1, 1]) {
		const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.014, 0.012), black);
		hinge.position.set(hx * (DECK.w / 2 - 0.07), 0.004, -0.002);
		add(hinge, lidHinge);
	}

	function armAngleFor(r: number) {
		// nålen = vridpunkt + arm·(sin v, cos v); leta upp vinkeln där avståndet till tallrikens mitt är r
		const dist = (v: number) => Math.hypot(A.x + DECK.arm * Math.sin(v) - P.x, A.z + DECK.arm * Math.cos(v) - P.z);
		let lo = -Math.PI / 3, hi = 0;
		for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (dist(m) > r) hi = m; else lo = m; }
		return (lo + hi) / 2;
	}

	return { group, platter, armYaw, armTilt, lidHinge, led, pickables, armAngleFor };
}

/** Filtmattan: svart med svaga ringar och två tunna linjer så att man ser att tallriken snurrar. */
function matTexture() {
	const S = 512;
	const c = document.createElement("canvas");
	c.width = c.height = S;
	const g = c.getContext("2d")!;
	g.fillStyle = "#121212"; g.fillRect(0, 0, S, S);
	g.strokeStyle = "rgba(255,255,255,.05)";
	for (let r = 40; r < S / 2; r += 14) { g.lineWidth = 1; g.beginPath(); g.arc(S / 2, S / 2, r, 0, Math.PI * 2); g.stroke(); }
	g.strokeStyle = "rgba(211,58,44,.55)"; g.lineWidth = 3;
	g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 10, -0.4, 0.4); g.stroke();
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}
