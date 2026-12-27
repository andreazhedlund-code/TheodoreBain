// Gör en ljudfil spolbar: servern skickar inte "Accept-Ranges", så Chrome vägrar hoppa i filen.
// Vi hämtar hela filen en gång och spelar den från minnet, då går det alltid att spola.
const cache = new Map<string, Promise<string>>();

export function blobUrl(src: string): Promise<string> {
	let p = cache.get(src);
	if (!p) {
		p = fetch(src).then((r) => r.blob()).then((b) => URL.createObjectURL(b));
		p.catch(() => cache.delete(src));
		cache.set(src, p);
	}
	return p;
}

/** Byter ljudets källa till en spolbar kopia och behåller läget och om det spelar. */
export async function makeSeekable(audio: HTMLAudioElement, src: string) {
	if (audio.dataset.seekable === src) return;
	try {
		const url = await blobUrl(src);
		if (audio.dataset.seekable === src) return;
		const t = audio.currentTime, playing = !audio.paused;
		audio.src = url;
		audio.dataset.seekable = src;
		if (t) audio.addEventListener("loadedmetadata", () => (audio.currentTime = t), { once: true });
		if (playing) audio.play().catch(() => {});
	} catch { /* då spelar den vidare som vanligt, bara utan spolning */ }
}
