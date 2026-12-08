import { getCollection } from 'astro:content';

/** Alla publicerade beats, nyaste först. */
export async function getBeats() {
	const beats = await getCollection('beats', ({ data }) => !data.utkast);
	return beats.sort((a, b) => b.data.datum.getTime() - a.data.datum.getTime());
}
