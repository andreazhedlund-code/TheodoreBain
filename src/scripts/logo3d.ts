// Loggan som en riktig 3D-modell: loggans exakta konturer (public/logo-2-form.svg, avritade från PNG:n)
// extruderas till bokstäver med djup och fasade kanter. Framsidan har loggans egen krombild,
// kanterna är blank krom som speglar ett rum. Lutar mot musen när man håller den över loggan.
import * as THREE from "three";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const MAX_Y = 0.52; // max vridning åt sidan (radianer, ca 30°)
const MAX_X = 0.36; // max vridning upp/ner
const PAD_X = 0.22; // extra plats runt loggan i canvasen (andel av loggans bredd) så den inte klipps
const PAD_Y = 1.2;  // extra plats ovan/under (andel av loggans höjd)

export async function startLogo3D(link: HTMLElement, img: HTMLImageElement, formUrl: string, faceUrl: string) {
	const [svgText, faceTex] = await Promise.all([
		fetch(formUrl).then((r) => r.text()),
		new THREE.TextureLoader().loadAsync(faceUrl),
	]);

	// ---------- form ----------
	const data = new SVGLoader().parse(svgText);
	const vb = (data.xml as unknown as SVGSVGElement).getAttribute("viewBox")!.split(/\s+/).map(Number);
	const W = vb[2], H = vb[3];
	const shapes = data.paths.flatMap((p) => SVGLoader.createShapes(p));
	const DEPTH = H * 0.16;
	const geo = new THREE.ExtrudeGeometry(shapes, {
		depth: DEPTH, curveSegments: 10,
		// mjuka, rundade kanter
		bevelEnabled: true, bevelThickness: H * 0.05, bevelSize: H * 0.022, bevelSegments: 8,
	});
	// framsidans bild: UV = position i loggan (SVG-koordinater)
	const pos = geo.attributes.position, uv = geo.attributes.uv;
	for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / W, 1 - pos.getY(i) / H);
	// SVG har y nedåt: vänd, centrera och skala till 1 enhet bred
	geo.scale(1, -1, -1);
	geo.translate(-W / 2, H / 2, DEPTH / 2);
	geo.scale(1 / W, 1 / W, 1 / W);
	geo.computeVertexNormals();

	faceTex.colorSpace = THREE.SRGBColorSpace;
	faceTex.anisotropy = 4;
	const face = new THREE.MeshPhysicalMaterial({ map: faceTex, metalness: 0.35, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.9 });
	const side = new THREE.MeshStandardMaterial({ color: "#d9dde6", metalness: 1, roughness: 0.16, envMapIntensity: 1.25 });
	const mesh = new THREE.Mesh(geo, [face, side]); // grupp 0 = fram/bak, grupp 1 = kanter

	// ---------- scen ----------
	const canvas = document.createElement("canvas");
	canvas.className = "logo3d-canvas";
	canvas.setAttribute("aria-hidden", "true");
	const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
	renderer.setClearColor(0x000000, 0);
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.05;
	const scene = new THREE.Scene();
	const pmrem = new THREE.PMREMGenerator(renderer);
	scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
	const key = new THREE.DirectionalLight("#ffffff", 2.2);
	key.position.set(-0.4, 0.6, 1);
	scene.add(key, new THREE.AmbientLight("#ffffff", 0.35));
	const pivot = new THREE.Group();
	pivot.add(mesh);
	scene.add(pivot);

	const aspectLogo = H / W;
	const camera = new THREE.PerspectiveCamera(24, 1, 0.01, 10);
	const fit = () => {
		const r = img.getBoundingClientRect();
		if (!r.width) return;
		const cw = r.width * (1 + PAD_X * 2), ch = r.height * (1 + PAD_Y * 2);
		canvas.style.width = `${cw}px`; canvas.style.height = `${ch}px`;
		canvas.style.left = `${-r.width * PAD_X}px`; canvas.style.top = `${-r.height * PAD_Y}px`;
		renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
		renderer.setSize(cw, ch, false);
		camera.aspect = cw / ch;
		// avstånd så att loggan (1 enhet bred) får exakt samma storlek som bilden
		const visibleW = 1 + PAD_X * 2;
		const visibleH = visibleW / camera.aspect;
		camera.position.set(0, 0, visibleH / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
		camera.updateProjectionMatrix();
		void aspectLogo;
		draw();
	};

	// ---------- rörelse ----------
	let tx = 0, ty = 0, tl = 0, tp = 0; // mål
	let x = 0, y = 0, l = 0, p = 0;     // nu
	let over = false, raf = 0, last = 0;
	const draw = () => {
		pivot.rotation.set(x, y, 0);
		pivot.position.z = l * 0.06 - p * 0.05;
		key.position.set(-0.4 + y * 1.4, 0.6 - x * 1.4, 1);
		renderer.render(scene, camera);
	};
	const loop = (now: number) => {
		const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now;
		const k = 1 - Math.pow(over ? 0.002 : 0.02, dt); // följer snabbt, fjädrar mjukt tillbaka
		x += (tx - x) * k; y += (ty - y) * k; l += (tl - l) * k; p += (tp - p) * k;
		draw();
		if (over || Math.abs(x) + Math.abs(y) + Math.abs(l) + Math.abs(p) > 0.0005) raf = requestAnimationFrame(loop);
		else { x = y = l = p = 0; draw(); raf = 0; last = 0; }
	};
	const start = () => { if (!raf) raf = requestAnimationFrame(loop); };
	const aim = (e: PointerEvent) => {
		const r = img.getBoundingClientRect();
		const dx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
		const dy = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
		// sidan under musen trycks in (bort från en), motsatta sidan kommer närmare
		ty = dx * MAX_Y; tx = dy * MAX_X; tl = 1;
	};
	const leave = () => { over = false; tx = ty = tl = tp = 0; start(); };
	link.addEventListener("pointerenter", (e) => { over = true; aim(e); start(); });
	link.addEventListener("pointermove", (e) => { over = true; aim(e); start(); });
	link.addEventListener("pointerleave", leave);
	link.addEventListener("pointerdown", (e) => { tp = 1; if (e.pointerType !== "mouse") { over = true; aim(e); start(); } });
	link.addEventListener("pointerup", (e) => { tp = 0; if (e.pointerType !== "mouse") leave(); });
	link.addEventListener("pointercancel", leave);

	img.parentElement!.append(canvas);
	new ResizeObserver(fit).observe(img);
	fit();
	link.classList.add("is-3d"); // döljer den platta bilden, canvasen tar över
}
