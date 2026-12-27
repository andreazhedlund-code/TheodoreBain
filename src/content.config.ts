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
        vinyl: image().optional(),   // HELA vinylen som PNG med genomskinlig bakgrund (din egen design)
        omslag: image().optional(),  // fyrkantig bild på pappersfodralet (annars ett svart fodral med titeln)
        etikett: image().optional(), // bara mittenbilden, om du inte har en hel vinyl-PNG
        ljud: z.string().optional(),     // t.ex. "/audio/mitt-beat.mp3" (fil i public/audio/)
        kopLank: z.string().optional(),  // länk till beatet på Airbit
        taggar: z.array(z.string()).default([]),
        utkast: z.boolean().default(false), // true = visas inte på sidan
        demo: z.boolean().default(false),   // true = märks som demo (omslag och låt bara för att testa sidan)
    }).refine((b) => b.vinyl || b.etikett, { message: "Ange antingen vinyl eller etikett" }),
});

// Portfolio: en mapp per projekt i src/content/portfolio/ med index.md + bild.
const portfolio = defineCollection({
    loader: glob({ pattern: '*/index.md', base: './src/content/portfolio' }),
    schema: ({ image }) => z.object({
        titel: z.string(),        // det STORA ordet, t.ex. "Artist X"
        rubrik: z.string(),       // liten rad bredvid numret, t.ex. "Produktion – album"
        beskrivning: z.string(),  // kort text till höger
        bild: image(),
        ar: z.string().optional(),
        lank: z.string().optional(), // t.ex. Spotify/YouTube
        ordning: z.number().default(100), // lägre nummer = högre upp
        utkast: z.boolean().default(false),
    }),
});

export const collections = { beats, portfolio };
