import { glob } from 'astro/loaders';
import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';

// Varje beat = en mapp i src/content/beats/ med en index.md + bilder.
// Nyaste beatet (senaste "datum") visas automatiskt som vinylen på startsidan.
const beats = defineCollection({
    loader: glob({ pattern: '*/index.md', base: './src/content/beats' }),
    schema: ({ image }) => z.object({
        titel: z.string(),
        datum: z.coerce.date(),
        bpm: z.number().optional(),
        tonart: z.string().optional(),
        omslag: image(),          // fyrkantig bild på pappersfodralet
        etikett: image(),         // bilden i mitten av vinylen (rund beskärs automatiskt)
        ljud: z.string().optional(),     // t.ex. "/audio/mitt-beat.mp3" (fil i public/audio/)
        kopLank: z.string().optional(),  // länk till BeatStars/Airbit e.d.
        taggar: z.array(z.string()).default([]),
        utkast: z.boolean().default(false), // true = visas inte på sidan
    }),
});

export const collections = { beats };
