// ============================================================
//  ALL TEXT SOM INTE ÄR BEATS ELLER PORTFOLIO ÄNDRAR DU HÄR
// ============================================================

export const namn = "Theodore Bain";

// Menyn uppe till höger (ordningen här = ordningen på sidan)
export const meny = [
	{ titel: "Beats", lank: "/beats" },
	{ titel: "Portfolio", lank: "/portfolio" },
	{ titel: "Tjänster", lank: "/#tjanster" },
	{ titel: "Om", lank: "/om" },
	{ titel: "Kontakt", lank: "/kontakt" },
];

// Kontakt (platshållare – byt till dina riktiga uppgifter)
export const kontakt = {
	epost: "hej@theodorebain.se",
	telefon: "",
};

export const sociala = [
	{ titel: "Instagram", lank: "https://instagram.com/" },
	{ titel: "YouTube", lank: "https://youtube.com/" },
	{ titel: "TikTok", lank: "https://tiktok.com/" },
	{ titel: "Spotify", lank: "https://spotify.com/" },
	{ titel: "BeatStars", lank: "https://beatstars.com/" },
];

// Tjänster – varje rad får en egen "Boka"-knapp
export const tjanster = [
	{
		titel: "Custom beats",
		text: "Ett beat byggt från grunden för just din låt. Vi pratar referenser, känsla och tempo, och du får stems när det är klart.",
		pris: "Från 2 500 kr",
	},
	{
		titel: "Mixning",
		text: "Du skickar dina spår, jag får sången och beatet att sitta ihop: balans, rymd och punch.",
		pris: "Från 1 500 kr / låt",
	},
	{
		titel: "Mastering",
		text: "Sista steget innan release. Rätt ljudnivå och samma känsla i lurar, bil och på Spotify.",
		pris: "Från 500 kr / låt",
	},
];

// Om mig
export const omMig = {
	rubrik: "Producent från Sverige",
	ingress: "Platshållare: en eller två meningar om vem du är och vilket sound du gör.",
	text: [
		"Platshållare: berätta hur du började göra beats, vilka du har jobbat med och vad som gör ditt sound till ditt.",
		"Platshållare: varje vecka släpps ett nytt beat här på sidan, som en ny vinyl på startsidan.",
	],
};

// Vanliga frågor
export const fragor = [
	{ fraga: "Vad är skillnaden mellan att leasa och köpa exklusivt?", svar: "Platshållare: när du leasar får du använda beatet, men andra kan också leasa det. Köper du exklusivt är beatet bara ditt och tas bort från sidan." },
	{ fraga: "Får jag släppa låten på Spotify?", svar: "Platshållare: ja, alla licenser tillåter release på streamingtjänster. Hur många streams som ingår beror på licensen." },
	{ fraga: "Hur lång tid tar ett custom beat?", svar: "Platshållare: oftast 1–2 veckor beroende på hur många ändringar du vill göra." },
	{ fraga: "Hur skickar jag filer för mixning?", svar: "Platshållare: exportera varje spår som en WAV-fil från samma startpunkt och skicka via WeTransfer eller Google Drive." },
	{ fraga: "Hur ska jag kreditera dig?", svar: "Platshållare: skriv \"prod. Theodore Bain\" i titeln eller beskrivningen." },
];
