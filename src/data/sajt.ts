// ============================================================
//  ALL TEXT SOM INTE ÄR BEATS ELLER PORTFOLIO ÄNDRAR DU HÄR (sidan är på engelska)
// ============================================================

export const namn = "Theodore Bain";

// Menyn uppe till höger (ordningen här = ordningen på sidan)
export const meny = [
	{ titel: "Records", lank: "/beats" },
	{ titel: "The Crate", lank: "/crate" },
	{ titel: "The Vault", lank: "/#vault" },
	// { titel: "Portfolio", lank: "/portfolio" }, // av tills det finns riktiga projekt i src/content/portfolio/
	{ titel: "Services", lank: "/#services" },
	{ titel: "About", lank: "/about" },
	{ titel: "Contact", lank: "/contact" },
];

// Kontakt (platshållare – byt till dina riktiga uppgifter)
export const kontakt = {
	// Mejladressen visas aldrig på sidan (skydd mot spam-robotar).
	// Formuläret skickas via Web3Forms till bain.inquiries@gmail.com.
	// Nyckeln är publik (den kan bara skicka till den adressen).
	formNyckel: "f6ac0432-2228-4f13-81bc-0764ef04c7d7",
	telefon: "",
};

export const sociala = [
	{ titel: "YouTube", lank: "https://www.youtube.com/@BainTheodore" },
	{ titel: "TikTok", lank: "https://www.tiktok.com/@theodore_bain" },
	{ titel: "Airbit", lank: "https://airbit.com/TheodoreBain" },
];

// Tjänster – varje rad får en egen "Boka"-knapp
export const tjanster = [
	{
		titel: "Custom beats",
		text: "A beat built from scratch for your track. We talk references, vibe and tempo, and you get the stems when it’s done.",
		pris: "From $250",
	},
	{
		titel: "Mixing",
		text: "Send me your tracks and I’ll make the vocals and beat sit together: balance, space and punch.",
		pris: "From $150 / track",
	},
	{
		titel: "Mastering",
		text: "The final step before release. The right loudness and the same feel in headphones, in the car and on Spotify.",
		pris: "From $50 / track",
	},
];

// Om mig
export const omMig = {
	rubrik: "Producer from Sweden",
	ingress: "Placeholder: one or two sentences about who you are and the sound you make.",
	text: [
		"Placeholder: how you started making beats, who you’ve worked with and what makes your sound yours.",
		"Placeholder: a new beat drops here every week, as a new vinyl on the front page.",
	],
};

// Vanliga frågor
export const fragor = [
	{ fraga: "What’s the difference between leasing and buying exclusive?", svar: "Placeholder: a lease lets you use the beat, but others can lease it too. An exclusive purchase makes the beat yours alone and it’s taken off the site." },
	{ fraga: "Can I release my song on Spotify?", svar: "Placeholder: yes, every license allows release on streaming services. How many streams are included depends on the license." },
	{ fraga: "How long does a custom beat take?", svar: "Placeholder: usually 1–2 weeks, depending on how many revisions you want." },
	{ fraga: "How do I send files for mixing?", svar: "Placeholder: export each track as a WAV file from the same start point and send them via WeTransfer or Google Drive." },
	{ fraga: "How should I credit you?", svar: "Placeholder: write \"prod. Theodore Bain\" in the title or description." },
];

// Studiovideon som dyker upp under vinylen på startsidan.
// Byt ut filerna i public/video/ (samma namn) när du har filmat.
// Tips: 20–30 sek, ingen ljud, 1920x1080, MP4 (H.264), helst under 15 MB.
// Sätt platshallare till false när den riktiga videon ligger där.
export const studio = {
	video: "/video/studio.mp4", // liggande, för dator (vidvinkeln, beskuren så dörren inte syns)
	bild: "/video/studio.jpg", // stillbild som visas innan videon laddat
	videoMobil: "/video/studio-mobil.mp4", // stående, för mobil
	bildMobil: "/video/studio-mobil.jpg",
	platshallare: false,
	rubrik: ["Made after", "midnight."],
	text: "Every beat starts in the same room. Dark, loud, no shortcuts.",
	knapp: { titel: "Book a session", lank: "/contact" },
};
