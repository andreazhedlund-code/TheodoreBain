import { getCollection } from 'astro:content';

/** Alla publicerade beats, nyaste först. */
export async function getBeats() {
	const beats = await getCollection('beats', ({ data }) => !data.utkast);
	return beats.sort((a, b) => b.data.datum.getTime() - a.data.datum.getTime());
}

/** Portfolio-projekt, sorterade efter "ordning". */
export async function getPortfolio() {
	const items = await getCollection('portfolio', ({ data }) => !data.utkast);
	return items.sort((a, b) => a.data.ordning - b.data.ordning);
}
